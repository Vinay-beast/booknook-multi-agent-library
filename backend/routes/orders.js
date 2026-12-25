// routes/orders.js
const router = require('express').Router();
const pool = require('../config/database');
const auth = require('../middleware/auth');
const { unitPrice, fees } = require('../pricing.mjs');

/* ---------------------------- helpers ---------------------------- */
function setNoCache(res) {
    res.set({
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
        'Surrogate-Control': 'no-store'
    });
}

function softStatusPatch(order) {
    const now = new Date();

    // Rent: due passed -> Completed
    if (order.mode === 'rent' && order.rental_end) {
        if (new Date(order.rental_end) <= now && order.status !== 'Completed') {
            order.status = 'Completed';
        } else if (new Date(order.rental_end) > now && !['Active', 'Completed'].includes(order.status)) {
            order.status = 'Active';
        }
    }

    // Buy: ETA passed -> Delivered
    if (order.mode === 'buy' && order.delivery_eta) {
        if (order.status === 'Pending' && new Date(order.delivery_eta) <= now) {
            order.status = 'Delivered';
        }
    }

    // Gift: always Delivered (digital)
    if (order.mode === 'gift' && order.status !== 'Delivered') {
        order.status = 'Delivered';
    }

    return order;
}

/* ------------------------- create new order ------------------------- */
/**
 * POST /api/orders
 * Protected
 */
router.post('/', auth, async (req, res) => {
    try {
        const {
            items,
            mode,
            shipping_address_id,
            payment_method,
            notes,
            rental_duration,
            gift_email,
            shipping_speed
        } = req.body;

        // Basic validation
        if (!items || !Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ message: 'Order must contain at least one item' });
        }
        if (!mode || !['buy', 'rent', 'gift'].includes(mode)) {
            return res.status(400).json({ message: 'Invalid order mode' });
        }
        if (mode === 'gift' && (typeof gift_email !== 'string' || !gift_email.trim())) {
            return res.status(400).json({ message: 'gift_email is required for gifts' });
        }

        if (payment_method === 'cod' && mode !== 'buy') {
            return res.status(400).json({ message: 'Only purchases support COD' });
        }
        const rentalDays = mode === 'rent' ? Number(rental_duration ?? 30) : null;
        if (mode === 'rent' && ![30, 60].includes(rentalDays)) {
            return res.status(400).json({ message: 'Select a 30 or 60 day rental' });
        }
        const quantities = new Map();
        for (const { book_id, quantity } of items) {
            const qty = Number(quantity);
            if (!book_id || !Number.isSafeInteger(qty) || qty <= 0) {
                return res.status(400).json({ message: 'Invalid order item' });
            }
            const id = String(book_id);
            quantities.set(id, (quantities.get(id) || 0) + qty);
        }
        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();
            const attempt = req.body.checkout_key || null;
            if (attempt) {
                // Serialize retries of the same checkout before reserving any stock.
                await conn.query('SELECT pg_advisory_xact_lock(?, hashtext(?))', [req.user.id, attempt]);
                const [[previous]] = await conn.query(
                    'SELECT * FROM orders WHERE user_id=? AND checkout_key=? FOR UPDATE', [req.user.id, attempt]);
                if (previous) {
                    if (['expired', 'review'].includes(previous.payment_status)) {
                        throw new Error('This checkout expired or needs payment review. Check your orders before retrying.');
                    }
                    const [items] = await conn.query('SELECT * FROM order_items WHERE order_id=?', [previous.id]);
                    await conn.commit();
                    return res.json({ order: { ...previous, items }, reused: true });
                }
            }
            if (mode === 'buy') {
                if (!Number.isSafeInteger(shipping_address_id) || shipping_address_id < 1) {
                    throw new Error('Select a delivery address');
                }
                const [addresses] = await conn.query(
                    'SELECT id FROM addresses WHERE id=? AND user_id=? FOR KEY SHARE',
                    [shipping_address_id, req.user.id]);
                if (!addresses.length) throw new Error('Choose a saved delivery address');
            }
            const [books] = await conn.query(
                'SELECT id, price, stock FROM books WHERE id = ANY(?) ORDER BY id' +
                (mode === 'buy' ? ' FOR UPDATE' : ' FOR SHARE'),
                [[...quantities.keys()]]);
            if (books.length !== quantities.size) throw new Error('A selected book is unavailable');
            const { shippingFee, codFee, etaDays } = fees(mode, shipping_speed, payment_method);
            let paise = (shippingFee + codFee) * 100;
            const ids = [], counts = [], prices = [];
            for (const book of books) {
                const qty = quantities.get(book.id);
                if (mode === 'buy' && qty > book.stock) throw new Error('Insufficient stock for ' + book.id);
                const price = unitPrice(book.price, mode, rentalDays);
                paise += Math.round(price * 100) * qty;
                ids.push(book.id);
                counts.push(qty);
                prices.push(price);
            }
            if (req.body.expected_total != null && Math.round(Number(req.body.expected_total) * 100) !== paise) {
                throw new Error('Prices changed. Refresh your cart before checking out.');
            }
            const total = paise / 100;
            if (mode === 'buy') {
                await conn.query(`UPDATE books b SET stock = b.stock - v.qty
                    FROM unnest(?::text[], ?::int[]) AS v(id,qty) WHERE b.id=v.id`, [ids, counts]);
            }
            const deliveryEta = etaDays ? new Date(Date.now() + etaDays * 86400000) : null;
            // Rental time and digital delivery start when payment is captured.

            // ✅ Set payment_status to 'completed' for COD, 'pending' for others (will be updated after payment)
            const initialPaymentStatus = (payment_method === 'cod') ? 'completed' : 'pending';

            // ---------- INSERT ORDER ----------
            const [orderResult] = await conn.query(
                `INSERT INTO orders (
                    user_id, mode, total, shipping_address_id,
                    payment_method, payment_status, notes, rental_duration,
                    rental_end, gift_email, shipping_speed,
                    shipping_fee, cod_fee,
                    status, created_at, delivery_eta, notify_at, checkout_key
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?, ?, ?) RETURNING *`,
                [
                    req.user.id,
                    mode,
                    total,
                    shipping_address_id || null,
                    payment_method || null,
                    initialPaymentStatus,
                    notes || null,
                    rentalDays,
                    null,
                    mode === 'gift' ? gift_email.trim().toLowerCase() : null,
                    mode === 'buy' ? (shipping_speed || 'standard') : null,
                    Number(shippingFee),
                    Number(codFee),
                    'Pending',
                    deliveryEta,
                    initialPaymentStatus === 'completed' ? new Date() : null,
                    attempt
                ]
            );

            const createdOrder = orderResult.rows[0];
            const [inserted] = await conn.query(
                `INSERT INTO order_items(order_id, book_id, quantity, price)
                 SELECT ?, * FROM unnest(?::text[], ?::int[], ?::numeric[]) RETURNING *`,
                [createdOrder.id, ids, counts, prices]);
            createdOrder.items = inserted.rows;
            await conn.commit();
            return res.status(201).json({ order: createdOrder, message: 'Order created successfully' });
        } catch (error) {
            await conn.rollback();
            return res.status(400).json({ message: error.code ? 'Unable to save order' : error.message });
        } finally {
            conn.release();
        }

    } catch (err) {
        console.error('Unexpected error in order creation:', err);
        return res.status(500).json({ message: 'Server error while creating order' });
    }
});

