const { effectiveStatus } = require('../services/orderSql');
const router = require('express').Router();
const pool = require('../config/database');
const auth = require('../middleware/auth');
const adminOnly = require('../middleware/admin');
const { randomUUID } = require('node:crypto');

router.use(auth, adminOnly);

// Lists use compact projections. Existing detail endpoints keep their full response.
router.get('/page/:kind', async (req, res, next) => {
    const { kind } = req.params;
    const limit = Math.max(1, Math.min(50, Number.parseInt(req.query.limit) || 25));
    const page = Math.max(1, Number.parseInt(req.query.page) || 1);
    const params = [limit, (page - 1) * limit];
    let sql;
    if (kind === 'orders') {
        const status = req.query.status || 'all';
        params.push('%' + (req.query.search || '') + '%', status);
        sql = `SELECT o.id,o.total,${effectiveStatus} AS status,o.created_at,o.payment_status,o.review_requested_at,u.name AS user_name,u.email,
            count(*) OVER()::int AS matches FROM orders o JOIN users u ON u.id=o.user_id
            WHERE (o.id::text LIKE $3 OR u.name ILIKE $3 OR u.email ILIKE $3)
            AND ($4='all' OR ($4='review' AND o.review_requested_at IS NOT NULL AND o.payment_status <> 'completed') OR ($4='paid' AND coalesce(o.payment_status,'completed')='completed') OR ${effectiveStatus}=$4)
            ORDER BY o.created_at DESC,o.id DESC`;
    } else if (kind === 'users') {
        params.push('%' + (req.query.search || '') + '%');
        sql = `SELECT u.id,u.name,u.email,u.phone,u.is_admin,u.created_at,u.profile_pic,u.bio,
            (SELECT count(*) FROM addresses a WHERE a.user_id=u.id) AS addresses_count,
            count(*) OVER()::int AS matches FROM users u WHERE name ILIKE $3 OR email ILIKE $3 ORDER BY u.id DESC`;
    } else if (kind === 'books') {
        sql = `SELECT id,title,author,price,stock,description,image_url,cover,category,index_status,
            count(*) OVER()::int AS matches FROM books ORDER BY created_at DESC,id`;
    } else return res.sendStatus(404);
    try {
        const [items] = await pool.query(sql + ' LIMIT $1 OFFSET $2', params);
        res.json({ items, total: items[0]?.matches || 0 });
    } catch (error) { next(error); }
});

router.get('/imported', async (req, res, next) => {
    try {
        const [rows] = await pool.query('SELECT google_books_id FROM books WHERE google_books_id IS NOT NULL');
        res.json(rows.map(row => row.google_books_id));
    } catch (error) { next(error); }
});
// Checks send only synthetic prompts and never expose provider credentials.
let activeCheck;
router.post('/services/check', async (req, res, next) => {
    try {
        if (!activeCheck) {
            activeCheck = require('../services/health').checkServices().finally(() => { activeCheck = null; });
        }
        const services = await activeCheck;
        const [rows] = await pool.query('SELECT count(*) AS pages, count(DISTINCT book_id) AS books FROM book_pages');
        res.json({ services, index: rows[0] });
    } catch (err) { next(err); }
});

/**
 * GET /api/admin/orders
 */
router.get('/orders', async (req, res) => {
    try {
        const [orders] = await pool.query(
            `SELECT o.*, ${effectiveStatus} AS status, u.name as user_name, u.email as user_email
       FROM orders o
       LEFT JOIN users u ON u.id = o.user_id
       ORDER BY o.created_at DESC`
        );

        const orderIds = orders.map(o => o.id);
        let items = [];
        if (orderIds.length) {
            const [rows] = await pool.query(
                `SELECT oi.*, b.title, b.author FROM order_items oi
         LEFT JOIN books b ON b.id = oi.book_id
         WHERE oi.order_id = ANY(?)`,
                [orderIds]
            );
            items = rows;
        }

        const byOrder = new Map();
        items.forEach(it => {
            const arr = byOrder.get(it.order_id) || [];
            arr.push(it);
            byOrder.set(it.order_id, arr);
        });

        const out = orders.map(o => ({ ...o, items: byOrder.get(o.id) || [] }));
        res.json(out);
    } catch (e) {
        console.error('Admin fetch orders failed:', e);
        res.status(500).json({ message: 'Server error' });
    }
});

