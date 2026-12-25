import React, { useState } from 'react';
import { Heart, ShoppingCart, Star, Zap, Clock, Gift } from 'lucide-react';
import BookCover from './BookCover';
import useStore from '../store/useStore';
import { addToWishlist, removeFromWishlist } from '../lib/api';
import { money } from '../lib/utils';
import toast from 'react-hot-toast';

function BookCard({ book, onOpenModal, catalogMode = false, rating = null }) {
    const token = useStore(s => s.token);
    const addWishlistId = useStore(s => s.addWishlistId);
    const removeWishlistId = useStore(s => s.removeWishlistId);
    const addToCart = useStore(s => s.addToCart);
    const toggleCart = useStore(s => s.toggleCart);
    const setActiveBook = useStore(s => s.setActiveBook);
    const isWishlisted = useStore(s => s.wishlistIds.has(String(book?.id)));
    const [wishLoading, setWishLoading] = useState(false);

    async function toggleWishlist(e) {
        e.stopPropagation();
        if (!token) { toast.error('Sign in to wishlist'); return; }
        setWishLoading(true);
        try {
            if (isWishlisted) { await removeFromWishlist(token, book.id); removeWishlistId(book.id); toast('Removed from wishlist'); }
            else { await addToWishlist(token, book.id); addWishlistId(book.id); toast.success('Added to wishlist'); }
        } catch { toast.error('Failed'); }
        finally { setWishLoading(false); }
    }

    function handleBuy(e) {
        e.stopPropagation();
        addToCart(book, 'buy');
        toast.success(`${book.title} added to cart`);
    }

    function handleBuyNow(e) {
        e.stopPropagation();
        addToCart(book, 'buy');
        toggleCart();
    }

    function handleRent(e) {
        e.stopPropagation();
        addToCart(book, 'rent', { rentDays: 30 });
        toast.success(`${book.title} added for rental`);
    }

    function handleGift(e) {
        e.stopPropagation();
        addToCart(book, 'gift');
        toast.success(`${book.title} added as gift`);
    }

    function open() {
        if (onOpenModal) onOpenModal(book);
        else setActiveBook(book.id);
    }

    if (!book) return null;

    return (
        <article className="card group relative flex flex-col min-w-0 overflow-hidden transition-shadow hover:shadow-md">
            <div className="bg-brand-soft px-[18%] py-[9%]">
                <div className="aspect-[2/3] overflow-hidden rounded-sm shadow-[2px_4px_9px_#30231735] motion-safe:transition-transform group-hover:-translate-y-0.5">
                    <BookCover book={book} />
                </div>
            </div>
            <button onClick={toggleWishlist} disabled={wishLoading} aria-pressed={isWishlisted}
                aria-label={`${isWishlisted ? 'Remove from' : 'Add to'} wishlist — ${book.title}`}
                className="icon-btn absolute right-1.5 top-1.5 z-10 rounded-full bg-white shadow-sm hover:text-brand-rust w-9 h-9">
                <Heart className={isWishlisted ? 'fill-brand-rust text-brand-rust' : ''} />
            </button>
            <div className="flex flex-1 flex-col p-2.5 sm:p-4">
                <h3 className="text-sm sm:text-base font-semibold leading-snug">
                    <button className="text-left line-clamp-2 after:absolute after:inset-0 hover:text-brand-rust" onClick={open}>{book.title}</button>
                </h3>
                <p className="text-muted text-xs sm:text-sm truncate mt-1">{book.author}</p>
                <div className="mt-auto flex items-center gap-1.5 pt-3 flex-wrap">
                    <span className="price-text mr-auto">{money(book.price)}</span>
                    {rating != null && <span className="inline-flex items-center gap-1 text-xs font-medium">
                        <Star size={14} className="fill-amber-500 text-amber-700" />{Number(rating).toFixed(1)}
                    </span>}
                    {book.stock === 0 && <span className="text-xs text-red-700">Out of stock</span>}
                </div>
                {catalogMode ? (
                    <div className="relative grid grid-cols-2 gap-1.5 mt-3">
                        {[
                            ['Cart', ShoppingCart, handleBuy], ['Buy', Zap, handleBuyNow],
                            ['Rent', Clock, handleRent], ['Gift', Gift, handleGift],
                        ].map(([label, Icon, action]) => (
                            <button key={label} onClick={action} disabled={book.stock === 0 && (label === 'Cart' || label === 'Buy')}
                                className={`inline-flex gap-1 items-center justify-center min-h-9 rounded-lg text-xs font-semibold transition-colors ${label === 'Buy' ? 'bg-brand-rust text-white hover:bg-brand-deep' : 'bg-brand-paper border border-line hover:bg-brand-soft'}`}>
                                <Icon size={14} className="hidden min-[360px]:block" />{label}
                            </button>
                        ))}
                    </div>
                ) : (
                    <button onClick={handleBuy} disabled={book.stock === 0} className="relative btn-secondary mt-3 px-1 text-xs sm:text-sm min-h-10">
                        <ShoppingCart size={15} /> Buy
                    </button>
                )}
            </div>
        </article>
    );
}

export default React.memo(BookCard);
