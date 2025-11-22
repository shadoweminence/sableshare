const { v4: uuidv4 } = require('uuid');

class SocketHandlers {
    constructor(io, connections, connectionTimestamps, performanceMetrics) {
        this.io = io;
        this.connections = connections;
        this.connectionTimestamps = connectionTimestamps;
        this.performanceMetrics = performanceMetrics;
    }

    initializeSocketHandlers() {
        this.io.on('connection', (socket) => {
            console.log('User connected:', socket.id);

            // Assign unique user ID
            const userId = uuidv4();
            this.connections.set(userId, socket.id);
            this.connectionTimestamps.set(userId, new Date().toISOString());
            this.performanceMetrics.set(userId, []);
            
            console.log('Assigned User ID:', userId, 'to socket:', socket.id);

            // Send user ID after short delay
            setTimeout(() => {
                console.log('📤 Sending user-id to client:', userId);
                socket.emit('user-id', userId);
            }, 500);

            // Setup all socket event handlers
            this.setupUserHandlers(socket, userId);
            this.setupConnectionHandlers(socket, userId);
            this.setupWebRTCHandlers(socket, userId);
            this.setupFileTransferHandlers(socket, userId);
            this.setupPerformanceHandlers(socket, userId);
            this.setupDisconnectHandler(socket, userId);
        });
    }

    setupUserHandlers(socket, userId) {
        // Manual user ID request
        socket.on('request-user-id', () => {
            console.log('🔄 Manual user ID request received from:', socket.id);
            socket.emit('user-id', userId);
        });
    }

    setupConnectionHandlers(socket, userId) {
        // Connect to peer request
        socket.on('connect-to-peer', (data) => {
            console.log('Connection request from:', data.senderId, 'to:', data.target);
            const targetSocketId = this.connections.get(data.target);
            
            if (targetSocketId) {
                socket.to(targetSocketId).emit('connection-request', {
                    senderId: data.senderId
                });
                console.log(`✅ Connection request sent from ${data.senderId} to ${data.target}`);
            } else {
                console.log('❌ Target user not found:', data.target);
                socket.emit('user-not-found', { target: data.target });
            }
        });

        // Connection accepted
        socket.on('connection-accepted', (data) => {
            console.log('Connection accepted by:', data.acceptorId, 'for:', data.target);
            const targetSocketId = this.connections.get(data.target);
            
            if (targetSocketId) {
                socket.to(targetSocketId).emit('connection-accepted', {
                    acceptorId: data.acceptorId
                });
            }
        });

        // Connection rejected
        socket.on('connection-rejected', (data) => {
            console.log('Connection rejected by:', data.rejectorId, 'for:', data.target);
            const targetSocketId = this.connections.get(data.target);
            
            if (targetSocketId) {
                socket.to(targetSocketId).emit('connection-rejected', {
                    rejectorId: data.rejectorId
                });
            }
        });
    }

