import useRatings from '../hooks/useRatings';
import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Clock, Heart, ArrowRight } from 'lucide-react';
import BookCover from '../components/BookCover';
import useStore from '../store/useStore';
import { getLibrary, getWishlist, getReadingProgress, getMyGifts } from '../lib/api';
import { formatDate } from '../lib/utils';
import BookCard from '../components/BookCard';

// ---------- Section wrapper ----------
function Section({ title, icon: Icon, children, empty, emptyMsg = 'Nothing here yet' }) {
    return (
        <section className="mb-10">
            <div className="flex items-center gap-2 mb-4">
                {Icon && <Icon className="w-5 h-5 text-brand-rust" />}
                <h2 className="section-title">{title}</h2>
            </div>
            {!children || empty ? (
                <div className="card text-center py-10 text-muted text-sm">{emptyMsg}</div>
            ) : children}
        </section>
    );
}

// ---------- Library Book Card ----------
function LibraryCard({ item, onOpen }) {
    const book = item.book || item;
    const progress = item.progress;
    const pct = progress?.total_pages ? Math.min(100, Math.round(progress.current_page / progress.total_pages * 100)) : 0;
    return (
        <button type="button" onClick={() => onOpen(item)}
            className="card group flex gap-4 p-4 transition hover:border-brand-rust/40 hover:shadow-md text-left">
            <span className="w-20 h-[120px] shrink-0 overflow-hidden rounded shadow-md">
                <BookCover book={book} compact />
            </span>
            <span className="flex flex-col flex-1 min-w-0">
                <span className="font-semibold leading-snug line-clamp-2">{book.title}</span>
                <span className="text-muted text-sm truncate mt-0.5">{book.author}</span>
                {item.expires_at && <span className="text-xs text-brand-deep mt-1">Due {formatDate(item.expires_at)}</span>}
                {item.gifted && <span className="text-xs mt-1 text-brand-bronze">Gifted book</span>}
                {progress && (
                    <span className="mt-2">
                        <span className="block progress-track"><span className="block progress-fill" style={{ width: `${pct}%` }} /></span>
                        <span className="text-xs text-muted">Page {progress.current_page} / {progress.total_pages} ({pct}%)</span>
                    </span>
                )}
                <span className="mt-auto pt-2 text-sm text-brand-rust font-semibold group-hover:underline">
                    {pct > 0 && pct < 100 ? 'Continue reading' : 'Read'} →
                </span>
            </span>
        </button>
    );
}

