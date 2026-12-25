const path = require('node:path');
const db = require('../config/database');
const Indexer = require('./bookIndexingAgent');

// Render one scanned page at a time. Bound the bitmap size even for oversized scans.
async function scanPage(pdf, page) {
    const { width, height } = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(3, 2000 / Math.max(width, height)) });
    const surface = pdf.canvasFactory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
    try {
        await page.render({ canvasContext: surface.context, viewport }).promise;
        return await require('./pageSearch').localOCR(surface.canvas.toBuffer('image/png'));
    } finally {
        pdf.canvasFactory.destroy(surface);
    }
}

async function extractPages(buffer, metadata = {}, renew) {
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const standardFontDataUrl = path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts') + '/';
    const task = getDocument({ data: new Uint8Array(buffer), standardFontDataUrl });
    try {
        const pdf = await task.promise;
        metadata.count = pdf.numPages;
        const pages = [];
        for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i);
            try {
                const content = await page.getTextContent();
                const embedded = content.items.map(item => item.str).join(' ').trim();
                const text = embedded || await scanPage(pdf, page);
                if (text) pages.push({ pageNumber: i, text });
            } finally { page.cleanup(); }
            if (renew) await renew();
        }
        return pages;
    } finally { await task.destroy(); }
}

// Only the current upload may replace pages. Never enumerate old storage containers.
async function indexUpload(book, url, buffer, renew) {
    const name = book.title + ' by ' + book.author;
    const metadata = {};
    let pages;
    try { pages = await extractPages(buffer, metadata, renew); }
    catch (error) {
        if (error.code === 'SUPERSEDED' || !Indexer.configured()) throw error;
        pages = [];
    }
    let azure;
    try {
        if (Indexer.configured()) azure = new Indexer();
    } catch { /* PostgreSQL works without Azure Search. */ }
    if (!pages.length && azure) pages = await azure.extractTextFromPDF(url, name, true);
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
        if (metadata.count) await conn.query('UPDATE books SET page_count=? WHERE id=?', [metadata.count, book.id]);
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
