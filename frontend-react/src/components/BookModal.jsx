import BookCover from './BookCover';
import { unitPrice, rentalPercent } from '../../../backend/pricing.mjs';
import { useState, useEffect, useCallback } from 'react';
import { X, Star, ShoppingCart, Heart, BookOpen, Send, Trash2, Gift } from 'lucide-react';
import toast from 'react-hot-toast';
import useStore from '../store/useStore';
import {
    getBookById, getBookReviews, canReviewBook,
    submitReview, deleteReview, addToWishlist, removeFromWishlist
} from '../lib/api';
import { money, formatDate } from '../lib/utils';

function StarInput({ value, onChange }) {
    const [hover, setHover] = useState(0);
    return (
        <div className="flex gap-1">
            {[1, 2, 3, 4, 5].map(n => (
                <button
                    key={n} aria-label={`Rate ${n} out of 5`} aria-pressed={value === n}
                    type="button"
                    onMouseEnter={() => setHover(n)}
                    onMouseLeave={() => setHover(0)}
                    onClick={() => onChange(n)}
                    className="text-xl transition"
                >
                    <Star className={`w-5 h-5 transition ${(hover || value) >= n ? 'fill-brand-rust text-brand-rust' : 'text-muted'}`} />
                </button>
            ))}
        </div>
    );
}

