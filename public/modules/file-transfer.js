class FileTransfer {
    constructor(socket, connectionManager) {
        this.socket = socket;
        this.connectionManager = connectionManager;
        this.chunkSize = 32 * 1024; // 32KB chunks
        this.fileTransfers = new Map();
        this.receivedChunks = new Map();
        this.pendingFileTransfers = [];
        
        console.log('📁 File Transfer initialized');
    }

    // Send file with chunking algorithm
    async sendFile(file) {
        const fileId = this.generateFileId();
        const fileSize = file.size;
        const totalChunks = Math.ceil(fileSize / this.chunkSize);

        console.log(`📁 File: ${file.name}, Size: ${fileSize}, Chunks: ${totalChunks}`);

        // Show file info in UI
        if (this.showFileInfo) {
            this.showFileInfo(file.name, fileSize, totalChunks);
        }

        // Notify receiver about file transfer start
        const messageSent = this.sendWebSocketMessage({
            type: 'file-start',
            fileId: fileId,
            fileName: file.name,
            fileSize: fileSize,
            totalChunks: totalChunks,
            chunkSize: this.chunkSize
        });

        if (!messageSent) {
            throw new Error('Failed to send file start message. Check connection.');
        }

        // Store transfer metadata
        this.fileTransfers.set(fileId, {
            fileName: file.name,
            fileSize: fileSize,
            totalChunks: totalChunks,
            sentChunks: 0,
            startTime: Date.now()
        });

        // Send file chunks
        await this.sendFileChunks(file, fileId, totalChunks);

        return fileId;
    }

    // Send file chunks with error handling
    async sendFileChunks(file, fileId, totalChunks) {
        const maxRetries = 3;
        const retryDelays = [1000, 2000, 5000];

        for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
            let retryCount = 0;
            let chunkSent = false;

            while (retryCount <= maxRetries && !chunkSent) {
                try {
                    const chunk = await this.readChunk(file, chunkIndex);
                    const messageSent = this.sendWebSocketMessage({
                        type: 'file-chunk',
                        fileId: fileId,
                        chunkIndex: chunkIndex,
                        totalChunks: totalChunks,
                        data: this.arrayBufferToBase64(chunk),
                        isLastChunk: chunkIndex === totalChunks - 1
                    });

                    if (messageSent) {
                        chunkSent = true;
                        this.updateTransferProgress(fileId, chunkIndex + 1, totalChunks);
                        console.log(`📤 Sent chunk ${chunkIndex + 1}/${totalChunks}`);
                    } else {
                        throw new Error('Failed to send WebSocket message');
                    }
                } catch (error) {
                    retryCount++;
                    console.warn(`⚠️ Chunk ${chunkIndex} failed, retry ${retryCount}/${maxRetries}:`, error);
                    
                    if (retryCount <= maxRetries) {
                        await this.delay(retryDelays[retryCount - 1]);
                    } else {
                        throw new Error(`Failed to send chunk ${chunkIndex} after ${maxRetries} retries`);
                    }
                }
            }

            await this.delay(5); // Small delay between chunks
        }

        // Notify transfer completion
        this.sendWebSocketMessage({
            type: 'file-end',
            fileId: fileId
        });

        console.log('✅ File transfer completed');
    }

    // Handle incoming file start
    async handleFileStart(data) {
        const { fileId, fileName, fileSize, totalChunks } = data;
        
        return new Promise((resolve) => {
            const accept = confirm(`Receive file: ${fileName} (${this.formatFileSize(fileSize)})?`);
            
            if (accept) {
                this.receivedChunks.set(fileId, {
                    fileName: fileName,
                    fileSize: fileSize,
                    totalChunks: totalChunks,
                    chunks: new Array(totalChunks),
                    receivedCount: 0
                });
                
                // Show file info in UI
                if (this.showFileInfo) {
                    this.showFileInfo(fileName, fileSize, totalChunks);
                }
                
                resolve(true);
            } else {
                resolve(false);
            }
        });
    }

    // Handle incoming file chunk
    handleFileChunk(data) {
        const { fileId, chunkIndex, data: chunkData } = data;
        const fileTransfer = this.receivedChunks.get(fileId);
        
        if (!fileTransfer) {
            console.error('No file transfer found for fileId:', fileId);
            return;
        }

        const arrayBuffer = this.base64ToArrayBuffer(chunkData);
        fileTransfer.chunks[chunkIndex] = arrayBuffer;
        fileTransfer.receivedCount++;

        this.updateReceiveProgress(fileId, fileTransfer.receivedCount, fileTransfer.totalChunks);
        console.log(`📥 Received chunk ${chunkIndex + 1}/${fileTransfer.totalChunks} for ${fileTransfer.fileName}`);
    }

    // Handle file end and reassemble
    handleFileEnd(data) {
        const { fileId } = data;
        const fileTransfer = this.receivedChunks.get(fileId);
        
        if (!fileTransfer || fileTransfer.receivedCount !== fileTransfer.totalChunks) {
            console.error('File transfer incomplete');
            return;
        }

        this.reassembleFile(fileTransfer);
        this.receivedChunks.delete(fileId);

        // Notify sender
        this.sendWebSocketMessage({
            type: 'transfer-complete',
            fileId: fileId,
            status: 'success'
        });
    }

    // Reassemble file from chunks
    reassembleFile(fileTransfer) {
        try {
            const blob = new Blob(fileTransfer.chunks, { type: 'application/octet-stream' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = fileTransfer.fileName;
            a.click();
            
            URL.revokeObjectURL(url);
            console.log(`✅ File reassembled: ${fileTransfer.fileName}`);
            
            // Add to received files list
            this.addReceivedFile(fileTransfer.fileName, fileTransfer.fileSize);
            
        } catch (error) {
            console.error('❌ Error reassembling file:', error);
            alert('Error reassembling file: ' + error.message);
        }
    }

    // Add received file to UI
    addReceivedFile(fileName, fileSize) {
        const receivedFiles = document.getElementById('receivedFiles');
        if (receivedFiles) {
            // Remove "no files" message if it exists
            const noFiles = receivedFiles.querySelector('.no-files');
            if (noFiles) {
                noFiles.remove();
            }
            
            const fileItem = document.createElement('div');
            fileItem.className = 'file-item';
            fileItem.textContent = `${fileName} (${this.formatFileSize(fileSize)})`;
            receivedFiles.appendChild(fileItem);
        }
    }

    // Utility methods
    async readChunk(file, chunkIndex) {
        const start = chunkIndex * this.chunkSize;
        const end = Math.min(start + this.chunkSize, file.size);
        const chunk = file.slice(start, end);
        
        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target.result);
            reader.readAsArrayBuffer(chunk);
        });
    }

    arrayBufferToBase64(buffer) {
        const bytes = new Uint8Array(buffer);
        let binary = '';
        for (let i = 0; i < bytes.byteLength; i++) {
            binary += String.fromCharCode(bytes[i]);
        }
        return btoa(binary);
    }

    base64ToArrayBuffer(base64) {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes.buffer;
    }

    generateFileId() {
        return `file_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }

    formatFileSize(bytes) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    updateTransferProgress(fileId, currentChunk, totalChunks) {
        const fileTransfer = this.fileTransfers.get(fileId);
        if (fileTransfer) {
            fileTransfer.sentChunks = currentChunk;
        }
        // Progress updates handled by main.js
    }

    updateReceiveProgress(fileId, receivedChunks, totalChunks) {
        // Progress updates handled by main.js
    }

    sendWebSocketMessage(message) {
        const status = this.connectionManager.getStatus();
        if (status.connectedPeerId && this.socket) {
            // ✅ FIXED: Use senderId consistently
            this.socket.emit(message.type, {
                target: status.connectedPeerId,
                senderId: status.userId, // ✅ CHANGED FROM sender TO senderId
                ...message
            });
            console.log(`📤 Sent ${message.type} to ${status.connectedPeerId}`);
            return true;
        }
        console.error(`❌ Cannot send ${message.type} - no connected peer`);
        return false;
    }

    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}