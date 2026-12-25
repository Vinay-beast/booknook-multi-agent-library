const { randomUUID } = require('node:crypto');
const router = require('express').Router();
const pool = require('../config/database');
const auth = require('../middleware/auth');
const adminOnly = require('../middleware/admin');

// Google Books API base URL (no API key needed for basic search)
const GOOGLE_BOOKS_API = 'https://www.googleapis.com/books/v1/volumes';

// Helper function to fetch from Google Books API
async function fetchGoogleBooks(query, maxResults = 20) {
    const url = new URL(GOOGLE_BOOKS_API);
    url.search = new URLSearchParams({ q: query, maxResults, printType: 'books' });
    return requestBooks(url);
}

async function requestBooks(url) {
    if (process.env.GOOGLE_BOOKS_API_KEY) url.searchParams.set('key', process.env.GOOGLE_BOOKS_API_KEY);
    const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!response.ok) {
        const error = new Error('Google Books returned HTTP ' + response.status);
        error.status = response.status;
        throw error;
    }
    return response.json();
}

// Transform Google Books item to our format
function transformGoogleBook(item) {
    const info = item.volumeInfo || {};
    const saleInfo = item.saleInfo || {};

    // Get the best available image
    let imageUrl = '';
    if (info.imageLinks) {
        // Prefer larger images, use https
        imageUrl = info.imageLinks.thumbnail ||
            info.imageLinks.smallThumbnail ||
            '';
        // Convert to https if needed
        if (imageUrl.startsWith('http://')) {
            imageUrl = imageUrl.replace('http://', 'https://');
        }
    }

    // Get price if available
    let price = 0;
    if (saleInfo.listPrice) {
        price = saleInfo.listPrice.amount || 0;
    } else if (saleInfo.retailPrice) {
        price = saleInfo.retailPrice.amount || 0;
    }

    // Generate suggested price if not available (based on page count)
    if (price === 0 && info.pageCount) {
        // Rough estimate: ₹2 per page, minimum ₹99
        price = Math.max(99, Math.min(999, Math.round(info.pageCount * 2)));
    } else if (price === 0) {
        price = 199; // Default price
    }

    return {
        googleBooksId: item.id,
        title: info.title || 'Unknown Title',
        author: (info.authors || []).join(', ') || 'Unknown Author',
        description: info.description || info.subtitle || '',
        image_url: imageUrl,
        page_count: info.pageCount || 0,
        published_date: info.publishedDate || '',
        publisher: info.publisher || '',
        categories: info.categories || [],
        language: info.language || 'en',
        isbn: (info.industryIdentifiers || []).find(i => i.type === 'ISBN_13')?.identifier ||
            (info.industryIdentifiers || []).find(i => i.type === 'ISBN_10')?.identifier || '',
        suggested_price: price,
        preview_link: info.previewLink || '',
        info_link: info.infoLink || ''
    };
}

/**
 * GET /api/google-books/search
 * Search Google Books API
 * Query params: q (search query), maxResults (default 20)
 */
router.get('/search', auth, adminOnly, async (req, res) => {
    try {
        const { q, maxResults = 20 } = req.query;

        if (typeof q !== 'string' || q.trim().length < 2) {
            return res.status(400).json({ message: 'Search query must be at least 2 characters' });
        }

        const result = await fetchGoogleBooks(q.trim(), Math.max(1, Math.min(40, parseInt(maxResults, 10) || 20)));

        if (!result.items || !result.items.length) {
            return res.json({ books: [], totalItems: 0 });
        }

        const books = result.items.map(transformGoogleBook);

        res.json({
            books,
            totalItems: result.totalItems || books.length
        });
    } catch (err) {
        console.error('Google Books search failed', err.status || err.name);
        res.status(502).json({ message: 'Google Books search is temporarily unavailable' });
    }
});

/**
 * GET /api/google-books/details/:googleBooksId
 * Get details of a specific book from Google Books
 */
