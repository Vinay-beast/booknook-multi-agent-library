const trace = require('../services/log');
const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const pool = require('../config/database');
const { GoogleGenerativeAI } = require('@google/generative-ai');

// Initialize Gemini AI
const path = require('node:path');
const standardFontDataUrl = path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts') + '/';
const NodeCache = require('node-cache');
const summaries = new NodeCache({ stdTTL: 600, checkperiod: 60, useClones: false });
const inFlight = new Map();
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const GEMINI_CHARS = 30000;
const GROQ_CHARS = 13000;

const checkBookAccess = require('../services/bookAccess');

// Extract text from PDF using pdfjs-dist
async function extractPdfText(pdfBuffer, startPage = 1, endPage = null) {
    let loadingTask;
    try {
        // Dynamic import of pdfjs-dist (ES module)
        const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');

        trace('📖 Parsing PDF buffer of size:', pdfBuffer.byteLength);

        // Convert Buffer to Uint8Array (required by pdfjs-dist)
        const uint8Array = new Uint8Array(pdfBuffer);

        // Load the PDF document
        loadingTask = pdfjsLib.getDocument({ data: uint8Array, standardFontDataUrl });
        const pdfDoc = await loadingTask.promise;

        const totalPages = pdfDoc.numPages;
        trace(`📄 PDF has ${totalPages} pages`);

        // Determine page range
        const start = Math.max(1, startPage || 1);
        const end = Math.min(totalPages, endPage || totalPages);

        trace(`📝 Extracting text from pages ${start} to ${end}`);

        let fullText = '';
        let lastPage = start;
        // Extract text from each page in range
        for (let pageNum = start; pageNum <= end; pageNum++) {
            const page = await pdfDoc.getPage(pageNum);
            const textContent = await page.getTextContent();
            const pageText = textContent.items.map(item => item.str).join(' ');
            fullText += `\n--- Page ${pageNum} ---\n${pageText}\n`;
            page.cleanup();
            lastPage = pageNum;
            if (fullText.length >= GEMINI_CHARS) break;
        }

        trace(`Extracted ${fullText.length} characters from ${lastPage - start + 1} pages`);

        return {
            text: fullText,
            totalPages: totalPages,
            extractedPages: { start, end: lastPage }
        };
    } catch (error) {
        console.error('PDF parsing error:', error.message);
        throw new Error('Failed to extract text from PDF: ' + error.message);
    } finally {
        await loadingTask?.destroy();
    }
}

function excerpt(extracted, limit) {
    const { text, totalPages, extractedPages: { start, end } } = extracted;
    const passage = text.slice(0, limit);
    const lastMarker = [...passage.matchAll(/\n--- Page (\d+) ---\n/g)].at(-1);
    const last = lastMarker ? Number(lastMarker[1]) : end;
    const partial = text.length > limit || last < end;
    const range = !partial && start === 1 && last === totalPages
        ? `Full book (${totalPages} pages)`
        : `Pages ${start} to ${last}${partial ? ' (excerpt)' : ''}`;
    return { passage, range };
}

async function generateSummary(extracted, bookTitle) {
    const prompt = ({ passage, range }) => `You are a helpful book summary assistant. Please provide a comprehensive summary of the following text from the book "${bookTitle}" (${range}).

Your summary should include:
1. **Main Plot/Content Summary** (2-3 paragraphs)
2. **Key Characters/Concepts** mentioned
3. **Important Events/Points** (bullet points)
4. **Themes** explored in this section

Text to summarize:
${passage}

Please provide a well-structured, engaging summary that captures the essence of this content.`;

    try {
        const model = genAI.getGenerativeModel({ model: process.env.GEMINI_MODEL || 'gemini-2.5-flash' });
        const input = excerpt(extracted, GEMINI_CHARS);
        const result = await model.generateContent(prompt(input), { timeout: 30000 });
        const summary = (await result.response).text();
        if (!summary?.trim()) throw new Error('Empty summary');
        return { summary, pageRange: input.range };
    } catch (error) {
        console.error('Gemini summary failed', error.status || error.name);
        const input = excerpt(extracted, GROQ_CHARS);
        const result = await require('../services/groqClient').runAgent({
            systemPrompt: 'Summarize the supplied passage. Return JSON with a single summary string.'
        }, prompt(input));
        if (typeof result?.summary !== 'string' || !result.summary.trim()) throw new Error('Summary providers unavailable');
        return { summary: result.summary, pageRange: input.range };
    }
}

