const axios = require('axios');
const fs = require('fs');
const path = require('path');

// Konfigurasi
const IPFS_BASE_URL = 'https://bafybeifltu6yajh4wl7kckcqwu5fcwvolp4foyer63ur4priqfdjsmdb3m.ipfs.w3s.link'; // Base URL IPFS
const METADATA_LIMIT = 1888; // Jumlah metadata yang akan diambil (mulai dari 1)
const OUTPUT_DIR = './nft_metadata';
const DELAY_MS = 500; // Delay antar request untuk menghindari rate limiting

class IPFSNFTFetcher {
    constructor() {
        this.metadataCollection = [];
        this.successCount = 0;
        this.failedCount = 0;
    }

    async setupDirectories() {
        const dirs = [
            OUTPUT_DIR,
            path.join(OUTPUT_DIR, 'images'),
            path.join(OUTPUT_DIR, 'json'),
            path.join(OUTPUT_DIR, 'json_original')
        ];

        for (const dir of dirs) {
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
        }
    }

    convertIPFSUrl(url) {
        if (url.startsWith('ipfs://')) {
            // Konversi URL IPFS ke HTTP gateway
            // Menggunakan gateway yang lebih reliable
            return url.replace('ipfs://', 'https://gateway.pinata.cloud/ipfs/');
        }
        return url;
    }

    async downloadImage(imageUrl, filename) {
        // Daftar gateway IPFS alternatif untuk fallback
        const ipfsGateways = [
            'https://gateway.pinata.cloud/ipfs/',
            'https://cloudflare-ipfs.com/ipfs/',
            'https://dweb.link/ipfs/',
            'https://ipfs.filebase.io/ipfs/',
            'https://4everland.io/ipfs/',
            'https://w3s.link/ipfs/'
        ];
        
        let imageUrlToTry = this.convertIPFSUrl(imageUrl);
        
        // Jika masih menggunakan ipfs.io, coba gateway alternatif
        if (imageUrlToTry.includes('ipfs.io/ipfs/')) {
            const ipfsHash = imageUrlToTry.replace('https://ipfs.io/ipfs/', '');
            
            for (const gateway of ipfsGateways) {
                try {
                    console.log(`  Trying gateway: ${gateway}${ipfsHash}`);
                    
                    const response = await axios.get(gateway + ipfsHash, { 
                        responseType: 'arraybuffer',
                        timeout: 15000, // 15 detik timeout
                        headers: {
                            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                        }
                    });
                    
                    const imagePath = path.join(OUTPUT_DIR, 'images', `${filename}.png`);
                    fs.writeFileSync(imagePath, response.data);
                    console.log(`  ✓ Image saved: ${filename}.png (via ${gateway})`);
                    return true;
                } catch (error) {
                    console.log(`  ✗ Failed with ${gateway}: ${error.message}`);
                    continue;
                }
            }
        } else {
            // URL sudah dalam bentuk HTTP normal
            try {
                console.log(`  Downloading image from: ${imageUrlToTry}`);
                
                const response = await axios.get(imageUrlToTry, { 
                    responseType: 'arraybuffer',
                    timeout: 15000,
                    headers: {
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                    }
                });
                
                const imagePath = path.join(OUTPUT_DIR, 'images', `${filename}.png`);
                fs.writeFileSync(imagePath, response.data);
                console.log(`  ✓ Image saved: ${filename}.png`);
                return true;
            } catch (error) {
                console.error(`  ✗ Error downloading image ${filename}:`, error.message);
            }
        }
        
        console.error(`  ✗ All gateways failed for image ${filename}`);
        return false;
    }

