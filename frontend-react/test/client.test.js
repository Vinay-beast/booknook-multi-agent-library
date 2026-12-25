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

test('saving progress preserves cached pages and separates catalog sort modes', async t => {
    const { saveReadingProgress } = await import('../src/lib/api.js');
    const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json([]));
    await getBooks(2, 10, undefined, false, 'title');
    await saveReadingProgress('token', 'book', 3, 12);
    await getBooks(2, 10, undefined, false, 'title');
    await getBooks(2, 10, undefined, false, 'price_desc');
    assert.equal(fetch.mock.callCount(), 3);
    assert.match(fetch.mock.calls[2].arguments[0], /sort=price_desc/);
});

test('cart keeps distinct rental terms and gift recipients across partial checkout', async () => {
    const { default: store } = await import('../src/store/useStore.js');
    const { addToCart, finishCheckout, clearCart } = store.getState();
    const book = { id: 'b-123', price: 1000 };
    addToCart(book, 'rent', { rentDays: 30 });
    addToCart(book, 'rent', { rentDays: 60 });
    addToCart(book, 'gift', { giftEmail: 'a@example.org' });
    addToCart(book, 'gift', { giftEmail: 'b@example.org' });
    assert.equal(store.getState().cart.length, 4);
    assert.equal(store.getState().cartTotal, 2850);
    finishCheckout([store.getState().cart[1]]);
    assert.equal(store.getState().cartTotal, 2350);
    assert.equal(store.getState().cart[0].rentDays, 30);
    clearCart();
});
