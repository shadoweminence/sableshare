// public/modules/connection-manager.js
class ConnectionManager {
    constructor(socket) {
        this.socket = socket;
        this.userId = null;
        this.connectedPeerId = null;
        this.isConnectionInProgress = false;
        
        this.onStatusChange = null;
        this.onConnected = null;
        this.onDisconnected = null;
        this.onUserIdReceived = null;
        
        // Better UI manager initialization
        this.uiManager = null;
        
        // Initialize UI manager after a short delay to ensure it's loaded
        setTimeout(() => {
            this.uiManager = window.sableShare?.modules?.uiManager;
            if (this.uiManager) {
                console.log('✅ UI Manager loaded in ConnectionManager');
            } else {
                console.warn('⚠️ UI Manager not found, will use direct DOM manipulation');
            }
        }, 1000);
    }

    getStatus() {
        return {
            userId: this.userId,
            connectedPeerId: this.connectedPeerId,
            isConnectionInProgress: this.isConnectionInProgress,
            isConnected: !!this.connectedPeerId
        };
    }

    async initializeUser() {
        return new Promise((resolve) => {
            this.socket.on('user-id', (userId) => {
                console.log('🎯 User ID received:', userId);
                this.userId = userId;
                if (this.onUserIdReceived) {
                    this.onUserIdReceived(userId);
                }
                resolve(userId);
            });
            this.socket.emit('request-user-id');
        });
    }