/**
 * GET /api/admin/users
 */
router.get('/users', async (req, res) => {
    try {
        const [users] = await pool.query(
            'SELECT id, name, email, phone, bio, is_admin, profile_pic, created_at FROM users ORDER BY id DESC'
        );

        const ids = users.map(u => u.id);
        let addrRows = [];
        if (ids.length) {
            const [a] = await pool.query(
                `SELECT user_id, COUNT(*) as cnt FROM addresses WHERE user_id IN (${ids.map(() => '?').join(',')}) GROUP BY user_id`,
                ids
            );
            addrRows = a;
        }

        const addrBy = new Map(addrRows.map(r => [r.user_id, r.cnt]));

        const out = users.map(u => ({
            id: u.id,
            name: u.name,
            email: u.email,
            phone: u.phone,
            bio: u.bio,
            is_admin: !!u.is_admin,
            profile_pic: u.profile_pic,
            addresses_count: addrBy.get(u.id) || 0,
            created_at: u.created_at
        }));

        res.json(out);
    } catch (e) {
        console.error('Admin fetch users failed:', e);
        res.status(500).json({ message: 'Server error' });
    }
});

/**
 * POST /api/admin/books  (create book)
 */
// --------- Admin books: create / update / delete ---------
// NOTE: adapt pool/db variable names to match your file (pool, db, or connection)
// add at top of file with other requires

// Create book (admin)
router.post('/books', async (req, res) => {
    try {
        // generate an id if client didn't provide one
        const id = req.body.id || ('b' + randomUUID());
        const { title, author, price = 0, stock = 0, description = null, image_url = null, cover = null } = req.body;

        const sql = `INSERT INTO books (id, title, author, price, stock, description, image_url, cover, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`;
        const params = [id, title, author, price, stock, description, image_url, cover];

        const [result] = await pool.query(sql + ' RETURNING *', params);
        if (!result.rows.length) return res.status(404).json({ message: 'Book not found' });
        res.json({ success: true, book: result.rows[0] });
    } catch (err) {
        console.error('Admin create book failed:', err);
        res.status(500).json({ error: err.message || 'create book failed' });
    }
});

// Update book (admin) - partial fields allowed
router.put('/books/:id', async (req, res) => {
    try {
        const id = req.params.id;
        // Build dynamic SET clause safely
        const allowed = ['title', 'author', 'price', 'stock', 'description', 'image_url', 'cover'];
        const updates = [];
        const params = [];
        for (const k of allowed) {
            if (req.body[k] !== undefined) {
                updates.push(`${k} = ?`);
                params.push(req.body[k]);
            }
        }
        if (!updates.length) return res.status(400).json({ error: 'No valid fields to update' });
        params.push(id);
        const sql = `UPDATE books SET ${updates.join(', ')} WHERE id = ?`;
        const [result] = await pool.query(sql + ' RETURNING *', params);
        if (!result.rows.length) return res.status(404).json({ message: 'Book not found' });
        res.json({ success: true, book: result.rows[0] });
    } catch (err) {
        console.error('Admin update book failed:', err);
        res.status(500).json({ error: err.message || 'update failed' });
    }
});

// Delete book (admin)
router.delete('/books/:id', async (req, res) => {
    try {
        const id = req.params.id;
        // If there are FK constraints (order_items, gifts) you may prefer to mark soft-delete.
        // This will attempt to delete; if FK blocks, return an error for manual handling.
        await pool.query('DELETE FROM books WHERE id = ?', [id]);
        res.json({ success: true, deletedId: id });
    } catch (err) {
        console.error('Admin delete book failed:', err);
        res.status(500).json({ error: err.message || 'delete failed' });
    }
});

