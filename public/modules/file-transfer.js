// public/modules/file-transfer.js
class FileTransfer {
    constructor(socket, connectionManager, chunkingManager) {
        this.socket = socket;
        this.connectionManager = connectionManager;
        this.chunkingManager = chunkingManager;
        this.fileTransfers = new Map();
        this.maxRetries = 3;
        this.retryDelays = [1000, 2000, 5000];
        
        // ✅ FIXED: Get UI manager properly
        this.uiManager = window.sableShare?.modules?.uiManager;
        
        console.log('📁 File Transfer initialized with UI Manager:', !!this.uiManager);
        this.setupSocketHandlers();
    }

    setupSocketHandlers() {
        // File transfer signaling
        this.socket.on('file-start', async (data) => {
            await this.handleFileStart(data);
        });

        this.socket.on('file-chunk', (data) => {
            this.handleFileChunk(data);
        });

        this.socket.on('file-end', (data) => {
            this.handleFileEnd(data);
        });

        this.socket.on('chunk-ack', (data) => {
            this.handleChunkAcknowledgment(data);
        });

        this.socket.on('transfer-complete', (data) => {
            this.handleTransferComplete(data);
        });
    }

    // Send file with enhanced chunking algorithm
    async sendFile(file) {
        const fileId = this.chunkingManager.generateFileId(file);
        const fileSize = file.size;

        console.log(`📁 Starting file transfer: ${file.name}, Size: ${fileSize}`);

        // ✅ FIXED: Show file info
        this.showFileInfo(file.name, fileSize);

        // Store transfer metadata
        this.fileTransfers.set(fileId, {
            fileName: file.name,
            fileSize: fileSize,
            sentChunks: 0,
            totalChunks: 0,
            startTime: Date.now(),
            chunks: [],
            status: 'initializing'
        });

        try {
            // Send file start notification
            const messageSent = this.sendWebSocketMessage({
                type: 'file-start',
                fileId: fileId,
                fileName: file.name,
                fileSize: fileSize,
                chunkSize: this.chunkingManager.chunkSize
            });

            if (!messageSent) {
                throw new Error('Failed to send file start message');
            }

            // Show initial progress
            this.updateTransferProgress(fileId, 0, 1);

            // Send file chunks using the chunking manager
            await this.sendFileChunks(file, fileId);

            // Show completion
            this.updateTransferProgress(fileId, 1, 1);
            
            console.log('✅ File transfer completed successfully');
            return fileId;

        } catch (error) {
            console.error('❌ File transfer failed:', error);
            this.fileTransfers.delete(fileId);
            
            // Show error in progress
            this.showTransferError(error.message);
            throw error;
        }
    }

    // ✅ FIXED: Enhanced chunk sending with progress tracking
    async sendFileChunks(file, fileId) {
        const transfer = this.fileTransfers.get(fileId);
        transfer.status = 'transferring';

        let chunkIndex = 0;
        let totalChunks = 0;

        // First, count total chunks
        for await (const chunk of this.chunkingManager.createFileChunks(file)) {
            totalChunks = chunk.total;
            break; // Just get the total
        }

        transfer.totalChunks = totalChunks;
        console.log(`📦 Total chunks to send: ${totalChunks}`);

        // Update file info with total chunks
        this.showFileInfo(transfer.fileName, transfer.fileSize, totalChunks);

        // Now send chunks with progress
        for await (const chunk of this.chunkingManager.createFileChunks(file)) {
            if (transfer.status === 'cancelled') break;

            transfer.chunks[chunkIndex] = chunk;

            let retryCount = 0;
            let chunkSent = false;

            while (retryCount <= this.maxRetries && !chunkSent) {
                try {
                    const chunkMessage = {
                        type: 'file-chunk',
                        fileId: fileId,
                        chunkIndex: chunk.index,
                        totalChunks: chunk.total,
                        data: this.arrayBufferToBase64(chunk.data),
                        checksum: chunk.checksum,
                        fileName: chunk.fileName,
                        fileSize: chunk.fileSize,
                        size: chunk.size,
                        isLastChunk: chunk.index === chunk.total - 1
                    };

                    console.log(`📤 Sending chunk ${chunk.index + 1}/${chunk.total}`);

                    const messageSent = this.sendWebSocketMessage(chunkMessage);

                    if (messageSent) {
                        chunkSent = true;
                        transfer.sentChunks++;
                        
                        // ✅ FIXED: Update progress for each chunk
                        this.updateTransferProgress(fileId, transfer.sentChunks, totalChunks);
                        console.log(`✅ Sent chunk ${chunk.index + 1}/${chunk.total}`);
                        
                        // Wait for acknowledgment with timeout
                        await this.waitForChunkAck(fileId, chunk.index);
                    } else {
                        throw new Error('Failed to send WebSocket message');
                    }
                } catch (error) {
                    retryCount++;
                    console.warn(`⚠️ Chunk ${chunk.index} failed, retry ${retryCount}/${this.maxRetries}:`, error);
                    
                    if (retryCount <= this.maxRetries) {
                        await this.delay(this.retryDelays[retryCount - 1]);
                    } else {
                        throw new Error(`Failed to send chunk ${chunk.index} after ${this.maxRetries} retries`);
                    }
                }
            }

            chunkIndex++;
            await this.delay(10); // Small delay between chunks
        }

        // Notify transfer completion
        this.sendWebSocketMessage({
            type: 'file-end',
            fileId: fileId
        });

        transfer.status = 'completed';
        console.log('✅ File transfer completed');
    }

