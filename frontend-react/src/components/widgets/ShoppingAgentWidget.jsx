import { submitOrder } from '../../lib/checkout';
import React, { useState } from 'react';
import { ShoppingBag, X, Send, Bot, CheckCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import useStore from '../../store/useStore';
import { Link } from 'react-router-dom';
import { listAddresses, processShoppingQuery } from '../../lib/api';
import { money } from '../../lib/utils';

export default function ShoppingAgentWidget() {
    const token = useStore((s) => s.token);
    const user = useStore((s) => s.user);
    const open = useStore((s) => s.panel === 'shopping');
    const toggleShoppingAgent = useStore((s) => s.toggleShoppingAgent);
    const [query, setQuery] = useState('');
    const [result, setResult] = useState(null);
    const [loading, setLoading] = useState(false);
    const [ordering, setOrdering] = useState(false);
    const [ordered, setOrdered] = useState(false);

    const [addresses, setAddresses] = useState([]);
    const [addressId, setAddressId] = useState(null);
    const needsAddress = result?.orderData?.mode === 'buy';
    React.useEffect(() => {
        if (!open || !needsAddress || !token) return;
        let active = true;
        listAddresses(token)
            .then((list) => {
                if (!active) return;
                setAddresses(list);
                setAddressId((id) => (list.some((a) => a.id === id) ? id : (list[0]?.id ?? null)));
            })
            .catch(() => {
                if (active) toast.error('Could not load delivery addresses');
            });
        return () => {
            active = false;
        };
    }, [open, needsAddress, token]);

    if (!token) return null;

    async function handleSearch(e) {
        e.preventDefault();
        if (!query.trim()) return;
        setLoading(true);
        setQuery('');
        setResult(null);
        setOrdered(false);
        try {
            const res = await processShoppingQuery(token, query.trim());
            if (res.orderData) res.orderData.checkout_key = crypto.randomUUID();
            setResult(res);
        } catch (e) {
            toast.error(e.message || 'Shopping agent error');
        } finally {
            setLoading(false);
        }
    }

    async function handlePlaceOrder() {
        if (!result?.orderData) {
            toast.error('No order data available');
            return;
        }
        if (needsAddress && !addressId) return toast.error('Select a delivery address');
        const payload = { ...result.orderData, expected_total: result.pricing.total };
        if (needsAddress) payload.shipping_address_id = addressId;
        setOrdering(true);
        try {
            const order = await submitOrder(token, payload, user);
            if (!order) return;
            setOrdered(true);
            toast.success('Order placed! 🎉');
        } catch (e) {
            toast.error(e.message || 'Order failed');
        } finally {
            setOrdering(false);
        }
    }

    function handleReset() {
        setQuery('');
        setResult(null);
        setOrdered(false);
    }

    return (
        <>
            {/* Panel */}
            {open && (
                <div role="dialog" aria-label="Shopping agent" className="assistant-panel">
                    {/* Header */}
                    <div
                        className="flex items-center justify-between px-4 py-3 border-b border-black/[0.07]"
                        style={{ background: 'rgba(153,62,33,0.08)' }}
                    >
                        <div className="flex items-center gap-2">
                            <ShoppingBag className="w-4 h-4 text-brand-rust" />
                            <span className="text-sm font-semibold text-ink">Shopping Agent</span>
                        </div>
                        <button aria-label="Close shopping agent" onClick={toggleShoppingAgent} className="icon-btn">
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    <div className="flex-1 p-4 overflow-y-auto max-h-96 space-y-3">
                        {!result && !loading && (
                            <div className="text-center py-4">
                                <Bot className="w-10 h-10 text-[#993e21]/40 mx-auto mb-2" />
                                <p className="text-xs text-muted">Describe what you want and I&apos;ll handle the order for you.</p>
                                <p className="text-xs text-muted mt-1">“Buy Little Women with cash on delivery.”</p>
                                <p className="text-xs text-muted">“Rent The Secret Garden for 30 days.”</p>
                            </div>
                        )}

                        {loading && (
                            <div className="flex items-center justify-center py-8">
                                <div className="w-6 h-6 border-2 border-brand-rust border-t-transparent rounded-full animate-spin" />
                            </div>
                        )}

                        {result && !ordered && (
                            <div className="space-y-3">
                                {result.success && result.book && result.orderData ? (
                                    <>
                                        {/* Book card */}
                                        <div className="flex gap-3 p-3 rounded-xl bg-brand-soft">
                                            {result.book.image_url && (
                                                <img
                                                    src={result.book.image_url}
                                                    alt={result.book.title}
                                                    className="w-12 h-16 rounded object-cover flex-shrink-0"
                                                />
                                            )}
                                            <div className="flex-1 min-w-0">
                                                <p className="text-sm font-semibold text-ink line-clamp-2">{result.book.title}</p>
                                                <p className="text-xs text-muted">{result.book.author}</p>
                                            </div>
                                        </div>
                                        {result.orderData.rental_duration && (
                                            <p className="text-xs">Rent for {result.orderData.rental_duration} days</p>
                                        )}
                                        {result.orderData.gift_email && (
                                            <p className="text-xs break-all">Gift to {result.orderData.gift_email}</p>
                                        )}
                                        {/* Pricing */}
                                        <div className="space-y-1 text-xs">
                                            <div className="flex justify-between">
                                                <span className="text-muted">Book price</span>
                                                <span className="text-ink">
                                                    {money(result.pricing?.finalPrice ?? result.pricing?.bookPrice ?? 0)}
                                                </span>
                                            </div>
                                            {result.pricing?.shippingFee > 0 && (
                                                <div className="flex justify-between">
                                                    <span className="text-muted">Shipping</span>
                                                    <span className="text-ink">+{money(result.pricing.shippingFee)}</span>
                                                </div>
                                            )}
                                            {result.pricing?.codFee > 0 && (
                                                <div className="flex justify-between">
                                                    <span className="text-muted">COD fee</span>
                                                    <span className="text-ink">+{money(result.pricing.codFee)}</span>
                                                </div>
                                            )}
                                            <div className="flex justify-between font-semibold pt-1 border-t border-line">
                                                <span className="text-ink">Total</span>
                                                <span className="text-brand-rust">{money(result.pricing?.total || 0)}</span>
                                            </div>
                                        </div>

                                        {needsAddress && (
                                            <label className="block text-xs">
                                                Delivery address
                                                <select
                                                    className="field my-2"
                                                    aria-label="Delivery address"
                                                    value={addressId ?? ''}
                                                    disabled={ordering}
                                                    onChange={(e) => {
                                                        setAddressId(Number(e.target.value));
                                                        const key = crypto.randomUUID();
                                                        setResult((r) => ({ ...r, orderData: { ...r.orderData, checkout_key: key } }));
                                                    }}
                                                >
                                                    {addresses.map((a) => (
                                                        <option key={a.id} value={a.id}>
                                                            {a.recipient}, {a.street}, {a.city} {a.zip}
                                                        </option>
                                                    ))}
                                                </select>
                                                <Link to="/profile" className="underline" onClick={toggleShoppingAgent}>
                                                    Manage addresses in Profile
                                                </Link>
                                            </label>
                                        )}
                                        {result.deliveryInfo && <p className="text-xs text-muted">{result.deliveryInfo}</p>}
                                        {result.paymentInfo && <p className="text-xs text-muted">{result.paymentInfo}</p>}

                                        <button
                                            onClick={handlePlaceOrder}
                                            disabled={ordering || (needsAddress && !addressId)}
                                            className="w-full py-2 px-4 rounded-lg bg-brand-deep hover:bg-brand-deep/90 text-white text-sm font-semibold transition disabled:opacity-50"
                                        >
                                            {ordering ? 'Placing…' : result.paymentMethod === 'cod' ? 'Place Order (COD)' : 'Proceed to Payment'}
                                        </button>
                                        <button
                                            disabled={ordering}
                                            onClick={handleReset}
                                            className="w-full text-xs text-muted hover:text-ink transition"
                                        >
                                            Try another query
                                        </button>
                                    </>
                                ) : (
                                    <div className="text-center py-2">
                                        <p className="text-sm text-muted">{result.message || 'Could not process request'}</p>
                                        <button
                                            disabled={ordering}
                                            onClick={handleReset}
                                            className="mt-3 text-xs text-brand-rust hover:underline"
                                        >
                                            Try again
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}

                        {ordered && (
                            <div className="text-center py-4 space-y-2">
                                <CheckCircle className="w-10 h-10 text-emerald-800 mx-auto" />
                                <p className="text-sm font-semibold text-ink">Order placed!</p>
                                <button disabled={ordering} onClick={handleReset} className="text-xs text-brand-rust hover:underline">
                                    New order
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Input */}
                    {!ordered && (
                        <form onSubmit={handleSearch} className="flex gap-2 p-3 border-t border-black/[0.07]">
                            <input
                                aria-label="Describe your order"
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder="Describe your order"
                                className="field flex-1 py-2.5"
                                disabled={loading || ordering}
                            />
                            <button
                                aria-label="Send order request"
                                type="submit"
                                disabled={loading || ordering || !query.trim()}
                                className="btn-primary w-11 px-0"
                            >
                                <Send className="w-3.5 h-3.5" />
                            </button>
                        </form>
                    )}
                </div>
            )}
        </>
    );
}