/**
 * DELETE /api/admin/orders/unpaid
 * Clean up expired unlinked reservations and failed demo orders.
 * Restores book stock for buy-mode orders.
 */
router.delete('/orders/unpaid', async (req, res) => {
    try {
        const deleted = await require('../jobs/orderMaintenance').cleanup(true);
        res.json({ success: true, deleted });
    } catch (error) {
        console.error('Order cleanup failed', error.code);
        res.status(500).json({ message: 'Order cleanup failed' });
    }
});

/**
 * PUT /api/admin/orders/:id/status
 * Admin can update the status of any order
 */
router.put('/orders/:id/status', async (req, res) => {
    try {
        const { id } = req.params;
        const { status } = req.body;
        const allowed = ['Pending', 'Delivered', 'Cancelled', 'Active', 'Completed'];
        if (!allowed.includes(status)) {
            return res.status(400).json({ message: `Invalid status. Allowed: ${allowed.join(', ')}` });
        }
        const [result] = await pool.query('UPDATE orders SET status = ? WHERE id = ?', [status, id]);
        if (result.affectedRows === 0) return res.status(404).json({ message: 'Order not found' });
        res.json({ success: true, id, status });
    } catch (e) {
        console.error('Admin update order status failed:', e);
        res.status(500).json({ message: 'Server error' });
    }
});

/**
 * GET /api/admin/stats
 * Dashboard analytics: revenue 7d, payment status breakdown, top books, low stock, new users
 */
router.get('/stats', async (req, res) => {
    try {
        const [[revenueRows], [paymentRows], [topBooksRows], [lowStockRows], [newUsersRows], [byStatus], [[counts]]] =
            await Promise.all([
                pool.query(`SELECT DATE(created_at) AS day, SUM(total) AS revenue, COUNT(*) AS count
                    FROM orders WHERE created_at>=now()-interval '7 days' AND payment_status='completed' AND NOT starts_with(coalesce(razorpay_payment_id,''),'pay_DEMO_')
                    GROUP BY DATE(created_at) ORDER BY day`),
                pool.query(`SELECT coalesce(payment_status,'unknown') AS status,count(*)::int AS count
                    FROM orders GROUP BY payment_status`),
                pool.query(`SELECT b.title,b.author,sum(oi.quantity) AS total_sold FROM books b
                    JOIN order_items oi ON b.id=oi.book_id JOIN orders o ON oi.order_id=o.id
                    WHERE o.payment_status='completed' AND NOT starts_with(coalesce(o.razorpay_payment_id,''),'pay_DEMO_') GROUP BY b.id ORDER BY total_sold DESC LIMIT 5`),
                pool.query('SELECT id,title,author,stock FROM books WHERE stock<=5 ORDER BY stock LIMIT 10'),
                pool.query(`SELECT id,name,email,created_at FROM users WHERE created_at>=now()-interval '7 days'
                    ORDER BY created_at DESC`),
                pool.query(`SELECT ${effectiveStatus} AS status,count(*)::int AS count,coalesce(sum(total) FILTER
                    (WHERE payment_status='completed' AND NOT starts_with(coalesce(razorpay_payment_id,''),'pay_DEMO_')),0) AS total FROM orders o GROUP BY 1`),
                pool.query(`SELECT count(*)::int AS books,count(*) FILTER (WHERE stock<=5)::int AS low,
                    (SELECT count(*)::int FROM users) AS users FROM books`)
            ]);
        res.json({
            counts, byStatus,
            success: true,
            revenueLast7Days: revenueRows,
            paymentStatus: paymentRows,
            topBooks: topBooksRows,
            lowStock: lowStockRows,
            newUsers: newUsersRows,
            newUsersCount: newUsersRows.length
        });
    } catch (e) {
        console.error('Admin stats error:', e);
        res.status(500).json({ message: 'Failed to fetch stats' });
    }
});


module.exports = router;
