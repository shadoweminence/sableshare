// Wait for DOM and Socket.IO to be ready
document.addEventListener('DOMContentLoaded', function() {
    console.log('🚀 DOM loaded, checking Socket.IO...');
    
    // Small delay to ensure Socket.IO is loaded
    setTimeout(() => {
        if (typeof io === 'undefined') {
            console.error('❌ Socket.IO not loaded! Please check the script order.');
            alert('Error: Socket.IO not loaded. Please refresh the page.');
            return;
        }
        
        console.log('✅ Socket.IO loaded, creating SableShare instance...');
        window.sableShare = new SableShare();
    }, 100);
});

class SableShare {
    constructor() {
        console.log('🔧 SableShare constructor called');
        
        this.socket = io();
        
        // Enhanced connection debugging
        this.socket.on('connect', () => {
            console.log('✅ Connected to server! Socket ID:', this.socket.id);
            console.log('🔍 Socket connected status:', this.socket.connected);
            
            // Request user ID immediately after connection
            console.log('🔄 Requesting user ID from server...');
            this.socket.emit('request-user-id');
        });

        this.socket.on('connect_error', (error) => {
            console.error('❌ Connection failed:', error);
        });

        this.socket.on('disconnect', (reason) => {
            console.log('🔌 Disconnected:', reason);
        });

        // Log all incoming events for debugging (except user-id to reduce spam)
        this.socket.onAny((eventName, ...args) => {
            if (eventName !== 'user-id') {
                console.log('📨 Incoming event:', eventName, args);
            }
        });

        this.peerConnection = null;
        this.dataChannel = null;
        this.userId = null;
        this.connectedPeerId = null;
        this.fileReader = null;
        this.currentFile = null;
        this.chunkSize = 32 * 1024;
        this.receivedChunks = new Map();
        this.fileTransfers = new Map();
        
        this.pendingFileTransfers = [];
        this.isInitiator = false;
        this.isConnectionInProgress = false;
        
        this.initPreloader();
    }

    initPreloader() {
        console.log('⏳ Starting preloader...');
        setTimeout(() => {
            this.hidePreloader();
            this.init();
        }, 2000);
    }

    hidePreloader() {
        const preloader = document.getElementById('preloader');
        const app = document.getElementById('app');
        
        if (preloader && app) {
            preloader.classList.add('hidden');
            app.classList.remove('hidden');
            console.log('✅ Preloader hidden, app shown');
        }
    }

    init() {
        console.log('🔧 Initializing SableShare...');
        this.setupSocketListeners();
        this.setupWebSocketFileTransfer();
        this.setupUIListeners();
        this.loadTheme();
        
        // More aggressive user ID fallback with better timing
        this.setupUserIdFallback();
    }

    setupUserIdFallback() {
        // If no user ID received within 3 seconds, use fallback but keep trying
        setTimeout(() => {
            if (!this.userId) {
                console.warn('⚠️ No user ID received after 3 seconds, using temporary fallback...');
                this.useTemporaryUserId();
            }
        }, 3000);

        // Final fallback after 10 seconds
        setTimeout(() => {
            if (!this.userId) {
                console.error('🚨 CRITICAL: No user ID received after 10 seconds!');
                this.useEmergencyUserId();
            }
        }, 10000);
    }

    useTemporaryUserId() {
        const tempId = 'temp_' + Math.random().toString(36).substr(2, 6);
        this.setUserIdDisplay(tempId, 'warning');
        console.log('🆔 Using temporary User ID:', tempId);
        
        // Keep trying to get the real ID
        if (this.socket.connected) {
            console.log('🔄 Still trying to get real user ID from server...');
            this.socket.emit('request-user-id');
        }
    }

    useEmergencyUserId() {
        const emergencyId = 'emergency_' + Math.random().toString(36).substr(2, 6);
        this.userId = emergencyId;
        this.setUserIdDisplay(emergencyId, 'error');
        console.log('🚨 Using emergency User ID:', emergencyId);
    }

