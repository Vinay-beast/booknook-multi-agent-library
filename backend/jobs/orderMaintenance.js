const pool = require('../config/database');

// Never release a linked reservation until Razorpay confirms no payment is in flight.
async function cleanup(remove = false) {
    const [candidates] = await pool.query(`SELECT id, razorpay_order_id FROM orders
        WHERE payment_status IN ('pending','failed') AND payment_method IS DISTINCT FROM 'cod'
        AND created_at < now() - interval '24 hours' AND razorpay_order_id IS NOT NULL
        AND (reconcile_after IS NULL OR reconcile_after<=now())
        AND razorpay_order_id NOT LIKE 'order_DEMO%' ORDER BY created_at LIMIT 10`);
    const checked = [];
    if (candidates.length) {
        await pool.query(
            `UPDATE orders SET reconcile_after=now()+interval '15 minutes'
            WHERE id=ANY(?::int[])`,
            [candidates.map((o) => o.id)]
        );
    }
    for (const order of candidates) {
        try {
            if (await require('../routes/payments').reconcile(order)) checked.push(order.id);
        } catch (error) {
            console.warn('Reconciliation deferred', error.code);
        }
    }
    // One statement claims reservations and restores stock exactly once.
    const [result] = await pool.query(
        `WITH expired AS (
        UPDATE orders SET payment_status='expired', status='Cancelled', updated_at=now()
        WHERE payment_status IN ('pending','failed') AND payment_method IS DISTINCT FROM 'cod'
        AND ((razorpay_order_id IS NULL AND created_at < now() - interval '30 minutes') OR id=ANY(?::int[]))
        RETURNING id,mode
    ), restored AS (
        SELECT book_id,sum(quantity)::int qty FROM order_items JOIN expired ON expired.id=order_id
        WHERE mode='buy' GROUP BY book_id
    ) UPDATE books SET stock=stock+restored.qty FROM restored WHERE books.id=restored.book_id`,
        [checked]
    );
    if (result.affectedRows) require('../routes/books').clearCache();
    if (!remove) return 0;
    const [deleted] = await pool.query(`DELETE FROM orders WHERE
        (payment_status='expired' AND razorpay_order_id IS NULL)
        OR (payment_status='failed' AND razorpay_order_id LIKE 'order_DEMO%')`);
    return deleted.affectedRows;
}

let nextRun = 0;
let pending;
module.exports = function maintainOrders(req, res, next) {
    if (!pending && Date.now() >= nextRun) {
        nextRun = Date.now() + 60000;
        pending = cleanup()
            .then(() =>
                pool.query(`UPDATE orders SET status=CASE WHEN mode='rent' THEN 'Completed' ELSE 'Delivered' END
                    WHERE payment_status='completed' AND (
                        (mode='buy' AND status='Pending' AND delivery_eta<=now())
                        OR (mode='rent' AND rental_end<=now() AND status NOT IN ('Completed','Cancelled'))
                    )`)
            )
            .catch((error) => console.error('Order maintenance failed', error.code))
            .finally(() => {
                pending = null;
            });
    }
    next();
};
module.exports.cleanup = cleanup;
