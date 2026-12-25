// All fragments use the orders alias o. Apply status before filtering and pagination.
const effectiveStatus = `CASE
    WHEN o.status IN ('Cancelled','Completed') OR coalesce(o.payment_status,'completed') <> 'completed' THEN o.status
    WHEN o.mode='rent' AND o.rental_end <= now() THEN 'Completed'
    WHEN o.mode='rent' AND o.rental_end > now() THEN 'Active'
    WHEN o.mode='gift' OR (o.mode='buy' AND o.status='Pending' AND o.delivery_eta <= now()) THEN 'Delivered'
    ELSE o.status END`;

const realOrder = `o.status <> 'Cancelled' AND NOT starts_with(coalesce(o.razorpay_payment_id,''),'pay_DEMO_')`;
const readable = `${realOrder} AND o.payment_status='completed'
    AND (o.mode='buy' OR (o.mode='rent' AND o.status <> 'Completed' AND o.rental_end > now()))`;

module.exports = { effectiveStatus, realOrder, readable };
