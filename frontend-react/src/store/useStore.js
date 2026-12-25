import { unitPrice } from '../../../backend/pricing.mjs';
import { create } from 'zustand';
import { setAuthToken, clearAuthToken } from '../lib/api.js';

function cartState(cart) {
    const paise = cart.reduce((sum, c) =>
        sum + Math.round(unitPrice(c.book.price, c.mode, c.rentDays) * 100) * c.qty, 0);
    return { cart, cartTotal: paise / 100 };
}

const useStore = create((set, get) => ({
    // ---------- Auth ----------
    token: null,
    user: null,
    authLoading: false,
    authError: null,

    setAuth(token, user) {
        setAuthToken(token);
        set({ token, user });
    },
    setUser(user) { set({ user }); },
    setAuthLoading(v) { set({ authLoading: v }); },
    setAuthError(msg) { set({ authError: msg }); },
    logout() {
        clearAuthToken();
        try { localStorage.removeItem('user_cache'); } catch { }
        set({ ...useStore.getInitialState(), theme: get().theme });
    },

    // ---------- Cart ----------
    ...cartState([]),
    cartOpen: false,

    setCartOpen(v) { set({ cartOpen: v }); },
    toggleCart() { set(s => ({ cartOpen: !s.cartOpen })); },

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

    // ---------- Book cache ----------
    bookCache: {},          // id → book object
    cacheBook(book) {
        if (!book?.id) return;
        set(s => ({ bookCache: { ...s.bookCache, [book.id]: book } }));
    },
    getCachedBook(id) { return get().bookCache[id] || null; },

    // ---------- Gift notification ----------
    giftCount: 0,
    setGiftCount(n) { set({ giftCount: n }); },

    // ---------- Theme ----------
    theme: 'dark',
    setTheme(t) { set({ theme: t }); },

    // ---------- Support Page State ----------
    supportTab: 'chat',
    setSupportTab(t) { set({ supportTab: t }); },
    supportMessages: [{ role: 'bot', text: 'Hi! I can help resolve order and payment issues. Describe your problem or use the quick actions below.' }],
    setSupportMessages(fn) { set(s => ({ supportMessages: typeof fn === 'function' ? fn(s.supportMessages) : fn })); },

    // ---------- Global modals / state ----------
    activeBookId: null,     // open in BookModal
    readerBookId: null,     // open in ReaderModal
    setActiveBook(id) { set({ activeBookId: id }); },
    closeActiveBook() { set({ activeBookId: null }); },
    openReader(id) { set({ readerBookId: id }); },
    closeReader() { set({ readerBookId: null }); },

    // ---------- Agent panels ----------
    shoppingAgentOpen: false,
    toggleShoppingAgent() { set(s => ({ shoppingAgentOpen: !s.shoppingAgentOpen, aiChatOpen: false })); },
    aiChatOpen: false,
    toggleAiChat() { set(s => ({ aiChatOpen: !s.aiChatOpen, shoppingAgentOpen: false })); },
}));

export default useStore;
