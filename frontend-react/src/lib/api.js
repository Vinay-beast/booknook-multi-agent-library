const API_BASE = import.meta.env?.VITE_API_URL ?? '/api';
const TIMEOUT_MS = 30000;

// ---------- Token ----------
let __token = null;
try { __token = localStorage.getItem('token') || null; } catch { }

export function setAuthToken(t) {
    if (t !== __token) resetReads();
    __token = t || null;
    try { t ? localStorage.setItem('token', t) : localStorage.removeItem('token'); } catch { }
}
export function clearAuthToken() { setAuthToken(null); }
export function getToken() { return __token; }

function authHeader(t) {
    const k = t || __token;
    return k ? { Authorization: `Bearer ${k}` } : {};
}

// ---------- Core fetch ----------
async function fetchTimeout(url, opts = {}, ms = TIMEOUT_MS) {
    const timeout = AbortSignal.timeout(ms);
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
    return fetch(url, { ...opts, signal });
}

const pending = new Map();
const catalog = new Map();
let generation = 0;
function resetReads() {
    generation++;
    pending.clear();
    catalog.clear();
}

function request(endpoint, options = {}) {
    const method = options.method ?? 'GET';
    if (method !== 'GET' && endpoint !== '/reviews/ratings/bulk') {
        if (!/^\/(orders|admin\/(books|orders)|google-books|book-content)\b/.test(endpoint)) {
            if (/^\/(summaries|recommendations|shopping-agent|admin\/services|resolution-agent\/process)\b/.test(endpoint)) {
                return send(endpoint, options);
            }
            const prefix = endpoint.split('/')[1];
            const invalidate = () => {
                for (const [key, task] of pending) {
                    if (task.resource === prefix) pending.delete(key);
                }
            };
            invalidate();
            return send(endpoint, options).finally(invalidate);
        }
        resetReads();
        return send(endpoint, options).finally(resetReads);
    }
    const key = JSON.stringify([options.token || __token, endpoint, options.body]);
    const cacheable = endpoint.startsWith('/books?') || endpoint.startsWith('/books/search?');
    const hit = catalog.get(key);
    if (!options.refresh && hit && hit.until > Date.now()) return Promise.resolve(hit.value);
    // A caller with its own cancellation signal must never cancel another caller.
    if (!options.signal && pending.has(key)) return pending.get(key).promise;
    const revision = generation;
    const task = send(endpoint, options).then(value => {
        if (cacheable && generation === revision && !options.signal?.aborted) {
            if (catalog.size >= 12) catalog.delete(catalog.keys().next().value);
            catalog.set(key, { value, until: Date.now() + 15000 });
        }
        return value;
    }).finally(() => {
        if (pending.get(key)?.promise === task) pending.delete(key);
    });
    if (!options.signal) pending.set(key, { promise: task, resource: endpoint.split(/[/?]/)[1] });
    return task;
}

async function send(endpoint, { method = 'GET', body = null, token = null, headers = {}, timeoutMs = TIMEOUT_MS, signal } = {}) {
    const retry = method === 'GET' ? 1 : 0;
    const url = `${API_BASE}${endpoint}`;
    const form = body instanceof FormData;
    const baseHeaders = { ...(!form && body != null && { 'Content-Type': 'application/json' }), ...authHeader(token), ...headers };
    const opts = { method, signal, headers: baseHeaders, body: form ? body : body != null ? JSON.stringify(body) : undefined };

    let lastErr;
    for (let attempt = 0; attempt <= retry; attempt++) {
        try {
            const res = await fetchTimeout(url, opts, timeoutMs);
            const text = await res.text();
            let data = null;
            try { data = text ? JSON.parse(text) : null; } catch { data = text || null; }
            if (!res.ok) {
                const e = new Error(data?.message || data?.error || `${res.status} ${res.statusText}`);
                e.status = res.status; e.data = data;
                throw e;
            }
            return data;
        } catch (err) {
            lastErr = err;
            const is4xx = err?.status >= 400 && err?.status < 500;
            if (signal?.aborted || is4xx || attempt === retry) break;
            await new Promise(r => setTimeout(r, 300 * (attempt + 1)));
        }
    }
    throw lastErr;
}

const upload = (endpoint, body, options = {}) => request(endpoint, { method: 'POST', ...options, body });
const GET = (e, o = {}) => request(e, { ...o, method: 'GET' });
const POST = (e, b, o = {}) => request(e, { ...o, method: 'POST', body: b });
const PUT = (e, b, o = {}) => request(e, { ...o, method: 'PUT', body: b });
const DEL = (e, o = {}) => request(e, { ...o, method: 'DELETE' });

// ---------- Mappers ----------
function mapBook(raw) {
    if (!raw) return null;
    return { id: raw.id, title: raw.title, author: raw.author, price: Number(raw.price || 0), stock: raw.stock, description: raw.description || '', image_url: raw.image_url || raw.cover || '', google_books_id: raw.google_books_id || null };
}
function mapUser(raw) {
    if (!raw) return null;
    return { id: raw.id, name: raw.name, email: raw.email, phone: raw.phone || '', bio: raw.bio || '', profile_pic: raw.profile_pic || '', has_password: raw.has_password, addresses: Array.isArray(raw.addresses) ? raw.addresses : [], is_admin: !!raw.is_admin };
}

