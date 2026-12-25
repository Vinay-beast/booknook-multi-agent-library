import useRatings from '../hooks/useRatings';
import { useState, useEffect } from 'react';
import { Search, X, ChevronDown, Bot, Sparkles } from 'lucide-react';
import useStore from '../store/useStore';
import { getBooks, searchBooks } from '../lib/api';
import BookCard from '../components/BookCard';

const PAGE_SIZE = 24;

export default function CatalogPage() {
    const toggleShoppingAgent = useStore(s => s.toggleShoppingAgent);
    const toggleAiChat = useStore(s => s.toggleAiChat);
    const panel = useStore(s => s.panel);
    const [books, setBooks] = useState([]);
    const ratings = useRatings(books);
    const [query, setQuery] = useState('');
    const [page, setPage] = useState(1);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [retry, setRetry] = useState(0);
    const [sortBy, setSortBy] = useState('default');
    const [search, setSearch] = useState('');
    const totalPages = Math.ceil(total / PAGE_SIZE);

    useEffect(() => {
        if (query.trim() === search) return;
        const timer = setTimeout(() => {
            setPage(1);
            setSearch(query.trim());
        }, 400);
        return () => clearTimeout(timer);
    }, [query, search]);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        setLoading(true);
        setFailed(false);
        const pending = search ? searchBooks(search, page, PAGE_SIZE, signal, sortBy)
            : getBooks(page, PAGE_SIZE, signal, false, sortBy);
        pending.then(res => {
            if (signal.aborted) return;
            if (!res.books.length && page > 1) { setPage(1); return; }
            setBooks(res.books);
            setTotal(res.total);
        }).catch(() => {
            if (!signal.aborted) { setFailed(true); setBooks([]); setTotal(0); }
        }).finally(() => { if (!signal.aborted) setLoading(false); });
        return () => controller.abort();
    }, [search, page, sortBy, retry]);


    return (
        <div className="page">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                    <h1 className="text-4xl">Book catalog</h1>
                    {total > 0 && <p className="text-muted mt-1 text-sm">{total} {total === 1 ? 'book' : 'books'} available</p>}
                </div>
                <div className="grid grid-cols-2 gap-2 sm:flex">
                    <button onClick={toggleShoppingAgent} data-widget-trigger aria-expanded={panel === 'shopping'}
                        className="btn-secondary gap-1 px-1 sm:px-4 text-xs sm:text-sm">
                        <Bot size={17} /> Shopping agent
                    </button>
                    <button onClick={toggleAiChat} data-widget-trigger aria-expanded={panel === 'chat'}
                        className="btn-primary gap-1 px-1 sm:px-4 text-xs sm:text-sm">
                        <Sparkles size={16} /> Recommendations
                    </button>
                </div>
            </div>
            <div className="grid sm:grid-cols-[1fr_auto] gap-2 mb-6">
                <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted" />
                    <input aria-label="Search books" value={query} onChange={e => setQuery(e.target.value)}
                        className="field px-10" placeholder="Search by title or author" />
                    {query && (
                        <button aria-label="Clear search" onClick={() => setQuery('')} className="icon-btn absolute right-1 top-1/2 -translate-y-1/2">
                            <X />
                        </button>
                    )}
                </div>
                <div className="relative">
                    <select aria-label="Sort books" value={sortBy} onChange={e => { setSortBy(e.target.value); setPage(1); }}
                        className="field appearance-none pr-9 cursor-pointer">
                        <option value="default">Default order</option>
                        <option value="price_asc">Price low to high</option>
                        <option value="price_desc">Price high to low</option>
                        <option value="title">Title A–Z</option>
                    </select>
                    <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none" />
                </div>
            </div>

            {/* Grid */}
            {loading ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-5">
                    {Array.from({ length: 18 }).map((_, i) => (
                        <div key={i} className="skeleton aspect-[2/3]" />
                    ))}
                </div>
            ) : failed ? (
                <div className="text-center py-20" role="alert">
                    <p className="text-muted mb-3">Couldn’t load the catalog.</p>
                    <button className="btn-secondary" onClick={() => setRetry(n => n + 1)}>Retry</button>
                </div>
            ) : books.length === 0 ? (
                <div className="text-center py-24">
                    <Search className="w-12 h-12 text-muted mx-auto mb-3" />
                    <p className="text-muted">No books found{query ? ` for "${query}"` : ''}</p>
                    {query && <button onClick={() => setQuery('')} className="btn-ghost mt-3 text-sm">Clear search</button>}
                </div>
            ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-5">
                    {books.map(book => (
                        <BookCard key={book.id} book={book} rating={ratings[book.id]?.avgRating} catalogMode />
                    ))}
                </div>
            )}

            {/* Pagination */}
            {totalPages > 1 && (
                <div className="flex items-center justify-center gap-1 mt-10">
                    <button
                        onClick={() => setPage(p => Math.max(1, p - 1))}
                        disabled={page === 1}
                        className="btn-ghost text-xs sm:text-sm py-2 px-1 sm:px-4 disabled:opacity-40"
                    >
                        ← Prev
                    </button>
                    <div className="flex gap-1">
                        {(() => {
                            const count = Math.min(5, totalPages);
                            const start = Math.max(1, Math.min(page - 2, totalPages - count + 1));
                            return Array.from({ length: count }, (_, i) => start + i).map(p => (
                                <button
                                    key={p} aria-current={page === p ? 'page' : undefined}
                                    onClick={() => setPage(p)}
                                    className={`w-7 sm:w-9 h-9 rounded-lg text-sm transition ${p === page ? 'bg-brand-rust text-white font-bold' : 'hover:bg-[rgba(153,62,33,0.10)]'}`}
                                    style={p !== page ? { color: '#5c4a30' } : {}}
                                >
                                    {p}
                                </button>
                            ));
                        })()}
                    </div>
                    <button
                        onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                        disabled={page === totalPages}
                        className="btn-ghost text-xs sm:text-sm py-2 px-1 sm:px-4 disabled:opacity-40"
                    >
                        Next →
                    </button>
                </div>
            )}
        </div>
    );
}
