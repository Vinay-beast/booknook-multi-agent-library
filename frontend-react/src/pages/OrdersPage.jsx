import BookCover from '../components/BookCover';
import { useState, useEffect } from 'react';
import { Package, ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';
import useStore from '../store/useStore';
import { getBookById, getOrderPage, ORDER_PAGE_SIZE } from '../lib/api';
import { money, formatDate, calcETA } from '../lib/utils';

const STATUS_COLORS = {
    pending: 'bg-amber-100 text-amber-800 border border-amber-300',
    confirmed: 'bg-blue-100 text-blue-800 border border-blue-300',
    processing: 'bg-purple-100 text-purple-800 border border-purple-300',
    shipped: 'bg-cyan-100 text-cyan-800 border border-cyan-300',
    out_for_delivery: 'bg-indigo-100 text-indigo-800 border border-indigo-300',
    delivered: 'bg-green-100 text-green-800 border border-green-300',
    cancelled: 'bg-red-100 text-red-800 border border-red-300',
    active: 'bg-blue-100 text-blue-900 border border-blue-200',
    completed: 'bg-violet-100 text-violet-900 border border-violet-200',
};

function OrderItem({ item, mode }) {
    const [book, setBook] = useState(null);
    const title = item.title || item.book_title;
    const quantity = item.qty || item.quantity || 1;

    useEffect(() => {
        // The older API only supplies book IDs. Look them up for expanded orders only.
        if (title || !item.book_id) return;
        let active = true;
        getBookById(item.book_id).then(data => {
            if (active) setBook(data);
        }).catch(() => {}); // Keep the original line and price if the book is unavailable.
        return () => { active = false; };
    }, [title, item.book_id]);

    return (
        <div className="flex gap-3 items-start">
            <div className="w-14 h-20 rounded-lg bg-brand-soft shrink-0 overflow-hidden border border-line">
                <BookCover book={book || item} compact />
            </div>
            <div className="flex-1 min-w-0">
                <p className="text-sm font-medium line-clamp-2 break-words">
                    {title || book?.title || (item.book_id ? `Book #${item.book_id}` : 'Book')}
                </p>
                <p className="text-xs text-muted">{item.mode || item.purchase_type || mode || 'Purchase'} × {quantity}</p>
            </div>
            <span className="text-sm shrink-0">{money((item.price ?? item.unit_price ?? 0) * quantity)}</span>
        </div>
    );
}

function OrderCard({ order, displayNum }) {
    const [expanded, setExpanded] = useState(false);
    const status = (order.status || 'pending').toLowerCase();
    const statusClass = STATUS_COLORS[status] || 'bg-black/[0.06] border border-black/10';
    const items = order.items || order.order_items || [];
    const eta = calcETA(order);

    return (
        <div className="card overflow-hidden">
            <button aria-expanded={expanded} className="w-full p-4 flex items-start justify-between gap-3 text-left hover:bg-brand-paper" onClick={() => setExpanded(v => !v)}>
                <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-ink font-semibold text-sm">Order #{displayNum}</span>
                        {String(displayNum) !== String(order.id) && <span className="text-xs text-muted">Ref #{order.id}</span>}
                        <span className={`tag capitalize text-xs ${statusClass}`}>{status.replace(/_/g, ' ')}</span>
                    </div>
                    <p className="text-muted text-xs mt-1">{formatDate(order.created_at)} · {items.length} item{items.length !== 1 ? 's' : ''}</p>
                    {order.mode === 'buy' && eta && status !== 'delivered' && status !== 'cancelled' && (
                        <p className="text-xs text-brand-rust mt-1">Estimated delivery: {formatDate(eta)}</p>
                    )}
                </div>
                <div className="flex items-center gap-3">
                    <span className="price-text font-bold text-base flex-shrink-0">{money(order.total_amount || order.total || 0)}</span>
                    {expanded ? <ChevronUp className="w-4 h-4 text-muted" /> : <ChevronDown className="w-4 h-4 text-muted" />}
                </div>
            </button>

            {expanded && (
                <div className="border-t border-line p-4">
                    {/* Progress bar */}
                    {order.mode === 'buy' && !['delivered', 'cancelled', 'completed'].includes(status) && (
                        <div className="mb-4">
                            {(() => {
                                const stages = ['pending', 'confirmed', 'processing', 'shipped', 'out_for_delivery', 'delivered'];
                                const idx = stages.indexOf(status);
                                const pct = Math.round(((idx + 1) / stages.length) * 100);
                                return (
                                    <>
                                        <div className="progress-track mb-1">
                                            <div className="progress-fill" style={{ width: `${pct}%` }} />
                                        </div>
                                        <div className="flex justify-between text-xs text-muted">
                                            <span>Order placed</span>
                                            <span>Delivered</span>
                                        </div>
                                    </>
                                );
                            })()}
                        </div>
                    )}

                    {/* Items */}
                    <div className="space-y-3">
                        {items.length === 0 && <p className="text-muted text-sm">No item details</p>}
                        {items.map((item, i) => (
                            <OrderItem key={item.id ?? i} item={item} mode={order.mode} />
                        ))}
                    </div>

                    {/* Address */}
                    {order.shipping_address && (
                        <div className="mt-4 pt-4 border-t border-line">
                            <p className="text-xs text-muted mb-1">Delivery Address</p>
                            <p className="text-sm text-muted">{order.shipping_address}</p>
                        </div>
                    )}

                    {/* Price breakdown */}
                    {(order.shipping_fee > 0 || order.cod_fee > 0) && (
                        <div className="mt-4 pt-4 border-t border-line space-y-1.5">
                            <p className="text-xs font-medium text-muted mb-2">Price Breakdown</p>
                            <div className="flex justify-between text-xs">
                                <span className="text-muted">Book subtotal</span>
                                <span className="text-ink">{money((order.subtotal) || ((order.total_amount || order.total || 0) - (order.shipping_fee || 0) - (order.cod_fee || 0)))}</span>
                            </div>
                            {order.shipping_fee > 0 && (
                                <div className="flex justify-between text-xs">
                                    <span className="text-muted">Shipping{order.shipping_speed ? ` (${order.shipping_speed})` : ''}</span>
                                    <span className="text-ink">+{money(order.shipping_fee)}</span>
                                </div>
                            )}
                            {order.cod_fee > 0 && (
                                <div className="flex justify-between text-xs">
                                    <span className="text-muted">COD fee</span>
                                    <span className="text-ink">+{money(order.cod_fee)}</span>
                                </div>
                            )}
                            <div className="flex justify-between text-xs font-semibold pt-1 border-t border-line">
                                <span className="text-ink">Total</span>
                                <span className="text-brand-rust">{money(order.total_amount || order.total || 0)}</span>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

export default function OrdersPage() {
    const token = useStore(s => s.token);
    const [orders, setOrders] = useState([]);
    const [loading, setLoading] = useState(true);
    const [filter, setFilter] = useState('all');

    const [page, setPage] = useState(1);
    const [total, setTotal] = useState(0);
    const [error, setError] = useState(null);
    const logout = useStore(s => s.logout);
    const [refresh, setRefresh] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        setLoading(true);
        setError(null);
        getOrderPage(token, page, filter, signal).then(data => {
            if (signal.aborted) return;
            if (!data.orders.length && page > 1) { setPage(1); return; }
            setOrders(data.orders);
            setTotal(data.total);
        }).catch(err => {
            if (signal.aborted) return;
            setError(err);
            setOrders([]);
            setTotal(0);
        }).finally(() => { if (!signal.aborted) setLoading(false); });
        return () => controller.abort();
    }, [token, page, filter, refresh]);

    const filters = ['all', 'pending', 'delivered', 'active', 'completed', 'cancelled'];

    return (
        <div className="page max-w-4xl">
            <div className="flex items-center justify-between mb-6">
                <div>
                    <h1 className="text-4xl">My orders</h1>
                    <p className="text-muted text-sm mt-1">{error ? 'Orders unavailable' : loading ? 'Loading...' : `${total} order${total !== 1 ? 's' : ''} total`}</p>
                </div>
                <button aria-label="Refresh orders" onClick={() => setRefresh(v => v + 1)} disabled={loading} className="icon-btn">
                    <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                </button>
            </div>

            {/* Filter tabs */}
            <div className="grid grid-cols-3 sm:flex gap-1 mb-5">
                {filters.map(f => (
                    <button
                        key={f} aria-pressed={filter === f}
                        onClick={() => { setPage(1); setFilter(f); }}
                        className={`flex-shrink-0 px-1 sm:px-3 py-2.5 rounded-lg text-xs font-medium transition ${filter === f ? 'bg-brand-rust text-white' : 'text-muted hover:text-ink hover:bg-brand-soft'}`}
                    >
                        {f.charAt(0).toUpperCase() + f.slice(1)}
                    </button>
                ))}
            </div>

            {loading ? (
                <div className="space-y-3">
                    {[1, 2, 3].map(i => <div key={i} className="skeleton h-24 rounded-xl" />)}
                </div>
            ) : error ? (
                <div className="text-center py-20" role="alert">
                    {error.status === 401 ? (
                        <>
                            <p className="text-muted mb-3">Your session has expired. Sign in again to see your orders.</p>
                            <button className="btn-secondary" onClick={logout}>Sign in</button>
                        </>
                    ) : (
                        <>
                            <p className="text-muted mb-3">Couldn’t load your orders.</p>
                            <button className="btn-secondary" onClick={() => setRefresh(n => n + 1)}>Retry</button>
                        </>
                    )}
                </div>
            ) : orders.length === 0 ? (
                <div className="text-center py-20">
                    <Package className="w-12 h-12 text-muted mx-auto mb-3" />
                    <p className="text-muted">{filter === 'all' ? 'No orders yet' : `No ${filter} orders found`}</p>
                </div>
            ) : (
                <div className="space-y-3">
                    {orders.map(o => <OrderCard key={o.id || o.order_id} order={o} displayNum={o.display_number} />)}
                </div>
            )}
            {!error && (page > 1 || total > ORDER_PAGE_SIZE) && <div className="flex justify-between mt-4">
                <button disabled={loading || page === 1} className="btn-secondary" onClick={() => setPage(page - 1)}>Previous</button>
                <button disabled={loading || page * ORDER_PAGE_SIZE} className="btn-secondary" onClick={() => setPage(page + 1)}>Next</button>
            </div>}
        </div>
    );
}