    setUserIdDisplay(userId, type = 'success') {
        this.userId = userId;
        
        const userIdInput = document.getElementById('userId');
        if (userIdInput) {
            userIdInput.value = userId;
            
            // Style based on type
            if (type === 'success') {
                userIdInput.style.border = '2px solid #10b981';
                userIdInput.style.backgroundColor = '#ecfdf5';
            } else if (type === 'warning') {
                userIdInput.style.border = '2px solid #f59e0b';
                userIdInput.style.backgroundColor = '#fffbeb';
            } else if (type === 'error') {
                userIdInput.style.border = '2px solid #dc2626';
                userIdInput.style.backgroundColor = '#fef2f2';
            }
            
            userIdInput.style.fontWeight = 'bold';
            
            // Force UI update
            setTimeout(() => {
                userIdInput.focus();
                userIdInput.blur();
            }, 100);
        } else {
            console.error('❌ User ID input element not found!');
            this.createEmergencyUserIdDisplay(userId);
        }
    }

    setupSocketListeners() {
        console.log('🔧 Setting up socket listeners...');
        
        // USER ID HANDLING - MOST IMPORTANT PART
        this.socket.on('user-id', (userId) => {
            console.log('🎯 USER-ID EVENT RECEIVED:', userId);
            console.log('🔍 Validating user ID format...');
            
            // Validate the user ID format
            if (this.isValidUserId(userId)) {
                console.log('✅ Valid user ID received from server');
                this.setUserIdDisplay(userId, 'success');
                
                // Update any temporary IDs
                if (this.userId && this.userId.startsWith('temp_')) {
                    console.log('🔄 Replacing temporary ID with real server ID');
                }
            } else {
                console.warn('⚠️ Received invalid user ID format:', userId);
                // Still use it but mark as problematic
                this.setUserIdDisplay(userId, 'warning');
            }
        });

        this.socket.on('user-not-found', (data) => {
            console.log('❌ User not found:', data.target);
            
            // Check if we're using a temporary/emergency ID
            if (this.userId && (this.userId.startsWith('temp_') || this.userId.startsWith('emergency_'))) {
                alert(`User ${data.target} not found. \n\n⚠️ NOTE: You are using a temporary ID. The other user might have a different ID format. Please refresh both pages and try again.`);
            } else {
                alert(`User ${data.target} not found or offline`);
            }
            
            this.isConnectionInProgress = false;
            this.updateConnectionStatus('User not found');
        });

        this.socket.on('connection-request', async (data) => {
            console.log('📞 Connection request from:', data.senderId);
            
            // Validate sender ID format
            if (!this.isValidUserId(data.senderId) && !data.senderId.startsWith('temp_') && !data.senderId.startsWith('emergency_')) {
                console.warn('⚠️ Connection request from invalid ID format:', data.senderId);
                alert(`Received connection request from invalid user ID: ${data.senderId}\nThis might cause connection issues.`);
            }
            
            if (this.isConnectionInProgress) {
                console.log('⚠️ Already processing a connection, ignoring request');
                return;
            }

            const accept = confirm(`Connection request from ${data.senderId}. Accept?`);
            if (accept) {
                this.connectedPeerId = data.senderId;
                this.isInitiator = false;
                this.isConnectionInProgress = true;
                this.updateConnectionStatus('Accepting connection...');
                
                await this.setupPeerConnection(true);
                
                this.socket.emit('connection-accepted', {
                    target: data.senderId,
                    acceptorId: this.userId
                });
                
                console.log('✅ Sent connection acceptance');
                this.updateConnectionStatus('Creating answer...');
            } else {
                console.log('❌ Connection request rejected');
                this.socket.emit('connection-rejected', {
                    target: data.senderId,
                    rejectorId: this.userId
                });
            }
        });

        this.socket.on('connection-rejected', (data) => {
            console.log('❌ Connection rejected by:', data.rejectorId);
            this.isConnectionInProgress = false;
            this.updateConnectionStatus('Connection rejected');
            alert('Connection was rejected by the peer');
        });

        this.socket.on('connection-accepted', async (data) => {
            console.log('✅ Connection accepted by:', data.acceptorId);
            
            if (this.connectedPeerId === data.acceptorId) {
                this.updateConnectionStatus('Creating offer...');
                
                try {
                    const offer = await this.peerConnection.createOffer();
                    await this.peerConnection.setLocalDescription(offer);
                    
                    this.socket.emit('offer', {
                        target: this.connectedPeerId,
                        senderId: this.userId,
                        offer: offer
                    });
                    
                    console.log('✅ Offer sent to peer');
                    this.updateConnectionStatus('Waiting for answer...');
                } catch (error) {
                    console.error('❌ Error creating offer:', error);
                    this.isConnectionInProgress = false;
                    this.updateConnectionStatus('Connection failed');
                }
            }
        });

        this.socket.on('offer', async (data) => {
            console.log('📨 Received offer from:', data.sender);
            
            if (this.isConnectionInProgress && this.connectedPeerId === data.sender) {
                try {
                    await this.peerConnection.setRemoteDescription(data.offer);
                    
                    const answer = await this.peerConnection.createAnswer();
                    await this.peerConnection.setLocalDescription(answer);
                    
                    this.socket.emit('answer', {
                        target: data.sender,
                        senderId: this.userId,
                        answer: answer
                    });
                    
                    console.log('✅ Sent answer to peer');
                    this.updateConnectionStatus('Finalizing connection...');
                } catch (error) {
                    console.error('❌ Error handling offer:', error);
                    this.isConnectionInProgress = false;
                    this.updateConnectionStatus('Connection failed');
                }
            } else {
                console.log('⚠️ Unexpected offer from:', data.sender);
            }
        });

        this.socket.on('answer', async (data) => {
            console.log('📨 Received answer from:', data.sender);
            
            if (this.peerConnection && this.connectedPeerId === data.sender) {
                try {
                    await this.peerConnection.setRemoteDescription(data.answer);
                    console.log('✅ Answer processed successfully');
                    this.updateConnectionStatus('Connected ✓');
                    this.showFileTransferSection();
                    this.updateConnectedPeerName(this.connectedPeerId);
                    this.processPendingTransfers();
                } catch (error) {
                    console.error('❌ Error setting remote description:', error);
                    this.updateConnectionStatus('Connection failed');
                }
            } else {
                console.log('⚠️ No active connection for this answer from:', data.sender);
            }
        });

        this.socket.on('ice-candidate', async (data) => {
            if (this.peerConnection && this.connectedPeerId === data.sender) {
                try {
                    await this.peerConnection.addIceCandidate(data.candidate);
                    console.log('✅ ICE candidate added');
                } catch (error) {
                    console.error('❌ Error adding ICE candidate:', error);
                }
            }
        });

        this.socket.on('user-disconnected', (userId) => {
            console.log('👋 User disconnected:', userId);
            if (this.connectedPeerId === userId) {
                this.cleanupConnection();
                this.updateConnectionStatus('Peer disconnected');
                alert('Peer disconnected');
            }
        });
    }

