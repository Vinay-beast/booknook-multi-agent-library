const router = require('express').Router();
const pool = require('../config/database');
const auth = require('../middleware/auth');
const { readable } = require('../services/orderSql');

router.get('/', auth, async (req, res) => {
    try {
        const [rows] = await pool.query(`
            SELECT DISTINCT ON (b.id) o.mode, o.rental_end, o.created_at, b.id, b.title, b.author, b.image_url
            FROM orders o JOIN order_items oi ON oi.order_id=o.id JOIN books b ON b.id=oi.book_id
            WHERE o.user_id=? AND ${readable}
            ORDER BY b.id, o.mode, o.rental_end DESC, o.created_at DESC`, [req.user.id]);
        const owned = [], rented = [];
        for (const { mode, rental_end, created_at, ...book } of rows) {
            if (mode === 'buy') owned.push({ book, purchased_at: created_at });
            else rented.push({ book, rental_end });
        }
        res.json({ owned, rented });
    } catch (error) {
        console.error('Library fetch failed', error.code);
        res.status(500).json({ message: 'Server error while building library' });
    }
});

module.exports = router;
