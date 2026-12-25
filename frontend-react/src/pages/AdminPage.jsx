import Brand from '../components/Brand';
import BookCover from '../components/BookCover';
import ServiceHealth from '../components/admin/ServiceHealth';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    LayoutDashboard, Package, Users, BookOpen,
    Search, Plus, Edit2, Trash2, RefreshCw, Globe, LogOut
} from 'lucide-react';
import toast from 'react-hot-toast';
import useStore from '../store/useStore';
import {
    getAdminPage, getAdminStats, getImportedIds,
    deleteBookAdmin, searchGoogleBooks, importGoogleBook, bulkImportGoogleBooks,
    deleteUnpaidOrders
} from '../lib/api';
import { money, formatDate } from '../lib/utils';

import { StatCard, RevenueChart, RevenueDailyChart, PaymentStatusDonut, TopBooksChart, LowStockPanel } from '../components/admin/Charts';
import StatusBadgeDropdown from '../components/admin/StatusBadgeDropdown';

const TABS = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'orders', label: 'Orders', icon: Package },
    { id: 'users', label: 'Users', icon: Users },
    { id: 'books', label: 'Books', icon: BookOpen },
    { id: 'google', label: 'Import Books', icon: Globe },
];

const BookFormModal = React.lazy(() => import('../components/admin/BookFormModal'));

