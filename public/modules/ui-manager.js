class UIManager {
    constructor() {
        this.connectionManager = null;
        this.fileTransfer = null;
        this.isConnecting = false;
        
        console.log('🖥️ UI Manager created');
        this.initializeUI();
    }

    initializeUI() {
        this.setupEventListeners();
        this.loadTheme();
        console.log('✅ UI initialized');
    }

    setupEventListeners() {
        console.log('🔧 Setting up UI event listeners...');
        
        // Global functions for UI interactions
        window.connectToPeer = () => this.handleConnectToPeer();
        window.disconnectPeer = () => this.handleDisconnectPeer();
        window.sendFile = () => this.handleSendFile();
        window.copyUserId = () => this.handleCopyUserId();
        window.toggleTheme = () => this.handleToggleTheme();
        window.refreshUserId = () => this.handleRefreshUserId();
        
        console.log('✅ UI event listeners ready');
    }

    // Add setter methods for dependency injection
    setConnectionManager(connectionManager) {
        this.connectionManager = connectionManager;
        console.log('✅ Connection Manager injected into UI Manager');
        
        // Set up all callbacks
        this.connectionManager.onStatusChange = (status) => {
            this.updateConnectionStatus(status);
        };
        
        this.connectionManager.onConnected = (peerId) => {
            this.showFileTransferSection();
            this.updateConnectedPeerName(peerId);
            this.updateConnectionStatus('Connected ✓');
        };
        
        this.connectionManager.onDisconnected = () => {
            this.showLandingSection();
            this.updateConnectionStatus('Disconnected');
        };
        
        this.connectionManager.onUserIdReceived = (userId) => {
            this.updateUserIdDisplay(userId);
        };
        
        // If user ID already exists, update display
        if (this.connectionManager.userId) {
            this.updateUserIdDisplay(this.connectionManager.userId);
        }
    }

    setFileTransfer(fileTransfer) {
        this.fileTransfer = fileTransfer;
        console.log('✅ File Transfer injected into UI Manager');
    }

    // Update user ID display
    updateUserIdDisplay(userId) {
        const userIdInput = document.getElementById('userId');
        if (userIdInput) {
            userIdInput.value = userId;
            
            // Style based on ID type
            if (userId.startsWith('temp_')) {
                userIdInput.style.border = '2px solid #f59e0b';
                userIdInput.style.backgroundColor = '#fffbeb';
                userIdInput.title = 'Temporary ID - Refresh page for permanent ID';
            } else if (userId.startsWith('emergency_')) {
                userIdInput.style.border = '2px solid #dc2626';
                userIdInput.style.backgroundColor = '#fef2f2';
                userIdInput.title = 'Emergency ID - Connection may not work properly';
            } else {
                userIdInput.style.border = '2px solid #10b981';
                userIdInput.style.backgroundColor = '#ecfdf5';
                userIdInput.title = 'Your unique ID - Share this to connect';
            }
            
            userIdInput.style.fontWeight = 'bold';
            
            console.log('✅ User ID displayed:', userId);
        } else {
            console.error('❌ User ID input element not found!');
        }
    }

    // Handle connect to peer
    async handleConnectToPeer() {
        console.log('🔄 Connect button clicked');
        
        if (!this.connectionManager) {
            console.error('❌ Connection manager not available');
            alert('System not ready yet. Please wait for initialization to complete.');
            return;
        }

        if (this.isConnecting) {
            console.log('⚠️ Connection already in progress');
            alert('A connection is already in progress. Please wait.');
            return;
        }

        const peerId = document.getElementById('peerId').value.trim();
        console.log('🔗 Attempting to connect to peer:', peerId);
        
        if (!peerId) {
            alert('Please enter a peer ID');
            return;
        }

        this.isConnecting = true;
        this.updateConnectionStatus('Connecting...');

        try {
            await this.connectionManager.connectToPeer(peerId);
            console.log('✅ Connection request sent successfully');
        } catch (error) {
            console.error('❌ Connection failed:', error);
            alert('Connection failed: ' + error.message);
            this.updateConnectionStatus('Connection failed');
        } finally {
            this.isConnecting = false;
        }
    }

    // Handle disconnect
    handleDisconnectPeer() {
        console.log('🔌 Disconnect button clicked');
        
        if (!this.connectionManager) {
            console.error('Connection manager not available');
            return;
        }
        
        this.connectionManager.cleanupConnection();
        this.showLandingSection();
        this.updateConnectionStatus('Disconnected');
        alert('Disconnected from peer');
    }

    // Handle file send
    async handleSendFile() {
        if (!this.fileTransfer) {
            alert('File transfer not ready yet');
            return;
        }

        const fileInput = document.getElementById('fileInput');
        if (!fileInput || !fileInput.files.length) {
            alert('Please select a file first');
            return;
        }

        const file = fileInput.files[0];
        
        try {
            await this.fileTransfer.sendFile(file);
        } catch (error) {
            alert('File transfer failed: ' + error.message);
        }
    }

    // Handle user ID copy
    handleCopyUserId() {
        const userIdInput = document.getElementById('userId');
        if (userIdInput && userIdInput.value) {
            userIdInput.select();
            document.execCommand('copy');
            
            if (this.connectionManager && this.connectionManager.userId) {
                const userId = this.connectionManager.userId;
                if (userId.startsWith('temp_') || userId.startsWith('emergency_')) {
                    alert('⚠️ Temporary User ID copied!\n\nFor best results, refresh the page.');
                } else {
                    alert('User ID copied to clipboard!');
                }
            } else {
                alert('User ID copied to clipboard!');
            }
        } else {
            alert('No User ID available yet. Please wait...');
        }
    }

    // Handle theme toggle
    handleToggleTheme() {
        const currentTheme = document.body.getAttribute('data-theme');
        const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
        document.body.setAttribute('data-theme', newTheme);
        localStorage.setItem('theme', newTheme);
        
        this.updateThemeButton(newTheme);
    }

    // Handle user ID refresh
    handleRefreshUserId() {
        if (this.connectionManager && this.connectionManager.socket) {
            this.connectionManager.socket.emit('request-user-id');
            alert('Requesting new user ID from server...');
        } else {
            alert('Not connected to server. Please refresh the page.');
        }
    }

    // Update connection status display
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

    // Show landing section
    showLandingSection() {
        const landingSection = document.getElementById('landingSection');
        const fileTransferSection = document.getElementById('fileTransferSection');
        
        if (landingSection && fileTransferSection) {
            landingSection.classList.remove('hidden');
            fileTransferSection.classList.add('hidden');
        }
    }

    // Show file transfer section
    showFileTransferSection() {
        const landingSection = document.getElementById('landingSection');
        const fileTransferSection = document.getElementById('fileTransferSection');
        
        if (landingSection && fileTransferSection) {
            landingSection.classList.add('hidden');
            fileTransferSection.classList.remove('hidden');
        }
    }

    // Update connected peer name
    updateConnectedPeerName(peerId) {
        const peerNameElement = document.getElementById('connectedPeerName');
        if (peerNameElement) {
            peerNameElement.textContent = peerId;
        }
    }

    // Update progress bars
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

    // Show file info
    showFileInfo(fileName, fileSize, totalChunks) {
        const fileInfo = document.getElementById('fileInfo');
        const currentFileName = document.getElementById('currentFileName');
        const currentFileSize = document.getElementById('currentFileSize');
        const currentFileChunks = document.getElementById('currentFileChunks');
        
        if (fileInfo && currentFileName && currentFileSize && currentFileChunks) {
            currentFileName.textContent = fileName;
            currentFileSize.textContent = this.formatFileSize(fileSize);
            currentFileChunks.textContent = totalChunks;
            fileInfo.classList.remove('hidden');
        }
    }

    // Load saved theme
    loadTheme() {
        const savedTheme = localStorage.getItem('theme') || 'light';
        document.body.setAttribute('data-theme', savedTheme);
        this.updateThemeButton(savedTheme);
    }

    // Update theme button text
    updateThemeButton(theme) {
        const themeButton = document.querySelector('.theme-btn');
        if (themeButton) {
            themeButton.textContent = theme === 'dark' ? '☀️ Light Mode' : '🌙 Dark Mode';
        }
    }

    // Utility method
    formatFileSize(bytes) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    // Show error notification
    showErrorNotification(message) {
        const errorDiv = document.createElement('div');
        errorDiv.className = 'error-notification';
        errorDiv.innerHTML = `
            <span class="error-icon">⚠️</span>
            <span class="error-message">${message}</span>
            <button class="error-close" onclick="this.parentElement.remove()">×</button>
        `;
        
        errorDiv.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            background: #fee2e2;
            border: 1px solid #fecaca;
            color: #dc2626;
            padding: 12px 16px;
            border-radius: 8px;
            z-index: 10000;
            box-shadow: 0 4px 6px rgba(0,0,0,0.1);
            display: flex;
            align-items: center;
            gap: 8px;
            max-width: 400px;
        `;
        
        document.body.appendChild(errorDiv);
        
        setTimeout(() => {
            if (errorDiv.parentElement) {
                errorDiv.remove();
            }
        }, 5000);
    }

    // Debug method
    debugUIElements() {
        console.log('🔍 Debugging UI Elements:');
        console.log('User ID Input:', document.getElementById('userId'));
        console.log('Peer ID Input:', document.getElementById('peerId'));
        console.log('Connection Status:', document.getElementById('connectionStatus'));
        console.log('Landing Section:', document.getElementById('landingSection'));
        console.log('File Transfer Section:', document.getElementById('fileTransferSection'));
        
        // Try to manually set user ID
        const userIdInput = document.getElementById('userId');
        if (userIdInput) {
            userIdInput.value = 'TEST_ID_' + Date.now();
            console.log('✅ User ID input found and test value set');
        } else {
            console.error('❌ User ID input NOT found in DOM');
        }
    }
}