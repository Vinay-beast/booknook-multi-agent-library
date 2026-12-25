const pool = require('../config/database');

// Catch up on the next order-related request. Never keep idle Neon compute awake.
let nextRun = 0;
let pending;
module.exports = async function maintainOrders(req, res, next) {
    if (Date.now() < nextRun) return next();
    if (!pending) {
        pending = pool.query(
            "UPDATE orders SET status='Delivered' WHERE status='Pending' AND delivery_eta <= NOW()"
        ).then(() => pool.query(
            "UPDATE orders SET status='Completed' WHERE mode='rent' AND rental_end <= NOW() AND status!='Completed'"
        )).then(() => { nextRun = Date.now() + 60000; })
          .catch(error => console.error('Order maintenance failed', error.code))
          .finally(() => { pending = null; });
    }
    await pending;
    next();
};