    // Validate user ID format (UUID v4 format)
    isValidUserId(userId) {
        if (!userId || typeof userId !== 'string') return false;
        
        // Check for UUID v4 format (like be500ff6-ea34-4c25-98a3-b1dd04f5a4d5)
        const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        return uuidRegex.test(userId);
    }

    createEmergencyUserIdDisplay(userId) {
        console.log('🚨 Creating emergency user ID display...');
        const emergencyDiv = document.createElement('div');
        emergencyDiv.style.cssText = `
            position: fixed;
            top: 10px;
            left: 10px;
            background: #dc2626;
            color: white;
            padding: 15px;
            z-index: 9999;
            border: 2px solid yellow;
            border-radius: 8px;
            font-family: Arial, sans-serif;
            font-size: 14px;
        `;
        emergencyDiv.innerHTML = `
            <strong>EMERGENCY USER ID DISPLAY</strong><br>
            Your ID: <strong>${userId}</strong><br>
            <small>⚠️ This is an emergency fallback ID. Connection may not work properly.</small>
            <button onclick="this.parentElement.remove()" style="margin-left: 10px; background: white; color: black; border: none; padding: 2px 8px; border-radius: 4px; cursor: pointer;">×</button>
        `;
        document.body.appendChild(emergencyDiv);
    }

    showFileTransferSection() {
        const landingSection = document.getElementById('landingSection');
        const fileTransferSection = document.getElementById('fileTransferSection');
        
        if (landingSection && fileTransferSection) {
            landingSection.classList.add('hidden');
            fileTransferSection.classList.remove('hidden');
        }
    }

    showLandingSection() {
        const landingSection = document.getElementById('landingSection');
        const fileTransferSection = document.getElementById('fileTransferSection');
        
        if (landingSection && fileTransferSection) {
            landingSection.classList.remove('hidden');
            fileTransferSection.classList.add('hidden');
        }
    }

    updateConnectedPeerName(peerId) {
        const peerNameElement = document.getElementById('connectedPeerName');
        if (peerNameElement) {
            peerNameElement.textContent = peerId;
        }
    }