    async fetchMetadata(tokenId) {
        try {
            const metadataUrl = `${IPFS_BASE_URL}/${tokenId}`;
            console.log(`Fetching metadata #${tokenId} from: ${metadataUrl}`);
            
            const response = await axios.get(metadataUrl, {
                timeout: 10000 // 10 detik timeout
            });
            
            const metadata = response.data;
            
            // Validasi struktur metadata
            if (!metadata || typeof metadata !== 'object') {
                throw new Error('Invalid metadata structure');
            }
            
            // Sanitasi nama file
            const tokenName = metadata.name || `Token_${tokenId}`;
            const sanitizedName = tokenName.replace(/[^a-zA-Z0-9]/g, '_');
            
            // Simpan metadata asli ke json_original (sama seperti script sebelumnya)
            const originalJsonPath = path.join(OUTPUT_DIR, 'json_original', `${sanitizedName}.json`);
            fs.writeFileSync(originalJsonPath, JSON.stringify(metadata, null, 2));
            
            // Buat struktur metadata yang disederhanakan untuk json folder (mirip onchain metadata dari script sebelumnya)
            const processedMetadata = {
                name: metadata.name || 'Unknown',
                tokenId: tokenId,
                image: metadata.image || null,
                description: metadata.description || '',
                attributes: metadata.attributes || [],
                compiler: metadata.compiler || null,
                metadataUri: metadataUrl
            };
            
            // Simpan metadata yang diproses ke json folder
            const jsonPath = path.join(OUTPUT_DIR, 'json', `${sanitizedName}.json`);
            fs.writeFileSync(jsonPath, JSON.stringify(processedMetadata, null, 2));
            
            // Download gambar jika ada
            let imageDownloaded = false;
            if (metadata.image) {
                imageDownloaded = await this.downloadImage(metadata.image, sanitizedName);
            }
            
            // Tambahkan ke koleksi metadata (sama seperti script sebelumnya)
            this.metadataCollection.push({
                name: metadata.name || 'Unknown',
                img: metadata.image || null,
                json: metadataUrl,
                mint: tokenId.toString()
            });
            
            console.log(`  ✓ Successfully processed: ${tokenName}`);
            this.successCount++;
            
            return metadata;
        } catch (error) {
            console.error(`  ✗ Error fetching metadata #${tokenId}:`, error.message);
            this.failedCount++;
            return null;
        }
    }

    saveMetadataCollection() {
        try {
            // Simpan metadata.json (sama seperti script sebelumnya)
            const metadataPath = path.join(OUTPUT_DIR, 'metadata.json');
            fs.writeFileSync(metadataPath, JSON.stringify(this.metadataCollection, null, 2));
            console.log(`\n✓ Saved metadata collection to metadata.json`);
            
        } catch (error) {
            console.error('Error saving metadata collection:', error.message);
        }
    }

    async fetchAllMetadata() {
        try {
            await this.setupDirectories();
            
            console.log(`\nStarting to fetch ${METADATA_LIMIT} NFT metadata from IPFS...`);
            console.log(`Base URL: ${IPFS_BASE_URL}`);
            console.log('='.repeat(60));
            
            // Loop untuk mengambil metadata dari 1 sampai METADATA_LIMIT
            for (let tokenId = 1; tokenId <= METADATA_LIMIT; tokenId++) {
                console.log(`\nProcessing ${tokenId}/${METADATA_LIMIT}:`);
                
                await this.fetchMetadata(tokenId);
                
                // Delay antar request
                await new Promise(resolve => setTimeout(resolve, DELAY_MS));
            }
            
            // Simpan hasil akhir
            this.saveMetadataCollection();
            
            // Tampilkan statistik
            console.log('\n' + '='.repeat(60));
            console.log('PROCESSING COMPLETED!');
            console.log(`Total Attempted: ${METADATA_LIMIT}`);
            console.log(`Successful: ${this.successCount}`);
            console.log(`Failed: ${this.failedCount}`);
            console.log(`Success Rate: ${((this.successCount / METADATA_LIMIT) * 100).toFixed(2)}%`);
            console.log(`\nFinished! Total NFTs processed: ${this.successCount}`);
            console.log('\nFiles saved in:', path.resolve(OUTPUT_DIR));
            console.log('- metadata.json: Complete metadata collection');
            console.log('- json/: Processed metadata files');
            console.log('- json_original/: Original metadata from IPFS');
            console.log('- images/: Downloaded NFT images');
            
        } catch (error) {
            console.error('Error in main process:', error);
        }
    }
}

async function main() {
    try {
        if (!IPFS_BASE_URL) {
            console.error('Please set IPFS_BASE_URL!');
            return;
        }
        
        if (METADATA_LIMIT <= 0) {
            console.error('METADATA_LIMIT must be greater than 0!');
            return;
        }
        
        console.log('Configuration:');
        console.log(`IPFS Base URL: ${IPFS_BASE_URL}`);
        console.log(`Metadata Limit: ${METADATA_LIMIT}`);
        console.log(`Output Directory: ${path.resolve(OUTPUT_DIR)}`);
        console.log(`Delay between requests: ${DELAY_MS}ms`);
        
        const fetcher = new IPFSNFTFetcher();
        console.log('\nStarting to download NFT metadata and images from IPFS...\n');
        await fetcher.fetchAllMetadata();
        
    } catch (error) {
        console.error('Error in main process:', error);
    }
}

// Jalankan script
main();