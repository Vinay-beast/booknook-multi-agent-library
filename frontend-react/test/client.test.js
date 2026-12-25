import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getBulkRatings, getBooks, getOrders, placeOrder, setAuthToken, searchBooks } from '../src/lib/api.js';
import { openPayment } from '../src/lib/sdk.js';

test('concurrent reads share work, catalog cache expires on mutation and session change', async t => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json([]));
    await Promise.all([getOrders('a'), getOrders('a'), getOrders('b')]);
    assert.equal(fetch.mock.callCount(), 2);
    await getBooks();
    await getBooks();
    assert.equal(fetch.mock.callCount(), 3);
    await placeOrder('a', {});
    await getBooks();
    setAuthToken('b');
    await getBooks();
    assert.equal(fetch.mock.callCount(), 6);
});

test('ambiguous checkout errors never retry order creation', async t => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('offline'); });
    await assert.rejects(placeOrder('a', {}), /offline/);
    assert.equal(fetch.mock.callCount(), 1);
});

test('catalog cancellation reaches fetch', async t => {
    const controller = new AbortController();
    const fetch = t.mock.method(globalThis, 'fetch', async (_, { signal }) => {
        signal.throwIfAborted();
        return Response.json([]);
    });
    controller.abort();
    await assert.rejects(searchBooks('test', 1, 10, controller.signal), { name: 'AbortError' });
    assert.equal(fetch.mock.callCount(), 1);
});

test('checkout waits for dismissal or verification', async t => {
    let options;
    globalThis.window = { Razorpay: class { constructor(o) { options = o; } open() {} } };
    t.after(() => delete globalThis.window);
    const closed = openPayment({});
    options.modal.ondismiss();
    await closed;
    const paid = openPayment({ handler: async () => 'verified' });
    options.handler({});
    assert.equal(await paid, 'verified');
});

test('ratings share one bulk read without clearing the catalog', async t => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json([]));
    const ids = Array.from({ length: 24 }, (_, i) => i + 1);
    await getBooks(1, 24);
    await Promise.all([getBulkRatings(ids), getBulkRatings(ids)]);
    await getBooks(1, 24);
    assert.equal(fetch.mock.callCount(), 2);
    assert.deepEqual(JSON.parse(fetch.mock.calls[1].arguments[1].body).bookIds, ids);
});
