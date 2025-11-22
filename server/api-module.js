const express = require('express');
const router = express.Router();

// Store connections (shared with main server)
let connections = new Map();
let performanceMetrics = new Map();

// Health check endpoint
router.get('/health', (req, res) => {
    res.json({ 
        status: 'OK', 
        connections: connections.size,
        timestamp: new Date().toISOString(),
        version: '1.0.0'
    });
});

// Get online users
router.get('/users/online', (req, res) => {
    const onlineUsers = Array.from(connections.entries()).map(([userId, socketId]) => ({
        userId: userId,
        socketId: socketId,
        online: true
    }));
    
    res.json({ 
        onlineUsers: onlineUsers,
        count: onlineUsers.length
    });
});

// Validate connection
router.post('/connection/validate', express.json(), (req, res) => {
    const { userId, targetUserId } = req.body;
    
    if (targetUserId) {
        const targetExists = connections.has(targetUserId);
        res.json({ 
            targetUserId: targetUserId,
            online: targetExists,
            message: targetExists ? 'User is online' : 'User not found'
        });
    } else {
        const isOnline = connections.has(userId);
        res.json({ 
            userId: userId,
            online: isOnline,
            message: isOnline ? 'User is online' : 'User not found'
        });
    }
});

// Performance metrics
router.get('/performance/:userId?', (req, res) => {
    const { userId } = req.params;
    
    if (userId) {
        const userMetrics = performanceMetrics.get(userId) || [];
        res.json({
            userId: userId,
            metrics: userMetrics
        });
    } else {
        const allMetrics = {};
        performanceMetrics.forEach((metrics, uid) => {
            allMetrics[uid] = metrics;
        });
        
        res.json({
            totalUsers: performanceMetrics.size,
            metrics: allMetrics
        });
    }
});

// Set the shared connections map
function setSharedMaps(connMap, perfMap) {
    connections = connMap;
    performanceMetrics = perfMap;
}

module.exports = { router, setSharedMaps };