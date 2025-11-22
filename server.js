const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const { v4: uuidv4 } = require('uuid');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

app.use(express.static('public'));

const connections = new Map();

io.on('connection', (socket) => {
    console.log('User connected:', socket.id);

    const userId = uuidv4();
    connections.set(userId, socket.id);
    socket.emit('user-id', userId);
    console.log('Assigned User ID:', userId, 'to socket:', socket.id);

    socket.on('connect-to-peer', (data) => {
        console.log('Connection request from:', data.senderId, 'to:', data.target);
        const targetSocketId = connections.get(data.target);
        if (targetSocketId) {
            socket.to(targetSocketId).emit('connection-request', {
                senderId: data.senderId // Send the userId, not socket.id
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