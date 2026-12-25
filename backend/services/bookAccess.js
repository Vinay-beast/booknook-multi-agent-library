const pool = require('../config/database');
const { realOrder, readable } = require('./orderSql');

module.exports = async function checkBookAccess(bookId, userId) {
    const [rows] = await pool.query(
        `SELECT b.id, b.title, b.content_url, b.content_type,
        b.page_count, rights.mode, rights.rental_end FROM books b JOIN (
            SELECT oi.book_id,o.mode,o.rental_end FROM orders o
            JOIN order_items oi ON oi.order_id=o.id
            WHERE o.user_id=? AND ${readable}
            UNION ALL
            SELECT g.book_id,'gift',NULL FROM gifts g JOIN orders o ON o.id=g.order_id
            WHERE g.recipient_user_id=? AND o.payment_status='completed' AND ${realOrder}
        ) rights ON rights.book_id=b.id WHERE b.id=?
        ORDER BY rights.rental_end DESC NULLS FIRST LIMIT 1`,
        [userId, userId, bookId]
    );
    return rows[0] || null;
};
