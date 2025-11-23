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
        
        // Add reference to UI manager
        this.uiManager = window.sableShare?.modules?.uiManager;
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
                this.updateStatus('Timeout');
                reject(new Error('Connection timeout'));
            }, 30000);

            const onAccepted = (data) => {
                if (data.acceptorId === this.connectedPeerId) {
                    clearTimeout(timeout);
                    this.socket.off('connection-accepted', onAccepted);
                    this.socket.off('connection-rejected', onRejected);
                    this.isConnectionInProgress = false;
                    this.updateStatus('Connected');
                    
                    // ✅ ADD THIS: Update UI when connection is accepted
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
                    this.updateStatus('Rejected');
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
                
                // ✅ ADD THIS: Update UI when accepting connection request
                this.updateUIForConnectedState();
                
                resolve(true);
            } else {
                this.socket.emit('connection-rejected', {
                    target: data.senderId,
                    rejectorId: this.userId
                });
                this.updateStatus('Rejected');
                resolve(false);
            }
        });
    }

    // ✅ ADD THIS NEW METHOD
    updateUIForConnectedState() {
        if (this.uiManager) {
            console.log('🔄 Updating UI for connected state...');
            this.uiManager.showFileTransferSection();
            this.uiManager.updateConnectedPeerName(this.connectedPeerId);
            this.uiManager.updateConnectionStatus('Connected ✓');
        } else {
            // Fallback: try to get UI manager from global scope
            const ss = window.sableShare;
            if (ss && ss.modules.uiManager) {
                this.uiManager = ss.modules.uiManager;
                this.uiManager.showFileTransferSection();
                this.uiManager.updateConnectedPeerName(this.connectedPeerId);
                this.uiManager.updateConnectionStatus('Connected ✓');
            } else {
                console.warn('⚠️ UI Manager not available for connection state update');
            }
        }
        
        // Also call the onConnected callback if it exists
        if (this.onConnected) {
            this.onConnected(this.connectedPeerId);
        }
    }

    updateStatus(status) {
        console.log('🔗 Status:', status);
        if (this.onStatusChange) {
            this.onStatusChange(status);
        }
    }

    cleanupConnection() {
        this.connectedPeerId = null;
        this.isConnectionInProgress = false;
        if (this.onDisconnected) {
            this.onDisconnected();
        }
    }
}