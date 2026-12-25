const trace = require('../services/log');
const pageSearch = require('../services/pageSearch');
const router = require('express').Router();
const multer = require('multer');
const groq = require('../services/groqClient');
const pool = require('../config/database');

// Multer config for image uploads
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max
    fileFilter: (req, file, cb) => {
        const allowedTypes = ['image/jpeg', 'image/png', 'image/jpg', 'image/webp'];
        if (allowedTypes.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error('Only JPEG, PNG, and WebP images are allowed'));
        }
    }
});

const AGENTS = {
    OCR: {
        name: '🖼️ OCR Agent',
        role: 'Read a page with Azure or local English OCR'
    },
    PAGE_INDEX: { name: 'Page index', role: 'Search Azure AI Search and PostgreSQL before guessing' },
    BOOK_IDENTIFIER: {
        name: '📚 Book Identifier Agent',
        role: 'Identify the book from extracted text',
        systemPrompt: `You are a Book Identification Expert. Your job is to identify which book a text excerpt belongs to.

Given OCR-extracted text from a book page, identify:
1. book_title: The most likely book title (be specific, use the exact common title)
2. author: The author's name if you can determine it
3. confidence: How confident you are (0-100)
4. reasoning: Brief explanation of why you think this is the book

Consider:
- Writing style and tone
- Key phrases, terms, or concepts
- Character names or story elements
- Famous quotes or passages you recognize
- Genre indicators

IMPORTANT: Return the EXACT book title as it would appear in a bookstore or database.
For example: "Rich Dad Poor Dad" not "Rich Dad, Poor Dad" or "RICH DAD POOR DAD"

RESPOND ONLY WITH VALID JSON:
{"book_title": "...", "author": "...", "confidence": 85, "reasoning": "..."}`
    },
    RESPONSE: {
        name: 'Search result',
        role: 'Report the source, catalog availability and matched page'
    }
};

// ============================================
// GROQ API HELPER
// ============================================

async function callGroqAgent(agentType, userMessage, context = '') {
    return groq.runAgent(AGENTS[agentType], userMessage, context, '');
}

// ============================================
// DATABASE SEARCH - Find matching book
// ============================================

async function runBookSearchPipeline(buffer, mime) {
    const started = Date.now();
    const insights = {};
    const read = await pageSearch.readPage(buffer).catch(error => {
        if (error.code === 'OCR_BUSY') throw error;
        return { text: '', source: 'unavailable' };
    });
    insights.ocr = { agent: read.source, wordCount: read.text.split(/\s+/).filter(Boolean).length };
    let match, source, guess;
    if (read.text) {
        for (const [name, find] of [['Azure AI Search', pageSearch.azureMatch], ['PostgreSQL', pageSearch.postgresMatch]]) {
            try {
                match = await find(read.text);
                insights[name] = match ? 'matched' : 'no match';
                if (match) { source = name; break; }
            } catch { insights[name] = 'unavailable'; }
        }
    }
    if (!match) {
        source = read.text ? 'Groq text' : 'Groq vision';
        try {
            guess = read.text
                ? await callGroqAgent('BOOK_IDENTIFIER', read.text.slice(0, 4000))
                : await pageSearch.vision(buffer, mime, AGENTS.BOOK_IDENTIFIER.systemPrompt);
        } catch {
            return { success: false, found: false, agentInsights: insights,
                message: 'No verified page match. The AI fallback is unavailable. Try a clearer page or search by title.' };
        }
        if (typeof guess.book_title === 'string' && guess.book_title.trim()) {
            const [rows] = await pool.query(
                'SELECT id,title,author,price,stock,image_url,google_books_id,description FROM books WHERE lower(title)=lower(?) LIMIT 2',
                [guess.book_title.trim()]);
            const book = rows.length === 1 ? rows[0] : rows.find(b => b.author.toLowerCase() === guess.author?.toLowerCase());
            if (book) match = { book };
        }
    }
    const book = match?.book;
    const title = book?.title || guess?.book_title;
    const message = guess ? (title ? 'AI suggestion: ' + title : 'No confident identification.') : 'Matched an indexed page or catalog title.';
    return {
        success: true, found: !!book, agentInsights: insights, processingTimeMs: Date.now() - started,
        result: {
            source, page: match?.page, identifiedTitle: title, identifiedAuthor: book?.author || guess?.author,
            confidence: guess?.confidence, reasoning: guess?.reasoning, book, message
        }
    };
}

// ============================================
// API ROUTES
// ============================================

/**
 * POST /api/book-search/image
 * Upload an image and find which book it belongs to
 */
router.post('/image', upload.single('image'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                error: 'No image uploaded'
            });
        }

        trace(`📸 Received image: ${req.file.originalname} (${req.file.size} bytes)`);

        const result = await runBookSearchPipeline(req.file.buffer, req.file.mimetype);
        res.json(result);

    } catch (error) {
        if (error.code === 'OCR_BUSY') return res.status(503).json({ success: false, message: error.message });
        console.error('Book search error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

/**
 * GET /api/book-search/status
 * Check if the service is ready
 */
router.get('/status', async (req, res) => {
    try {
        // Check database connection
        const [rows] = await pool.query('SELECT COUNT(*) as count FROM books');

        res.json({
            status: 'ready',
            booksInDatabase: rows[0].count,
            services: {
                documentIntelligence: !!process.env.AZURE_DOCUMENT_INTELLIGENCE_KEY,
                groq: !!process.env.GROQ_API_KEY,
                database: true
            }
        });
    } catch (error) {
        res.json({
            status: 'error',
            error: error.message,
            services: {
                documentIntelligence: !!process.env.AZURE_DOCUMENT_INTELLIGENCE_KEY,
                groq: !!process.env.GROQ_API_KEY,
                database: false
            }
        });
    }
});

/**
 * GET /api/book-search/test
 * Test endpoint
 */
router.get('/test', (req, res) => {
    res.json({
        message: 'Book Search API is running',
        agents: Object.keys(AGENTS).map(key => ({
            name: AGENTS[key].name,
            role: AGENTS[key].role
        }))
    });
});

module.exports = router;
