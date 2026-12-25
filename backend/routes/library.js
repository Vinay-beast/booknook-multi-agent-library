const router = require('express').Router();
const pool = require('../config/database');
const auth = require('../middleware/auth');

router.get('/', auth, async (req, res) => {
    try {
        const [rows] = await pool.query(`
            SELECT DISTINCT o.mode, o.rental_end, b.id, b.title, b.author, b.image_url
            FROM orders o JOIN order_items oi ON oi.order_id=o.id JOIN books b ON b.id=oi.book_id
            WHERE o.user_id=? AND o.payment_status='completed' AND o.mode IN ('buy','rent')`, [req.user.id]);
        const owned = [], rented = [];
        for (const { mode, rental_end, ...book } of rows) {
            if (mode === 'buy') owned.push({ book, purchased_at: null });
            else rented.push({ book, rental_end });
        }
        res.json({ owned, rented });
    } catch (error) {
        console.error('Library fetch failed', error.code);
        res.status(500).json({ message: 'Server error while building library' });
    }
});

module.exports = router;
