const db = require('../config/database');

// Each claim is a short, atomic lease. A restart leaves the job eligible for retry.
async function mail() {
    if (!process.env.AZURE_LOGIC_APP_URL) return false;
    const [result] = await db.query(`UPDATE orders SET notify_at=now()+interval '1 minute',
        notify_attempts=notify_attempts+1 WHERE id=(
            SELECT id FROM orders WHERE notify_at<=now() AND payment_status='completed'
            ORDER BY notify_at LIMIT 1 FOR UPDATE SKIP LOCKED
        ) RETURNING id,user_id,total,notify_attempts`);
    const order = result.rows[0];
    if (!order) return false;
    try {
        const [[data]] = await db.query(
            `SELECT u.name,u.email,
            (SELECT count(*) FROM orders WHERE user_id=u.id AND (payment_status='completed' OR payment_status IS NULL)
             AND (created_at,id)<=(SELECT created_at,id FROM orders WHERE id=?)) AS number,
            (SELECT string_agg('Book ID: ' || book_id || ' (Qty: ' || quantity || ')', ', ')
             FROM order_items WHERE order_id=?) AS items FROM users u WHERE u.id=?`,
            [order.id, order.id, order.user_id]
        );
        const response = await fetch(process.env.AZURE_LOGIC_APP_URL, {
            method: 'POST',
            signal: AbortSignal.timeout(10000),
            headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'order-' + order.id },
            body: JSON.stringify({
                customerEmail: data.email,
                customerName: data.name,
                orderTotal: Number(order.total).toFixed(2),
                orderId: '#' + data.number,
                orderItems: data.items,
            }),
        });
        await response.body?.cancel();
        if (!response.ok) throw new Error('Email rejected');
        await db.query('UPDATE orders SET notify_at=NULL WHERE id=?', [order.id]);
    } catch (error) {
        console.warn('Email delivery failed', order.id, error.name);
        if (order.notify_attempts >= 5) await db.query('UPDATE orders SET notify_at=NULL WHERE id=?', [order.id]);
        else retry();
    }
    return true;
}

// Reuse one fresh upload in memory. The persisted URL covers restarts and concurrent uploads.
let upload;
function useUpload(url, buffer) {
    upload = { url, buffer };
    setTimeout(() => {
        if (upload?.url === url) upload = undefined;
    }, 60000).unref();
}

async function index() {
    const [result] = await db.query(`UPDATE books SET index_status='indexing',
        index_after=now()+interval '15 minutes', index_attempts=index_attempts+1
        WHERE id=(SELECT id FROM books WHERE index_after<=now() ORDER BY index_after
        LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id,title,author,content_url,index_attempts`);
    const book = result.rows[0];
    if (!book) return false;
    let status;
    try {
        let buffer;
        if (upload?.url === book.content_url) {
            buffer = upload.buffer;
            upload = undefined;
        } else {
            const response = await fetch(book.content_url, { signal: AbortSignal.timeout(60000) });
            if (!response.ok) throw new Error('PDF unavailable');
            buffer = await response.arrayBuffer();
        }
        // Long scans can outlast the initial lease. Stop if another upload replaces this job.
        let renewAt = Date.now() + 240000;
        async function renew() {
            if (Date.now() < renewAt) return;
            const [lease] = await db.query(`UPDATE books SET index_after=now()+interval '15 minutes'
                WHERE id=? AND content_url=? AND index_attempts=? AND index_status='indexing'`,
                [book.id, book.content_url, book.index_attempts]);
            if (!lease.affectedRows) throw Object.assign(new Error('Upload replaced'), { code: 'SUPERSEDED' });
            renewAt = Date.now() + 240000;
        }
        const indexed = await require('../services/catalogIndex').indexUpload(book, book.content_url, buffer, renew);
        status = indexed.pages ? 'ready' : 'no text';
    } catch (error) {
        if (error.code === 'SUPERSEDED') return true;
        console.warn('Indexing failed', book.id, error.name);
        status = book.index_attempts < 3 ? 'retry' : 'failed';
        if (status === 'retry') retry();
    }
    await db.query(
        `UPDATE books SET index_status=?, index_after=CASE WHEN ?::text='retry'
        THEN now()+interval '1 minute' END WHERE id=? AND content_url=?`,
        [status, status, book.id, book.content_url]
    );
    return true;
}

function retry() {
    setTimeout(() => wake(true), 65000).unref();
}
let active = false,
    again = false,
    next = 0;
async function wake(force = false) {
    if (!force && Date.now() < next) return;
    if (active) {
        again = true;
        return;
    }
    next = Date.now() + 60000;
    active = true;
    try {
        do {
            again = false;
            const outcomes = await Promise.allSettled(
                [mail, index].map(async (run) => {
                    while (await run()) {
                        /* Drain due jobs one at a time per queue. */
                    }
                })
            );
            const failure = outcomes.find((outcome) => outcome.status === 'rejected');
            if (failure) throw failure.reason;
        } while (again);
    } catch (error) {
        console.warn('Background processing deferred', error.code);
        retry();
    } finally {
        active = false;
    }
}
module.exports = { wake, useUpload };