    // Handle incoming file start
    async handleFileStart(data) {
        const { fileId, fileName, fileSize, totalChunks } = data;
        
        console.log(`📥 File transfer request: ${fileName} (${fileSize} bytes, ${totalChunks} chunks)`);
        
        return new Promise((resolve) => {
            const accept = confirm(`Receive file: ${fileName} (${this.formatFileSize(fileSize)})?`);
            
            if (accept) {
                // Initialize chunk tracking with ALL required data
                const initialChunkData = {
                    fileName: fileName,
                    fileSize: fileSize,
                    total: totalChunks
                };
                
                this.chunkingManager.addReceivedChunk(fileId, initialChunkData);
                
                // ✅ FIXED: Show file info in UI
                this.showFileInfo(fileName, fileSize, totalChunks);
                
                // Show initial receive progress
                this.updateReceiveProgress(fileId, 0, totalChunks);
                
                console.log(`✅ Accepted file transfer: ${fileId}`);
                resolve(true);
            } else {
                console.log(`❌ Rejected file transfer: ${fileId}`);
                resolve(false);
            }
        });
    }

    // ✅ FIXED: Handle incoming file chunk with progress updates
    async handleFileChunk(data) {
        console.log('📥 Received file chunk data:', {
            chunkIndex: data.chunkIndex,
            totalChunks: data.totalChunks
        });

        const { fileId, chunkIndex, data: chunkData, checksum, totalChunks, fileName, fileSize, size } = data;
        
        try {
            const arrayBuffer = this.base64ToArrayBuffer(chunkData);
            
            const chunk = {
                index: chunkIndex,
                total: totalChunks,
                data: arrayBuffer,
                size: size || arrayBuffer.byteLength,
                checksum: checksum,
                fileId: fileId,
                fileName: fileName,
                fileSize: fileSize
            };

            console.log(`🔍 Processing chunk ${chunkIndex}`);
            
            // Validate chunk integrity
            const isValid = await this.chunkingManager.validateChunkIntegrity(chunk);
            
            if (!isValid) {
                console.error(`❌ Chunk ${chunkIndex} failed integrity check`);
                this.sendChunkAck(fileId, chunkIndex, false);
                return;
            }
            
            // Add chunk to manager
            const receivedCount = this.chunkingManager.addReceivedChunk(fileId, chunk);
            
            // Send acknowledgment
            this.sendChunkAck(fileId, chunkIndex, true);
            
            // ✅ FIXED: Update receive progress
            this.updateReceiveProgress(fileId, receivedCount, totalChunks);
            console.log(`📥 Received chunk ${chunkIndex + 1}/${totalChunks}`);
            
        } catch (error) {
            console.error('❌ Error handling file chunk:', error);
            this.sendChunkAck(fileId, chunkIndex, false);
        }
    }

