const { test } = require('node:test');
const assert = require('node:assert/strict');
const { unitPrice, fees } = require('../pricing.mjs');
const db = require('../config/database');
const groq = require('../services/groqClient');

test('pricing rounds per unit and restricts shipping and COD to purchases', () => {
    assert.equal(unitPrice(1000, 'rent', 60), 500);
    assert.equal(unitPrice(1000, 'rent', 30), 350);
    assert.equal(unitPrice(10.01, 'rent', 60), 5.01);
    assert.equal(unitPrice(1000, 'gift'), 1000);
    assert.deepEqual(fees('buy', 'express', 'cod'), { shippingFee: 70, codFee: 10, etaDays: 3 });
    assert.deepEqual(fees('rent', 'priority', 'cod'), { shippingFee: 0, codFee: 0, etaDays: 0 });
});

test('empty catalog stops before requesting any inference', async (t) => {
    const router = require('../routes/recommendations');
    const chat = router.stack.find((r) => r.route?.path === '/chat').route.stack.at(-1).handle;
    const model = t.mock.method(groq, 'runAgent', async () => ({}));
    const query = t.mock.method(db, 'query', async () => [[]]);
    const res = {
        json(data) {
            this.data = data;
        },
        status() {
            return this;
        },
    };
    await chat({ user: { id: 1 }, body: { message: 'Recommend fiction' } }, res);
    assert.deepEqual(res.data.recommendations, []);
    assert.equal(query.mock.callCount(), 1);
    assert.equal(model.mock.callCount(), 0);
});

test('batch checkout combines duplicate quantities and issues one stock update', async (t) => {
    const router = require('../routes/orders');
    const create = router.stack
        .find((r) => r.route?.path === '/' && r.route.methods.post)
        .route.stack.at(-1).handle;
    const calls = [];
    const conn = {
        async query(sql, args) {
            calls.push({ sql, args });
            if (sql.startsWith('SELECT id'))
                return [
                    [
                        { id: 'a', price: '100.00', stock: 4 },
                        { id: 'b', price: '150.00', stock: 3 },
                    ],
                ];
            if (sql.includes('INSERT INTO orders')) return [{ rows: [{ id: 12, total: args[2] }] }];
            return [{ rows: [] }];
        },
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
    };
    t.mock.method(db, 'getConnection', async () => conn);
    const req = {
        user: { id: 1 },
        body: {
            mode: 'buy', shipping_address_id: 1,
            payment_method: 'cod',
            items: ['a', 'b', 'a'].map((book_id) => ({ book_id, quantity: 1 })),
        },
    };
    const res = {
        status(code) {
            this.code = code;
            return this;
        },
        json(data) {
            this.data = data;
        },
    };
    await create(req, res);
    assert.equal(res.code, 201);
    assert.equal(res.data.order.total, 390);
    assert.equal(calls.length, 5);
    assert.deepEqual(calls[2].args, [
        ['a', 'b'],
        [2, 1],
    ]);
});

test('mixed PDFs use local OCR only for pages without embedded text', async t => {
    const { extractPages } = require('../services/catalogIndex');
    const search = require('../services/pageSearch');
    const recognize = t.mock.method(search, 'localOCR', async png => {
        assert.equal(png.toString('ascii', 1, 4), 'PNG');
        return 'Scanned page';
    });
    const stream = body => '<< /Length ' + body.length + ' >>\nstream\n' + body + '\nendstream';
    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] /MediaBox [0 0 320 120] >>',
        '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>',
        '<< /Type /Page /Parent 2 0 R /Contents 7 0 R >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        stream('BT /F1 18 Tf 20 40 Td (Embedded page) Tj ET'),
        stream('20 40 50 20 re f')
    ];
    let pdf = '%PDF-1.4\n';
    let xref = 'xref\n0 8\n0000000000 65535 f \n';
    objects.forEach((object, i) => {
        xref += String(pdf.length).padStart(10, '0') + ' 00000 n \n';
        pdf += (i + 1) + ' 0 obj\n' + object + '\nendobj\n';
    });
    pdf += xref + 'trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n' + pdf.length + '\n%%EOF';
    assert.deepEqual(await extractPages(Buffer.from(pdf)), [
        { pageNumber: 1, text: 'Embedded page' },
        { pageNumber: 2, text: 'Scanned page' }
    ]);
    assert.equal(recognize.mock.callCount(), 1);
});

test('a purchase without a delivery address stops before reserving stock', async t => {
    const handler = require('../routes/orders').stack.find(r => r.route?.methods.post && r.route.path === '/').route.stack.at(-1).handle;
    const query = t.mock.fn();
    t.mock.method(db, 'getConnection', async () => ({
        query, async beginTransaction() {}, async rollback() {}, release() {}
    }));
    const res = { status(code) { this.code = code; return this; }, json(data) { this.data = data; } };
    await handler({ user: { id: 4 }, body: { mode: 'buy', items: [{ book_id: 'a', quantity: 1 }] } }, res);
    assert.equal(res.code, 400);
    assert.match(res.data.message, /delivery address/);
    assert.equal(query.mock.callCount(), 0);
});

test('a real payment review stays unresolved', async t => {
    const handler = require('../routes/resolutionAgent').stack.find(r => r.route?.path === '/resolve-payment/:orderId').route.stack.at(-1).handle;
    t.mock.method(db, 'query', async sql => {
        if (sql.includes('SELECT')) return [[{ id: 9, payment_status: 'failed' }]];
        assert.match(sql, /SET review_requested_at/);
        return [{ affectedRows: 1 }];
    });
    const res = { json(value) { this.body = value; } };
    await handler({ params: { orderId: 9 }, user: { id: 1 } }, res);
    assert.equal(res.body.resolved, false);
    assert.equal(res.body.escalated, true);
});
