import ServiceHealth from '../components/admin/ServiceHealth';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    LayoutDashboard, Package, Users, BookOpen,
    Search, Plus, Edit2, Trash2, RefreshCw, Check, Globe, LogOut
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
    const user = useStore(s => s.user);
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
    const [bulkImporting, setBulkImporting] = useState(false);
    const [importingAll, setImportingAll] = useState(false);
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
        if (tab !== 'google' || !googleQuery.trim()) {
            setGoogleResults([]);
            setGoogleLoading(false);
            return;
        }
        const controller = new AbortController();
        const { signal } = controller;
        const timer = setTimeout(async () => {
            setGoogleLoading(true);
            try {
                const res = await searchGoogleBooks(token, googleQuery.trim(), 20, signal);
                if (!signal.aborted) setGoogleResults(res?.books || res?.items || []);
            } catch (e) {
                if (!signal.aborted) { toast.error(e.message || 'Search failed'); setGoogleResults([]); }
            } finally { if (!signal.aborted) setGoogleLoading(false); }
        }, 500);
        return () => { clearTimeout(timer); controller.abort(); };
    }, [googleQuery, token, tab]);

    async function handleImportBook(b) {
        const payload = {
            ...b,
            price: b.price || b.suggested_price,
            category: Array.isArray(b.categories) ? b.categories[0] : (b.category || b.categories),
        };
        try { await importGoogleBook(token, payload); setSelectedGoogleBooks(s => { const next = new Set(s); next.delete(b.googleBooksId); return next; }); toast.success(`"${b.title}" imported!`); loadData(tab); }
        catch (e) { toast.error(e.message || 'Import failed'); }
    }


    async function importBatch(books) {
        const { results } = await bulkImportGoogleBooks(token, books);
        const message = `${results.success.length} imported, ${results.skipped.length} skipped, ${results.failed.length} failed`;
        if (results.failed.length) toast.error(message);
        else toast.success(message);
        setSelectedGoogleBooks(new Set());
        loadData(tab);
    }
    async function handleImportAll() {
        const toImport = googleResults.filter(b => {
            const gid = b.googleBooksId || b.volumeInfo?.id;
            return !gid || !importedIds.has(gid);
        });
        if (toImport.length === 0) { toast.error('All books are already in catalog'); return; }
        setImportingAll(true);
        try {
            await importBatch(toImport);
        } catch (e) { toast.error(e.message || 'Import failed'); }
        finally { setImportingAll(false); }
    }

    async function handleBulkImport() {
        if (selectedGoogleBooks.size === 0) { toast.error('Select books to import'); return; }
        setBulkImporting(true);
        try {
            const toImport = googleResults.filter(b => selectedGoogleBooks.has(b.googleBooksId) && !importedIds.has(b.googleBooksId));
            await importBatch(toImport);
        } catch (e) { toast.error(e.message || 'Bulk import failed'); }
        finally { setBulkImporting(false); }
    }

    function handleOrderStatusUpdated(orderId, newStatus) {
        setOrders(prev => prev.map(o => (o.id || o.order_id) === orderId ? { ...o, status: newStatus } : o));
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
        <div className="min-h-screen bg-brand-dark flex">
            {/* Sidebar */}
            <aside className="w-60 flex-shrink-0 bg-brand-panel border-r border-white/[0.07] flex flex-col h-screen sticky top-0">
                <div className="p-5 border-b border-white/10">
                    <h1 className="font-display text-xl font-bold text-brand-gold">BookNook</h1>
                    <p className="text-xs text-muted mt-0.5">Admin Panel</p>
                </div>
                <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
                    {TABS.map(({ id, label, icon: Icon }) => (
                        <button key={id} onClick={() => { setPage(1); setTab(id); }}
                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition text-left ${tab === id ? 'bg-brand-gold/15 text-brand-gold' : 'text-white/60 hover:text-white hover:bg-white/5'}`}
                        >
                            <Icon className="w-4 h-4" /> {label}
                        </button>
                    ))}
                </nav>
                <div className="p-3 border-t border-white/10">
                    <button onClick={() => { logout(); navigate('/'); }} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-red-400/70 hover:text-red-400 hover:bg-white/5 transition">
                        <LogOut className="w-4 h-4" /> Sign Out
                    </button>
                </div>
            </aside>

            {/* Main */}
            <main className="flex-1 overflow-auto p-6">
                <div className="max-w-5xl mx-auto">
                    <div className="flex items-center justify-between mb-6">
                        <h2 className="text-2xl font-bold text-white capitalize">{tab === 'google' ? 'Import from Google Books' : tab}</h2>
                        <button onClick={() => loadData(tab)} disabled={loading} className="p-2 rounded-lg text-white/40 hover:text-white hover:bg-white/5 transition">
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
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                <StatCard label="Total Orders" value={paymentTotal} />
                                <StatCard label="Total Books" value={stats?.counts?.books ?? 0} />
                                <StatCard label="Total Users" value={stats?.counts?.users ?? 0} />
                                <StatCard label="Revenue" value={money(revenue)} sub="Completed payments" />
                            </div>
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 -mt-2">
                                <StatCard label="Pending Orders" value={pendingCount} accent="#a07830" />
                                <StatCard label="Delivered" value={deliveredCount} accent="#22c55e" />
                                <StatCard label="Cancelled" value={countFor('Cancelled')} accent="#ef4444" />
                                <StatCard label="Active Rentals" value={countFor('Active')} accent="#3b82f6" />
                            </div>
                            {stats && (
                                <div className="grid grid-cols-2 md:grid-cols-3 gap-4 -mt-2">
                                    <StatCard label="New Users (7d)" value={stats.newUsersCount ?? '–'} accent="#8b5cf6" />
                                    <StatCard label="Low Stock Books" value={stats.counts?.low ?? '–'} accent="#ef4444" sub={stats.lowStock?.length > 0 ? 'Needs restock' : 'All stocked'} />
                                    <StatCard label="Payment Success" value={paymentSuccessRate} accent="#22c55e" />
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
                                        className="card p-4 flex flex-col items-center gap-2 text-sm font-medium text-brand-gold hover:bg-brand-gold/10 hover:border-brand-gold/30 transition">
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
                                <h3 className="text-xs font-semibold text-white/50 uppercase tracking-wider mb-3">Recent Orders</h3>
                                <div className="space-y-2">
                                    {orders.slice(0, 5).map(o => (
                                        <div key={o.id || o.order_id} className="card p-3 flex items-center gap-4 text-sm">
                                            <div className="flex-1 min-w-0">
                                                <span className="font-medium" style={{ color: '#1a1208' }}>#{o.id || o.order_id}</span>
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
                                <h3 className="text-xs font-semibold text-white/50 uppercase tracking-wider mb-3">Recent Users</h3>
                                <div className="space-y-2">
                                    {users.slice(0, 5).map(u => (
                                        <div key={u.id} className="card p-3 flex items-center gap-4 text-sm">
                                            <div className="flex-1 min-w-0">
                                                <p className="font-medium" style={{ color: '#1a1208' }}>{u.name}</p>
                                                <p className="text-muted text-xs">{u.email}</p>
                                            </div>
                                            {u.is_admin && <span className="tag tag-gold text-xs">Admin</span>}
                                            <span className="text-muted text-xs hidden sm:block">{formatDate(u.created_at)}</span>
                                        </div>
                                    ))}
                                    {users.length === 0 && !loading && <p className="text-muted text-sm py-3 text-center">No users yet</p>}
                                </div>
                            </div>

                            {/* New users this week */}
                            {stats?.newUsers?.length > 0 && (
                                <div>
                                    <h3 className="text-xs font-semibold uppercase tracking-wider mb-3 flex items-center gap-2" style={{ color: '#8b5cf6' }}>
                                        <Users className="w-3.5 h-3.5" /> New This Week ({stats.newUsers.length})
                                    </h3>
                                    <div className="space-y-2">
                                        {stats.newUsers.map(u => (
                                            <div key={u.id} className="card p-3 flex items-center gap-4 text-sm" style={{ borderColor: 'rgba(139,92,246,0.2)' }}>
                                                <div className="flex-1 min-w-0">
                                                    <p className="font-medium" style={{ color: '#1a1208' }}>{u.name}</p>
                                                    <p className="text-muted text-xs">{u.email}</p>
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
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
                                    <input type="text" value={orderSearch} onChange={e => { setPage(1); setOrderSearch(e.target.value); }}
                                        className="w-full bg-brand-panel border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-white/30 focus:outline-none focus:border-brand-gold/40"
                                        placeholder="Search by ID or customer…" />
                                </div>
                                <select value={orderStatusFilter} onChange={e => { setPage(1); setOrderStatusFilter(e.target.value); }}
                                    className="bg-brand-panel border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-brand-gold/40">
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
                                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px 100px 80px', alignItems: 'center', gap: '12px' }}>
                                            <div className="min-w-0">
                                                <span className="font-medium" style={{ color: '#2a1f14' }}>#{o.id || o.order_id}</span>
                                                <span className="text-muted ml-2 truncate inline-block max-w-[180px] align-bottom text-xs">{o.user_name || o.email || 'Customer'}</span>
                                            </div>
                                            <div>
                                                 {o.review_requested_at && o.payment_status !== 'completed' && <p className="text-xs text-amber-800">Payment review requested</p>}
                                            <StatusBadgeDropdown orderId={o.id || o.order_id} currentStatus={o.status || 'Pending'} token={token} onUpdated={handleOrderStatusUpdated} />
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
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
                                <input type="text" value={userSearch} onChange={e => { setPage(1); setUserSearch(e.target.value); }}
                                    className="w-full bg-brand-panel border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-white/30 focus:outline-none focus:border-brand-gold/40"
                                    placeholder="Search by name or email…" />
                            </div>
                            <p className="text-xs text-muted mb-3">{total} users</p>
                            <div className="space-y-2">
                                {users.map(u => (
                                    <div key={u.id} className="card p-4 flex items-center gap-4 text-sm">
                                        <div className="w-8 h-8 rounded-full bg-brand-soft flex-shrink-0 overflow-hidden flex items-center justify-center text-brand-gold font-bold text-sm">
                                            {u.profile_pic ? <img loading="lazy" decoding="async" src={u.profile_pic} alt="" className="w-full h-full object-cover" /> : (u.name || 'U')[0].toUpperCase()}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-white font-medium">{u.name}</p>
                                            <p className="text-muted text-xs">{u.email}{u.phone ? ` · ${u.phone}` : ''}</p>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            {u.is_admin && <span className="tag tag-gold text-xs">Admin</span>}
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
                                            {b.image_url ? <img loading="lazy" decoding="async" src={b.image_url} alt="" className="w-full h-full object-cover" /> : <BookOpen className="w-5 h-5 text-brand-gold/30 m-auto mt-4" />}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-white text-sm font-medium truncate">{b.title}</p>
                                            <p className="text-muted text-xs">{b.author} · {money(b.price)} · Stock: {b.stock}</p>
                                            {b.index_status && <p className="text-muted text-xs">PDF index · {b.index_status}</p>}
                                        </div>
                                        <div className="flex gap-1">
                                            <button onClick={() => setBookModal(b)} className="p-1.5 rounded-lg text-white/40 hover:text-white hover:bg-white/10 transition">
                                                <Edit2 className="w-3.5 h-3.5" />
                                            </button>
                                            <button onClick={() => handleDeleteBook(b.id)} className="p-1.5 rounded-lg text-red-400/40 hover:text-red-400 hover:bg-red-900/20 transition">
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
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
                                <input
                                    type="text" value={googleQuery} onChange={e => { setGoogleQuery(e.target.value); setGoogleResults([]); setSelectedGoogleBooks(new Set()); }}
                                    className="w-full bg-brand-panel border border-white/10 rounded-xl pl-10 pr-4 py-3 text-white placeholder-white/30 focus:outline-none focus:border-brand-gold/40"
                                    placeholder="Search Google Books..."
                                />
                            </div>

                            {selectedGoogleBooks.size > 0 && (
                                <div className="flex items-center justify-between bg-brand-gold/10 border border-brand-gold/20 rounded-xl px-4 py-3 mb-4">
                                    <span className="text-brand-gold text-sm">{selectedGoogleBooks.size} books selected</span>
                                    <div className="flex gap-2">
                                        <button onClick={() => setSelectedGoogleBooks(new Set())} className="btn-ghost text-xs py-1.5 px-3">Clear</button>
                                        <button onClick={handleBulkImport} disabled={bulkImporting} className="btn-primary text-xs py-1.5 px-3">
                                            {bulkImporting ? 'Importing…' : 'Import Selected'}
                                        </button>
                                    </div>
                                </div>
                            )}

                            {googleResults.length > 0 && !googleLoading && (
                                <div className="flex justify-end mb-3">
                                    <button
                                        onClick={handleImportAll}
                                        disabled={importingAll}
                                        className="btn-primary text-xs py-1.5 px-4"
                                    >
                                        {importingAll ? 'Importing…' : `Import All (${googleResults.filter(b => { const gid = b.googleBooksId || b.volumeInfo?.id; return !gid || !importedIds.has(gid); }).length})`}
                                    </button>
                                </div>
                            )}

                            {googleLoading && <div className="text-center py-10"><div className="w-8 h-8 border-2 border-brand-gold border-t-transparent rounded-full animate-spin mx-auto" /></div>}

                            <div className="space-y-2">
                                {googleResults.map((b, i) => {
                                    const info = b.volumeInfo || b;
                                    const thumb = info?.imageLinks?.thumbnail || b.image_url || '';
                                    const title = info?.title || b.title;
                                    const authors = info?.authors?.join(', ') || b.author || '–';
                                    const isSelected = selectedGoogleBooks.has(b.googleBooksId);
                                    const alreadyInCatalog = b.googleBooksId
                                        ? importedIds.has(b.googleBooksId)
                                        : false;

                                    return (
                                        <div key={b.googleBooksId} className={`card p-3 flex items-center gap-3 transition ${alreadyInCatalog ? 'opacity-60' : 'cursor-pointer hover:border-white/20'} ${isSelected ? 'border-brand-gold/40 bg-brand-gold/5' : ''}`}
                                            onClick={() => !alreadyInCatalog && setSelectedGoogleBooks(s => { const n = new Set(s); isSelected ? n.delete(b.googleBooksId) : n.add(b.googleBooksId); return n; })}
                                        >
                                            {thumb && <img loading="lazy" decoding="async" src={thumb} alt="" className="w-10 h-14 object-cover rounded flex-shrink-0" />}
                                            <div className="flex-1 min-w-0">
                                                <p className="text-white text-sm font-medium truncate">{title}</p>
                                                <p className="text-muted text-xs">{authors}</p>
                                            </div>
                                            <div className="flex gap-1 flex-shrink-0 items-center">
                                                {isSelected && <Check className="w-4 h-4 text-brand-gold" />}
                                                {alreadyInCatalog ? (
                                                    <span className="text-xs px-2 py-1 bg-green-900/30 text-green-400 rounded-lg border border-green-500/30">In catalog</span>
                                                ) : (
                                                    <button
                                                        onClick={e => { e.stopPropagation(); handleImportBook(b); }}
                                                        className="btn-secondary text-xs py-1 px-2.5"
                                                    >
                                                        Import
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                                {!googleLoading && googleResults.length === 0 && googleQuery && (
                                    <p className="text-center text-muted py-10">No results found</p>
                                )}
                                {!googleQuery && <p className="text-center text-muted py-10">Search Google Books to import titles</p>}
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