// POST /api/summaries/generate - Generate summary for a page range
router.post('/generate', auth, async (req, res) => {
    try {
        const { bookId } = req.body;
        const startPage = Number(req.body.startPage ?? 1);
        const endPage = req.body.endPage == null ? null : Number(req.body.endPage);
        if (!Number.isSafeInteger(startPage) || startPage < 1 ||
            (endPage !== null && (!Number.isSafeInteger(endPage) || endPage < startPage))) {
            return res.status(400).json({ message: 'Select a valid page range' });
        }
        const userId = req.user.userId || req.user.id;

        if (!bookId) {
            return res.status(400).json({ message: 'Book ID is required' });
        }

        trace(`📚 Summary request: bookId=${bookId}, pages ${startPage}-${endPage}, userId=${userId}`);

        // Check if user has access to the book
        const access = await checkBookAccess(bookId, userId);
        if (!access) {
            return res.status(403).json({ message: 'You do not have access to this book' });
        }

        if (!access.content_url) {
            return res.status(404).json({ message: 'Book content not available' });
        }

        // Every request must pass access and rental checks before sharing work.
        const key = JSON.stringify([bookId, access.content_url, access.title, startPage, endPage]);
        const cached = summaries.get(key);
        if (cached && req.body.refresh !== true) return res.json(cached);
        if (!inFlight.has(key)) {
            const task = buildSummary(access, bookId, startPage, endPage)
                .then(result => {
                    if (cached || summaries.getStats().keys < 100) summaries.set(key, result);
                    return result;
                })
                .finally(() => inFlight.delete(key));
            inFlight.set(key, task);
        }
        res.json(await inFlight.get(key));
    } catch (error) {
        if ([400, 404].includes(error.status)) return res.status(error.status).json({ message: error.message });
        console.error('Summary generation failed', error.name);
        res.status(500).json({ message: 'Failed to generate summary' });
    }
});

async function buildSummary(access, bookId, startPage, endPage) {
    const start = Number(startPage || 1);
    const end = Number(endPage || access.page_count);
    let extracted;
    if (Number.isInteger(end) && end >= start && end - start < 100) {
        const [pages] = await pool.query(`SELECT p.page_number,p.content FROM book_pages p
            JOIN books b ON b.id=p.book_id WHERE p.book_id=? AND b.content_url=?
            AND p.page_number BETWEEN ? AND ? ORDER BY p.page_number`,
            [bookId, access.content_url, start, end]);
        if (pages.length === end - start + 1 && pages.every((p, i) => p.page_number === start + i && p.content)) {
            extracted = { text: pages.map(p => `\n--- Page ${p.page_number} ---\n${p.content}\n`).join(''),
                totalPages: access.page_count || end, extractedPages: { start, end } };
        }
    }
    if (!extracted) {
        const response = await fetch(access.content_url, { signal: AbortSignal.timeout(30000) });
        if (!response.ok) throw Object.assign(new Error('Failed to fetch book content'), { status: 404 });
        extracted = await extractPdfText(await response.arrayBuffer(), startPage, endPage);
    }

    if (!extracted.text || extracted.text.replace(/\n--- Page \d+ ---\n/g, '').trim().length < 100) {
        throw Object.assign(new Error('Could not extract enough text from PDF. The book may be scanned images.'), { status: 400 });
    }

    const { summary, pageRange } = await generateSummary(extracted, access.title);

    return {
        success: true,
        bookId,
        bookTitle: access.title,
        pageRange,
        totalPages: extracted.totalPages,
        summary
    };
}

// GET /api/summaries/book-info/:bookId - Get book info for summary UI
router.get('/book-info/:bookId', auth, async (req, res) => {
    try {
        const { bookId } = req.params;
        const userId = req.user.userId || req.user.id;

        const access = await checkBookAccess(bookId, userId);
        if (!access) {
            return res.status(403).json({ message: 'You do not have access to this book' });
        }

        res.json({
            bookId,
            title: access.title,
            totalPages: access.page_count || 'Unknown',
            hasAccess: true
        });

    } catch (error) {
        console.error('Book info error:', error);
        res.status(500).json({ message: 'Failed to get book info' });
    }
});

module.exports = router;