    // Handle file end and reassemble
    async handleFileEnd(data) {
        const { fileId } = data;
        
        console.log(`📦 File transfer ended: ${fileId}`);
        
        try {
            if (this.chunkingManager.isFileComplete(fileId)) {
                console.log(`✅ All chunks received for ${fileId}, reassembling...`);
                await this.reassembleAndDownloadFile(fileId);
                
                // Notify sender
                this.sendWebSocketMessage({
                    type: 'transfer-complete',
                    fileId: fileId,
                    status: 'success'
                });
                
                console.log(`🎉 File transfer completed successfully: ${fileId}`);
                
                // Reset receive progress
                this.updateReceiveProgress(fileId, 0, 1);
            } else {
                console.error('❌ File transfer incomplete - missing chunks');
                this.chunkingManager.debugChunkStatus(fileId);
            }
        } catch (error) {
            console.error('❌ Error handling file end:', error);
        }
    }

    // Enhanced file reassembly
    async reassembleAndDownloadFile(fileId) {
        try {
            const fileTransfer = this.chunkingManager.getFileTransferInfo(fileId);
            if (!fileTransfer) {
                throw new Error('File transfer data not found');
            }

            console.log(`🔧 Reassembling file: ${fileTransfer.fileName}`);
            
            // Get all chunks
            const chunks = this.chunkingManager.getFileChunks(fileId);
            if (!chunks || chunks.length === 0) {
                throw new Error('No chunks to reassemble');
            }

            // Reassemble file using chunking manager
            const fileBlob = await this.chunkingManager.reassembleFile(chunks);
            
            // Create download
            const url = URL.createObjectURL(fileBlob);
            const a = document.createElement('a');
            a.href = url;
            a.download = fileTransfer.fileName;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            
            URL.revokeObjectURL(url);
            
            console.log(`✅ File downloaded: ${fileTransfer.fileName}`);
            
            // Add to received files list
            this.addReceivedFile(fileTransfer.fileName, fileTransfer.fileSize);
            
            // Cleanup
            this.chunkingManager.cleanupFileTransfer(fileId);
            
        } catch (error) {
            console.error('❌ Error reassembling file:', error);
            alert('Error reassembling file: ' + error.message);
        }
    }

    // Handle chunk acknowledgment
    handleChunkAcknowledgment(data) {
        const { fileId, chunkIndex, success } = data;
        console.log(`📨 Chunk ${chunkIndex} acknowledgment: ${success ? '✅' : '❌'}`);
        
        // Implement retry logic if needed
        if (!success) {
            console.warn(`Chunk ${chunkIndex} needs retransmission`);
        }
    }

    // Handle transfer completion
    handleTransferComplete(data) {
        const { fileId, status } = data;
        console.log(`✅ File transfer ${fileId} completed with status: ${status}`);
        
        if (status === 'success') {
            alert('File sent successfully!');
            this.updateTransferProgress(fileId, 0, 1); // Reset progress
        }
        
        this.fileTransfers.delete(fileId);
    }

    // Send chunk acknowledgment
    sendChunkAck(fileId, chunkIndex, success) {
        this.sendWebSocketMessage({
            type: 'chunk-ack',
            fileId: fileId,
            chunkIndex: chunkIndex,
            success: success
        });
    }

    // Wait for chunk acknowledgment with timeout
    waitForChunkAck(fileId, chunkIndex, timeout = 5000) {
        return new Promise((resolve, reject) => {
            const timeoutId = setTimeout(() => {
                reject(new Error(`Acknowledgment timeout for chunk ${chunkIndex}`));
            }, timeout);

            // This would be handled by the chunk-ack event
            // For now, we'll simulate immediate success
            clearTimeout(timeoutId);
            resolve();
        });
    }

