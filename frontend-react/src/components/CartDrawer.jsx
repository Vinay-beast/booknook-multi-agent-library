import BookCover from './BookCover';
import { unitPrice as priceFor } from '../../../backend/pricing.mjs';
import { X, Trash2, Plus, Minus, ShoppingBag } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import useStore from '../store/useStore';
import { money } from '../lib/utils';

export default function CartDrawer() {
    const cart = useStore(s => s.cart);
    const close = useStore(s => s.closePanel);
    const updateQty = useStore(s => s.updateQty);
    const removeFromCart = useStore(s => s.removeFromCart);
    const clearCart = useStore(s => s.clearCart);
    const navigate = useNavigate();

    const total = useStore(s => s.cartTotal);

    function handleCheckout() {
        close('cart');
        navigate('/checkout');
    }

    return (
        <>
            {/* Overlay */}
            <div className="fixed inset-0 bg-black/45 backdrop-blur-sm" onClick={() => close('cart')} />
            <div className="fixed inset-y-0 right-0 w-full max-w-sm bg-brand-panel flex flex-col shadow-2xl">
                {/* Header */}
                <div className="flex items-center justify-between px-5 py-4 border-b border-line">
                    <div className="flex items-center gap-2">
                        <ShoppingBag className="w-5 h-5 text-brand-rust" />
                        <h2 className="font-semibold text-ink text-lg">Cart ({cart.reduce((sum, item) => sum + item.qty, 0)})</h2>
                    </div>
                    <div className="flex items-center gap-2">
                        {cart.length > 0 && (
                            <button onClick={clearCart} className="text-xs text-red-700 hover:text-red-700 transition px-2 py-1">Clear all</button>
                        )}
                        <button aria-label="Close cart" onClick={() => close('cart')} className="icon-btn">
                            <X className="w-5 h-5" />
                        </button>
                    </div>
                </div>

                {/* Items */}
                <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
                    {cart.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-full text-center py-16">
                            <ShoppingBag className="w-12 h-12 text-muted mb-3" />
                            <p className="text-muted">Your cart is empty</p>
                            <button onClick={() => { close('cart'); navigate('/catalog'); }} className="btn-secondary mt-4 text-sm">Browse Catalog</button>
                        </div>
                    ) : cart.map(item => {
                        const unitPrice = priceFor(item.book.price, item.mode, item.rentDays);
                        return (
                            <div key={item.lineId} className="card flex gap-3 p-3">
                                {/* Cover */}
                                <div className="w-14 h-20 rounded bg-brand-soft flex-shrink-0 overflow-hidden">
                                    <BookCover book={item.book} compact />
                                </div>
                                {/* Info */}
                                <div className="flex-1 min-w-0">
                                    <p className="text-ink text-sm font-medium leading-snug truncate">{item.book.title}</p>
                                    <p className="text-muted text-xs mt-0.5">{item.book.author}</p>
                                    <div className="flex items-center gap-2 mt-1">
                                        <span className={`tag text-xs ${item.mode === 'rent' ? 'tag-rust' : 'bg-brand-deep/20 text-brand-deep border-brand-deep/30'}`}>
                                            {item.mode === 'rent' ? `Rent ${item.rentDays}d` : item.mode === 'gift' ? (item.giftEmail || 'Gift') : 'Buy'}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between mt-2 flex-wrap gap-1">
                                        <div className="flex items-center gap-1">
                                            <button aria-label={`Decrease quantity of ${item.book.title}`} onClick={() => updateQty(item.lineId, item.qty - 1)} className="w-8 h-8 rounded-lg bg-brand-soft hover:bg-brand-rust/15 flex items-center justify-center transition">
                                                <Minus className="w-3 h-3 text-ink" />
                                            </button>
                                            <span className="text-ink text-sm w-6 text-center">{item.qty}</span>
                                            <button aria-label={`Increase quantity of ${item.book.title}`} onClick={() => updateQty(item.lineId, item.qty + 1)} className="w-8 h-8 rounded-lg bg-brand-soft hover:bg-brand-rust/15 flex items-center justify-center transition">
                                                <Plus className="w-3 h-3 text-ink" />
                                            </button>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className="price-text text-sm">{money(unitPrice * item.qty)}</span>
                                            <button aria-label={`Remove ${item.book.title}`} onClick={() => removeFromCart(item.lineId)} className="p-1 text-red-700 hover:text-red-700 transition">
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>

                {/* Footer */}
                {cart.length > 0 && (
                    <div className="px-5 py-4 border-t border-line space-y-3">
                        <div className="flex items-center justify-between">
                            <span className="text-muted text-sm">Total</span>
                            <span className="price-text text-xl font-bold">{money(total)}</span>
                        </div>
                        <button onClick={handleCheckout} className="btn-primary w-full">
                            Proceed to Checkout
                        </button>
                    </div>
                )}
            </div>
        </>
    );
}
