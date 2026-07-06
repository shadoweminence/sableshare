const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');
const { router: apiRouter, setSharedMaps } = require('./api-module');
const SocketHandlers = require('./socket-handlers');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

// Store connection data
const connections = new Map();
const connectionTimestamps = new Map();
const performanceMetrics = new Map();

// Set shared maps for API module
setSharedMaps(connections, performanceMetrics);

// Middleware
app.use(express.static(path.join(__dirname, '../public')));
app.use(express.json());

// API Routes
app.use('/api', apiRouter);

// Serve main application
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '../public/index.html'));
});

// Initialize socket handlers
const socketHandlers = new SocketHandlers(io, connections, connectionTimestamps, performanceMetrics);
socketHandlers.initializeSocketHandlers();

// Server status endpoint
app.get('/api/statistics', (req, res) => {
    const stats = {
        totalConnections: connections.size,
        activeConnections: Array.from(connections.entries()).length,
        uniqueUsers: new Set(Array.from(connections.keys())).size,
        serverStartTime: new Date(serverStartTime).toISOString(),
        performanceMetricsCount: Array.from(performanceMetrics.values()).reduce((acc, metrics) => acc + metrics.length, 0)
    };
    
    res.json(stats);
});

const serverStartTime = new Date();
const PORT = process.env.PORT || 3000;

server.listen(PORT, "0.0.0.0", () => {

    console.log(`🦊 SableShare server running on port ${PORT}`);
    console.log(`📊 API endpoints available:`);
    console.log(`  GET  /api/health`);
    console.log(`  GET  /api/users/online`);
    console.log(`  POST /api/connection/validate`);
    console.log(`  GET  /api/performance/:userId`);
    console.log(`  GET  /api/statistics`);
});