export default function AdminPage() {
    const navigate = useNavigate();
    const token = useStore(s => s.token);
    const logout = useStore(s => s.logout);
    const [tab, setTab] = useState('dashboard');
    const [orders, setOrders] = useState([]);
    const [users, setUsers] = useState([]);
    const [books, setBooks] = useState([]);
    const [loading, setLoading] = useState(false);
    const [bookModal, setBookModal] = useState(null); // null | 'new' | book object
    const [googleQuery, setGoogleQuery] = useState('');
    const [googleResults, setGoogleResults] = useState([]);
    const [googleLoading, setGoogleLoading] = useState(false);
    const [selectedGoogleBooks, setSelectedGoogleBooks] = useState(new Set());
    const [importing, setImporting] = useState(null);
    const [googleError, setGoogleError] = useState(false);
    const [orderSearch, setOrderSearch] = useState('');
    const [orderStatusFilter, setOrderStatusFilter] = useState('all');
    const [userSearch, setUserSearch] = useState('');
    const [stats, setStats] = useState(null);

    const [page, setPage] = useState(1);
    const [total, setTotal] = useState(0);
    const [importedIds, setImportedIds] = useState(new Set());
    const search = tab === 'orders' ? orderSearch : tab === 'users' ? userSearch : '';
    const limit = 25;
    const latest = useRef(0);
    const loadData = useCallback(async t => {
        if (!token) return;
        const id = ++latest.current;
        setLoading(true);
        const tasks = [];
        const load = (promise, apply) => tasks.push(promise.then(data => {
            if (id === latest.current) apply(data);
        }));
        if (t === 'dashboard') {
            load(getAdminPage(token, 'orders', { limit: 5 }), data => setOrders(data.items));
            load(getAdminPage(token, 'users', { limit: 5 }), data => setUsers(data.items));
            load(getAdminStats(token), setStats);
        } else if (t === 'google') {
            load(getImportedIds(token), ids => setImportedIds(new Set(ids)));
        } else {
            load(getAdminPage(token, t, { page, limit, search, status: orderStatusFilter }), data => {
                if (!data.items.length && page > 1) { setPage(page - 1); return; }
                setTotal(data.total);
                ({ books: setBooks, users: setUsers, orders: setOrders })[t](data.items);
            });
        }
        const results = await Promise.allSettled(tasks);
        if (latest.current !== id) return;
        const failed = results.find(result => result.status === 'rejected');
        if (failed) toast.error(failed.reason?.message || 'Load failed');
        setLoading(false);
    }, [token, page, search, orderStatusFilter]);

    useEffect(() => {
        const timer = setTimeout(() => loadData(tab), search ? 250 : 0);
        return () => { clearTimeout(timer); latest.current++; };
    }, [tab, loadData, search]);

    async function handleDeleteBook(id) {
        if (!confirm('Delete this book?')) return;
        try { await deleteBookAdmin(token, id); loadData(tab); toast.success('Deleted'); }
        catch (e) { toast.error(e.message || 'Failed'); }
    }

    useEffect(() => {
        setGoogleError(false);
        if (tab !== 'google' || googleQuery.trim().length < 2) {
            setGoogleResults([]);
            setGoogleLoading(false);
            return;
        }
        const controller = new AbortController();
        const { signal } = controller;
        setGoogleLoading(true);
        const timer = setTimeout(async () => {
            try {
                const res = await searchGoogleBooks(token, googleQuery.trim(), 20, signal);
                if (!signal.aborted) setGoogleResults(res?.books || res?.items || []);
            } catch {
                if (!signal.aborted) { setGoogleError(true); setGoogleResults([]); }
            } finally { if (!signal.aborted) setGoogleLoading(false); }
        }, 500);
        return () => { clearTimeout(timer); controller.abort(); };
    }, [googleQuery, token, tab]);

    const available = googleResults.filter(book => !importedIds.has(book.googleBooksId));
    async function handleImport(mode, book) {
        if (importing) return;
        const request = latest.current;
        setImporting(mode);
        try {
            if (mode === 'single') {
                await importGoogleBook(token, book);
                setSelectedGoogleBooks(prev => {
                    const next = new Set(prev);
                    next.delete(book.googleBooksId);
                    return next;
                });
                toast.success(`"${book.title}" imported!`);
            } else {
                const books = mode === 'all' ? available : available.filter(b => selectedGoogleBooks.has(b.googleBooksId));
                if (!books.length) return toast.error('No new books selected');
                const { results } = await bulkImportGoogleBooks(token, books);
                const message = `${results.success.length} imported, ${results.skipped.length} skipped, ${results.failed.length} failed`;
                if (results.failed.length) toast.error(message);
                else toast.success(message);
                setSelectedGoogleBooks(new Set());
            }
            if (latest.current === request) await loadData('google');
        } catch (error) { toast.error(error.message || 'Import failed'); }
        finally { setImporting(null); }
    }

    async function handleDeleteUnpaid() {
        if (!confirm('Remove expired unlinked and failed demo orders? Linked payment records are retained. This cannot be undone.')) return;
        try {
            const res = await deleteUnpaidOrders(token);
            toast.success(`Deleted ${res.deleted} unpaid order${res.deleted !== 1 ? 's' : ''}`);
            loadData('orders');
        } catch (e) { toast.error(e.message || 'Failed'); }
    }

    // Dashboard stats
    const statuses = stats?.byStatus || [];
    const countFor = status => statuses.find(item => item.status === status)?.count ?? 0;
    const revenue = statuses.reduce((sum, row) => sum + Number(row.total), 0);
    const pendingCount = countFor('Pending');
    const deliveredCount = countFor('Delivered');
    const paymentRows = stats?.paymentStatus || [];
    const paymentTotal = paymentRows.reduce((s, p) => s + Number(p.count), 0);
    const paymentDone = Number(paymentRows.find(p => p.status === 'completed')?.count || 0);
    const paymentSuccessRate = paymentTotal ? `${Math.round(paymentDone / paymentTotal * 100)}%` : '–';


    return (
        <div className="min-h-screen lg:flex">
            <aside className="relative lg:sticky top-0 lg:w-60 shrink-0 bg-white border-b lg:border-r border-line lg:flex lg:flex-col lg:h-screen">
                <div className="p-4 lg:p-5 border-b border-line">
                    <button className="flex" aria-label="Back to library" onClick={() => navigate('/home')}><Brand /></button>
                    <p className="text-xs text-muted mt-1">Admin panel</p>
                </div>
                <nav className="flex-1 p-2 lg:p-3 flex flex-wrap lg:flex-col lg:flex-nowrap gap-1 lg:overflow-y-auto" aria-label="Admin sections">
                    {TABS.map(({ id, label, icon: Icon }) => (
                        <button key={id} aria-pressed={tab === id} onClick={() => { setPage(1); setTab(id); }}
                            className={`flex items-center gap-1.5 lg:gap-3 px-2 lg:px-3 py-2.5 rounded-lg text-xs sm:text-sm font-medium transition ${tab === id ? 'bg-brand-rust text-white' : 'text-muted hover:text-ink hover:bg-brand-soft'}`}
                        >
                            <Icon className="w-4 h-4" /> {label}
                        </button>
                    ))}
                </nav>
                <div className="absolute right-2 top-2 lg:static p-2 lg:p-3 lg:border-t border-line">
                    <button onClick={() => { logout(); navigate('/'); }} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-red-700 hover:text-red-700 hover:bg-brand-soft transition">
                        <LogOut className="w-4 h-4" /> Sign Out
                    </button>
                </div>
            </aside>

            {/* Main */}
            <main className="flex-1 min-w-0 px-3 py-5 sm:p-6">
                <div className="max-w-5xl mx-auto">
                    <div className="flex items-center justify-between mb-6">
                        <h1 className="text-3xl capitalize">{tab === 'google' ? 'Import from Google Books' : tab}</h1>
                        <button aria-label="Refresh admin data" onClick={() => loadData(tab)} disabled={loading} className="icon-btn">
                            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                        </button>
                    </div>

                    {['users','orders','books'].includes(tab) && (page > 1 || total > limit) && (
                        <div className="flex justify-between items-center mb-4 text-sm">
                            <button disabled={loading || page <= 1} onClick={() => setPage(p => p - 1)} className="btn-secondary disabled:opacity-40">Previous</button>
                            <span>Page {page} of {Math.ceil(total / limit)}</span>
                            <button disabled={loading || page * limit >= total} onClick={() => setPage(p => p + 1)} className="btn-secondary disabled:opacity-40">Next</button>
                        </div>
                    )}
                    {/* Dashboard */}
                    {tab === 'dashboard' && (
                        <div className="space-y-6">
                            <ServiceHealth token={token} />
                            {/* Stat cards */}
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 sm:gap-4">
                                <StatCard label="Total Orders" value={paymentTotal} />
                                <StatCard label="Total Books" value={stats?.counts?.books ?? 0} />
                                <StatCard label="Total Users" value={stats?.counts?.users ?? 0} />
                                <StatCard label="Revenue" value={money(revenue)} sub="Completed payments" />
                            </div>
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 sm:gap-4 -mt-2">
                                <StatCard label="Pending Orders" value={pendingCount} accent="#993e21" />
                                <StatCard label="Delivered" value={deliveredCount} accent="#21624b" />
                                <StatCard label="Cancelled" value={countFor('Cancelled')} accent="#ac342e" />
                                <StatCard label="Active Rentals" value={countFor('Active')} accent="#2455a0" />
                            </div>
                            {stats && (
                                <div className="grid grid-cols-2 md:grid-cols-3 gap-4 -mt-2">
                                    <StatCard label="New Users (7d)" value={stats.newUsersCount ?? '–'} accent="#6b38a3" />
                                    <StatCard label="Low Stock Books" value={stats.counts?.low ?? '–'} accent="#ac342e" sub={stats.lowStock?.length > 0 ? 'Needs restock' : 'All stocked'} />
                                    <StatCard label="Payment Success" value={paymentSuccessRate} accent="#21624b" />
                                </div>
                            )}

                            {/* Quick actions */}
                            <div className="grid grid-cols-3 gap-3">
                                {[
                                    { label: 'All Orders', Icon: Package, id: 'orders' },
                                    { label: 'Manage Users', Icon: Users, id: 'users' },
                                    { label: 'Manage Books', Icon: BookOpen, id: 'books' },
                                ].map(({ label, Icon, id }) => (
                                    <button key={id} onClick={() => { setPage(1); setTab(id); }}
                                        className="card px-1 py-4 sm:p-4 flex flex-col items-center gap-2 text-xs sm:text-sm font-medium text-brand-rust hover:bg-brand-rust/10 hover:border-brand-rust/30 transition">
                                        <Icon className="w-5 h-5" />
                                        <span>{label}</span>
                                    </button>
                                ))}
                            </div>

                            {/* Charts row 1 */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {orders.length > 0 && <RevenueChart orders={statuses} />}
                                {stats?.paymentStatus?.length > 0 && <PaymentStatusDonut data={stats.paymentStatus} />}
                            </div>
                            {/* Charts row 2 */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <RevenueDailyChart data={stats?.revenueLast7Days || []} />
                                {stats?.topBooks?.length > 0 && <TopBooksChart data={stats.topBooks} />}
                            </div>
                            {stats?.lowStock?.length > 0 && <LowStockPanel data={stats.lowStock} />}

                            {/* Recent orders */}
                            <div>
                                <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">Recent Orders</h3>
                                <div className="space-y-2">
                                    {orders.slice(0, 5).map(o => (
                                        <div key={o.id || o.order_id} className="card p-3 flex items-center gap-4 text-sm">
                                            <div className="flex-1 min-w-0">
                                                <span className="font-medium text-ink">#{o.id || o.order_id}</span>
                                                <span className="text-muted ml-3 text-xs">{o.user_name || o.email || 'Customer'}</span>
                                            </div>
                                            <span className="tag text-xs">{o.status || 'pending'}</span>
                                            <span className="text-muted text-xs hidden sm:block">{formatDate(o.created_at)}</span>
                                            <span className="price-text font-semibold">{money(o.total_amount || o.total || 0)}</span>
                                        </div>
                                    ))}
                                    {orders.length === 0 && !loading && <p className="text-muted text-sm py-3 text-center">No orders yet</p>}
                                </div>
                            </div>

                            {/* Recent users */}
                            <div>
                                <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">Recent Users</h3>
                                <div className="space-y-2">
                                    {users.slice(0, 5).map(u => (
                                        <div key={u.id} className="card p-3 flex items-center gap-4 text-sm">
                                            <div className="flex-1 min-w-0">
                                                <p className="font-medium break-words">{u.name}</p>
                                                <p className="text-muted text-xs break-words">{u.email}</p>
                                            </div>
                                            {u.is_admin && <span className="tag tag-rust text-xs">Admin</span>}
                                            <span className="text-muted text-xs hidden sm:block">{formatDate(u.created_at)}</span>
                                        </div>
                                    ))}
                                    {users.length === 0 && !loading && <p className="text-muted text-sm py-3 text-center">No users yet</p>}
                                </div>
                            </div>

                            {/* New users this week */}
                            {stats?.newUsers?.length > 0 && (
                                <div>
                                    <h3 className="text-xs font-semibold uppercase tracking-wider mb-3 flex items-center gap-2" style={{ color: '#6b38a3' }}>
                                        <Users className="w-3.5 h-3.5" /> New This Week ({stats.newUsers.length})
                                    </h3>
                                    <div className="space-y-2">
                                        {stats.newUsers.map(u => (
                                            <div key={u.id} className="card p-3 flex items-center gap-4 text-sm" style={{ borderColor: 'rgba(139,92,246,0.2)' }}>
                                                <div className="flex-1 min-w-0">
                                                    <p className="font-medium break-words">{u.name}</p>
                                                    <p className="text-muted text-xs break-words">{u.email}</p>
                                                </div>
                                                <span className="text-xs text-muted hidden sm:block">{formatDate(u.created_at)}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Orders */}
                    {tab === 'orders' && (
                        <div>
                            <div className="flex flex-col sm:flex-row gap-2 mb-4">
                                <div className="relative flex-1">
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
                                    <input aria-label="Search orders" type="text" value={orderSearch} onChange={e => { setPage(1); setOrderSearch(e.target.value); }}
                                        className="field pl-10"
                                        placeholder="Search by ID or customer…" />
                                </div>
                                <select aria-label="Filter orders" value={orderStatusFilter} onChange={e => { setPage(1); setOrderStatusFilter(e.target.value); }}
                                    className="field sm:w-auto">
                                    <option value="all">All Orders</option>
                                    <option value="paid">Paid Only</option>
                                <option value="review">Payment review requested</option>
                                    {['Pending', 'Delivered', 'Cancelled', 'Active', 'Completed'].map(s => <option key={s} value={s}>{s}</option>)}
                                </select>
                                <button onClick={handleDeleteUnpaid} className="btn-danger text-xs px-3 py-2 flex-shrink-0 whitespace-nowrap" title="Clean up expired reservations">
                                    Clean up expired
                                </button>
                            </div>
                            <p className="text-xs text-muted mb-3">{total} orders</p>
                            <div className="space-y-2">
                                {orders.map(o => (
                                    <div key={o.id || o.order_id} className="card p-3 text-sm">
                                        <div className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_auto_100px_auto] items-center gap-3">
                                            <div className="min-w-0">
                                                <span className="font-medium text-ink">#{o.id || o.order_id}</span>
                                                <span className="text-muted ml-2 truncate inline-block max-w-[80%] align-bottom text-xs">{o.user_name || o.email || 'Customer'}</span>
                                            </div>
                                            <div>
                                                 {o.review_requested_at && o.payment_status !== 'completed' && <p className="text-xs text-amber-800">Payment review requested</p>}
                                            <StatusBadgeDropdown orderId={o.id || o.order_id} currentStatus={o.status || 'Pending'} token={token} onUpdated={() => loadData('orders')} />
                                            </div>
                                            <span className="text-muted text-xs">{formatDate(o.created_at)}</span>
                                            <span className="price-text font-semibold text-right">{money(o.total_amount || o.total || 0)}</span>
                                        </div>
                                    </div>
                                ))}
                                {orders.length === 0 && !loading && <p className="text-center text-muted py-12">No orders found</p>}
                            </div>
                        </div>
                    )}

                    {/* Users */}
                    {tab === 'users' && (
                        <div>
                            <div className="relative mb-4">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
                                <input aria-label="Search users" type="text" value={userSearch} onChange={e => { setPage(1); setUserSearch(e.target.value); }}
                                    className="field pl-10"
                                    placeholder="Search by name or email…" />
                            </div>
                            <p className="text-xs text-muted mb-3">{total} users</p>
                            <div className="space-y-2">
                                {users.map(u => (
                                    <div key={u.id} className="card p-4 flex items-center gap-4 text-sm">
                                        <div className="w-8 h-8 rounded-full bg-brand-soft flex-shrink-0 overflow-hidden flex items-center justify-center text-brand-rust font-bold text-sm">
                                            {u.profile_pic ? <img loading="lazy" decoding="async" src={u.profile_pic} alt="" className="w-full h-full object-cover" /> : (u.name || 'U')[0].toUpperCase()}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-ink font-medium">{u.name}</p>
                                            <p className="text-muted text-xs break-words">{u.email}{u.phone ? ` · ${u.phone}` : ''}</p>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            {u.is_admin && <span className="tag tag-rust text-xs">Admin</span>}
                                            {u.addresses_count > 0 && <span className="text-xs text-muted">{u.addresses_count} addr</span>}
                                        </div>
                                        <span className="text-muted text-xs hidden sm:block">{formatDate(u.created_at)}</span>
                                    </div>
                                ))}
                                {users.length === 0 && !loading && <p className="text-center text-muted py-12">No users found</p>}
                            </div>
                        </div>
                    )}

                    {/* Books */}
                    {tab === 'books' && (
                        <div>
                            <div className="flex justify-between mb-4">
                                <p className="text-muted text-sm">{total} books</p>
                                <button onClick={() => setBookModal('new')} className="btn-primary text-sm py-2 px-4">
                                    <Plus className="w-4 h-4 mr-1.5 inline" /> Add Book
                                </button>
                            </div>
                            <div className="space-y-2">
                                {books.map(b => (
                                    <div key={b.id} className="card p-3 flex items-center gap-3">
                                        <div className="w-10 h-14 rounded overflow-hidden bg-brand-soft flex-shrink-0">
                                            <BookCover book={b} compact />
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-ink text-sm font-medium truncate">{b.title}</p>
                                            <p className="text-muted text-xs">{b.author} · {money(b.price)} · Stock: {b.stock}</p>
                                            {b.index_status && <p className="text-muted text-xs">PDF index · {b.index_status}</p>}
                                        </div>
                                        <div className="flex gap-1">
                                            <button aria-label={`Edit ${b.title}`} onClick={() => setBookModal(b)} className="icon-btn">
                                                <Edit2 className="w-3.5 h-3.5" />
                                            </button>
                                            <button aria-label={`Delete ${b.title}`} onClick={() => handleDeleteBook(b.id)} className="icon-btn text-red-700 hover:bg-red-50">
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Google import */}
                    {tab === 'google' && (
                        <div>
                            <div className="relative mb-4">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
                                <input
                                    aria-label="Search Google Books" type="text" value={googleQuery} onChange={e => { setGoogleQuery(e.target.value); setGoogleResults([]); setSelectedGoogleBooks(new Set()); }}
                                    className="field pl-10"
                                    placeholder="Search Google Books..."
                                />
                            </div>

                            {selectedGoogleBooks.size > 0 && (
                                <div className="flex flex-wrap gap-2 items-center justify-between bg-brand-rust/10 border border-brand-rust/20 rounded-xl px-4 py-3 mb-4">
                                    <span className="text-brand-rust text-sm">{selectedGoogleBooks.size} books selected</span>
                                    <div className="flex gap-2">
                                        <button onClick={() => setSelectedGoogleBooks(new Set())} className="btn-ghost text-xs py-1.5 px-3">Clear</button>
                                        <button onClick={() => handleImport('selected')} disabled={!!importing} className="btn-primary text-xs py-1.5 px-3">
                                            {importing === 'selected' ? 'Importing…' : 'Import Selected'}
                                        </button>
                                    </div>
                                </div>
                            )}

                            {googleResults.length > 0 && !googleLoading && (
                                <div className="flex justify-end mb-3">
                                    <button
                                        onClick={() => handleImport('all')}
                                        disabled={!!importing || !available.length}
                                        className="btn-primary text-xs py-1.5 px-4"
                                    >
                                        {importing === 'all' ? 'Importing…' : `Import All (${available.length})`}
                                    </button>
                                </div>
                            )}

                            {googleLoading && <div className="text-center py-10"><div className="w-8 h-8 border-2 border-brand-rust border-t-transparent rounded-full animate-spin mx-auto" /></div>}

                            <div className="space-y-2">
                                {googleResults.map(b => {
                                    const info = b.volumeInfo || b;
                                    const thumb = info?.imageLinks?.thumbnail || b.image_url || '';
                                    const title = info?.title || b.title;
                                    const authors = info?.authors?.join(', ') || b.author || '–';
                                    const isSelected = selectedGoogleBooks.has(b.googleBooksId);
                                    const alreadyInCatalog = b.googleBooksId
                                        ? importedIds.has(b.googleBooksId)
                                        : false;

                                    return (
                                        <div key={b.googleBooksId} className={`card p-3 flex items-center gap-3 transition ${isSelected ? 'border-brand-rust/40 bg-brand-rust/5' : ''}`}>
                                            <label className={`flex items-center gap-3 flex-1 min-w-0 ${alreadyInCatalog ? '' : 'cursor-pointer'}`}>
                                                {!alreadyInCatalog && <input type="checkbox" aria-label={`Select ${title}`} checked={isSelected}
                                                    onChange={() => setSelectedGoogleBooks(s => {
                                                        const next = new Set(s);
                                                        if (isSelected) next.delete(b.googleBooksId);
                                                        else next.add(b.googleBooksId);
                                                        return next;
                                                    })} />}
                                                {thumb && <img loading="lazy" decoding="async" src={thumb} alt="" className="w-10 h-14 object-cover rounded flex-shrink-0" />}
                                                <span className="flex-1 min-w-0">
                                                    <span className="block text-ink text-sm font-medium truncate">{title}</span>
                                                    <span className="block text-muted text-xs">{authors}</span>
                                                </span>
                                            </label>
                                            <div className="flex gap-1 flex-shrink-0 items-center">
                                                {alreadyInCatalog ? (
                                                    <span className="text-xs px-2 py-1 bg-green-50 text-emerald-800 rounded-lg border border-green-500/30">In catalog</span>
                                                ) : (
                                                    <button
                                                        disabled={!!importing}
                                                        onClick={() => handleImport('single', b)}
                                                        className="btn-secondary text-xs py-1 px-2.5"
                                                    >
                                                        Import
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                                {googleError && <p className="text-center py-10" role="alert">Google Books search failed. Try again shortly.</p>}
                                {!googleError && !googleLoading && googleResults.length === 0 && googleQuery.trim().length >= 2 && (
                                    <p className="text-center text-muted py-10">No results found</p>
                                )}
                                    {googleQuery.trim().length < 2 && <p className="text-center text-muted py-10">Enter at least two characters to search Google Books</p>}
                            </div>
                        </div>
                    )}
                </div>
            </main>

            {/* Book form modal */}
            {bookModal && (
                <React.Suspense fallback={null}><BookFormModal book={bookModal === 'new' ? null : bookModal} onClose={() => setBookModal(null)} onSave={() => loadData(tab)} /></React.Suspense>
            )}
        </div>
    );
}
