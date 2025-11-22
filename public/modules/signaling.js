class Signaling {
    constructor(socket, connectionManager, webRTCIntegration) {
        this.socket = socket;
        this.connectionManager = connectionManager;
        this.webRTCIntegration = webRTCIntegration;
        this.setupSocketListeners();
        console.log('📡 Signaling created');
    }

    setupSocketListeners() {
        console.log('🔧 Setting up signaling listeners...');

        // Connection request handling
        this.socket.on('connection-request', async (data) => {
            console.log('📞 Connection request from:', data.senderId);
            
            const accepted = await this.connectionManager.handleConnectionRequest(data);
            if (accepted) {
                console.log('✅ Connection accepted, setting up peer connection as answerer...');
                await this.webRTCIntegration.setupPeerConnection(true);
            }
        });

        // Connection accepted
        this.socket.on('connection-accepted', async (data) => {
            console.log('✅ Connection accepted by:', data.acceptorId);
            
            if (this.connectionManager.connectedPeerId === data.acceptorId) {
                console.log('🎯 Setting up peer connection as initiator...');
                await this.webRTCIntegration.setupPeerConnection(false);
                await this.webRTCIntegration.createAndSendOffer();
            }
        });

        // Connection rejected
        this.socket.on('connection-rejected', (data) => {
            console.log('❌ Connection rejected by:', data.rejectorId);
            this.connectionManager.cleanupConnection();
        });

        // WebRTC offer
        this.socket.on('offer', async (data) => {
            console.log('📨 Received offer from:', data.sender);
            
            if (this.connectionManager.connectedPeerId === data.sender) {
                console.log('✅ Processing offer from connected peer');
                try {
                    await this.webRTCIntegration.handleOffer(data.offer);
                } catch (error) {
                    console.error('❌ Error handling offer:', error);
                }
            } else {
                console.warn('⚠️ Ignoring offer from unconnected peer:', data.sender);
            }
        });

        // WebRTC answer
        this.socket.on('answer', async (data) => {
            console.log('📨 Received answer from:', data.sender);
            
            if (this.connectionManager.connectedPeerId === data.sender) {
                console.log('✅ Processing answer from connected peer');
                try {
                    await this.webRTCIntegration.handleAnswer(data.answer);
                } catch (error) {
                    console.error('❌ Error handling answer:', error);
                }
            } else {
                console.warn('⚠️ Ignoring answer from unconnected peer:', data.sender);
            }
        });

        // ICE candidate - FIXED: Better validation
        this.socket.on('ice-candidate', async (data) => {
            console.log('📨 Received ICE candidate - full data:', data);
            
            // ✅ FIX: Check if we have valid data
            if (!data || !data.sender) {
                console.error('❌ Invalid ICE candidate data:', data);
                return;
            }
            
            console.log('📨 Received ICE candidate from:', data.sender);
            
            if (this.connectionManager.connectedPeerId === data.sender) {
                console.log('✅ Processing ICE candidate from connected peer');
                try {
                    await this.webRTCIntegration.handleICECandidate(data.candidate);
                } catch (error) {
                    console.error('❌ Error handling ICE candidate:', error);
                }
            } else {
                console.warn('⚠️ Ignoring ICE candidate from unconnected peer:', data.sender);
                console.log('Expected:', this.connectionManager.connectedPeerId);
            }
        });

        // User disconnected
        this.socket.on('user-disconnected', (userId) => {
            console.log('👋 User disconnected:', userId);
            if (this.connectionManager.connectedPeerId === userId) {
                this.connectionManager.cleanupConnection();
                this.webRTCIntegration.cleanup();
            }
        });

        console.log('✅ Signaling listeners setup complete');
    }

    // Send WebRTC offer
    sendOffer(offer) {
        if (!this.connectionManager.connectedPeerId) {
            console.error('❌ No connected peer for sending offer');
            return;
        }
        
        console.log('📤 Sending offer to:', this.connectionManager.connectedPeerId);
        this.socket.emit('offer', {
            target: this.connectionManager.connectedPeerId,
            senderId: this.connectionManager.userId,
            offer: offer
        });
    }

    // Send WebRTC answer
    sendAnswer(answer) {
        if (!this.connectionManager.connectedPeerId) {
            console.error('❌ No connected peer for sending answer');
            return;
        }
        
        console.log('📤 Sending answer to:', this.connectionManager.connectedPeerId);
        this.socket.emit('answer', {
            target: this.connectionManager.connectedPeerId,
            senderId: this.connectionManager.userId,
            answer: answer
        });
    }

    // Send ICE candidate - FIXED: Ensure senderId is included
    sendICECandidate(candidate) {
        if (!this.connectionManager.connectedPeerId) {
            console.error('❌ No connected peer for sending ICE candidate');
            return;
        }
        
        if (!this.connectionManager.userId) {
            console.error('❌ No user ID for sending ICE candidate');
            return;
        }
        
        console.log('📤 Sending ICE candidate to:', this.connectionManager.connectedPeerId);
        console.log('🔍 Sender ID:', this.connectionManager.userId);
        console.log('🔍 Candidate:', candidate);
        
        // ✅ FIX: Ensure all required fields are present
        const iceData = {
            target: this.connectionManager.connectedPeerId,
            senderId: this.connectionManager.userId, // ✅ This is the key fix
            candidate: candidate
        };
        
        console.log('🔍 ICE data being sent:', iceData);
        
        this.socket.emit('ice-candidate', iceData);
    }
}