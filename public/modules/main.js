class SableShare {
    constructor() {
        this.socket = io();
        this.modules = {};
        this.isInitialized = false;
        
        // Emergency timeout to prevent infinite loading
        this.initializationTimeout = setTimeout(() => {
            if (!this.isInitialized) {
                console.error('🚨 Initialization timeout - forcing app to show');
                this.hidePreloader();
                this.showEmergencyError('Initialization took too long. Some features may not work.');
            }
        }, 10000);
        
        // Set up basic socket connection first
        this.setupBasicSocketHandlers();
        this.initializeApplication();
    }

    setupBasicSocketHandlers() {
        this.socket.on('connect', () => {
            console.log('✅ Connected to server! Socket ID:', this.socket.id);
            if (this.modules.uiManager) {
                this.modules.uiManager.updateConnectionStatus('Connected to server');
            }
        });

        this.socket.on('connect_error', (error) => {
            console.error('❌ Connection failed:', error);
            if (this.modules.uiManager) {
                this.modules.uiManager.updateConnectionStatus('Connection failed');
                this.modules.uiManager.showErrorNotification('Failed to connect to server');
            }
        });
    }

    async initializeApplication() {
        try {
            console.log('🔧 Step 1: Starting SableShare initialization...');
            
            // Show preloader immediately
            this.showPreloader();
            
            console.log('🔧 Step 2: Waiting for DOM...');
            await this.waitForDOM();
            
            console.log('🔧 Step 3: Initializing UI Manager...');
            await this.initializeUIManager();
            
            console.log('🔧 Step 4: Initializing Connection Manager...');
            await this.initializeConnectionManager();
            
            console.log('🔧 Step 5: Initializing remaining modules...');
            await this.initializeRemainingModules();
            
            console.log('🔧 Step 6: Hiding preloader...');
            this.hidePreloader();
            
            this.isInitialized = true;
            clearTimeout(this.initializationTimeout);
            console.log('🎉 SableShare fully initialized!');
            
        } catch (error) {
            console.error('❌ Initialization failed:', error);
            clearTimeout(this.initializationTimeout);
            this.hidePreloader();
            this.showEmergencyError('Initialization failed: ' + error.message);
        }
    }

    async waitForDOM() {
        return new Promise((resolve) => {
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', resolve);
            } else {
                resolve();
            }
        });
    }

    async initializeUIManager() {
        console.log('🖥️ Initializing UI Manager...');
        this.modules.uiManager = new UIManager();
        console.log('✅ UI Manager ready');
    }

    async initializeConnectionManager() {
        console.log('🔗 Initializing Connection Manager...');
        this.modules.connectionManager = new ConnectionManager(this.socket);
        
        // Initialize user ID
        await this.modules.connectionManager.initializeUser();
        console.log('✅ Connection Manager ready - User ID:', this.modules.connectionManager.userId);
    }

