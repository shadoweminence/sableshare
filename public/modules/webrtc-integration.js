class WebRTCIntegration {
    constructor() {
        this.peerConnection = null;
        this.dataChannel = null;
        this.signaling = null;
        this.connectionManager = null;
        this.connectionEstablished = false;
        console.log('🔗 WebRTC Integration created');
    }

    // Setup peer connection
    async setupPeerConnection(isAnswerer = false) {
        console.log('🔧 Setting up peer connection, isAnswerer:', isAnswerer);
        
        // Clean up any existing connection
        this.cleanup();
        this.connectionEstablished = false;

        const configuration = {
            iceServers: [
                { urls: 'stun:stun.l.google.com:19302' },
                { urls: 'stun:stun1.l.google.com:19302' }
            ]
        };

        try {
            this.peerConnection = new RTCPeerConnection(configuration);
            console.log('✅ PeerConnection created');

            // ICE candidate handling
            this.peerConnection.onicecandidate = (event) => {
                console.log('🧊 ICE candidate event:', event.candidate ? 'has candidate' : 'end of candidates');
                
                if (event.candidate && this.connectionManager?.connectedPeerId) {
                    console.log('📤 Sending ICE candidate to:', this.connectionManager.connectedPeerId);
                    this.signaling.sendICECandidate(event.candidate);
                } else if (!event.candidate) {
                    console.log('✅ All ICE candidates gathered');
                    // ✅ FIX: Check if we should be connected by now
                    this.checkConnectionStatus();
                }
            };

            // ICE connection state - FIXED: Better state tracking
            this.peerConnection.oniceconnectionstatechange = () => {
                const iceState = this.peerConnection.iceConnectionState;
                console.log('🧊 ICE connection state:', iceState);
                
                if (iceState === 'connected' || iceState === 'completed') {
                    console.log('🎉 ICE connection established!');
                    this.handleConnected();
                } else if (iceState === 'failed') {
                    console.log('💥 ICE connection failed');
                }
            };

            // Connection state handling - FIXED: More aggressive connection detection
            this.peerConnection.onconnectionstatechange = () => {
                const state = this.peerConnection.connectionState;
                console.log('🔗 WebRTC connection state:', state);
                
                if (state === 'connected') {
                    console.log('🎉 WebRTC connection established!');
                    this.handleConnected();
                } else if (state === 'connecting') {
                    console.log('🔗 WebRTC connecting...');
                    // ✅ FIX: Set timeout to force connection check
                    setTimeout(() => {
                        if (this.peerConnection?.connectionState === 'connected' && !this.connectionEstablished) {
                            console.log('🔄 Detected connected state via timeout');
                            this.handleConnected();
                        }
                    }, 3000);
                } else if (state === 'failed') {
                    console.log('💥 WebRTC connection failed');
                } else if (state === 'closed') {
                    console.log('❌ WebRTC connection closed');
                    this.cleanup();
                }
            };

            // Data channel setup
            if (!isAnswerer) {
                this.dataChannel = this.peerConnection.createDataChannel('fileTransfer');
                this.setupDataChannel(this.dataChannel);
                console.log('✅ Data channel created for initiator');
            }

            this.peerConnection.ondatachannel = (event) => {
                this.dataChannel = event.channel;
                this.setupDataChannel(this.dataChannel);
                console.log('✅ Data channel received for answerer');
            };

            return this.peerConnection;

        } catch (error) {
            console.error('❌ Error creating peer connection:', error);
            throw error;
        }
    }

    // ✅ ADD THIS METHOD TO CHECK CONNECTION STATUS
    checkConnectionStatus() {
        if (this.connectionEstablished) return;
        
        const connectionState = this.peerConnection?.connectionState;
        const iceState = this.peerConnection?.iceConnectionState;
        
        console.log('🔍 Checking connection status:', {
            connectionState: connectionState,
            iceState: iceState,
            hasDataChannel: !!this.dataChannel,
            dataChannelState: this.dataChannel?.readyState
        });
        
        // If we have gathering complete and good states, consider connected
        if ((connectionState === 'connected' || iceState === 'connected' || iceState === 'completed') && 
            !this.connectionEstablished) {
            console.log('🔄 Auto-detected connected state');
            this.handleConnected();
        }
    }

    // Handle connected state
 // In the handleConnected method, add verification:
handleConnected() {
    if (this.connectionEstablished) {
        console.log('⚠️ Already connected, ignoring duplicate connection event');
        return;
    }
    
    this.connectionEstablished = true;
    console.log('🎉 WebRTC fully connected!');
    
    // ✅ FIX: Verify we have the connection manager and callback
    if (!this.connectionManager) {
        console.error('❌ No connection manager available in WebRTC Integration');
        return;
    }
    
    if (!this.connectionManager.onConnected) {
        console.error('❌ No onConnected callback available in Connection Manager');
        console.log('Connection Manager:', this.connectionManager);
        return;
    }
    
    if (!this.connectionManager.connectedPeerId) {
        console.error('❌ No connected peer ID available');
        return;
    }
    
    console.log('📢 Notifying UI of connection to:', this.connectionManager.connectedPeerId);
    
    // Notify UI that we're fully connected
    try {
        this.connectionManager.onConnected(this.connectionManager.connectedPeerId);
        console.log('✅ Successfully notified UI of connection');
    } catch (error) {
        console.error('❌ Error notifying UI of connection:', error);
    }
}

    
    // Create and send offer
    async createAndSendOffer() {
        console.log('🎯 Creating WebRTC offer...');
        
        if (!this.peerConnection) {
            throw new Error('PeerConnection not initialized. Call setupPeerConnection first.');
        }

        try {
            const offer = await this.peerConnection.createOffer();
            console.log('✅ Offer created:', offer.type);
            
            await this.peerConnection.setLocalDescription(offer);
            console.log('✅ Local description set');
            
            this.signaling.sendOffer(offer);
            console.log('✅ Offer sent via signaling');
            
        } catch (error) {
            console.error('❌ Error creating/sending offer:', error);
            throw error;
        }
    }

    // Handle incoming offer
    async handleOffer(offer) {
        console.log('📨 Handling incoming offer...');
        
        if (!this.peerConnection) {
            throw new Error('PeerConnection not initialized. Call setupPeerConnection first.');
        }

        try {
            await this.peerConnection.setRemoteDescription(offer);
            console.log('✅ Remote description set');
            
            const answer = await this.peerConnection.createAnswer();
            console.log('✅ Answer created:', answer.type);
            
            await this.peerConnection.setLocalDescription(answer);
            console.log('✅ Local description set for answer');
            
            this.signaling.sendAnswer(answer);
            console.log('✅ Answer sent via signaling');
            
        } catch (error) {
            console.error('❌ Error handling offer:', error);
            throw error;
        }
    }

    // Handle incoming answer
    async handleAnswer(answer) {
        console.log('📨 Handling incoming answer...');
        
        if (!this.peerConnection) {
            throw new Error('PeerConnection not initialized.');
        }

        try {
            await this.peerConnection.setRemoteDescription(answer);
            console.log('✅ Remote description set for answer');
        } catch (error) {
            console.error('❌ Error setting remote description:', error);
            throw error;
        }
    }

    // Handle ICE candidate
    async handleICECandidate(candidate) {
        console.log('🧊 Handling ICE candidate:', candidate);
        
        if (!this.peerConnection) {
            console.warn('⚠️ PeerConnection not ready for ICE candidate');
            return;
        }

        try {
            // Add null check for candidate
            if (!candidate) {
                console.log('✅ End of ICE candidates');
                return;
            }

            await this.peerConnection.addIceCandidate(candidate);
            console.log('✅ ICE candidate added successfully');
        } catch (error) {
            console.error('❌ Error adding ICE candidate:', error);
            console.log('Candidate that failed:', candidate);
        }
    }

    // Setup data channel
    setupDataChannel(channel) {
        channel.onopen = () => {
            console.log('✅ Data channel opened - Ready for file transfer!');
            // ✅ FIX: Notify UI that we're fully connected when data channel opens
            this.handleConnected();
        };
        
        channel.onclose = () => {
            console.log('❌ Data channel closed');
        };
        
        channel.onerror = (error) => {
            console.error('❌ Data channel error:', error);
        };
        
        channel.onmessage = (event) => {
            console.log('📨 Data channel message:', event.data);
        };
    }

    // Handle connection state changes
    handleConnectionStateChange(state) {
        console.log('🔄 WebRTC state changed to:', state);
        
        switch (state) {
            case 'connected':
                console.log('🎉 WebRTC connection established!');
                this.handleConnected();
                break;
            case 'connecting':
                console.log('🔗 WebRTC connecting...');
                break;
            case 'disconnected':
                console.log('🔌 WebRTC connection disconnected');
                break;
            case 'failed':
                console.log('💥 WebRTC connection failed');
                this.cleanup();
                break;
            case 'closed':
                console.log('❌ WebRTC connection closed');
                this.cleanup();
                break;
        }
    }

    // Cleanup resources
    cleanup() {
        if (this.peerConnection) {
            this.peerConnection.close();
            this.peerConnection = null;
            console.log('✅ PeerConnection cleaned up');
        }
        
        if (this.dataChannel) {
            this.dataChannel.close();
            this.dataChannel = null;
            console.log('✅ DataChannel cleaned up');
        }
    }

    // Get connection status
    getStatus() {
        return {
            peerConnection: this.peerConnection ? this.peerConnection.connectionState : 'disconnected',
            dataChannel: this.dataChannel ? this.dataChannel.readyState : 'closed'
        };
    }
}