export default function BookModal() {
    const activeBookId = useStore(s => s.activeBookId);
    const closeActiveBook = useStore(s => s.closeActiveBook);
    const token = useStore(s => s.token);
    const user = useStore(s => s.user);
    const isWishlisted = useStore(s => s.wishlistIds.has(String(activeBookId)));
    const addWishlistId = useStore(s => s.addWishlistId);
    const removeWishlistId = useStore(s => s.removeWishlistId);
    const addToCart = useStore(s => s.addToCart);
    const openReader = useStore(s => s.openReader);
    const [book, setBook] = useState(null);
    const [reviews, setReviews] = useState([]);
    const myReview = user && reviews.some(review => review.user_id === user.id);
    const [reviewError, setReviewError] = useState(false);
    const [reviewLoading, setReviewLoading] = useState(true);
    const [savingReview, setSavingReview] = useState(false);
    const [canReview, setCanReview] = useState(false);
    const [reviewText, setReviewText] = useState('');
    const [reviewRating, setReviewRating] = useState(5);
    const [activeTab, setActiveTab] = useState('details');
    const [loading, setLoading] = useState(true);
    const [giftEmail, setGiftEmail] = useState('');
    const [showGift, setShowGift] = useState(false);
    const [rentDays, setRentDays] = useState(30);

    useEffect(() => {
        let active = true;
        getBookById(activeBookId).then(data => { if (active) setBook(data); })
            .catch(() => { if (active) toast.error('Failed to load book'); })
            .finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [activeBookId]);

    const loadReviews = useCallback(async () => {
        setReviewLoading(true);
        setReviewError(false);
        try { setReviews(await getBookReviews(activeBookId)); }
        catch { setReviewError(true); }
        finally { setReviewLoading(false); }
    }, [activeBookId]);

    useEffect(() => { loadReviews(); }, [loadReviews]);

    useEffect(() => {
        if (activeTab !== 'reviews' || !token || myReview) return;
        let active = true;
        canReviewBook(token, activeBookId)
            .then(result => { if (active) setCanReview(result.canReview); })
            .catch(() => { if (active) setCanReview(false); });
        return () => { active = false; };
    }, [activeTab, token, myReview, activeBookId]);

    async function toggleWishlist() {
        if (!token) { toast.error('Sign in first'); return; }
        try {
            if (isWishlisted) { await removeFromWishlist(token, activeBookId); removeWishlistId(activeBookId); toast('Removed from wishlist'); }
            else { await addToWishlist(token, activeBookId); addWishlistId(activeBookId); toast.success('Added to wishlist ❤️'); }
        } catch { toast.error('Failed'); }
    }

    function handleBuy(mode = 'buy') {
        if (!book) return;
        addToCart(book, mode, mode === 'rent' ? { rentDays } : mode === 'gift' ? { giftEmail } : {});
        toast.success(`Added to cart`);
        closeActiveBook();
    }

    function handleRead() {
        if (!token) { toast.error('Sign in first'); return; }
        // The reader requests access once and displays any denial.
        openReader(activeBookId);
    }

    async function submitReviewHandler() {
        if (!token) { toast.error('Sign in first'); return; }
        if (!reviewText.trim()) { toast.error('Write a review'); return; }
        setSavingReview(true);
        try {
            await submitReview(token, activeBookId, reviewRating, reviewText.trim());
            toast.success('Review submitted!');
            setReviewText('');
            await loadReviews();
        } catch (e) { toast.error(e.message || 'Failed'); }
        finally { setSavingReview(false); }
    }

    async function deleteReviewHandler() {
        setSavingReview(true);
        try {
            await deleteReview(token, activeBookId);
            setReviews(prev => prev.filter(review => review.user_id !== user.id));
            toast.success('Review deleted');
        } catch (e) { toast.error(e.message || 'Failed'); }
        finally { setSavingReview(false); }
    }

    if (!activeBookId) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            {/* Backdrop */}
            <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={closeActiveBook} />

            {/* Modal */}
            <div className="relative w-full max-w-2xl max-h-[92dvh] bg-brand-panel rounded-2xl shadow-2xl overflow-hidden flex flex-col animate-fade-in">
                <header className="flex items-center justify-between gap-3 py-2 px-4 border-b border-line">
                    <span className="text-sm font-semibold">Book details</span>
                    <button aria-label="Close book details" onClick={closeActiveBook} className="icon-btn"><X /></button>
                </header>

                {loading ? (
                    <div className="flex items-center justify-center h-64">
                        <div className="w-8 h-8 border-2 border-brand-rust border-t-transparent rounded-full animate-spin" />
                    </div>
                ) : book ? (
                    <div className="overflow-y-auto flex-1">
                        {/* Header */}
                        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-4 sm:gap-5 p-4 sm:p-6">
                            <div className="w-20 sm:w-28 aspect-[2/3] rounded-md overflow-hidden bg-brand-soft shadow-lg">
                                <BookCover book={book} compact />
                            </div>
                            <div className="min-w-0 break-words">
                                <h2 className="text-ink font-display text-xl font-bold leading-snug">{book.title}</h2>
                                <p className="text-muted mt-1">{book.author}</p>
                                <div className="flex items-center gap-3 mt-3 flex-wrap">
                                    <span className="price-text text-2xl font-bold">{money(book.price)}</span>
                                    {book.stock > 0 && <span className="tag tag-rust text-xs">In Stock ({book.stock})</span>}
                                    {book.stock === 0 && <span className="tag text-xs bg-red-50 border-red-500/30 text-red-700">Out of Stock</span>}
                                </div>
                            </div>
                            <div className="col-span-2">
                                <div className="flex flex-wrap gap-2">
                                    <button onClick={() => handleBuy('buy')} disabled={book.stock === 0} className="btn-primary text-sm py-2 px-4">
                                        <ShoppingCart className="w-3.5 h-3.5 mr-1 inline" /> Buy
                                    </button>
                                    <button onClick={() => handleBuy('rent')} className="btn-secondary text-sm py-2 px-4">
                                        <BookOpen className="w-3.5 h-3.5 mr-1 inline" /> Rent {money(unitPrice(book.price, 'rent', rentDays))} · {rentalPercent(rentDays)}%
                                    </button>
                                    <button onClick={handleRead} className="btn-ghost text-sm py-2 px-4">
                                        Read
                                    </button>
                                    <button
                                        aria-label="Save to wishlist" aria-pressed={isWishlisted} onClick={toggleWishlist}
                                        className={`p-2 rounded-lg border transition ${isWishlisted ? 'bg-brand-deep/20 border-brand-deep/40 text-brand-deep' : 'border-line text-muted hover:text-ink hover:border-line'}`}
                                    >
                                        <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-brand-deep' : ''}`} />
                                    </button>
                                    <button aria-label="Gift this book" aria-expanded={showGift} onClick={() => setShowGift(v => !v)} className="p-2 rounded-lg border border-line text-muted hover:text-brand-rust hover:border-brand-rust/30 transition">
                                        <Gift className="w-4 h-4" />
                                    </button>
                                </div>

                                {/* Rent days picker */}
                                <div className="flex items-center gap-2 mt-3">
                                    <span className="text-xs text-muted">Rent duration:</span>
                                    {[30, 60].map(d => (
                                        <button key={d} aria-pressed={rentDays === d} onClick={() => setRentDays(d)} className={`text-xs px-2.5 py-1 rounded-full border transition ${rentDays === d ? 'border-brand-rust text-brand-rust bg-brand-rust/10' : 'border-line text-muted hover:border-line'}`}>{d}d</button>
                                    ))}
                                </div>

                                {/* Gift email */}
                                {showGift && (
                                    <div className="mt-3 flex gap-2">
                                        <input
                                            aria-label="Gift recipient email" type="email" value={giftEmail} onChange={e => setGiftEmail(e.target.value)}
                                            className="flex-1 bg-brand-paper border border-line rounded-lg px-3 py-1.5 text-sm text-ink placeholder-muted focus:outline-none focus:border-brand-rust/60"
                                            placeholder="Gift to email..."
                                        />
                                        <button aria-label="Add gift to cart" onClick={() => handleBuy('gift')} className="btn-primary text-sm py-1.5 px-3"><Gift className="w-3.5 h-3.5" /></button>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Tabs */}
                        <div className="flex gap-1 px-6 mt-5 border-b border-line">
                            {['details', 'reviews'].map(tab => (
                                <button
                                    key={tab} aria-pressed={activeTab === tab}
                                    onClick={() => setActiveTab(tab)}
                                    className={`px-4 py-2.5 text-sm font-medium border-b-2 transition -mb-px ${activeTab === tab ? 'border-brand-rust text-brand-rust' : 'border-transparent text-muted hover:text-ink'}`}
                                >
                                    {tab.charAt(0).toUpperCase() + tab.slice(1)}
                                    {tab === 'reviews' && reviews.length > 0 && <span className="ml-1.5 text-xs text-muted">({reviews.length})</span>}
                                </button>
                            ))}
                        </div>

                        <div className="p-6 pt-4">
                            {activeTab === 'details' && (
                                <div>
                                    <p className="text-muted text-sm leading-relaxed">{book.description || 'No description available.'}</p>
                                </div>
                            )}

                            {activeTab === 'reviews' && (reviewLoading ? (
                                <p role="status" className="text-muted text-center py-8">Loading reviews…</p>
                            ) : reviewError ? (
                                <button onClick={loadReviews} className="btn-secondary">Couldn’t load reviews. Retry</button>
                            ) : (
                                <div className="space-y-4">
                                    {/* Submit review */}
                                    {canReview && !myReview && (
                                        <div className="card p-4 space-y-3">
                                            <p className="text-sm font-medium text-ink">Write a Review</p>
                                            <StarInput value={reviewRating} onChange={setReviewRating} />
                                            <textarea aria-label="Review"
                                                value={reviewText} onChange={e => setReviewText(e.target.value)}
                                                rows={3}
                                                className="w-full bg-brand-paper border border-line rounded-lg px-3 py-2 text-sm text-ink placeholder-muted focus:outline-none focus:border-brand-rust/60 resize-none"
                                                placeholder="Share your thoughts..."
                                            />
                                            <button disabled={savingReview} onClick={submitReviewHandler} className="btn-primary text-sm py-2 px-4">
                                                <Send className="w-3.5 h-3.5 mr-1.5 inline" /> Submit
                                            </button>
                                        </div>
                                    )}

                                    {/* Reviews list */}
                                    {reviews.length === 0 ? (
                                        <p className="text-center text-muted py-8">No reviews yet. Be the first!</p>
                                    ) : reviews.map((r, i) => (
                                        <div key={i} className="card p-4">
                                            <div className="flex items-start justify-between gap-2">
                                                <div>
                                                    <p className="text-sm font-medium text-ink">{r.user_name || r.name || 'User'}</p>
                                                    <div className="flex gap-0.5 mt-1">
                                                        {[1, 2, 3, 4, 5].map(n => (
                                                            <Star key={n} className={`w-3.5 h-3.5 ${n <= r.rating ? 'fill-brand-rust text-brand-rust' : 'text-muted'}`} />
                                                        ))}
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <span className="text-xs text-muted">{formatDate(r.created_at)}</span>
                                                    {(user && r.user_id === user.id) && (
                                                        <button aria-label="Delete review" disabled={savingReview} onClick={deleteReviewHandler} className="p-1 text-red-700 hover:text-red-700 transition">
                                                            <Trash2 className="w-3.5 h-3.5" />
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                            {r.review_text && <p className="text-sm text-muted mt-2 leading-relaxed">{r.review_text}</p>}
                                        </div>
                                    ))}
                                </div>
                            ))}
                        </div>
                    </div>
                ) : !loading && <p className="text-center text-muted py-16">Book not found</p>}
            </div>
        </div>
    );
}
