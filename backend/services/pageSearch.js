const { SearchClient, AzureKeyCredential } = require('@azure/search-documents');
const { DocumentAnalysisClient } = require('@azure/ai-form-recognizer');
const pool = require('../config/database');
const groq = require('./groqClient');

const tokens = text => (text || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
const keywords = text => [...new Set(tokens(text).filter(w => w.length >= 4))].slice(0, 48);
const fields = 'b.id,b.title,b.author,b.price,b.stock,b.image_url,b.google_books_id,b.description';

let worker, idle, queued = 0;
let tail = Promise.resolve();

async function recognize(buffer) {
    clearTimeout(idle);
    let timeout;
    try {
        if (!worker) {
            const { createWorker } = require('tesseract.js');
            const { langPath } = require('@tesseract.js-data/eng');
            worker = await createWorker('eng', 1, { langPath, cacheMethod: 'none', errorHandler: () => {} });
        }
        const result = await Promise.race([
            worker.recognize(buffer),
            new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('OCR timeout')), 25000); })
        ]);
        return result.data.text.trim();
    } catch (error) {
        await worker?.terminate().catch(() => {});
        worker = null;
        throw error;
    } finally {
        clearTimeout(timeout);
        idle = setTimeout(() => {
            worker?.terminate().catch(() => {});
            worker = null;
        }, 60000);
        idle.unref();
    }
}

async function localOCR(buffer) {
    if (queued >= 3) throw Object.assign(new Error('OCR busy. Retry shortly.'), { code: 'OCR_BUSY' });
    queued++;
    const task = tail.then(() => recognize(buffer));
    tail = task.catch(() => {});
    try { return await task; }
    finally { queued--; }
}

async function readPage(buffer) {
    const env = process.env;
    if (env.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT && env.AZURE_DOCUMENT_INTELLIGENCE_KEY) {
        try {
            const client = new DocumentAnalysisClient(env.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT,
                new AzureKeyCredential(env.AZURE_DOCUMENT_INTELLIGENCE_KEY));
            const abortSignal = AbortSignal.timeout(15000);
            const poller = await client.beginAnalyzeDocument('prebuilt-read', buffer, { abortSignal });
            const result = await poller.pollUntilDone({ abortSignal });
            const text = result.content || result.pages?.flatMap(p => p.lines?.map(l => l.content)).join('\n');
            if (text?.trim()) return { text: text.trim(), source: 'Azure OCR' };
        } catch { /* Try bundled English OCR below. */ }
    }
    return { text: await localOCR(buffer), source: 'Tesseract' };
}

function overlaps(text, content) {
    const words = keywords(text);
    const candidate = new Set(tokens(content));
    const hits = words.filter(word => candidate.has(word)).length;
    return hits >= 4 && hits / words.length >= 0.45;
}

async function azureMatch(text) {
    const env = process.env;
    if (!env.AZURE_SEARCH_ENDPOINT || !env.AZURE_SEARCH_KEY) throw new Error('Azure Search unconfigured');
    const client = new SearchClient(env.AZURE_SEARCH_ENDPOINT, 'book-pages-index',
        new AzureKeyCredential(env.AZURE_SEARCH_KEY));
    const result = await client.search(keywords(text).join(' '), {
        top: 5, select: ['bookName', 'pageNumber', 'content'], abortSignal: AbortSignal.timeout(6000)
    });
    for await (const { document } of result.results) {
        if (!overlaps(text, document.content)) continue;
        const [books] = await pool.query('SELECT ' + fields + " FROM books b WHERE lower(b.title)=lower(?) OR lower(b.title || ' by ' || b.author)=lower(?) LIMIT 2",
            [document.bookName, document.bookName]);
        if (books.length === 1) return { book: books[0], page: document.pageNumber };
    }
    return null;
}

async function postgresMatch(text) {
    const words = keywords(text);
    if (words.length >= 4) {
        const [pages] = await pool.query('SELECT ' + fields + ', p.page_number,p.content FROM book_pages p JOIN books b ON b.id=p.book_id ' +
            "CROSS JOIN to_tsquery('english', ?) q WHERE p.search_vector @@ q ORDER BY ts_rank(p.search_vector,q) DESC LIMIT 5",
            [words.join(' | ')]);
        for (const { content, page_number, ...book } of pages) {
            if (overlaps(text, content)) return { book, page: page_number };
        }
    }
    const lines = text.split(/\r?\n/).map(line => line.trim().toLowerCase()).filter(Boolean).slice(0, 40);
    const [titles] = await pool.query('SELECT ' + fields + ' FROM books b WHERE lower(b.title) = ANY(?) LIMIT 2', [lines]);
    if (titles.length === 1) return { book: titles[0] };
    return null;
}

async function vision(buffer, mime, prompt) {
    const content = await groq.complete(prompt, [
        { type: 'text', text: 'Identify this book page. Respond with a JSON object.' },
        { type: 'image_url', image_url: { url: 'data:' + mime + ';base64,' + buffer.toString('base64') } }
    ], 768, { model: process.env.GROQ_VISION_MODEL || 'qwen/qwen3.8-27b' });
    return JSON.parse(content.match(/\{[\s\S]*\}/)?.[0] || '{}');
}

module.exports = { readPage, localOCR, azureMatch, postgresMatch, vision, overlaps };
