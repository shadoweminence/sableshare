class SableShare {
    constructor() {
        this.socket = io();
        this.peerConnection = null;
        this.dataChannel = null;
        this.userId = null;
        this.connectedPeerId = null;
        this.fileReader = null;
        this.currentFile = null;
        this.chunkSize = 32 * 1024;
        this.receivedChunks = new Map();
        this.fileTransfers = new Map();
        
        this.isDataChannelReady = false;
        this.pendingFileTransfers = [];
        this.isInitiator = false;
        this.isConnectionInProgress = false;
        
        this.init();
    }

    init() {
        this.setupSocketListeners();
        this.setupUIListeners();
        this.loadTheme();
    }

    setupSocketListeners() {
        this.socket.on('user-id', (userId) => {
            this.userId = userId;
            document.getElementById('userId').value = userId;
            console.log('🆔 Your User ID:', userId);
        });

        this.socket.on('user-not-found', (data) => {
            console.log('❌ User not found:', data.target);
            alert(`User ${data.target} not found or offline`);
            this.isConnectionInProgress = false;
            this.updateConnectionStatus('User not found');
        });

        this.socket.on('connection-request', async (data) => {
            console.log('📞 Connection request from:', data.senderId);
            
            if (this.isConnectionInProgress) {
                console.log('⚠️ Already processing a connection, ignoring request');
                return;
            }

            if (confirm(`Connection request from ${data.senderId}. Accept?`)) {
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
            } else {
                console.log('❌ Connection request rejected');
            }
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

        console.log('🚀 Initiating connection to:', peerId);
        
        this.connectedPeerId = peerId;
        this.isInitiator = true;
        this.isConnectionInProgress = true;
        this.updateConnectionStatus('Sending connection request...');

        try {
            this.socket.emit('connect-to-peer', {
                target: peerId,
                senderId: this.userId
            });
            
            console.log('📤 Connection request sent');
            this.updateConnectionStatus('Waiting for peer to accept...');
            
            await this.setupPeerConnection(false);
            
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
                    sender: this.userId, // Add sender
                    candidate: event.candidate
                });
                console.log('📤 Sent ICE candidate');
            }
        };

        this.peerConnection.onconnectionstatechange = () => {
            console.log('🔗 Connection state:', this.peerConnection.connectionState);
            
            switch (this.peerConnection.connectionState) {
                case 'connected':
                    console.log('🎉 WebRTC connection established!');
                    this.updateConnectionStatus('Connected ✓');
                    this.isConnectionInProgress = false;
                    break;
                case 'disconnected':
                    console.log('🔌 WebRTC connection disconnected');
                    this.updateConnectionStatus('Connection lost');
                    this.cleanupConnection();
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

        if (!isAnswerer) {
            this.dataChannel = this.peerConnection.createDataChannel('fileTransfer', {
                ordered: true,
                maxPacketLifeTime: 3000,
            });
            this.setupDataChannel();
            console.log('📡 Created data channel as initiator');
        }

        this.peerConnection.ondatachannel = (event) => {
            console.log('📡 Received data channel from peer');
            this.dataChannel = event.channel;
            this.setupDataChannel();
        };
    }


    cleanupConnection() {
        console.log('🧹 Cleaning up connection...');
        
        if (this.dataChannel) {
            this.dataChannel.close();
            this.dataChannel = null;
        }
        
        if (this.peerConnection) {
            this.peerConnection.close();
            this.peerConnection = null;
        }
        
        this.isDataChannelReady = false;
        this.isConnectionInProgress = false;
        this.connectedPeerId = null;
        this.isInitiator = false;
        
        const fileSection = document.getElementById('fileSection');
        if (fileSection) {
            fileSection.classList.add('hidden');
        }
        
        this.updateSendProgress(0, 1);
        this.updateReceiveProgress(0, 1);
    }

    setupDataChannel() {
        if (!this.dataChannel) return;

        this.dataChannel.onopen = () => {
            console.log('✅ Data channel opened and ready!');
            this.isDataChannelReady = true;
            this.updateConnectionStatus('Connected - Ready for Transfer ✓');
            this.showFileSection();
            this.processPendingTransfers();
        };

        this.dataChannel.onclose = () => {
            console.log('❌ Data channel closed');
            this.isDataChannelReady = false;
            this.updateConnectionStatus('Data channel closed');
        };

        this.dataChannel.onerror = (error) => {
            console.error('Data channel error:', error);
            this.isDataChannelReady = false;
            this.updateConnectionStatus('Data channel error');
        };

        this.dataChannel.onmessage = (event) => {
            this.handleDataChannelMessage(event);
        };
    }

    handleDataChannelMessage(event) {
        try {
            const data = JSON.parse(event.data);
            
            switch (data.type) {
                case 'file-start':
                    this.handleFileStart(data);
                    break;
                case 'file-chunk':
                    this.handleFileChunk(data);
                    break;
                case 'file-end':
                    this.handleFileEnd(data);
                    break;
                case 'transfer-complete':
                    this.handleTransferComplete(data);
                    break;
            }
        } catch (error) {
            console.error('Error parsing data channel message:', error);
        }
    }

    async sendFile() {
        const fileInput = document.getElementById('fileInput');
        if (!fileInput.files.length) {
            alert('Please select a file first');
            return;
        }

        const file = fileInput.files[0];
        this.currentFile = file;

        if (!this.isDataChannelReady) {
            console.log('⏳ Data channel not ready, queuing file transfer...');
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

        this.sendDataChannelMessage({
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
        if (this.pendingFileTransfers.length > 0 && this.isDataChannelReady) {
            console.log(`🔄 Processing ${this.pendingFileTransfers.length} pending transfers`);
            this.pendingFileTransfers.forEach(async (file) => {
                await this.executeFileTransfer(file);
            });
            this.pendingFileTransfers = [];
        }
    }

    sendDataChannelMessage(message) {
        if (this.dataChannel && this.dataChannel.readyState === 'open') {
            if (message.data && message.data instanceof ArrayBuffer) {
                message.data = this.arrayBufferToBase64(message.data);
            }
            this.dataChannel.send(JSON.stringify(message));
            return true;
        } else {
            console.warn('⚠️ Data channel not ready for message:', message.type);
            this.isDataChannelReady = false;
            return false;
        }
    }

    async sendFileChunks(file, fileId, totalChunks, chunkSize) {
        let successfulChunks = 0;
        
        for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
            if (!this.isDataChannelReady) {
                console.error('❌ Data channel disconnected during transfer');
                alert('Connection lost during file transfer. Please reconnect.');
                return;
            }

            const start = chunkIndex * chunkSize;
            const end = Math.min(start + chunkSize, file.size);
            const chunk = file.slice(start, end);

            const arrayBuffer = await this.readChunkAsArrayBuffer(chunk);
            
            const messageSent = this.sendDataChannelMessage({
                type: 'file-chunk',
                fileId: fileId,
                chunkIndex: chunkIndex,
                totalChunks: totalChunks,
                data: arrayBuffer,
                isLastChunk: chunkIndex === totalChunks - 1
            });

            if (messageSent) {
                successfulChunks++;
                this.updateSendProgress(successfulChunks, totalChunks);
                console.log(`📤 Sent chunk ${successfulChunks}/${totalChunks} for ${file.name}`);
            } else {
                console.error(`❌ Failed to send chunk ${chunkIndex + 1}`);
                break;
            }

            await this.delay(5);
        }

        if (successfulChunks === totalChunks) {
            this.sendDataChannelMessage({
                type: 'file-end',
                fileId: fileId
            });
            console.log('✅ File transfer completed successfully');
        } else {
            console.warn(`⚠️ File transfer incomplete: ${successfulChunks}/${totalChunks} chunks sent`);
        }
    }

    handleFileStart(data) {
        const { fileId, fileName, fileSize, totalChunks, chunkSize } = data;
        
        if (!confirm(`Receive file: ${fileName} (${this.formatFileSize(fileSize)})?`)) {
            return;
        }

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
        
        this.sendDataChannelMessage({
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
        
        const progressFill = document.getElementById('sendProgress');
        const progressText = document.getElementById('sendProgressText');
        if (progressFill && progressText) {
            progressFill.style.width = '0%';
            progressText.textContent = '0%';
        }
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
            userIdInput.select();
            document.execCommand('copy');
            alert('User ID copied to clipboard!');
        };

        window.toggleTheme = () => {
            const currentTheme = document.body.getAttribute('data-theme');
            const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
            document.body.setAttribute('data-theme', newTheme);
            localStorage.setItem('theme', newTheme);
            
            const themeButton = document.querySelector('.theme-toggle button');
            themeButton.textContent = newTheme === 'dark' ? '☀️ Light Mode' : '🌙 Dark Mode';
        };
    }

    updateConnectionStatus(status) {
        const statusElement = document.getElementById('connectionStatus');
        if (statusElement) {
            statusElement.textContent = status;
            statusElement.className = `status ${status.toLowerCase().includes('connected') ? 'connected' : 'disconnected'}`;
        }
    }

    showFileSection() {
        const fileSection = document.getElementById('fileSection');
        if (fileSection) {
            fileSection.classList.remove('hidden');
        }
    }

    loadTheme() {
        const savedTheme = localStorage.getItem('theme') || 'light';
        document.body.setAttribute('data-theme', savedTheme);
        
        const themeButton = document.querySelector('.theme-toggle button');
        if (themeButton) {
            themeButton.textContent = savedTheme === 'dark' ? '☀️ Light Mode' : '🌙 Dark Mode';
        }
    }
}

document.addEventListener('DOMContentLoaded', () => {
    window.sableShare = new SableShare();
});