    // ✅ NEW: UI Methods for Progress Display
    showFileInfo(fileName, fileSize, totalChunks = 0) {
        console.log(`📄 File Info: ${fileName} (${fileSize} bytes, ${totalChunks} chunks)`);
        
        // Update UI with file info
        if (this.uiManager) {
            this.uiManager.showFileInfo(fileName, fileSize, totalChunks);
        } else {
            // Fallback direct DOM update
            const fileNameElement = document.getElementById('currentFileName');
            const fileSizeElement = document.getElementById('currentFileSize');
            const fileChunksElement = document.getElementById('currentFileChunks');
            const fileInfoElement = document.getElementById('fileInfo');
            
            if (fileNameElement) fileNameElement.textContent = fileName;
            if (fileSizeElement) fileSizeElement.textContent = this.formatFileSize(fileSize);
            if (fileChunksElement) fileChunksElement.textContent = totalChunks;
            if (fileInfoElement) fileInfoElement.classList.remove('hidden');
        }
    }

    updateTransferProgress(fileId, currentChunk, totalChunks) {
        const percentage = Math.round((currentChunk / totalChunks) * 100);
        console.log(`📤 Send Progress: ${currentChunk}/${totalChunks} (${percentage}%)`);
        
        if (this.uiManager) {
            console.log('✅ Updating send progress via UI Manager');
            this.uiManager.updateSendProgress(currentChunk, totalChunks);
        } else {
            // ✅ FIXED: Direct DOM fallback
            this.updateProgressBar('send', percentage, currentChunk, totalChunks);
        }
    }
    
    updateReceiveProgress(fileId, receivedChunks, totalChunks) {
        const percentage = Math.round((receivedChunks / totalChunks) * 100);
        console.log(`📥 Receive Progress: ${receivedChunks}/${totalChunks} (${percentage}%)`);
        
        if (this.uiManager) {
            console.log('✅ Updating receive progress via UI Manager');
            this.uiManager.updateReceiveProgress(receivedChunks, totalChunks);
        } else {
            // ✅ FIXED: Direct DOM fallback
            this.updateProgressBar('receive', percentage, receivedChunks, totalChunks);
        }
    }

    // ✅ NEW: Direct DOM progress updates (always works)
    updateProgressBar(type, percentage, current, total) {
        const progressBar = document.getElementById(`${type}Progress`);
        const progressText = document.getElementById(`${type}ProgressText`);
        
        console.log(`🎯 Updating ${type} progress bar:`, percentage + '%', `Element found:`, !!progressBar);
        
        if (progressBar) {
            progressBar.style.width = percentage + '%';
            console.log(`✅ ${type} progress bar updated to: ${percentage}%`);
            
            // Change color based on progress
            if (percentage === 100) {
                progressBar.style.background = 'var(--success)';
            } else if (percentage > 75) {
                progressBar.style.background = 'var(--accent-primary)';
            }
        } else {
            console.error(`❌ ${type}Progress element not found!`);
        }
        
        if (progressText) {
            progressText.textContent = `${percentage}% (${current}/${total})`;
        }
    }

    // ✅ NEW: Format file size utility
    formatFileSize(bytes) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    // ✅ NEW: Show transfer error
    showTransferError(message) {
        const progressText = document.getElementById('sendProgressText');
        if (progressText) {
            progressText.textContent = `Error: ${message}`;
            progressText.style.color = 'var(--error)';
        }
        
        const progressBar = document.getElementById('sendProgress');
        if (progressBar) {
            progressBar.style.background = 'var(--error)';
        }
        
        alert(`Transfer failed: ${message}`);
    }

    // Utility methods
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

    sendWebSocketMessage(message) {
        const status = this.connectionManager.getStatus();
        if (status.connectedPeerId && this.socket) {
            this.socket.emit(message.type, {
                target: status.connectedPeerId,
                senderId: status.userId,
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

    // UI methods
    addReceivedFile(fileName, fileSize) {
        const receivedFiles = document.getElementById('receivedFiles');
        if (receivedFiles) {
            const noFiles = receivedFiles.querySelector('.no-files');
            if (noFiles) noFiles.remove();
            
            const fileItem = document.createElement('div');
            fileItem.className = 'file-item';
            fileItem.textContent = `${fileName} (${this.formatFileSize(fileSize)})`;
            receivedFiles.appendChild(fileItem);
        }
    }
}