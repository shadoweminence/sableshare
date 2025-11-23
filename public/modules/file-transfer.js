// public/modules/file-transfer.js
class FileTransfer {
    constructor(socket, connectionManager, chunkingManager) {
        this.socket = socket;
        this.connectionManager = connectionManager;
        this.chunkingManager = chunkingManager;
        this.fileTransfers = new Map();
        this.maxRetries = 3;
        this.retryDelays = [1000, 2000, 5000];
        
        console.log('📁 File Transfer initialized with enhanced chunking');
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

        // Show file info in UI
        if (this.showFileInfo) {
            this.showFileInfo(file.name, fileSize, 0);
        }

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

            // Send file chunks using the chunking manager
            await this.sendFileChunks(file, fileId);

            return fileId;

        } catch (error) {
            console.error('❌ File transfer failed:', error);
            this.fileTransfers.delete(fileId);
            throw error;
        }
    }

    // ✅ FIXED: Enhanced chunk sending with ALL required data
    async sendFileChunks(file, fileId) {
        const transfer = this.fileTransfers.get(fileId);
        transfer.status = 'transferring';

        let chunkIndex = 0;

        for await (const chunk of this.chunkingManager.createFileChunks(file)) {
            if (transfer.status === 'cancelled') break;

            transfer.totalChunks = chunk.total;
            transfer.chunks[chunkIndex] = chunk;

            let retryCount = 0;
            let chunkSent = false;

            while (retryCount <= this.maxRetries && !chunkSent) {
                try {
                    // ✅ FIXED: Include ALL chunk data
                    const chunkMessage = {
                        type: 'file-chunk',
                        fileId: fileId,
                        chunkIndex: chunk.index,
                        totalChunks: chunk.total,
                        data: this.arrayBufferToBase64(chunk.data),
                        checksum: chunk.checksum, // ✅ This was missing!
                        fileName: chunk.fileName, // ✅ This was missing!
                        fileSize: chunk.fileSize, // ✅ This was missing!
                        size: chunk.size, // ✅ Include size too
                        isLastChunk: chunk.index === chunk.total - 1
                    };

                    console.log(`📤 Sending chunk ${chunk.index + 1}/${chunk.total}`, {
                        checksum: chunk.checksum,
                        fileName: chunk.fileName,
                        dataSize: chunk.data.byteLength
                    });

                    const messageSent = this.sendWebSocketMessage(chunkMessage);

                    if (messageSent) {
                        chunkSent = true;
                        transfer.sentChunks++;
                        
                        // Update progress
                        this.updateTransferProgress(fileId, transfer.sentChunks, chunk.total);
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
            const accept = confirm(`Receive file: ${fileName} (${this.chunkingManager.formatFileSize(fileSize)})?`);
            
            if (accept) {
                // Initialize chunk tracking with ALL required data
                const initialChunkData = {
                    fileName: fileName,
                    fileSize: fileSize,
                    total: totalChunks
                };
                
                this.chunkingManager.addReceivedChunk(fileId, initialChunkData);
                
                // Show file info in UI
                if (this.showFileInfo) {
                    this.showFileInfo(fileName, fileSize, totalChunks);
                }
                
                console.log(`✅ Accepted file transfer: ${fileId}`);
                resolve(true);
            } else {
                console.log(`❌ Rejected file transfer: ${fileId}`);
                resolve(false);
            }
        });
    }

    // ✅ FIXED: Handle incoming file chunk with proper data extraction
    async handleFileChunk(data) {
        console.log('📥 Received file chunk data:', {
            chunkIndex: data.chunkIndex,
            totalChunks: data.totalChunks,
            hasChecksum: data.checksum !== undefined,
            hasFileName: data.fileName !== undefined,
            dataSize: data.data?.length
        });

        const { fileId, chunkIndex, data: chunkData, checksum, totalChunks, fileName, fileSize, size } = data;
        
        try {
            const arrayBuffer = this.base64ToArrayBuffer(chunkData);
            
            // ✅ FIXED: Create complete chunk object with ALL data
            const chunk = {
                index: chunkIndex,
                total: totalChunks,
                data: arrayBuffer,
                size: size || arrayBuffer.byteLength,
                checksum: checksum, // ✅ Now this should be defined
                fileId: fileId,
                fileName: fileName, // ✅ Now this should be defined
                fileSize: fileSize  // ✅ Now this should be defined
            };

            console.log(`🔍 Processing chunk ${chunkIndex}`, {
                checksum: chunk.checksum,
                fileName: chunk.fileName,
                dataSize: chunk.data.byteLength
            });
            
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
            
            // Update progress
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
            // Debug chunk status
            const status = this.chunkingManager.debugChunkStatus(fileId);
            console.log('🔍 Final chunk status:', status);
            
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
            fileItem.textContent = `${fileName} (${this.chunkingManager.formatFileSize(fileSize)})`;
            receivedFiles.appendChild(fileItem);
        }
    }

    updateTransferProgress(fileId, currentChunk, totalChunks) {
        console.log(`📤 Progress Update - Send: ${currentChunk}/${totalChunks} (${Math.round((currentChunk / totalChunks) * 100)}%)`);
        
        if (this.modules?.uiManager) {
            console.log('✅ UI Manager found, updating send progress...');
            this.modules.uiManager.updateSendProgress(currentChunk, totalChunks);
        } else {
            console.error('❌ UI Manager not available for progress updates');
        }
    }
    
    updateReceiveProgress(fileId, receivedChunks, totalChunks) {
        console.log(`📥 Progress Update - Receive: ${receivedChunks}/${totalChunks} (${Math.round((receivedChunks / totalChunks) * 100)}%)`);
        
        if (this.modules?.uiManager) {
            console.log('✅ UI Manager found, updating receive progress...');
            this.modules.uiManager.updateReceiveProgress(receivedChunks, totalChunks);
        } else {
            console.error('❌ UI Manager not available for progress updates');
        }
    }
}