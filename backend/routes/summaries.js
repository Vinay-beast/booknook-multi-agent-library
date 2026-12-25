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

// Helper function to check book access (same as secureReader)
async function checkBookAccess(bookId, userId) {
    // Check orders (buy/rent)
    const [orders] = await pool.query(`
        SELECT o.*, oi.book_id, b.title, b.content_url, b.content_type, b.page_count, o.mode, o.rental_end
        FROM orders o
        JOIN order_items oi ON o.id = oi.order_id
        JOIN books b ON oi.book_id = b.id
        WHERE oi.book_id = ? AND o.user_id = ? AND o.payment_status = 'completed'
        ORDER BY o.created_at DESC
        LIMIT 1
    `, [bookId, userId]);

    // Check gifts
    const [gifts] = await pool.query(`
        SELECT g.*, b.title, b.content_url, b.content_type, b.page_count, 'gift' as mode, NULL as rental_end
        FROM gifts g
        JOIN books b ON b.id = g.book_id
        WHERE g.book_id = ? AND g.recipient_user_id = ?
        ORDER BY g.created_at DESC
        LIMIT 1
    `, [bookId, userId]);

    return orders.length > 0 ? orders[0] : (gifts.length > 0 ? gifts[0] : null);
}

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

        // Extract text from each page in range
        for (let pageNum = start; pageNum <= end; pageNum++) {
            const page = await pdfDoc.getPage(pageNum);
            const textContent = await page.getTextContent();
            const pageText = textContent.items.map(item => item.str).join(' ');
            fullText += `\n--- Page ${pageNum} ---\n${pageText}\n`;
        }

        trace(`✅ Extracted ${fullText.length} characters from ${end - start + 1} pages`);

        return {
            text: fullText,
            totalPages: totalPages,
            extractedPages: { start, end }
        };
    } catch (error) {
        console.error('PDF parsing error:', error.message);
        throw new Error('Failed to extract text from PDF: ' + error.message);
    } finally {
        await loadingTask?.destroy();
    }
}

// Generate summary using Gemini
async function generateSummary(text, bookTitle, pageRange) {
    const prompt = `You are a helpful book summary assistant. Please provide a comprehensive summary of the following text from the book "${bookTitle}" (${pageRange}).

Your summary should include:
1. **Main Plot/Content Summary** (2-3 paragraphs)
2. **Key Characters/Concepts** mentioned
3. **Important Events/Points** (bullet points)
4. **Themes** explored in this section

Text to summarize:
${text.substring(0, 30000)} 

Please provide a well-structured, engaging summary that captures the essence of this content.`;

    try {
        const model = genAI.getGenerativeModel({ model: process.env.GEMINI_MODEL || 'gemini-2.5-flash' });
        const result = await model.generateContent(prompt, { timeout: 30000 });
        const response = await result.response;
        return response.text();
    } catch (error) {
        console.error('Gemini summary failed', error.status || error.name);
        const result = await require('../services/groqClient').runAgent({
            systemPrompt: 'Summarize the supplied passage. Return JSON with a single summary string.'
        }, prompt.slice(0, 14000));
        if (!result.summary) throw new Error('Summary providers unavailable');
        return result.summary;
    }
}

// POST /api/summaries/generate - Generate summary for a page range
router.post('/generate', auth, async (req, res) => {
    try {
        const { bookId, startPage, endPage } = req.body;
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

        // Check rental expiry
        if (access.mode === 'rent' && access.rental_end) {
            const now = new Date();
            const expiryDate = new Date(access.rental_end);
            if (now > expiryDate) {
                return res.status(403).json({ message: 'Your rental period has expired' });
            }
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
    // Fetch PDF from Azure
    const pdfResponse = await fetch(access.content_url, { signal: AbortSignal.timeout(30000) });
    if (!pdfResponse.ok) {
        throw Object.assign(new Error('Failed to fetch book content'), { status: 404 });
    }

    const pdfBuffer = await pdfResponse.arrayBuffer();

    // Extract text from PDF
    const extracted = await extractPdfText(pdfBuffer, startPage, endPage);

    if (!extracted.text || extracted.text.trim().length < 100) {
        throw Object.assign(new Error('Could not extract enough text from PDF. The book may be scanned images.'), { status: 400 });
    }

    // Generate summary using Gemini
    const pageRange = endPage
        ? `Pages ${startPage || 1} to ${endPage}`
        : `Full book (${extracted.totalPages} pages)`;

    const summary = await generateSummary(extracted.text, access.title, pageRange);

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
