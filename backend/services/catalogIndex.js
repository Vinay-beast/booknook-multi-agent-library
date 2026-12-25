const path = require('node:path');
const db = require('../config/database');
const Indexer = require('./bookIndexingAgent');

async function extractPages(buffer) {
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const standardFontDataUrl = path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts') + '/';
    const task = getDocument({ data: new Uint8Array(buffer), standardFontDataUrl });
    try {
        const pdf = await task.promise;
        const pages = [];
        for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i);
            const content = await page.getTextContent();
            const text = content.items.map(item => item.str).join(' ').trim();
            if (text) pages.push({ pageNumber: i, text });
            page.cleanup();
        }
        return pages;
    } finally { await task.destroy(); }
}

// Only the current upload may replace pages. Never enumerate old storage containers.
async function indexUpload(book, url, buffer) {
    const name = book.title + ' by ' + book.author;
    let pages = await extractPages(buffer).catch(() => []);
    let azure;
    try {
        if (Indexer.configured()) azure = new Indexer();
    } catch { /* PostgreSQL works without Azure Search. */ }
    if (!pages.length && azure) pages = await azure.extractTextFromPDF(url, name);
    if (!pages.length) return { pages: 0, azure: false };

    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();
        const [rows] = await conn.query('SELECT id FROM books WHERE id=? AND content_url=? FOR UPDATE', [book.id, url]);
        if (!rows.length) { await conn.rollback(); return { pages: 0, superseded: true }; }
        await conn.query('DELETE FROM book_pages WHERE book_id=?', [book.id]);
        for (let i = 0; i < pages.length; i += 50) {
            const batch = pages.slice(i, i + 50);
            await conn.query('INSERT INTO book_pages(book_id,page_number,content) SELECT ?, * FROM unnest(?::int[],?::text[]) RETURNING book_id',
                [book.id, batch.map(p => p.pageNumber), batch.map(p => p.text.replace(/\0/g, ''))]);
        }
        await conn.commit();
    } catch (error) {
        await conn.rollback();
        throw error;
    } finally { conn.release(); }
    let indexed = false;
    if (azure) {
        try {
            const chunks = azure.chunkText(pages, name);
            if (chunks.length) {
                try { await azure.searchIndexClient.getIndex(azure.indexName); }
                catch (err) {
                    if (err.statusCode !== 404) throw err;
                    await azure.createSearchIndex(false);
                }
                indexed = await azure.pushToSearchIndex(chunks);
            }
        } catch { /* Keep the PostgreSQL copy if the remote service is unavailable. */ }
    }
    return { pages: pages.length, azure: indexed };
}

module.exports = { extractPages, indexUpload };