async initializeRemainingModules() {
    console.log('⚙️ Initializing remaining modules...');
    
    try {
        // Initialize WebRTC Integration
        this.modules.webRTCIntegration = new WebRTCIntegration();
        console.log('✅ WebRTC Integration ready');
        
        // Initialize Signaling
        this.modules.signaling = new Signaling(
            this.socket, 
            this.modules.connectionManager, 
            this.modules.webRTCIntegration
        );
        console.log('✅ Signaling ready');
        
        // Initialize File Transfer
        this.modules.fileTransfer = new FileTransfer(
            this.socket, 
            this.modules.connectionManager
        );
        console.log('✅ File Transfer ready');
        
        // ✅ FIX: SET UP WEBRTC DEPENDENCIES BEFORE INJECTING TO UI MANAGER
        this.modules.webRTCIntegration.signaling = this.modules.signaling;
        this.modules.webRTCIntegration.connectionManager = this.modules.connectionManager;
        
        // ✅ FIX: NOW inject dependencies into UI Manager
        this.modules.uiManager.setConnectionManager(this.modules.connectionManager);
        this.modules.uiManager.setFileTransfer(this.modules.fileTransfer);
        
        // ✅ FIX: VERIFY THE CALLBACKS ARE SET
        console.log('🔍 Verifying callbacks after injection:');
        console.log('onConnected callback set:', typeof this.modules.connectionManager.onConnected);
        console.log('onStatusChange callback set:', typeof this.modules.connectionManager.onStatusChange);
        
        // Set up file transfer UI integration
        this.setupFileTransferUIHandlers();
        
        console.log('✅ All modules interconnected');
        
    } catch (error) {
        console.error('❌ Error initializing remaining modules:', error);
        throw error;
    }
}

    setupFileTransferUIHandlers() {
        // Override progress updates to include UI updates
        const originalUpdateSendProgress = this.modules.fileTransfer.updateTransferProgress;
        this.modules.fileTransfer.updateTransferProgress = (fileId, currentChunk, totalChunks) => {
            if (originalUpdateSendProgress) {
                originalUpdateSendProgress.call(this.modules.fileTransfer, fileId, currentChunk, totalChunks);
            }
            this.modules.uiManager.updateSendProgress(currentChunk, totalChunks);
        };

        const originalUpdateReceiveProgress = this.modules.fileTransfer.updateReceiveProgress;
        this.modules.fileTransfer.updateReceiveProgress = (fileId, receivedChunks, totalChunks) => {
            if (originalUpdateReceiveProgress) {
                originalUpdateReceiveProgress.call(this.modules.fileTransfer, fileId, receivedChunks, totalChunks);
            }
            this.modules.uiManager.updateReceiveProgress(receivedChunks, totalChunks);
        };

        // Set up file info display
        this.modules.fileTransfer.showFileInfo = (fileName, fileSize, totalChunks) => {
            this.modules.uiManager.showFileInfo(fileName, fileSize, totalChunks);
        };

        // Set up file transfer event handlers
        this.socket.on('file-start', (data) => {
            this.modules.fileTransfer.handleFileStart(data).then(accepted => {
                if (accepted) {
                    this.modules.uiManager.showFileInfo(data.fileName, data.fileSize, data.totalChunks);
                }
            });
        });

        this.socket.on('file-chunk', (data) => {
            this.modules.fileTransfer.handleFileChunk(data);
        });

        this.socket.on('file-end', (data) => {
            this.modules.fileTransfer.handleFileEnd(data);
        });

        this.socket.on('transfer-complete', (data) => {
            alert('File sent successfully!');
            this.modules.uiManager.updateSendProgress(0, 1);
        });
    }

    showPreloader() {
        const preloader = document.getElementById('preloader');
        const app = document.getElementById('app');
        
        if (preloader && app) {
            preloader.classList.remove('hidden');
            app.classList.add('hidden');
        }
    }

    hidePreloader() {
        const preloader = document.getElementById('preloader');
        const app = document.getElementById('app');
        
        if (preloader && app) {
            preloader.classList.add('hidden');
            app.classList.remove('hidden');
            console.log('✅ Preloader hidden, app shown');
        }
    }

    showEmergencyError(message) {
        const errorDiv = document.createElement('div');
        errorDiv.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            background: #dc2626;
            color: white;
            padding: 20px;
            z-index: 10000;
            text-align: center;
            font-family: Arial, sans-serif;
            border-bottom: 2px solid #fecaca;
            font-size: 16px;
        `;
        errorDiv.innerHTML = `
            <strong>🚨 SableShare Error</strong><br>
            ${message}<br>
            <small style="font-size: 12px;">Please check the console for details and refresh the page.</small>
            <button onclick="this.parentElement.remove(); location.reload();" 
                    style="margin-left: 20px; background: white; color: black; border: none; padding: 5px 10px; border-radius: 4px; cursor: pointer; font-size: 12px;">
                Refresh Page
            </button>
        `;
        document.body.appendChild(errorDiv);
        
        // Also hide preloader in case of error
        this.hidePreloader();
    }
}

// Enhanced initialization with error handling
document.addEventListener('DOMContentLoaded', function() {
    console.log('🚀 DOM loaded, starting SableShare...');
    
    // Check if Socket.IO is loaded
    if (typeof io === 'undefined') {
        console.error('❌ Socket.IO not loaded!');
        const errorDiv = document.createElement('div');
        errorDiv.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            background: #dc2626;
            color: white;
            padding: 20px;
            text-align: center;
            z-index: 10000;
            font-family: Arial, sans-serif;
        `;
        errorDiv.innerHTML = `
            <strong>Error: Socket.IO not loaded</strong><br>
            Please check that the server is running and refresh the page.<br>
            <button onclick="location.reload()" 
                    style="margin-top: 10px; background: white; color: black; border: none; padding: 8px 16px; border-radius: 4px; cursor: pointer;">
                Refresh Page
            </button>
        `;
        document.body.appendChild(errorDiv);
        return;
    }
    
    console.log('✅ Socket.IO available, creating SableShare instance...');
    
    try {
        window.sableShare = new SableShare();
    } catch (error) {
        console.error('❌ Failed to create SableShare instance:', error);
        const errorDiv = document.createElement('div');
        errorDiv.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            background: #dc2626;
            color: white;
            padding: 20px;
            text-align: center;
            z-index: 10000;
            font-family: Arial, sans-serif;
        `;
        errorDiv.innerHTML = `
            <strong>Failed to initialize SableShare</strong><br>
            ${error.message}<br>
            <button onclick="location.reload()" 
                    style="margin-top: 10px; background: white; color: black; border: none; padding: 8px 16px; border-radius: 4px; cursor: pointer;">
                Refresh Page
            </button>
        `;
        document.body.appendChild(errorDiv);
    }
});

// Global debug function
window.debugSableShare = function() {
    if (window.sableShare) {
        console.log('=== SABLE SHARE DEBUG INFO ===');
        console.log('Initialized:', window.sableShare.isInitialized);
        console.log('Socket connected:', window.sableShare.socket?.connected);
        console.log('Socket ID:', window.sableShare.socket?.id);
        
        if (window.sableShare.modules.connectionManager) {
            console.log('User ID:', window.sableShare.modules.connectionManager.userId);
            console.log('Connected Peer:', window.sableShare.modules.connectionManager.connectedPeerId);
        }
        
        console.log('Available modules:', Object.keys(window.sableShare.modules));
        
        // Test server connection
        if (window.sableShare.socket.connected) {
            window.sableShare.socket.emit('request-user-id');
            console.log('🔄 Requested user ID from server');
        }
    } else {
        console.error('❌ SableShare not initialized');
    }
};

// Force initialization if stuck
window.forceInitialize = function() {
    console.log('🔄 Forcing reinitialization...');
    if (window.sableShare) {
        window.sableShare.hidePreloader();
    } else {
        const preloader = document.getElementById('preloader');
        const app = document.getElementById('app');
        if (preloader && app) {
            preloader.classList.add('hidden');
            app.classList.remove('hidden');
        }
    }
};