    updateConnectionStatus(status) {
        const statusElement = document.getElementById('connectionStatus');
        if (statusElement) {
            const statusText = statusElement.querySelector('.status-text');
            if (statusText) {
                statusText.textContent = status;
            } else {
                statusElement.textContent = status;
            }
            
            if (status.toLowerCase().includes('connected')) {
                statusElement.className = 'connection-status connected';
            } else {
                statusElement.className = 'connection-status disconnected';
            }
        }
    }

    setupWebSocketFileTransfer() {
        this.socket.on('file-start', (data) => {
            this.handleFileStart(data);
        });

        this.socket.on('file-chunk', (data) => {
            this.handleFileChunk(data);
        });

        this.socket.on('file-end', (data) => {
            this.handleFileEnd(data);
        });

        this.socket.on('transfer-complete', (data) => {
            this.handleTransferComplete(data);
        });
    }

    sendWebSocketMessage(message) {
        if (this.connectedPeerId && this.socket) {
            this.socket.emit(message.type, {
                target: this.connectedPeerId,
                sender: this.userId,
                ...message
            });
            return true;
        }
        return false;
    }

    async connectToPeer(peerId) {
        if (!peerId) {
            alert('Please enter a peer ID');
            return;
        }

        if (this.isConnectionInProgress) {
            alert('A connection is already in progress. Please wait.');
            return;
        }

        if (peerId === this.userId) {
            alert('Cannot connect to yourself!');
            return;
        }

        // Warn if using temporary/emergency IDs
        if (this.userId && (this.userId.startsWith('temp_') || this.userId.startsWith('emergency_'))) {
            const proceed = confirm(`⚠️ WARNING: You are using a temporary ID (${this.userId}).\n\nConnections may not work properly. It's recommended to refresh the page to get a proper server-generated ID.\n\nContinue anyway?`);
            if (!proceed) return;
        }

        console.log('🚀 Initiating connection to:', peerId);
        
        this.connectedPeerId = peerId;
        this.isInitiator = true;
        this.isConnectionInProgress = true;
        this.updateConnectionStatus('Sending connection request...');

        try {
            // Set up peer connection first
            await this.setupPeerConnection(false);
            
            // Then send connection request
            this.socket.emit('connect-to-peer', {
                target: peerId,
                senderId: this.userId
            });
            
            console.log('📤 Connection request sent');
            this.updateConnectionStatus('Waiting for peer to accept...');
            
            // Add timeout for connection request
            setTimeout(() => {
                if (this.isConnectionInProgress && !this.peerConnection) {
                    console.log('⏰ Connection request timeout');
                    this.isConnectionInProgress = false;
                    this.updateConnectionStatus('Request timeout');
                    alert('Connection request timed out. Peer may be offline or using incompatible ID format.');
                }
            }, 30000); // 30 second timeout
            
        } catch (error) {
            console.error('❌ Connection initiation failed:', error);
            this.isConnectionInProgress = false;
            this.updateConnectionStatus('Connection failed');
        }
    }

    async setupPeerConnection(isAnswerer = false) {
        if (this.peerConnection) {
            this.cleanupConnection();
        }

        const configuration = {
            iceServers: [
                { urls: 'stun:stun.l.google.com:19302' },
                { urls: 'stun:stun1.l.google.com:19302' }
            ]
        };

        this.peerConnection = new RTCPeerConnection(configuration);

        this.peerConnection.onicecandidate = (event) => {
            if (event.candidate && this.connectedPeerId) {
                this.socket.emit('ice-candidate', {
                    target: this.connectedPeerId,
                    sender: this.userId,
                    candidate: event.candidate
                });
                console.log('📤 Sent ICE candidate');
            }
        };

        this.peerConnection.onconnectionstatechange = () => {
            const state = this.peerConnection.connectionState;
            console.log('🔗 Connection state:', state);
            
            switch (state) {
                case 'connected':
                    console.log('🎉 WebRTC connection established!');
                    this.updateConnectionStatus('Connected ✓');
                    this.isConnectionInProgress = false;
                    this.showFileTransferSection();
                    this.updateConnectedPeerName(this.connectedPeerId);
                    break;
                case 'connecting':
                    this.updateConnectionStatus('Connecting...');
                    break;
                case 'disconnected':
                    console.log('🔌 WebRTC connection disconnected');
                    this.updateConnectionStatus('Connection lost');
                    break;
                case 'failed':
                    console.log('💥 WebRTC connection failed');
                    this.updateConnectionStatus('Connection failed');
                    this.cleanupConnection();
                    break;
                case 'closed':
                    console.log('❌ WebRTC connection closed');
                    this.updateConnectionStatus('Disconnected');
                    this.cleanupConnection();
                    break;
            }
        };

        // Add data channel for future file transfer enhancements
        if (!isAnswerer) {
            this.dataChannel = this.peerConnection.createDataChannel('fileTransfer');
            this.setupDataChannel(this.dataChannel);
        }

        this.peerConnection.ondatachannel = (event) => {
            this.dataChannel = event.channel;
            this.setupDataChannel(this.dataChannel);
        };
    }

