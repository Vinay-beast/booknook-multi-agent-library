// routes/payments.js
const router = require('express').Router();
const Razorpay = require('razorpay');
const crypto = require('crypto');
const pool = require('../config/database');
const auth = require('../middleware/auth');

const { RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET } = process.env;
const razorpay = RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET
    ? new Razorpay({ key_id: RAZORPAY_KEY_ID, key_secret: RAZORPAY_KEY_SECRET })
    : null;

function requirePayments(req, res, next) {
    if (!razorpay) return res.status(503).json({ message: 'Online payments are unavailable' });
    next();
}

/**
 * POST /api/payments/create-order
 * Create Razorpay order for payment
 */
router.post('/create-order', auth, requirePayments, async (req, res) => {
    try {
        const { orderId } = req.body;

        // Validate required fields
        if (!orderId) {
            return res.status(400).json({
                success: false,
                message: 'Order ID is required'
            });
        }

        // Get order details from database
        const [orderDetails] = await pool.query(
            'SELECT * FROM orders WHERE id = ? AND user_id = ?',
            [orderId, req.user.id]
        );

        if (!orderDetails.length) {
            return res.status(404).json({
                success: false,
                message: 'Order not found'
            });
        }

        const order = orderDetails[0];
        if (order.status === 'Cancelled' || !['pending', 'failed'].includes(order.payment_status)) return res.status(409).json({ message: 'Order is no longer pending' });
        const amount = Math.round(Number(order.total) * 100);
        if (order.razorpay_order_id) return res.json({
            success: true, orderId: order.razorpay_order_id, amount, currency: 'INR', key: process.env.RAZORPAY_KEY_ID
        });
        // Create Razorpay order
        const razorpayOrder = await razorpay.orders.create({
            amount,
            currency: 'INR',
            receipt: `order_${orderId}_${Date.now()}`,
            notes: {
                booknook_order_id: orderId,
                user_id: req.user.id,
                order_mode: order.mode
            }
        });

        // Store Razorpay order ID in database
        const [saved] = await pool.query(
            `UPDATE orders SET razorpay_order_id = ? WHERE id = ? AND payment_status IN ('pending','failed') AND status <> 'Cancelled'
             AND razorpay_order_id IS NULL`, [razorpayOrder.id, orderId]);
        if (!saved.affectedRows) return res.status(409).json({ message: 'Order changed. Refresh checkout.' });

        res.json({
            success: true,
            orderId: razorpayOrder.id,
            amount: razorpayOrder.amount,
            currency: razorpayOrder.currency,
            key: RAZORPAY_KEY_ID
        });

    } catch (error) {
        console.error('Create order error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to create payment order'
        });
    }
});

/**
 * POST /api/payments/verify
 * Verify Razorpay payment signature
 */
router.post('/verify', auth, requirePayments, async (req, res) => {
    try {
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature, booknook_order_id } = req.body;

        if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
            return res.status(400).json({
                success: false,
                message: 'Missing required payment parameters'
            });
        }

        // Verify signature
        const sign = razorpay_order_id + '|' + razorpay_payment_id;
        const expectedSign = crypto
            .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
            .update(sign.toString())
            .digest('hex');

        if (razorpay_signature !== expectedSign) {
            return res.status(400).json({
                success: false,
                message: 'Invalid payment signature'
            });
        }

        // ✅ Fetch payment details from Razorpay to verify actual payment status
        const payment = await razorpay.payments.fetch(razorpay_payment_id);

        // ✅ Check if payment was actually captured/successful
        if (payment.status !== 'captured') {
            return res.status(400).json({
                success: false,
                message: `Payment ${payment.status}. Please try again.`
            });
        }

        if (payment.order_id !== razorpay_order_id ||
            !await recordCapture(payment, req.user.id, razorpay_signature, booknook_order_id)) {
            return res.status(409).json({ message: 'Payment requires reconciliation. Contact support before retrying.' });
        }
        res.json({
            success: true,
            message: 'Payment verified successfully',
            payment: {
                id: payment.id,
                amount: payment.amount / 100,
                currency: payment.currency,
                status: payment.status,
                method: payment.method
            }
        });

    } catch (error) {
        console.error('Payment verification error:', error);
        res.status(500).json({
            success: false,
            message: 'Payment verification failed'
        });
    }
});

/**
 * POST /api/payments/webhook
 * Razorpay webhook handler
 */