    async connectToPeer(peerId) {
        console.log('🔗 connectToPeer called with:', peerId);
        console.log('📱 UI Manager available:', !!this.uiManager);
        
        if (this.isConnectionInProgress) {
            throw new Error('Connection already in progress');
        }

        this.connectedPeerId = peerId;
        this.isConnectionInProgress = true;
        this.updateStatus('Connecting...');

        this.socket.emit('connect-to-peer', {
            target: peerId,
            senderId: this.userId
        });

        return new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
                this.isConnectionInProgress = false;
                this.updateStatus('Connection timeout');
                this.updateUIForDisconnectedState();
                reject(new Error('Connection timeout'));
            }, 30000);

            const onAccepted = (data) => {
                if (data.acceptorId === this.connectedPeerId) {
                    clearTimeout(timeout);
                    this.socket.off('connection-accepted', onAccepted);
                    this.socket.off('connection-rejected', onRejected);
                    this.isConnectionInProgress = false;
                    this.updateStatus('Connected');
                    
                    // Update UI when connection is accepted
                    this.updateUIForConnectedState();
                    
                    resolve();
                }
            };

            const onRejected = (data) => {
                if (data.rejectorId === this.connectedPeerId) {
                    clearTimeout(timeout);
                    this.isConnectionInProgress = false;
                    this.socket.off('connection-accepted', onAccepted);
                    this.socket.off('connection-rejected', onRejected);
                    this.updateStatus('Connection rejected');
                    this.updateUIForDisconnectedState();
                    reject(new Error('Connection rejected'));
                }
            };

            this.socket.on('connection-accepted', onAccepted);
            this.socket.on('connection-rejected', onRejected);
        });
    }

    async handleConnectionRequest(data) {
        return new Promise((resolve) => {
            const accept = confirm(`Connection request from ${data.senderId}. Accept?`);
            if (accept) {
                this.connectedPeerId = data.senderId;
                this.socket.emit('connection-accepted', {
                    target: data.senderId,
                    acceptorId: this.userId
                });
                this.updateStatus('Accepted');
                
                // Update UI when accepting connection request
                this.updateUIForConnectedState();
                
                resolve(true);
            } else {
                this.socket.emit('connection-rejected', {
                    target: data.senderId,
                    rejectorId: this.userId
                });
                this.updateStatus('Rejected');
                this.updateUIForDisconnectedState();
                resolve(false);
            }
        });
    }

    // ✅ IMPROVED UI UPDATE METHOD
    updateUIForConnectedState() {
        console.log('🔄 Updating UI for connected state...');
        
        // Method 1: Direct DOM manipulation (will work immediately)
        const fileTransferSection = document.getElementById('fileTransferSection');
        const peerNameElement = document.getElementById('connectedPeerName');
        const statusElement = document.getElementById('connectionStatus');
        const statusText = document.querySelector('#connectionStatus .status-text');
        
        if (fileTransferSection) {
            fileTransferSection.classList.remove('hidden');
            console.log('✅ File transfer section shown');
        }
        
        if (peerNameElement) {
            peerNameElement.textContent = this.connectedPeerId || 'Connected Peer';
            console.log('✅ Peer name updated:', this.connectedPeerId);
        }
        
        if (statusElement && statusText) {
            statusElement.className = 'connection-status connected';
            statusText.textContent = 'Connected ✓';
            console.log('✅ Status updated to Connected');
        }
        
        // Method 2: Try the UI manager if available
        if (this.uiManager) {
            console.log('🎯 Using UI Manager for updates');
            this.uiManager.showFileTransferSection();
            this.uiManager.updateConnectedPeerName(this.connectedPeerId);
            this.uiManager.updateConnectionStatus('Connected ✓');
        } else {
            // Try to get UI manager from global scope
            const ss = window.sableShare;
            if (ss && ss.modules && ss.modules.uiManager) {
                this.uiManager = ss.modules.uiManager;
                this.uiManager.showFileTransferSection();
                this.uiManager.updateConnectedPeerName(this.connectedPeerId);
                this.uiManager.updateConnectionStatus('Connected ✓');
                console.log('✅ UI Manager found and used');
            } else {
                console.warn('⚠️ UI Manager not available, using direct DOM manipulation');
            }
        }
        
        // Also call the onConnected callback if it exists
        if (this.onConnected) {
            this.onConnected(this.connectedPeerId);
        }
        
        // Show success message
        this.showNotification('Connected successfully!', 'success');
    }

    // ✅ NEW METHOD: Update UI for disconnected state
    updateUIForDisconnectedState() {
        console.log('🔄 Updating UI for disconnected state...');
        
        // Direct DOM manipulation
        const fileTransferSection = document.getElementById('fileTransferSection');
        const peerNameElement = document.getElementById('connectedPeerName');
        const statusElement = document.getElementById('connectionStatus');
        const statusText = document.querySelector('#connectionStatus .status-text');
        
        if (fileTransferSection) {
            fileTransferSection.classList.add('hidden');
            console.log('✅ File transfer section hidden');
        }
        
        if (peerNameElement) {
            peerNameElement.textContent = '-';
        }
        
        if (statusElement && statusText) {
            statusElement.className = 'connection-status disconnected';
            statusText.textContent = 'Disconnected';
        }
        
        // Reset progress bars
        this.resetProgressBars();
        
        // Try UI manager
        if (this.uiManager) {
            this.uiManager.hideFileTransferSection();
            this.uiManager.updateConnectionStatus('Disconnected');
        }
        
        // Call disconnected callback
        if (this.onDisconnected) {
            this.onDisconnected();
        }
    }

    // ✅ NEW METHOD: Reset progress bars
    resetProgressBars() {
        const sendProgress = document.getElementById('sendProgress');
        const receiveProgress = document.getElementById('receiveProgress');
        const sendProgressText = document.getElementById('sendProgressText');
        const receiveProgressText = document.getElementById('receiveProgressText');
        const fileInfo = document.getElementById('fileInfo');
        
        if (sendProgress) sendProgress.style.width = '0%';
        if (receiveProgress) receiveProgress.style.width = '0%';
        if (sendProgressText) sendProgressText.textContent = '0%';
        if (receiveProgressText) receiveProgressText.textContent = '0%';
        if (fileInfo) fileInfo.classList.add('hidden');
        
        // Reset colors
        if (sendProgress) sendProgress.style.background = '';
        if (receiveProgress) receiveProgress.style.background = '';
    }

    // ✅ NEW METHOD: Show notification
    showNotification(message, type = 'info') {
        // Create notification element
        const notification = document.createElement('div');
        notification.textContent = message;
        notification.style.position = 'fixed';
        notification.style.top = '20px';
        notification.style.right = '20px';
        notification.style.padding = '15px';
        notification.style.borderRadius = '5px';
        notification.style.color = 'white';
        notification.style.zIndex = '1000';
        notification.style.fontWeight = 'bold';
        
        if (type === 'success') {
            notification.style.background = 'var(--success)';
        } else if (type === 'error') {
            notification.style.background = 'var(--error)';
        } else {
            notification.style.background = 'var(--accent-primary)';
        }
        
        document.body.appendChild(notification);
        
        // Remove after 3 seconds
        setTimeout(() => {
            if (notification.parentNode) {
                notification.parentNode.removeChild(notification);
            }
        }, 3000);
    }

    updateStatus(status) {
        console.log('🔗 Status:', status);
        
        // Update status in UI directly
        const statusElement = document.getElementById('connectionStatus');
        const statusText = document.querySelector('#connectionStatus .status-text');
        
        if (statusElement && statusText && !statusText.textContent.includes('Connected')) {
            statusText.textContent = status;
            statusElement.style.background = 'rgba(245, 158, 11, 0.1)';
            statusElement.style.borderColor = 'var(--warning)';
            statusElement.style.color = 'var(--warning)';
        }
        
        if (this.onStatusChange) {
            this.onStatusChange(status);
        }
    }

    cleanupConnection() {
        console.log('🧹 Cleaning up connection...');
        this.connectedPeerId = null;
        this.isConnectionInProgress = false;
        this.updateUIForDisconnectedState();
        
        if (this.onDisconnected) {
            this.onDisconnected();
        }
    }

    // ✅ NEW METHOD: Force refresh UI manager
    refreshUIManager() {
        this.uiManager = window.sableShare?.modules?.uiManager;
        console.log('🔄 UI Manager refreshed:', !!this.uiManager);
        return this.uiManager;
    }
}