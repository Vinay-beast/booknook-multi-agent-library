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

test('checkout verifies once even when Razorpay dismisses before verification finishes', async t => {
    const { submitOrder } = await import('../src/lib/checkout.js');
    let mode = 'dismiss';
    globalThis.window = { Razorpay: class {
        constructor(options) { this.options = options; }
        open() {
            if (mode !== 'dismiss') {
                this.options.handler({ razorpay_order_id: 'provider' });
                this.options.handler({ razorpay_order_id: 'provider' });
            }
            this.options.modal.ondismiss();
        }
    } };
    t.after(() => delete globalThis.window);
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        calls.push(url);
        const body = JSON.parse(options.body);
        if (url.endsWith('/orders')) return Response.json({ order: { id: 42, payment_status: mode } });
        if (url.endsWith('/create-order')) {
            assert.deepEqual(body, { orderId: 42 });
            return Response.json({ orderId: 'provider', amount: 1200, key: 'fixture' });
        }
        assert.equal(body.booknook_order_id, 42);
        if (mode === 'failure') return Response.json({ message: 'Review required' }, { status: 409 });
        return Response.json({ success: true });
    });
    const pay = () => submitOrder('fixture', { payment_method: 'razorpay', checkout_key: 'same' });
    assert.equal(await pay(), null);
    assert.equal(calls.length, 2);
    mode = 'failure';
    await assert.rejects(pay(), /Review required/);
    mode = 'pending';
    assert.equal((await pay()).id, 42);
    mode = 'completed';
    assert.equal((await pay()).id, 42);
    assert.equal(calls.filter(url => url.endsWith('/verify')).length, 2);
    assert.equal(calls.length, 9);
});

test('cash on delivery skips Razorpay and requires a saved order', async t => {
    const { submitOrder } = await import('../src/lib/checkout.js');
    const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ order: { id: 23 } }));
    const payload = { payment_method: 'cod' };
    assert.equal((await submitOrder('token', payload)).id, 23);
    assert.equal(fetch.mock.callCount(), 1);
    fetch.mock.mockImplementation(async () => Response.json({}));
    await assert.rejects(submitOrder('token', payload), /create order/);
});

test('profile upload sends just the image, and image search respects cancellation', async t => {
    const { uploadProfilePic, searchBookByImage } = await import('../src/lib/api.js');
    const image = new Blob(['fixture'], { type: 'image/png' });
    const fetch = t.mock.method(globalThis, 'fetch', async (_, { headers, body, signal }) => {
        assert.equal(headers['Content-Type'], undefined);
        signal.throwIfAborted();
        assert.deepEqual([...body.keys()], ['profile_pic']);
        return Response.json({ id: 1, bio: 'intact' });
    });
    assert.equal((await uploadProfilePic('token', image)).bio, 'intact');
    await assert.rejects(searchBookByImage('token', image, AbortSignal.abort()), { name: 'AbortError' });
    assert.equal(fetch.mock.callCount(), 2);
});

test('opening a panel replaces its predecessor and a late close cannot dismiss the new panel', async () => {
    const { default: store } = await import('../src/store/useStore.js');
    const { togglePanel, toggleCart, setActiveBook, openReader, closeActiveBook, closeReader } = store.getState();
    togglePanel('account');
    togglePanel('gifts');
    assert.equal(store.getState().panel, 'gifts');
    togglePanel('camera');
    setActiveBook('book-1');
    openReader('book-1');
    closeActiveBook();
    assert.equal(store.getState().activeBookId, null);
    assert.equal(store.getState().readerBookId, 'book-1');
    toggleCart();
    closeReader();
    assert.equal(store.getState().readerBookId, null);
    assert.equal(store.getState().panel, 'cart');
    toggleCart();
    assert.equal(store.getState().panel, null);
});

test('login proceeds while the one-time API warmup is still pending', async t => {
    const { warmApi, login } = await import('../src/lib/api.js');
    const pending = Promise.withResolvers();
    const fetch = t.mock.method(globalThis, 'fetch', async url => url.endsWith('/health')
        ? pending.promise : Response.json({ token: 'fixture', user: { id: 1 } }));
    try {
        warmApi();
        warmApi();
        assert.equal(fetch.mock.callCount(), 1);
        assert.equal(fetch.mock.calls[0].arguments[1].headers, undefined);
        const result = await login({ email: 'fixture@example.org', password: 'fixture' });
        assert.equal(result.user.id, 1);
        assert.equal(fetch.mock.callCount(), 2);
    } finally {
        pending.resolve(Response.json({ status: 'ok' }));
    }
});

test('signing out clears the restored account, panels and cart', async () => {
    const { default: store } = await import('../src/store/useStore.js');
    const { setAuth, togglePanel, logout, addToCart } = store.getState();
    setAuth('fixture', { id: 2, name: 'Reader' });
    togglePanel('camera');
    addToCart({ id: '1', price: 200 });
    logout();
    assert.equal(store.getState().token, null);
    assert.equal(store.getState().user, null);
    assert.equal(store.getState().panel, null);
    assert.equal(store.getState().cart.length, 0);
});

test('orders accept the older list response and keep order numbers stable across filters and pages', async t => {
    const { getOrderPage } = await import('../src/lib/api.js');
    const history = Array.from({ length: 43 }, (_, index) => ({
        id: 100 - index, status: index % 2 === 0 ? 'Cancelled' : 'Delivered',
        items: [{ title: 'A book' }]
    }));
    t.mock.method(globalThis, 'fetch', async () => Response.json(history));
    const first = await getOrderPage('fixture', 1, 'all');
    const second = await getOrderPage('fixture', 2, 'cancelled');
    assert.equal(first.total, 43);
    assert.equal(first.orders.length, 20);
    assert.equal(first.orders[0].display_number, 43);
    assert.equal(second.total, 22);
    assert.deepEqual(second.orders.map(o => o.display_number), [3, 1]);
    assert.equal(second.orders[0].items[0].title, 'A book');
    assert.deepEqual(await getOrderPage('fixture', 1, 'active'), { orders: [], total: 0 });
});

test('orders preserve server pages, distinguish empty history and propagate sign-in errors', async t => {
    const { getOrderPage } = await import('../src/lib/api.js');
    const page = { orders: [{ id: 7, display_number: 12, status: 'Delivered' }], total: 21 };
    const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(page));
    assert.deepEqual(await getOrderPage('fixture', 2, 'delivered'), page);
    fetch.mock.mockImplementation(async () => Response.json([]));
    assert.deepEqual(await getOrderPage('fixture', 1, 'all'), { orders: [], total: 0 });
    fetch.mock.mockImplementation(async () => Response.json({ message: 'Expired' }, { status: 401 }));
    await assert.rejects(getOrderPage('fixture', 1, 'all'), { status: 401 });
    fetch.mock.mockImplementation(async () => Response.json({}));
    await assert.rejects(getOrderPage('fixture', 1, 'all'), /Unexpected order/);
});