router.post('/webhook', async (req, res) => {
    try {
        const webhookSignature = req.headers['x-razorpay-signature'];
        const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;

        if (!webhookSecret) return res.sendStatus(503);
        {
            const expectedSignature = crypto
                .createHmac('sha256', webhookSecret)
                .update(req.rawBody)
                .digest('hex');

            if (webhookSignature !== expectedSignature) {
                return res.status(400).json({ message: 'Invalid webhook signature' });
            }
        }

        const event = req.body;

        // Handle different webhook events
        switch (event.event) {
            case 'payment.captured':
                await handlePaymentCaptured(event.payload.payment.entity);
                break;
            case 'payment.failed':
                await handlePaymentFailed(event.payload.payment.entity);
                break;
            default:
                console.log('Unhandled webhook event:', event.event);
        }

        res.json({ status: 'ok' });

    } catch (error) {
        console.error('Webhook error:', error);
        res.status(500).json({ message: 'Webhook processing failed' });
    }
});

// Serialise checkout callbacks, webhook deliveries and background reconciliation.
async function recordCapture(payment, userId = null, signature = null, orderId = null) {
    if (payment.currency !== 'INR' || payment.status !== 'captured') return false;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [rows] = await conn.query(`SELECT * FROM orders WHERE razorpay_order_id=?
            AND total*100=? AND (?::int IS NULL OR user_id=?) AND (?::int IS NULL OR id=?) FOR UPDATE`,
            [payment.order_id, payment.amount, userId, userId, orderId, orderId]);
        const order = rows[0];
        if (!order || order.payment_status === 'completed') {
            await conn.rollback();
            return !!order && order.razorpay_payment_id === payment.id;
        }
        if (order.status === 'Cancelled' || ['expired','review'].includes(order.payment_status)) {
            await conn.query("UPDATE orders SET payment_status='review', razorpay_payment_id=? WHERE id=?", [payment.id, order.id]);
            await conn.commit();
            return false;
        }
        if (order.mode === 'gift') {
            await conn.query(`INSERT INTO gifts(order_id,book_id,quantity,recipient_email,claim_token,recipient_user_id)
                SELECT oi.order_id,oi.book_id,oi.quantity,?,gen_random_uuid()::text,u.id
                FROM order_items oi LEFT JOIN users u ON u.email=?
                WHERE oi.order_id=? AND NOT EXISTS (SELECT 1 FROM gifts WHERE order_id=oi.order_id)`,
                [order.gift_email, order.gift_email, order.id]);
        }
        await conn.query(`UPDATE orders SET payment_status='completed', razorpay_payment_id=?,
            razorpay_signature=?, payment_method='razorpay', updated_at=now(), notify_at=now(),
            status=CASE mode WHEN 'rent' THEN 'Active' WHEN 'gift' THEN 'Delivered' ELSE status END,
            rental_end=CASE WHEN mode='rent' THEN now()+rental_duration * interval '1 day' ELSE rental_end END
            WHERE id=?`, [payment.id, signature, order.id]);
        await conn.commit();
        setImmediate(() => {
            require('./recommendations').invalidate();
            require('../jobs/background').wake(true);
        });
        return true;
    } catch (error) {
        await conn.rollback();
        throw error;
    } finally { conn.release(); }
}

async function handlePaymentCaptured(payment) {
    if (!await recordCapture(payment)) console.warn('Payment requires reconciliation');
}

async function handlePaymentFailed(payment) {
    await pool.query(`UPDATE orders SET payment_status='failed', updated_at=now()
        WHERE razorpay_order_id=? AND payment_status='pending'`, [payment.order_id]);
}

router.reconcile = async order => {
    if (!razorpay) return false;
    const { items } = await razorpay.orders.fetchPayments(order.razorpay_order_id);
    const paid = items.find(p => p.status === 'captured');
    if (paid) await recordCapture(paid);
    return !paid && items.every(p => p.status === 'failed');
};

/**
 * GET /api/payments/status/:orderId
 * Get payment status for an order
 */
router.get('/status/:orderId', auth, async (req, res) => {
    try {
        const orderId = req.params.orderId;

        const [orders] = await pool.query(
            'SELECT payment_status, razorpay_payment_id, razorpay_order_id FROM orders WHERE id = ? AND user_id = ?',
            [orderId, req.user.id]
        );

        if (!orders.length) {
            return res.status(404).json({
                success: false,
                message: 'Order not found'
            });
        }

        res.json({
            success: true,
            paymentStatus: orders[0].payment_status || 'pending',
            razorpayOrderId: orders[0].razorpay_order_id,
            razorpayPaymentId: orders[0].razorpay_payment_id
        });

    } catch (error) {
        console.error('Payment status error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get payment status'
        });
    }
});

module.exports = router;
