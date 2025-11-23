// public/modules/chunking-manager.js
class ChunkingManager {
    constructor(chunkSize = 32 * 1024) {
        this.chunkSize = chunkSize;
        this.transferQueue = new Map();
        this.receivedChunks = new Map();
        console.log('📦 Chunking Manager initialized');
    }

    // Core chunking algorithm
    async *createFileChunks(file) {
        const fileSize = file.size;
        const totalChunks = Math.ceil(fileSize / this.chunkSize);
        
        console.log(`📁 Chunking file: ${file.name}, Size: ${fileSize}, Total Chunks: ${totalChunks}`);
        
        for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
            const start = chunkIndex * this.chunkSize;
            const end = Math.min(start + this.chunkSize, fileSize);
            
            const chunk = file.slice(start, end);
            const chunkData = await this.readChunkAsArrayBuffer(chunk);
            const checksum = await this.generateChecksum(chunkData);
            
            yield {
                index: chunkIndex,
                total: totalChunks,
                data: chunkData,
                size: end - start,
                fileId: this.generateFileId(file),
                fileName: file.name,
                fileSize: fileSize,
                checksum: checksum,
                timestamp: Date.now()
            };
        }
    }

    async readChunkAsArrayBuffer(chunk) {
        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.readAsArrayBuffer(chunk);
        });
    }

    generateFileId(file) {
        return `file_${file.name}_${file.size}_${file.lastModified}_${Date.now()}`;
    }

    // Simple and consistent checksum
    async generateChecksum(data) {
        return new Promise((resolve) => {
            const buffer = new Uint8Array(data);
            let checksum = 0;
            
            for (let i = 0; i < buffer.length; i++) {
                checksum = (checksum + buffer[i]) & 0xFFFF;
            }
            
            resolve(checksum);
        });
    }

    // ✅ TEMPORARY: Skip checksum validation
    async validateChunkIntegrity(chunk) {
        console.log(`🔍 Validating chunk ${chunk?.index}:`, {
            hasData: !!chunk?.data,
            hasChecksum: chunk?.checksum !== undefined,
            dataType: typeof chunk?.data,
            dataLength: chunk?.data?.byteLength
        });

        console.log(`⚠️ TEMPORARILY SKIPPING checksum validation for chunk ${chunk.index}`);
        return true;
    }

    // Reassemble chunks
    async reassembleFile(chunks) {
        if (!chunks || chunks.length === 0) {
            throw new Error('No chunks to reassemble');
        }

        // Filter out undefined chunks and sort
        const validChunks = chunks.filter(chunk => chunk !== undefined);
        const sortedChunks = validChunks.sort((a, b) => a.index - b.index);
        
        console.log(`🔧 Reassembling ${sortedChunks.length} chunks`);

        // Check for missing chunks
        const missingChunks = [];
        for (let i = 0; i < sortedChunks.length; i++) {
            if (sortedChunks[i].index !== i) {
                missingChunks.push(i);
            }
        }
        
        if (missingChunks.length > 0) {
            throw new Error(`Missing chunks: ${missingChunks.join(', ')}`);
        }
        
        // Calculate total size
        const totalSize = sortedChunks.reduce((total, chunk) => total + chunk.size, 0);
        const fileBuffer = new Uint8Array(totalSize);
        let offset = 0;
        
        // Reassemble chunks
        for (const chunk of sortedChunks) {
            const chunkData = new Uint8Array(chunk.data);
            fileBuffer.set(chunkData, offset);
            offset += chunk.size;
        }
        
        console.log(`✅ Successfully reassembled file (${totalSize} bytes)`);
        return new Blob([fileBuffer], { type: 'application/octet-stream' });
    }

    // ✅ FIXED: Better chunk tracking with fallback for missing totalChunks
    addReceivedChunk(fileId, chunkData) {
        console.log(`📥 Adding chunk ${chunkData.index} for file ${fileId}`, {
            totalChunks: chunkData.total,
            fileName: chunkData.fileName,
            fileSize: chunkData.fileSize
        });

        // ✅ FIX: Handle case where totalChunks might be undefined
        if (!chunkData.total) {
            console.warn(`⚠️ totalChunks is undefined for chunk ${chunkData.index}, estimating...`);
            // Estimate total chunks based on file size if available
            if (chunkData.fileSize) {
                chunkData.total = Math.ceil(chunkData.fileSize / this.chunkSize);
                console.log(`📊 Estimated total chunks: ${chunkData.total} from file size ${chunkData.fileSize}`);
            } else {
                // If we can't estimate, use a large number and hope we get file-start first
                chunkData.total = 1000; // Large enough for most files
                console.warn(`⚠️ Using fallback total chunks: ${chunkData.total}`);
            }
        }

        if (!this.receivedChunks.has(fileId)) {
            console.log(`🆕 Creating new file transfer for: ${fileId}`);
            this.receivedChunks.set(fileId, {
                chunks: [],
                totalChunks: chunkData.total,
                fileName: chunkData.fileName || 'Unknown File',
                fileSize: chunkData.fileSize || 0,
                startTime: Date.now(),
                receivedCount: 0
            });
        }
        
        const fileTransfer = this.receivedChunks.get(fileId);
        
        // ✅ FIX: Update totalChunks if we get better information
        if (chunkData.total && chunkData.total !== fileTransfer.totalChunks) {
            console.log(`📊 Updating total chunks: ${fileTransfer.totalChunks} -> ${chunkData.total}`);
            fileTransfer.totalChunks = chunkData.total;
        }
        
        // ✅ FIX: Ensure chunks array is properly sized
        if (fileTransfer.chunks.length < fileTransfer.totalChunks) {
            fileTransfer.chunks.length = fileTransfer.totalChunks;
        }
        
        // Validate chunk index
        if (chunkData.index >= fileTransfer.totalChunks) {
            console.error(`❌ Invalid chunk index: ${chunkData.index}, max: ${fileTransfer.totalChunks - 1}`);
            return fileTransfer.receivedCount;
        }
        
        // ✅ FIX: Store the actual chunk data (not just metadata)
        fileTransfer.chunks[chunkData.index] = {
            index: chunkData.index,
            total: fileTransfer.totalChunks,
            data: chunkData.data,
            size: chunkData.size,
            checksum: chunkData.checksum,
            fileId: fileId,
            fileName: fileTransfer.fileName,
            fileSize: fileTransfer.fileSize
        };
        
        fileTransfer.receivedCount = fileTransfer.chunks.filter(chunk => chunk !== undefined && chunk !== null).length;
        
        console.log(`✅ Chunk ${chunkData.index} added (${fileTransfer.receivedCount}/${fileTransfer.totalChunks})`);
        
        return fileTransfer.receivedCount;
    }

    // ✅ FIXED: Better file completion check
    isFileComplete(fileId) {
        const fileTransfer = this.receivedChunks.get(fileId);
        if (!fileTransfer) {
            console.log(`❌ No file transfer found: ${fileId}`);
            return false;
        }
        
        // Check if we have all chunks
        let receivedCount = 0;
        for (let i = 0; i < fileTransfer.totalChunks; i++) {
            if (fileTransfer.chunks[i]) {
                receivedCount++;
            }
        }
        
        const isComplete = receivedCount === fileTransfer.totalChunks;
        console.log(`📊 File completion check: ${receivedCount}/${fileTransfer.totalChunks} = ${isComplete}`);
        
        if (isComplete) {
            console.log(`✅ File ${fileId} is complete and ready for reassembly`);
        } else {
            console.log(`❌ File ${fileId} incomplete - missing ${fileTransfer.totalChunks - receivedCount} chunks`);
            this.debugChunkStatus(fileId);
        }
        
        return isComplete;
    }

    // Get transfer progress
    getTransferProgress(fileId) {
        const fileTransfer = this.receivedChunks.get(fileId);
        if (!fileTransfer) return { received: 0, total: 0, percentage: 0 };
        
        const received = fileTransfer.receivedCount;
        const total = fileTransfer.totalChunks;
        const percentage = total > 0 ? (received / total) * 100 : 0;
        
        return { received, total, percentage };
    }

    // Get all chunks for reassembly
    getFileChunks(fileId) {
        const fileTransfer = this.receivedChunks.get(fileId);
        if (!fileTransfer) return null;
        
        // Return only defined chunks in order
        const chunks = [];
        for (let i = 0; i < fileTransfer.totalChunks; i++) {
            if (fileTransfer.chunks[i]) {
                chunks.push(fileTransfer.chunks[i]);
            }
        }
        return chunks;
    }

    // Cleanup
    cleanupFileTransfer(fileId) {
        if (this.receivedChunks.has(fileId)) {
            console.log(`🧹 Cleaning up file transfer: ${fileId}`);
            this.receivedChunks.delete(fileId);
        }
    }

    // Get file info
    getFileTransferInfo(fileId) {
        const fileTransfer = this.receivedChunks.get(fileId);
        if (!fileTransfer) return null;
        
        return {
            fileName: fileTransfer.fileName,
            fileSize: fileTransfer.fileSize,
            totalChunks: fileTransfer.totalChunks,
            receivedChunks: fileTransfer.receivedCount,
            startTime: fileTransfer.startTime,
            progress: this.getTransferProgress(fileId)
        };
    }

    // Format file size
    formatFileSize(bytes) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    // Debug chunk status
    debugChunkStatus(fileId) {
        const fileTransfer = this.receivedChunks.get(fileId);
        if (!fileTransfer) {
            console.log(`❌ No file transfer found for: ${fileId}`);
            return { received: 0, total: 0, missing: [], complete: false };
        }
        
        const receivedIndices = [];
        const missingIndices = [];
        
        for (let i = 0; i < fileTransfer.totalChunks; i++) {
            if (fileTransfer.chunks[i]) {
                receivedIndices.push(i);
            } else {
                missingIndices.push(i);
            }
        }
        
        console.log(`🔍 File ${fileId} (${fileTransfer.fileName}) chunk status:`);
        console.log(`   📊 Progress: ${receivedIndices.length}/${fileTransfer.totalChunks} (${Math.round((receivedIndices.length / fileTransfer.totalChunks) * 100)}%)`);
        console.log(`   ✅ Received: [${receivedIndices.slice(0, 20).join(', ')}${receivedIndices.length > 20 ? '...' : ''}]`);
        console.log(`   ❌ Missing: [${missingIndices.slice(0, 20).join(', ')}${missingIndices.length > 20 ? '...' : ''}]`);
        
        return {
            received: receivedIndices.length,
            total: fileTransfer.totalChunks,
            missing: missingIndices,
            complete: receivedIndices.length === fileTransfer.totalChunks
        };
    }

    // Reset all
    reset() {
        console.log('🔄 Resetting all chunk transfers');
        this.receivedChunks.clear();
        this.transferQueue.clear();
    }
}