export default function HomePage() {
    const token = useStore(s => s.token);
    const user = useStore(s => s.user);
    const openReader = useStore(s => s.openReader);
    const setStoreWishlist = useStore(s => s.setWishlist);
    const wishlistBooks = useStore(s => s.wishlistBooks);
    const [library, setLibrary] = useState({ owned: [], rented: [] });
    const [gifts, setGifts] = useState([]);
    const [progress, setProgress] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [refresh, setRefresh] = useState(0);
    const [wishlistLoading, setWishlistLoading] = useState(true);
    const [unavailable, setUnavailable] = useState([]);

    useEffect(() => {
        let active = true;
        const reload = () => setRefresh(n => n + 1);
        const initialIds = useStore.getState().wishlistIds;
        setLoadError(false);
        setLoading(true);
        setUnavailable([]);
        setWishlistLoading(true);
        // A slow or unavailable secondary service must never hide readable books.
        async function load(section, request, apply, finish) {
            try {
                const data = await request(token);
                if (active) apply(data);
            } catch {
                if (!active) return;
                if (section === 'library') setLoadError(true);
                else setUnavailable(prev => [...prev, section]);
            } finally {
                if (active) finish?.(false);
            }
        }
        load('library', getLibrary, setLibrary, setLoading);
        load('wishlist', getWishlist, books => {
            if (useStore.getState().wishlistIds === initialIds) setStoreWishlist(books);
        }, setWishlistLoading);
        load('reading progress', getReadingProgress, setProgress);
        load('gifts', getMyGifts, list => setGifts(list.filter(g => g.recipient_user_id)));
        window.addEventListener('library-updated', reload);
        return () => {
            active = false;
            window.removeEventListener('library-updated', reload);
        };
    }, [token, setStoreWishlist, refresh]);

    function openLibraryBook(item) {
        const id = item.book_id || item.book?.id || item.id;
        openReader(id);
    }

    const ratings = useRatings(wishlistBooks);

    // Merge progress into library items
    const progressMap = Object.fromEntries(progress.map(p => [p.book_id, p]));
    const giftedOwned = gifts.map(g => ({ book: { id: g.book_id, title: g.title, author: g.author, image_url: g.image_url }, book_id: g.book_id, gifted: true }));
    const seen = new Set();
    const ownedWithProgress = [...(library.owned || []), ...giftedOwned]
        .filter(b => {
            const id = b.book?.id ?? b.book_id ?? b.id;
            if (seen.has(id)) return false;
            seen.add(id);
            return true;
        })
        .map(b => ({ ...b, progress: progressMap[b.book_id || b.book?.id] || null }));
    const rentedWithProgress = library.rented.filter(b => !seen.has(b.book_id))
        .map(b => ({ ...b, progress: progressMap[b.book_id] || null }));

    return (
        <div className="page">
            <header className="flex flex-wrap gap-4 items-center justify-between mb-8">
                <div>
                    <h1 className="text-4xl break-words">Welcome back, <span className="text-brand-rust">{user?.name?.split(' ')[0] || 'Reader'}</span></h1>
                    <p className="text-muted mt-1.5">Your reading library</p>
                </div>
                <Link className="btn-primary" to="/catalog">Browse catalog <ArrowRight size={17} /></Link>
            </header>
            {unavailable.length > 0 && (
                <p className="mb-4 text-sm text-brand-deep" role="alert">
                    Couldn’t load {unavailable.join(', ')}. <button className="underline" onClick={() => setRefresh(n => n + 1)}>Retry</button>
                </p>
            )}
            {loading ? (
                <div className="space-y-8 pt-2">
                    {/* Book grid skeleton */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {Array.from({ length: 8 }).map((_, i) => (
                            <div key={i} className="skeleton" style={{ height: '120px' }} />
                        ))}
                    </div>
                </div>
            ) : loadError ? (
                <div className="flex flex-col items-center justify-center py-24 text-center">
                    <p className="text-lg mb-3 font-semibold">Couldn’t load your library</p>
                    <button onClick={() => setRefresh(n => n + 1)} className="btn-primary">Retry</button>
                </div>
            ) : (
                <>
                    {/* Owned books */}
                    <Section title={`My books (${ownedWithProgress.length})`} icon={BookOpen} empty={ownedWithProgress.length === 0} emptyMsg="Books you buy or receive as gifts will appear here.">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                            {ownedWithProgress.map((b, i) => (
                                <LibraryCard key={b.book_id || b.id || i} item={b} onOpen={openLibraryBook} />
                            ))}
                        </div>
                    </Section>

                    {/* Rentals */}
                    {rentedWithProgress.length > 0 && (
                        <Section title={`Active rentals (${rentedWithProgress.length})`} icon={Clock} empty={false}>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                                {rentedWithProgress.map((b, i) => (
                                    <LibraryCard key={b.book_id || b.id || i} item={b} onOpen={openLibraryBook} />
                                ))}
                            </div>
                        </Section>
                    )}
                </>
            )}
            {wishlistLoading ? (
                <div className="skeleton h-28" role="status" aria-label="Loading wishlist" />
            ) : !unavailable.includes('wishlist') && (
                <Section title={`Wishlist (${wishlistBooks.length})`} icon={Heart} empty={!wishlistBooks.length} emptyMsg="Select the heart on a book to save it here.">
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-5">
                        {wishlistBooks.map((b, i) => (
                            <BookCard rating={ratings[b.book_id ?? b.id]?.avgRating} key={b.id || b.book_id || i} book={{ id: b.book_id || b.id, title: b.title, author: b.author, price: b.price, image_url: b.image_url || b.cover, stock: b.stock ?? 1 }} />
                        ))}
                    </div>
                </Section>
            )}
        </div>
    );
}