router.get('/details/:googleBooksId', auth, adminOnly, async (req, res) => {
    try {
        const { googleBooksId } = req.params;

        const result = await requestBooks(new URL(GOOGLE_BOOKS_API + '/' + encodeURIComponent(googleBooksId)));

        const book = transformGoogleBook(result);
        res.json(book);
    } catch (err) {
        if (err.status === 404) return res.status(404).json({ message: 'Book not found on Google Books' });
        res.status(502).json({ message: 'Failed to fetch book details' });
    }
});

function importRecord(input) {
    const book = input || {};
    return {
        id: 'gb' + randomUUID(),
        title: typeof book.title === 'string' && book.title.trim() || null,
        author: typeof book.author === 'string' && book.author.trim() || null,
        description: book.description || null, image_url: book.image_url || null,
        price: book.price ?? book.suggested_price ?? 199, stock: book.stock ?? 10,
        page_count: book.page_count || null, category: book.category || book.categories?.[0] || null,
        google_books_id: book.googleBooksId || null
    };
}

async function insertBooks(records, includeDetails = false) {
    const [saved] = await pool.query(`INSERT INTO books
        (id,title,author,description,image_url,price,stock,page_count,category,google_books_id)
        SELECT * FROM jsonb_to_recordset(?::jsonb) AS b(id text,title text,author text,description text,
            image_url text,price numeric,stock int,page_count int,category text,google_books_id text)
        ON CONFLICT (google_books_id) DO NOTHING RETURNING ${includeDetails ? '*' : 'id,title'}`,
        [JSON.stringify(records)]);
    return saved.rows;
}

router.post('/import', auth, adminOnly, async (req, res) => {
    try {
        const record = importRecord(req.body);
        if (!record.title || !record.author) {
            return res.status(400).json({ message: 'Title and author are required' });
        }
        const [book] = await insertBooks([record], true);
        if (!book) {
            const [[existing]] = await pool.query('SELECT id FROM books WHERE google_books_id = ?', [record.google_books_id]);
            return res.status(409).json({ message: 'This book has already been imported', existingBookId: existing?.id });
        }
        res.json({ success: true, message: 'Book imported successfully', book });
    } catch (err) {
        console.error('Google Books import failed:', err);
        res.status(500).json({ message: 'Failed to import book' });
    }
});

/**
 * POST /api/google-books/bulk-import
 * Import multiple books from Google Books
 */
router.post('/bulk-import', auth, adminOnly, async (req, res) => {
    try {
        const { books } = req.body;

        if (!Array.isArray(books) || books.length === 0) {
            return res.status(400).json({ message: 'No books provided for import' });
        }

        const results = {
            success: [],
            failed: [],
            skipped: []
        };

        const records = books.map(importRecord);
        async function insertBatch(batch) {
            try {
                const saved = await insertBooks(batch);
                const ids = new Set(saved.map(b => b.id));
                results.success.push(...saved);
                for (const book of batch) {
                    if (!ids.has(book.id)) results.skipped.push({ title: book.title, reason: 'Already imported' });
                }
            } catch (error) {
                // Isolate malformed records without losing the other titles in a batch.
                if (!/^(22|23)/.test(error.code)) throw error;
                if (batch.length === 1) results.failed.push({ title: batch[0].title, error: 'Invalid book data' });
                else {
                    const mid = Math.floor(batch.length / 2);
                    await insertBatch(batch.slice(0, mid));
                    await insertBatch(batch.slice(mid));
                }
            }
        }
        for (let i = 0; i < records.length; i += 100) await insertBatch(records.slice(i, i + 100));

        res.json({
            message: `Imported ${results.success.length} books`,
            results
        });
    } catch (err) {
        console.error('Bulk import failed:', err);
        res.status(500).json({ message: 'Bulk import failed' });
    }
});

module.exports = router;