/* ------------------------ list current user's orders ------------------------ */
router.get('/', auth, async (req, res) => {
    try {
        const paged = req.query.page !== undefined;
        const page = Math.max(1, parseInt(req.query.page) || 1);
        const filter = String(req.query.status || 'all').toLowerCase();
        const params = [req.user.id, filter];
        if (paged) params.push((page - 1) * 20);
        const [orders] = await pool.query(`WITH history AS (
            SELECT *, row_number() OVER (ORDER BY created_at,id)::int AS display_number
            FROM orders WHERE user_id=$1 AND (payment_status='completed' OR payment_status IS NULL)
        ) SELECT *, count(*) OVER()::int AS matches FROM history
            WHERE $2='all' OR lower(status)=$2 ORDER BY created_at DESC,id DESC
            ${paged ? 'LIMIT 20 OFFSET $3' : ''}`, params);
        if (!orders.length) return res.json(paged ? { orders: [], total: 0 } : []);
        const orderIds = orders.map(o => o.id);
        const [items] = await pool.query(
            `SELECT oi.*, b.title, b.author, b.image_url FROM order_items oi
             JOIN books b ON b.id=oi.book_id WHERE oi.order_id = ANY(?)`,
            [orderIds]
        );
        const byOrder = new Map();
        for (const item of items) {
            if (!byOrder.has(item.order_id)) byOrder.set(item.order_id, []);
            byOrder.get(item.order_id).push(item);
        }
        for (const order of orders) {
            order.items = byOrder.get(order.id) || [];
            softStatusPatch(order);
        }
        setNoCache(res);
        res.json(paged ? { orders, total: orders[0].matches } : orders);
    } catch (err) {
        console.error("Error fetching user orders:", err);
        res.status(500).json({ message: "Server error while fetching orders" });
    }
});

/* ---------------------------- get a single order --------------------------- */
router.get('/:id', auth, async (req, res) => {
    try {
        const [orders] = await pool.query(
            'SELECT * FROM orders WHERE id = ? AND user_id = ?',
            [req.params.id, req.user.id]
        );
        if (orders.length === 0) {
            return res.status(404).json({ message: 'Order not found' });
        }
        const order = orders[0];
        const [items] = await pool.query(
            'SELECT * FROM order_items WHERE order_id = ?',
            [req.params.id]
        );
        order.items = items;
        softStatusPatch(order);
        setNoCache(res);
        return res.json(order);
    } catch (err) {
        console.error('Error fetching single order:', err);
        return res.status(500).json({ message: 'Server error while fetching order' });
    }
});

module.exports = router;