// ---------- Auth ----------
// Start a sleeping API while the visitor fills in the form. Never block login on it.
let warmed = false;
export function warmApi() {
    if (warmed) return;
    warmed = true;
    fetchTimeout(`${API_BASE}/health`, { cache: 'no-store' }).catch(() => {});
}

async function authenticate(endpoint, body) {
    const data = await POST(endpoint, body, { timeoutMs: 65000 });
    return { token: data.token, user: mapUser(data.user) };
}
export const login = credentials => authenticate('/auth/login', credentials);
export const register = user => authenticate('/auth/register', user);
export const loginWithGoogle = token => authenticate('/auth/google-login', { token });

// ---------- Profile ----------
export async function getProfile(token) { return mapUser(await GET('/users/profile', { token })); }
export async function updateProfile(token, body) {
    const data = await PUT('/users/profile', body, { token });
    return mapUser(data?.user || data);
}
export async function changePassword(token, body) { return PUT('/users/password', body, { token }); }
export async function uploadProfilePic(token, file) {
    const fd = new FormData();
    fd.append('profile_pic', file);
    const data = await upload('/users/profile', fd, { token, method: 'PUT' });
    return mapUser(data?.user || data);
}

// ---------- Addresses ----------
export async function listAddresses(token) {
    const res = await GET('/users/addresses', { token });
    const arr = Array.isArray(res) ? res : (res?.addresses || []);
    return arr.map(a => ({ id: a.id ?? a.address_id ?? null, label: a.label ?? 'Address', recipient: a.recipient ?? a.name ?? '', street: a.street ?? a.line1 ?? '', city: a.city ?? '', state: a.state ?? '', zip: a.zip ?? a.postal_code ?? '' })).filter(a => a.id);
}
export async function addAddress(token, addr) { return POST('/users/addresses', addr, { token }); }
export async function deleteAddress(token, id) { return DEL(`/users/addresses/${id}`, { token }); }

// ---------- Books ----------
export async function getBooks(page = 1, limit = 20, signal, refresh = false, sort = 'default') {
    const res = await GET(`/books?page=${page}&limit=${limit}&sort=${encodeURIComponent(sort)}`, { signal, refresh });
    const books = (res?.books || res || []).map(mapBook);
    return { books, total: res?.total ?? books.length };
}
export async function searchBooks(query, page = 1, limit = 20, signal, sort = 'default') {
    const res = await GET(`/books/search?query=${encodeURIComponent(query)}&page=${page}&limit=${limit}&sort=${encodeURIComponent(sort)}`, { signal });
    const books = (res?.books || res || []).map(mapBook);
    return { books, total: res?.total ?? books.length };
}
export async function getBookById(id) { return mapBook(await GET(`/books/${encodeURIComponent(id)}`)); }

// ---------- Orders ----------
export async function placeOrder(token, data) { return POST('/orders', data, { token }); }
export const ORDER_PAGE_SIZE = 20;

export async function getOrderPage(token, page, status, signal) {
    const data = await GET(`/orders?page=${page}&status=${encodeURIComponent(status)}`, { token, signal });
    if (Array.isArray(data)) {
        // Earlier deployments return the entire history, newest first, and ignore query parameters.
        // Number before filtering so the same order keeps its number across tabs.
        const matches = data
            .map((order, index) => ({ ...order, display_number: order.display_number ?? data.length - index }))
            .filter(order => status === 'all' || (order.status || 'pending').toLowerCase() === status);
        const start = (page - 1) * ORDER_PAGE_SIZE;
        return { orders: matches.slice(start, start + ORDER_PAGE_SIZE), total: matches.length };
    }
    if (!Array.isArray(data?.orders) || !Number.isInteger(data.total) || data.total < 0) {
        throw new Error('Unexpected order history response');
    }
    return data;
}
export async function getOrders(token) {
    const res = await GET('/orders', { token });
    return Array.isArray(res) ? res : (res?.orders || []);
}

// ---------- Admin ----------
export function getAdminPage(token, kind, options) {
    return GET(`/admin/page/${kind}?${new URLSearchParams(options)}`, { token });
}
export function getImportedIds(token) { return GET('/admin/imported', { token }); }
export async function updateOrderStatus(token, id, status) { return PUT(`/admin/orders/${id}/status`, { status }, { token }); }
export async function deleteUnpaidOrders(token) { return DEL('/admin/orders/unpaid', { token }); }
export async function getAdminStats(token) { return GET('/admin/stats', { token }); }
export async function createBookAdmin(token, payload) { return POST('/admin/books', payload, { token }); }
export async function updateBookAdmin(token, id, payload) { return PUT(`/admin/books/${id}`, payload, { token }); }
export async function deleteBookAdmin(token, id) { return DEL(`/admin/books/${id}`, { token }); }

