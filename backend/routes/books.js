const router = require('express').Router();
const pool = require('../config/database');
const NodeCache = require('node-cache');

const booksCache = new NodeCache({ stdTTL: 60, useClones: false });
let revision = 0;
const ordering = new Map([
  ['price_asc', 'price ASC, id'], ['price_desc', 'price DESC, id'],
  ['title', 'lower(title), id']
]);
function remember(key, value, version) {
  if (version === revision && booksCache.getStats().keys < 300) booksCache.set(key, value);
}

router.get(['/', '/search'], async (req, res, next) => {
  try {
    const query = String(req.query.query || '').trim();
    if (req.path === '/search' && !query) return res.status(400).json({ message: 'Search query is required' });
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit) || 10));
    const order = ordering.get(req.query.sort) || 'created_at DESC, id';
    const key = JSON.stringify([query, page, limit, order]);
    const cached = booksCache.get(key);
    if (cached) return res.json(cached);
    const version = revision;
    const params = [limit, (page - 1) * limit];
    if (query) params.push('%' + query + '%');
    const [rows] = await pool.query(`SELECT id,title,author,category,price,stock,description,
      image_url,google_books_id,created_at,COUNT(*) OVER()::int AS total_count FROM books
      ${query ? 'WHERE title ILIKE $3 OR author ILIKE $3' : ''}
      ORDER BY ${order} LIMIT $1 OFFSET $2`, params);
    const result = { page, limit, total: rows[0]?.total_count || 0,
      books: rows.map(({ total_count, ...book }) => book) };
    remember(key, result, version);
    res.json(result);
  } catch (error) { next(error); }
});
/**
 * Get single book by ID
 */
router.get('/:id', async (req, res) => {
  try {
    const bookId = req.params.id;
    if (!bookId) {
      return res.status(400).json({ message: "Book ID is required" });
    }

    const cacheKey = `book_${bookId}`;
    const cached = booksCache.get(cacheKey);
    if (cached) return res.json(cached);

    const version = revision;
    const [books] = await pool.query('SELECT * FROM books WHERE id = $1', [bookId]);
    if (books.length === 0) {
      return res.status(404).json({ message: "Book not found" });
    }

    remember(cacheKey, books[0], version);
    return res.json(books[0]);
  } catch (err) {
    console.error("Error fetching book:", err);
    return res.status(500).json({ message: "Server error while fetching book" });
  }
});

router.clearCache = () => {
  revision++;
  booksCache.flushAll();
  require('./recommendations').invalidate();
};
module.exports = router;
