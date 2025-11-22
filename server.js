const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const { v4: uuidv4 } = require('uuid');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

app.use(express.static('public'));

// ADD BACKEND API ENDPOINTS (Page 36 - Backend API Module)
app.get('/api/health', (req, res) => {
    res.json({ 
        status: 'OK', 
        connections: connections.size,
        timestamp: new Date().toISOString()
    });
});

app.get('/api/users/online', (req, res) => {
    const onlineUsers = Array.from(connections.keys());
    res.json({ 
        onlineUsers: onlineUsers,
        count: onlineUsers.length
    });
});

app.post('/api/connection/validate', express.json(), (req, res) => {
    const { userId } = req.body;
    const isOnline = connections.has(userId);
    res.json({ 
        userId: userId,
        online: isOnline
    });
});

const connections = new Map();

io.on('connection', (socket) => {
    console.log('User connected:', socket.id);

    const userId = uuidv4();
    connections.set(userId, socket.id);
    console.log('Assigned User ID:', userId, 'to socket:', socket.id);

    // Send user-id after a short delay to ensure client is ready
    setTimeout(() => {
        console.log('📤 Sending user-id to client:', userId);
        socket.emit('user-id', userId);
        console.log('✅ user-id event sent');
    }, 500);

    // Add manual user ID request handler
    socket.on('request-user-id', () => {
        console.log('🔄 Manual user ID request received');
        const userEntry = Array.from(connections.entries()).find(([uid, sid]) => sid === socket.id);
        if (userEntry) {
            const [foundUserId] = userEntry;
            socket.emit('user-id', foundUserId);
            console.log('📤 Sent manual user-id:', foundUserId);
        }
    });

    socket.on('connect-to-peer', (data) => {
        console.log('Connection request from:', data.senderId, 'to:', data.target);
        const targetSocketId = connections.get(data.target);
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

    socket.on('connection-accepted', (data) => {
        console.log('Connection accepted by:', data.acceptorId, 'for:', data.target);
        const targetSocketId = connections.get(data.target);
        if (targetSocketId) {
            socket.to(targetSocketId).emit('connection-accepted', {
                acceptorId: data.acceptorId 
            });
            console.log(`✅ Connection acceptance sent to ${data.target}`);
        }
    });

    socket.on('offer', (data) => {
        console.log('Offer from:', data.senderId, 'to:', data.target);
        const targetSocketId = connections.get(data.target);
        if (targetSocketId) {
            socket.to(targetSocketId).emit('offer', {
                sender: data.senderId, 
                offer: data.offer
            });
        }
    });

    socket.on('answer', (data) => {
        console.log('Answer from:', data.senderId, 'to:', data.target);
        const targetSocketId = connections.get(data.target);
        if (targetSocketId) {
            socket.to(targetSocketId).emit('answer', {
                sender: data.senderId,
                answer: data.answer
            });
        }
    });

    // ADD FILE TRANSFER HANDLERS (Page 34 Algorithm)
    socket.on('file-start', (data) => {
        console.log('📁 File transfer started:', data.fileName, 'from', data.sender, 'to', data.target);
        const targetSocketId = connections.get(data.target);
        if (targetSocketId) {
            socket.to(targetSocketId).emit('file-start', {
                sender: data.sender,
                fileId: data.fileId,
                fileName: data.fileName,
                fileSize: data.fileSize,
                totalChunks: data.totalChunks,
                chunkSize: data.chunkSize
            });
        }
    });

    socket.on('file-chunk', (data) => {
        const targetSocketId = connections.get(data.target);
        if (targetSocketId) {
            socket.to(targetSocketId).emit('file-chunk', data);
        }
    });

    socket.on('file-end', (data) => {
        console.log('✅ File transfer completed:', data.fileId);
        const targetSocketId = connections.get(data.target);
        if (targetSocketId) {
            socket.to(targetSocketId).emit('file-end', {
                sender: data.sender,
                fileId: data.fileId
            });
        }
    });

    socket.on('transfer-complete', (data) => {
        console.log('📨 Transfer confirmation received for:', data.fileId);
        const targetSocketId = connections.get(data.target);
        if (targetSocketId) {
            socket.to(targetSocketId).emit('transfer-complete', {
                sender: data.sender,
                fileId: data.fileId,
                status: data.status
            });
        }
    });

    socket.on('ice-candidate', (data) => {
        const targetSocketId = connections.get(data.target);
        if (targetSocketId) {
            socket.to(targetSocketId).emit('ice-candidate', {
                sender: data.sender, 
                candidate: data.candidate
            });
        }
    });

    socket.on('disconnect', () => {
        console.log('User disconnected:', socket.id);
        
        for (let [userId, socketId] of connections.entries()) {
            if (socketId === socket.id) {
                connections.delete(userId);
                socket.broadcast.emit('user-disconnected', userId);
                console.log('Removed user:', userId);
                break;
            }
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`SableShare server running on port ${PORT}`);
});