// ---------- Library ----------
export async function getLibrary(token) {
    const res = await GET('/library', { token });
    // Backend returns { owned: [{book:{...}, purchased_at}], rented: [{book:{...}, rental_end}] }
    // Normalize so each item has flat fields: title, author, image_url, book_id, expires_at
    const normalize = (arr) => (arr || []).map(x => {
        const b = x.book || x;
        return { ...b, book_id: b.id ?? x.book_id, expires_at: x.rental_end ?? x.expires_at ?? null };
    });
    return { owned: normalize(res?.owned), rented: normalize(res?.rented) };
}

// ---------- Gifts ----------
export async function getMyGifts(token) { const res = await GET('/gifts/mine', { token }); return Array.isArray(res) ? res : []; }
export async function claimSpecificGift(token, giftId) { return POST(`/gifts/claim/${giftId}`, {}, { token }); }
export async function markAllGiftsRead(token) { return POST('/gifts/read-all', {}, { token }); }

// ---------- Book Content ----------
export async function getBookReadingAccess(token, bookId) { return request(`/book-content/${bookId}/read`, { token }); }
export async function uploadBookContent(token, bookId, file, pageCount) {
    const fd = new FormData(); fd.append('content', file); if (pageCount) fd.append('page_count', pageCount);
    return upload(`/book-content/${bookId}/content`, fd, { token });
}
export async function uploadBookCover(token, bookId, file) {
    const fd = new FormData(); fd.append('cover', file);
    return upload(`/book-content/${bookId}/cover`, fd, { token });
}

// ---------- Wishlist ----------
export async function getWishlist(token) { const res = await GET('/wishlist', { token }); return Array.isArray(res) ? res : []; }
export async function addToWishlist(token, bookId) { return POST(`/wishlist/${bookId}`, {}, { token }); }
export async function removeFromWishlist(token, bookId) { return DEL(`/wishlist/${bookId}`, { token }); }

// ---------- Reviews ----------
export async function getBookReviews(bookId) {
    const res = await GET(`/reviews/book/${bookId}`);
    // Backend returns { reviews: [...], avgRating, totalReviews } — extract the array
    return Array.isArray(res) ? res : (res?.reviews || []);
}
export async function getBulkRatings(bookIds) { return POST('/reviews/ratings/bulk', { bookIds }); }
export async function canReviewBook(token, bookId) { return GET(`/reviews/can-review/${bookId}`, { token }); }
export async function submitReview(token, bookId, rating, reviewText) { return POST(`/reviews/${bookId}`, { rating, reviewText }, { token }); }
export async function deleteReview(token, bookId) { return DEL(`/reviews/${bookId}`, { token }); }

// ---------- Google Books ----------
export async function searchGoogleBooks(token, query, maxResults = 20, signal) { return GET(`/google-books/search?q=${encodeURIComponent(query)}&maxResults=${maxResults}`, { token, signal }); }
export async function importGoogleBook(token, bookData) { return POST('/google-books/import', bookData, { token }); }
export async function bulkImportGoogleBooks(token, books) { return POST('/google-books/bulk-import', { books }, { token }); }

// ---------- AI ----------
export async function chatRecommendation(token, message) { return POST('/recommendations/chat', { message }, { token, timeoutMs: 90000 }); }
export async function processShoppingQuery(token, query) { return POST('/shopping-agent/process', { query }, { token, timeoutMs: 90000 }); }
export async function processResolutionQuery(token, query) { return POST('/resolution-agent/process', { query }, { token, timeoutMs: 90000 }); }
export async function getPaymentIssues(token) { return GET('/resolution-agent/payment-issues', { token }); }
export async function resolvePayment(token, orderId) { return POST(`/resolution-agent/resolve-payment/${orderId}`, {}, { token }); }
export async function simulatePaymentFailure(token) { return POST('/resolution-agent/demo/simulate-failure', {}, { token }); }

// ---------- Book Search (image) ----------
export async function searchBookByImage(token, imageFile, signal) {
    const fd = new FormData(); fd.append('image', imageFile);
    return upload('/book-search/image', fd, { token, signal, timeoutMs: 95000 });
}

// ---------- Reading Progress ----------
export async function getReadingProgress(token) { return GET('/reading-progress?view=library', { token }); }
export async function getBookProgress(token, bookId) { return GET(`/reading-progress/${bookId}`, { token }); }
export async function saveReadingProgress(token, bookId, currentPage, totalPages) { return POST('/reading-progress', { book_id: bookId, current_page: currentPage, total_pages: totalPages }, { token }); }

// ---------- Summaries ----------
export async function generateBookSummary(token, bookId, startPage = null, endPage = null, refresh = false) { return POST('/summaries/generate', { bookId, startPage, endPage, refresh }, { token, timeoutMs: 90000 }); }

// ---------- Payments ----------
export async function createRazorpayOrder(token, orderId) {
    return POST('/payments/create-order', { orderId }, { token });
}
export async function verifyPayment(token, razorpayResponse, booknookOrderId) {
    return POST('/payments/verify', { ...razorpayResponse, booknook_order_id: booknookOrderId }, { token });
}

export function checkServices(token) {
    return POST('/admin/services/check', {}, { token, timeoutMs: 45000 });
}
