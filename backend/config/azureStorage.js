const { BlobServiceClient, StorageSharedKeyCredential } = require('@azure/storage-blob');
const { randomUUID } = require('node:crypto');

let storage;
function getStorage() {
    if (storage) return storage;
    const { AZURE_STORAGE_CONNECTION_STRING: connection, AZURE_STORAGE_ACCOUNT_NAME: name,
        AZURE_STORAGE_ACCOUNT_KEY: key } = process.env;
    if (connection) storage = BlobServiceClient.fromConnectionString(connection);
    else if (name && key) {
        storage = new BlobServiceClient(`https://${name}.blob.core.windows.net`, new StorageSharedKeyCredential(name, key));
    } else throw new Error('Azure Storage credentials not provided');
    return storage;
}

async function upload(container, buffer, filename, mimeType, prefix = '') {
    const extension = filename.match(/\.[a-z0-9]+$/i)?.[0] || '';
    const blob = getStorage().getContainerClient(container)
        .getBlockBlobClient(`${prefix}${randomUUID()}${extension}`);
    const blobHTTPHeaders = { blobContentType: mimeType };
    if (container === 'book-covers') blobHTTPHeaders.blobCacheControl = 'public, max-age=31536000, immutable';
    await blob.upload(buffer, buffer.length, { blobHTTPHeaders });
    return blob.url;
}

module.exports = {
    uploadBookContent: (...args) => upload('book-content', ...args),
    uploadBookCover: (...args) => upload('book-covers', ...args),
    uploadBookSample: (...args) => upload('book-samples', ...args),
    uploadProfilePicture(buffer, mimeType, userId) {
        return upload('profile-pictures', buffer, 'avatar.' + mimeType.split('/')[1], mimeType, `${userId}/`);
    },
    async deleteProfilePicture(url, userId) {
        // Only clean up files created for this account. External avatars and legacy URLs have no owner prefix.
        if (!url.includes(`/profile-pictures/${userId}/`)) return;
        const container = getStorage().getContainerClient('profile-pictures');
        const prefix = `${container.url}/${userId}/`;
        if (!url.startsWith(prefix)) return;
        const name = url.slice(prefix.length);
        if (/^[a-f0-9-]+\.(png|jpeg|webp|gif)$/i.test(name)) {
            await container.getBlockBlobClient(`${userId}/${name}`).deleteIfExists();
        }
    }
};
