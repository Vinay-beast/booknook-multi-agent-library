import { unitPrice } from '../../../backend/pricing.mjs';
import { create } from 'zustand';
import { getToken, setAuthToken, clearAuthToken } from '../lib/api.js';

function cartState(cart) {
    const paise = cart.reduce((sum, c) =>
        sum + Math.round(unitPrice(c.book.price, c.mode, c.rentDays) * 100) * c.qty, 0);
    return { cart, cartTotal: paise / 100 };
}

function cacheUser(user) {
    if (!user) return;
    const { id, name, email, profile_pic, is_admin, has_password } = user;
    try {
        localStorage.setItem('user_cache', JSON.stringify({ id, name, email, profile_pic, is_admin, has_password }));
    } catch { /* Storage is optional. */ }
}

function cachedUser() {
    try { return JSON.parse(localStorage.getItem('user_cache')); } catch { return null; }
}

const closed = { panel: null, activeBookId: null, readerBookId: null };
const useStore = create((set, get) => ({
    token: null,
    user: null,

    setAuth(token, user) {
        setAuthToken(token);
        cacheUser(user);
        set({ token, user });
    },
    setUser(user) {
        if (get().user && get().user.id !== user.id) return;
        if (!get().token) return;
        cacheUser(user);
        set({ user });
    },
    logout() {
        clearAuthToken();
        try { localStorage.removeItem('user_cache'); } catch { }
        set(useStore.getInitialState(), true);
    },

    // ---------- Cart ----------
    ...cartState([]),
    addToCart(book, mode = 'buy', { rentDays = 30, giftEmail = '' } = {}) {
        set(s => {
            const existing = s.cart.findIndex(c => c.book.id === book.id && c.mode === mode &&
                (mode !== 'rent' || c.rentDays === rentDays) &&
                (mode !== 'gift' || c.giftEmail === giftEmail.trim()));
            const cart = [...s.cart];
            if (existing >= 0) {
                cart[existing] = { ...cart[existing], qty: cart[existing].qty + 1 };
            } else {
                cart.push({ lineId: crypto.randomUUID(), book, qty: 1, mode, rentDays, giftEmail: giftEmail.trim() });
            }
            return cartState(cart);
        });
    },
    removeFromCart(lineId) {
        set(s => cartState(s.cart.filter(c => c.lineId !== lineId)));
    },
    updateQty(lineId, qty) {
        if (qty <= 0) return get().removeFromCart(lineId);
        set(s => cartState(s.cart.map(c => c.lineId === lineId ? { ...c, qty } : c)));
    },
    finishCheckout(lines) {
        const purchased = new Map(lines.map(c => [c.lineId, c.qty]));
        set(s => cartState(s.cart.map(c => purchased.has(c.lineId)
            ? { ...c, qty: c.qty - purchased.get(c.lineId) } : c).filter(c => c.qty > 0)));
    },
    clearCart() { set(cartState([])); },

    // ---------- Wishlist ----------
    wishlistIds: new Set(),
    wishlistBooks: [],

    setWishlist(books) {
        set({ wishlistBooks: books, wishlistIds: new Set(books.map(b => String(b.book_id ?? b.id))) });
    },
    addWishlistId(id) {
        set(s => ({ wishlistIds: new Set([...s.wishlistIds, String(id)]) }));
    },
    removeWishlistId(id) {
        set(s => {
            const n = new Set(s.wishlistIds);
            n.delete(String(id));
            return {
                wishlistIds: n,
                wishlistBooks: s.wishlistBooks.filter(b => String(b.book_id ?? b.id) !== String(id))
            };
        });
    },

    // ---------- Support Page State ----------
    supportTab: 'chat',
    setSupportTab(t) { set({ supportTab: t }); },
    supportMessages: [{ role: 'bot', text: 'Hi! I can help resolve order and payment issues. Describe your problem or use the quick actions below.' }],
    setSupportMessages(fn) { set(s => ({ supportMessages: typeof fn === 'function' ? fn(s.supportMessages) : fn })); },

    // Only one transient surface can own the screen at a time.
    ...closed,
    togglePanel(name) { set(s => s.panel === name ? closed : { ...closed, panel: name }); },
    closePanel(name) { if (!name || get().panel === name) set(closed); },
    setActiveBook(id) { set({ ...closed, panel: 'book', activeBookId: id }); },
    closeActiveBook() { get().closePanel('book'); },
    openReader(id) { set({ ...closed, panel: 'reader', readerBookId: id }); },
    closeReader() { get().closePanel('reader'); },
    toggleCart() { get().togglePanel('cart'); },
    toggleShoppingAgent() { get().togglePanel('shopping'); },
    toggleAiChat() { get().togglePanel('chat'); },
}));

// Restore before routing without putting the previous session in the logout snapshot.
if (getToken()) useStore.setState({ token: getToken(), user: cachedUser() });

export default useStore;