    setupDataChannel(channel) {
        channel.onopen = () => {
            console.log('✅ Data channel opened');
        };
        
        channel.onclose = () => {
            console.log('❌ Data channel closed');
        };
        
        channel.onerror = (error) => {
            console.error('❌ Data channel error:', error);
        };
    }

    cleanupConnection() {
        console.log('🧹 Cleaning up connection...');
        
        if (this.peerConnection) {
            this.peerConnection.close();
            this.peerConnection = null;
        }
        
        if (this.dataChannel) {
            this.dataChannel.close();
            this.dataChannel = null;
        }
        
        this.isConnectionInProgress = false;
        this.connectedPeerId = null;
        this.isInitiator = false;
        
        this.showLandingSection();
        
        this.updateSendProgress(0, 1);
        this.updateReceiveProgress(0, 1);
    }

    async sendFile() {
        const fileInput = document.getElementById('fileInput');
        if (!fileInput || !fileInput.files.length) {
            alert('Please select a file first');
            return;
        }

        const file = fileInput.files[0];
        this.currentFile = file;

        if (!this.socket.connected || !this.connectedPeerId) {
            console.log('⏳ WebSocket not ready, queuing file transfer...');
            this.pendingFileTransfers.push(file);
            this.updateConnectionStatus('Connecting... Please wait');
            return;
        }

        await this.executeFileTransfer(file);
    }

    async executeFileTransfer(file) {
        const fileId = this.generateFileId();
        const fileSize = file.size;
        const chunkSize = this.chunkSize;
        const totalChunks = Math.ceil(fileSize / chunkSize);
        
        console.log(`📁 File: ${file.name}, Size: ${fileSize}, Chunks: ${totalChunks}, Chunk Size: ${chunkSize}`);

        this.showFileInfo(file.name, this.formatFileSize(fileSize), totalChunks);

        this.sendWebSocketMessage({
            type: 'file-start',
            fileId: fileId,
            fileName: file.name,
            fileSize: fileSize,
            totalChunks: totalChunks,
            chunkSize: chunkSize
        });

        this.fileTransfers.set(fileId, {
            fileName: file.name,
            fileSize: fileSize,
            totalChunks: totalChunks,
            sentChunks: 0,
            startTime: Date.now()
        });

        this.updateSendProgress(0, totalChunks);
        this.updateReceiveProgress(0, totalChunks);

        await this.sendFileChunks(file, fileId, totalChunks, chunkSize);
    }

    processPendingTransfers() {
        if (this.pendingFileTransfers.length > 0 && this.socket.connected && this.connectedPeerId) {
            console.log(`🔄 Processing ${this.pendingFileTransfers.length} pending transfers`);
            this.pendingFileTransfers.forEach(async (file) => {
                await this.executeFileTransfer(file);
            });
            this.pendingFileTransfers = [];
        }
    }

    async sendFileChunks(file, fileId, totalChunks, chunkSize) {
        let successfulChunks = 0;
        
        for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
            if (!this.socket.connected) {
                console.error('❌ WebSocket disconnected during transfer');
                alert('Connection lost during file transfer. Please reconnect.');
                return;
            }

            const start = chunkIndex * chunkSize;
            const end = Math.min(start + chunkSize, file.size);
            const chunk = file.slice(start, end);

            const arrayBuffer = await this.readChunkAsArrayBuffer(chunk);
            
            const messageSent = this.sendWebSocketMessage({
                type: 'file-chunk',
                fileId: fileId,
                chunkIndex: chunkIndex,
                totalChunks: totalChunks,
                data: this.arrayBufferToBase64(arrayBuffer),
                isLastChunk: chunkIndex === totalChunks - 1
            });

            if (messageSent) {
                successfulChunks++;
                this.updateSendProgress(successfulChunks, totalChunks);
                console.log(`📤 Sent chunk ${successfulChunks}/${totalChunks} for ${file.name} via WebSocket`);
            } else {
                console.error(`❌ Failed to send chunk ${chunkIndex + 1}`);
                break;
            }

            await this.delay(5);
        }