    setupWebRTCHandlers(socket, userId) {
        // WebRTC offer
        socket.on('offer', (data) => {
            console.log('📨 Offer from:', data.senderId, 'to:', data.target);
            const targetSocketId = this.connections.get(data.target);
            
            if (targetSocketId) {
                socket.to(targetSocketId).emit('offer', {
                    sender: data.senderId,
                    offer: data.offer
                });
                console.log('✅ Offer forwarded');
            } else {
                console.log('❌ Target not found for offer:', data.target);
            }
        });
    
        // WebRTC answer
        socket.on('answer', (data) => {
            console.log('📨 Answer from:', data.senderId, 'to:', data.target);
            const targetSocketId = this.connections.get(data.target);
            
            if (targetSocketId) {
                socket.to(targetSocketId).emit('answer', {
                    sender: data.senderId,
                    answer: data.answer
                });
                console.log('✅ Answer forwarded');
            } else {
                console.log('❌ Target not found for answer:', data.target);
            }
        });
    
        // ICE candidate - FIXED: Properly extract sender from the data
        socket.on('ice-candidate', (data) => {
            console.log('🧊 ICE candidate received - full data:', data);
            
            // ✅ FIX: The data structure is {target, senderId, candidate}
            const senderId = data.senderId; // This is the correct field name
            const target = data.target;
            const candidate = data.candidate;
            
            console.log('🧊 Processed - From:', senderId, 'To:', target);
            
            if (!senderId) {
                console.error('❌ No senderId in ICE candidate data');
                console.log('Available fields:', Object.keys(data));
                return;
            }
            
            if (!target) {
                console.error('❌ No target in ICE candidate');
                return;
            }
            
            if (!candidate) {
                console.error('❌ No candidate data in ICE candidate');
                return;
            }
            
            const targetSocketId = this.connections.get(target);
            if (targetSocketId) {
                socket.to(targetSocketId).emit('ice-candidate', {
                    sender: senderId, // ✅ Forward as 'sender' to client
                    candidate: candidate
                });
                console.log('✅ ICE candidate forwarded to:', target);
            } else {
                console.log('❌ Target not found for ICE candidate:', target);
            }
        });
    }

    setupFileTransferHandlers(socket, userId) {
        // File transfer start
        socket.on('file-start', (data) => {
            console.log('File transfer start from:', data.sender, 'to:', data.target);
            const targetSocketId = this.connections.get(data.target);
            
            if (targetSocketId) {
                socket.to(targetSocketId).emit('file-start', {
                    fileId: data.fileId,
                    fileName: data.fileName,
                    fileSize: data.fileSize,
                    totalChunks: data.totalChunks,
                    chunkSize: data.chunkSize
                });
            }
        });

        // File chunk
        socket.on('file-chunk', (data) => {
            const targetSocketId = this.connections.get(data.target);
            
            if (targetSocketId) {
                socket.to(targetSocketId).emit('file-chunk', {
                    fileId: data.fileId,
                    chunkIndex: data.chunkIndex,
                    totalChunks: data.totalChunks,
                    data: data.data,
                    isLastChunk: data.isLastChunk
                });
            }
        });

        // File end
        socket.on('file-end', (data) => {
            console.log('File transfer end for fileId:', data.fileId);
            const targetSocketId = this.connections.get(data.target);
            
            if (targetSocketId) {
                socket.to(targetSocketId).emit('file-end', {
                    fileId: data.fileId
                });
            }
        });

        // Transfer complete
        socket.on('transfer-complete', (data) => {
            console.log('Transfer complete for fileId:', data.fileId);
            const targetSocketId = this.connections.get(data.target);
            
            if (targetSocketId) {
                socket.to(targetSocketId).emit('transfer-complete', {
                    fileId: data.fileId,
                    status: data.status
                });
            }
        });
    }

    setupPerformanceHandlers(socket, userId) {
        // Performance metrics
        socket.on('performance-metric', (data) => {
            console.log('📊 Performance metric from:', userId, '-', data.metric);
            const userMetrics = this.performanceMetrics.get(userId) || [];
            userMetrics.push({
                ...data,
                timestamp: new Date().toISOString()
            });
            
            // Keep only last 100 metrics per user
            if (userMetrics.length > 100) {
                userMetrics.splice(0, userMetrics.length - 100);
            }
            
            this.performanceMetrics.set(userId, userMetrics);
        });
    }

    setupDisconnectHandler(socket, userId) {
        socket.on('disconnect', (reason) => {
            console.log('User disconnected:', socket.id, 'Reason:', reason);
            
            // Remove user from connections
            this.connections.delete(userId);
            this.connectionTimestamps.delete(userId);
            
            // Notify other users
            socket.broadcast.emit('user-disconnected', userId);
            
            console.log('Removed user:', userId, 'Total connections:', this.connections.size);
        });
    }
}

module.exports = SocketHandlers;