        if (successfulChunks === totalChunks) {
            this.sendWebSocketMessage({
                type: 'file-end',
                fileId: fileId
            });
            console.log('✅ File transfer completed successfully via WebSocket');
        } else {
            console.warn(`⚠️ File transfer incomplete: ${successfulChunks}/${totalChunks} chunks sent`);
        }
    }

    handleFileStart(data) {
        const { fileId, fileName, fileSize, totalChunks, chunkSize } = data;
        
        if (confirm(`Receive file: ${fileName} (${this.formatFileSize(fileSize)})?`)) {
            this.receivedChunks.set(fileId, {
                fileName: fileName,
                fileSize: fileSize,
                totalChunks: totalChunks,
                chunks: new Array(totalChunks),
                receivedCount: 0
            });

            this.updateReceiveProgress(0, totalChunks);
            console.log(`Starting file reception: ${fileName}, ${totalChunks} chunks`);
        }
    }

    handleFileChunk(data) {
        const { fileId, chunkIndex, totalChunks, data: chunkData, isLastChunk } = data;
        const fileTransfer = this.receivedChunks.get(fileId);
        
        if (!fileTransfer) {
            console.error('No file transfer found for fileId:', fileId);
            return;
        }

        const arrayBuffer = this.base64ToArrayBuffer(chunkData);
        fileTransfer.chunks[chunkIndex] = arrayBuffer;
        fileTransfer.receivedCount++;

        this.updateReceiveProgress(fileTransfer.receivedCount, totalChunks);
        console.log(`Received chunk ${chunkIndex + 1}/${totalChunks} for ${fileTransfer.fileName}`);
    }

    handleFileEnd(data) {
        const { fileId } = data;
        const fileTransfer = this.receivedChunks.get(fileId);
        
        if (!fileTransfer || fileTransfer.receivedCount !== fileTransfer.totalChunks) {
            console.error('File transfer incomplete');
            return;
        }

        this.reassembleFile(fileTransfer);
        
        this.sendWebSocketMessage({
            type: 'transfer-complete',
            fileId: fileId,
            status: 'success'
        });
    }

    reassembleFile(fileTransfer) {
        const blob = new Blob(fileTransfer.chunks, { type: 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileTransfer.fileName;
        a.click();
        
        URL.revokeObjectURL(url);
        this.receivedChunks.delete(fileTransfer.fileId);
        
        console.log(`File reassembled and downloaded: ${fileTransfer.fileName}`);
        this.addReceivedFile(fileTransfer.fileName, fileTransfer.fileSize);
    }

    handleTransferComplete(data) {
        console.log('File transfer completed successfully:', data);
        alert('File sent successfully!');
        
        this.updateSendProgress(0, 1);
    }

    readChunkAsArrayBuffer(chunk) {
        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target.result);
            reader.readAsArrayBuffer(chunk);
        });
    }

    arrayBufferToBase64(buffer) {
        const bytes = new Uint8Array(buffer);
        let binary = '';
        for (let i = 0; i < bytes.byteLength; i++) {
            binary += String.fromCharCode(bytes[i]);
        }
        return btoa(binary);
    }

    base64ToArrayBuffer(base64) {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes.buffer;
    }

    generateFileId() {
        return `file_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }

    formatFileSize(bytes) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    addReceivedFile(fileName, fileSize) {
        const receivedFiles = document.getElementById('receivedFiles');
        if (receivedFiles) {
            const fileItem = document.createElement('div');
            fileItem.className = 'file-item';
            fileItem.textContent = `${fileName} (${this.formatFileSize(fileSize)})`;
            receivedFiles.appendChild(fileItem);
        }
    }

    showFileInfo(fileName, fileSize, totalChunks) {
        const fileInfo = document.getElementById('fileInfo');
        const currentFileName = document.getElementById('currentFileName');
        const currentFileSize = document.getElementById('currentFileSize');
        const currentFileChunks = document.getElementById('currentFileChunks');
        
        if (fileInfo && currentFileName && currentFileSize && currentFileChunks) {
            currentFileName.textContent = fileName;
            currentFileSize.textContent = fileSize;
            currentFileChunks.textContent = totalChunks;
            fileInfo.classList.remove('hidden');
        }
    }

    updateSendProgress(currentChunk, totalChunks) {
        const progress = (currentChunk / totalChunks) * 100;
        const progressFill = document.getElementById('sendProgress');
        const progressText = document.getElementById('sendProgressText');
        
        if (progressFill && progressText) {
            progressFill.style.width = `${progress}%`;
            progressText.textContent = `${Math.round(progress)}%`;
        }
    }

    updateReceiveProgress(receivedChunks, totalChunks) {
        const progress = (receivedChunks / totalChunks) * 100;
        const progressFill = document.getElementById('receiveProgress');
        const progressText = document.getElementById('receiveProgressText');
        
        if (progressFill && progressText) {
            progressFill.style.width = `${progress}%`;
            progressText.textContent = `${Math.round(progress)}%`;
        }
    }

    setupUIListeners() {
        window.connectToPeer = () => {
            const peerId = document.getElementById('peerId').value.trim();
            this.connectToPeer(peerId);
        };

        window.disconnectPeer = () => {
            this.cleanupConnection();
            this.updateConnectionStatus('Disconnected');
            alert('Disconnected from peer');
        };

        window.sendFile = () => this.sendFile();
        
        window.copyUserId = () => {
            const userIdInput = document.getElementById('userId');
            if (userIdInput && userIdInput.value) {
                userIdInput.select();
                document.execCommand('copy');
                
                // Show appropriate message based on ID type
                if (this.userId && (this.userId.startsWith('temp_') || this.userId.startsWith('emergency_'))) {
                    alert('⚠️ Temporary User ID copied to clipboard!\n\nFor best results, refresh the page to get a proper server-generated ID.');
                } else {
                    alert('User ID copied to clipboard!');
                }
            } else {
                alert('No User ID available yet. Please wait...');
            }
        };

        window.toggleTheme = () => {
            const currentTheme = document.body.getAttribute('data-theme');
            const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
            document.body.setAttribute('data-theme', newTheme);
            localStorage.setItem('theme', newTheme);
            
            const themeButton = document.querySelector('.theme-btn');
            if (themeButton) {
                themeButton.textContent = newTheme === 'dark' ? '☀️ Light Mode' : '🌙 Dark Mode';
            }
        };

        // Add refresh button functionality
        window.refreshUserId = () => {
            if (this.socket.connected) {
                console.log('🔄 Manually refreshing user ID...');
                this.socket.emit('request-user-id');
                alert('Requesting new user ID from server...');
            } else {
                alert('Not connected to server. Please refresh the page.');
            }
        };
    }

    loadTheme() {
        const savedTheme = localStorage.getItem('theme') || 'light';
        document.body.setAttribute('data-theme', savedTheme);
        
        const themeButton = document.querySelector('.theme-btn');
        if (themeButton) {
            themeButton.textContent = savedTheme === 'dark' ? '☀️ Light Mode' : '🌙 Dark Mode';
        }
    }
}

// Global functions for modal handling
function acceptFileTransfer() {
    console.log('File transfer accepted');
    const modal = document.getElementById('receiveRequestModal');
    if (modal) {
        modal.classList.add('hidden');
    }
}

function rejectFileTransfer() {
    console.log('File transfer rejected');
    const modal = document.getElementById('receiveRequestModal');
    if (modal) {
        modal.classList.add('hidden');
    }
}

// Debug function for testing
window.debugSableShare = function() {
    if (window.sableShare) {
        console.log('=== SABLE SHARE DEBUG INFO ===');
        console.log('Socket connected:', window.sableShare.socket?.connected);
        console.log('Socket ID:', window.sableShare.socket?.id);
        console.log('User ID:', window.sableShare.userId);
        console.log('User ID Input value:', document.getElementById('userId')?.value);
        console.log('User ID Type:', 
            window.sableShare.userId ? 
            (window.sableShare.isValidUserId(window.sableShare.userId) ? 'Valid UUID' : 
             window.sableShare.userId.startsWith('temp_') ? 'Temporary' :
             window.sableShare.userId.startsWith('emergency_') ? 'Emergency' : 'Unknown') : 
            'None');
        
        // Manually request user ID
        if (window.sableShare.socket) {
            console.log('🔄 Manually requesting user ID...');
            window.sableShare.socket.emit('request-user-id');
        }
    } else {
        console.error('❌ SableShare not initialized');
    }
};