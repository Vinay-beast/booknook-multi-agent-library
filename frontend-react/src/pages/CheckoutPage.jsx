import BookCover from '../components/BookCover';
import { submitOrder } from '../lib/checkout';
import AddressForm from '../components/AddressForm';
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Trash2, CreditCard, Truck, CheckCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import useStore from '../store/useStore';
import { listAddresses, deleteAddress } from '../lib/api';
import { money, isValidEmail } from '../lib/utils';

import { unitPrice, rentalPercent, shippingOptions as SHIPPING_OPTIONS, fees, COD_FEE } from '../../../backend/pricing.mjs';

export default function CheckoutPage() {
    const navigate = useNavigate();
    const token = useStore((s) => s.token);
    const user = useStore((s) => s.user);
    const allLines = useStore((s) => s.cart);
    const finishCheckout = useStore((s) => s.finishCheckout);
    const [step, setStep] = useState(0);
    const [addresses, setAddresses] = useState([]);
    const [selectedAddr, setSelectedAddr] = useState(null);
    const [payMode, setPayMode] = useState('razorpay');
    const [shippingSpeed, setShippingSpeed] = useState('standard');
    const [loading, setLoading] = useState(false);
    const [showNewAddr, setShowNewAddr] = useState(false);
    const attempt = React.useRef(null);
    const [orderId, setOrderId] = useState(null);
    const [rentDaysMap, setRentDaysMap] = useState({});
    const [giftEmailMap, setGiftEmailMap] = useState({});
    const [editingGift, setEditingGift] = useState(null);

    // Each order has one mode, rental term and recipient. Confirm each group separately.
    const days = (c) => rentDaysMap[c.lineId] ?? c.rentDays ?? 30;
    const recipient = (c) => (giftEmailMap[c.lineId] ?? c.giftEmail ?? '').trim();
    const first = allLines[0];
    const orderMode = first?.mode || 'buy';
    useEffect(() => {
        window.scrollTo(0, 0);
    }, [step]);
    const steps = orderMode === 'buy' ? ['Cart Review', 'Address', 'Payment'] : ['Cart Review', 'Payment'];
    const paymentStep = steps.length - 1;
    const cart = allLines.filter(
        (c) =>
            c.mode === orderMode &&
            (orderMode !== 'rent' || days(c) === days(first)) &&
            (orderMode !== 'gift' || c.lineId === editingGift || recipient(c) === recipient(first))
    );
    const priceFor = (c) => unitPrice(c.book.price, c.mode, days(c));
    const subtotal = cart.reduce((sum, c) => sum + Math.round(priceFor(c) * 100) * c.qty, 0) / 100;
    const { shippingFee, codFee } = fees(orderMode, shippingSpeed, payMode);
    const total = subtotal + shippingFee + codFee;

    useEffect(() => {
        if (!token || orderMode !== 'buy' || !first || orderId) return;
        let active = true;
        listAddresses(token)
            .then((list) => {
                if (!active) return;
                setAddresses(list);
                setSelectedAddr((id) => (list.some((a) => a.id === id) ? id : (list[0]?.id ?? null)));
            })
            .catch(() => {
                if (active) toast.error('Could not load delivery addresses');
            });
        return () => {
            active = false;
        };
    }, [token, orderMode, first?.lineId, orderId]);

    useEffect(() => {
        setStep(0);
        if (orderMode !== 'buy') setPayMode('razorpay');
    }, [orderMode]);

    async function handleDeleteAddress(id) {
        try {
            await deleteAddress(token, id);
            setAddresses((prev) => prev.filter((address) => address.id !== id));
            setSelectedAddr((current) => (current === id ? null : current));
            toast.success('Removed');
        } catch {
            toast.error('Failed to remove address');
        }
    }

    async function handlePlaceOrder() {
        if (orderMode === 'buy' && !selectedAddr) {
            toast.error('Select a delivery address');
            return;
        }
        if (!cart.length) {
            toast.error('Cart is empty');
            return;
        }
        if (orderMode === 'gift' && !isValidEmail(recipient(first))) {
            toast.error('Enter a valid recipient email');
            return;
        }
        const orderPayload = {
            mode: orderMode,
            items: cart.map((c) => ({ book_id: c.book.id, quantity: c.qty })),
            payment_method: payMode,
            ...(orderMode === 'buy' && { shipping_speed: shippingSpeed, shipping_address_id: selectedAddr }),
            expected_total: total,
            ...(orderMode === 'rent' && { rental_duration: days(first) }),
            ...(orderMode === 'gift' && { gift_email: recipient(first) }),
        };

        const signature = JSON.stringify([cart.map((c) => c.lineId), orderPayload]);
        if (attempt.current?.signature !== signature) attempt.current = { signature, key: crypto.randomUUID() };
        orderPayload.checkout_key = attempt.current.key;
        setLoading(true);
        try {
            const order = await submitOrder(token, orderPayload, user);
            if (!order) return;
            setOrderId(order.id);
            finishCheckout(cart);
            attempt.current = null;
            toast.success('Order placed! 🎉');
        } catch (e) {
            toast.error(e.message || 'Order failed');
        } finally {
            setLoading(false);
        }
    }

    if (orderId) {
        return (
            <div className="max-w-lg mx-auto px-4 py-16 text-center">
                <div className="w-20 h-20 bg-green-500/20 rounded-full flex items-center justify-center mx-auto mb-6">
                    <CheckCircle className="w-10 h-10 text-emerald-800" />
                </div>
                <h2 className="font-display text-2xl font-bold text-ink mb-2">Order Placed!</h2>
                <p className="text-muted mb-2">Your order has been confirmed.</p>
                {orderId && <p className="text-sm text-brand-rust mb-6">Order reference #{orderId}</p>}
                {allLines.length > 0 && (
                    <button
                        className="btn-primary mb-4"
                        onClick={() => {
                            setOrderId(null);
                            setStep(0);
                        }}
                    >
                        Continue with remaining items
                    </button>
                )}
                <div className="flex flex-wrap gap-3 justify-center">
                    <button onClick={() => navigate('/orders')} className="btn-primary">
                        View Orders
                    </button>
                    <button onClick={() => navigate('/catalog')} className="btn-secondary">
                        Continue Shopping
                    </button>
                </div>
            </div>
        );
    }

    if (cart.length === 0) {
        return (
            <div className="max-w-lg mx-auto px-4 py-16 text-center">
                <p className="text-muted text-lg mb-4">Your cart is empty</p>
                <button onClick={() => navigate('/catalog')} className="btn-primary">
                    Browse Catalog
                </button>
            </div>
        );
    }

    const modeLabel = { buy: 'Purchase', rent: 'Rental', gift: 'Gift' }[orderMode] || orderMode;

    return (
        <div className="page max-w-5xl">
            <h1 className="text-4xl mb-6">Checkout</h1>

            {/* Steps */}
            <div className="flex items-center gap-0 mb-8">
                {steps.map((s, i) => (
                    <React.Fragment key={s}>
                        <button
                            type="button"
                            className={`flex flex-col sm:flex-row items-center gap-2 disabled:opacity-100 disabled:cursor-default ${i <= step ? 'text-brand-rust' : 'text-muted'}`}
                            aria-current={i === step ? 'step' : undefined}
                            disabled={i >= step || loading}
                            onClick={() => setStep(i)}
                        >
                            <div
                                className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold border-2 transition ${i < step ? 'bg-brand-rust border-brand-rust text-white' : i === step ? 'border-brand-rust text-brand-rust' : 'border-line text-muted'}`}
                            >
                                {i < step ? '✓' : i + 1}
                            </div>
                            <span className="text-xs sm:text-sm font-medium">{s}</span>
                        </button>
                        {i < paymentStep && <div className={`flex-1 h-px mx-2 mb-6 sm:mb-0 ${i < step ? 'bg-brand-rust' : 'bg-line'}`} />}
                    </React.Fragment>
                ))}
            </div>

            {allLines.length > cart.length && (
                <p className="mb-4 text-brand-rust">
                    Checking out {cart.length} of {allLines.length} selections. Different order types, rental terms and recipients are confirmed
                    separately. Remaining items stay in your cart.
                </p>
            )}
            <div className="grid lg:grid-cols-3 gap-6">
                {/* Main */}
                <div className="lg:col-span-2 space-y-4">
                    {step === 0 && (
                        <div className="space-y-3">
                            <div className="flex items-center justify-between mb-2">
                                <h2 className="text-lg font-semibold text-ink">Review Cart</h2>
                                <span className="tag tag-rust text-xs">{modeLabel}</span>
                            </div>
                            {cart.map((item) => {
                                const effectiveDays = days(item);
                                const price = priceFor(item);
                                return (
                                    <div key={item.lineId} className="card p-3">
                                        <div className="flex gap-3">
                                            <div className="w-12 h-16 rounded bg-brand-soft flex-shrink-0 overflow-hidden">
                                                <BookCover book={item.book} compact />
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <p className="text-ink text-sm font-medium truncate">{item.book.title}</p>
                                                <p className="text-muted text-xs">
                                                    {item.mode === 'rent'
                                                        ? `Rent · ${rentalPercent(effectiveDays)}% of price`
                                                        : item.mode === 'gift'
                                                          ? 'Gift'
                                                          : 'Purchase'}{' '}
                                                    × {item.qty}
                                                </p>
                                            </div>
                                            <span className="price-text text-sm font-semibold self-center">{money(price * item.qty)}</span>
                                        </div>
                                        {item.mode === 'rent' && (
                                            <div className="mt-3 pt-3" style={{ borderTop: '1px solid rgba(0,0,0,0.08)' }}>
                                                <p className="text-xs font-medium mb-2 text-muted">Rental Duration</p>
                                                <div className="flex gap-2">
                                                    {[30, 60].map((d) => (
                                                        <button
                                                            key={d}
                                                            type="button"
                                                            onClick={() => setRentDaysMap((m) => ({ ...m, [item.lineId]: d }))}
                                                            className="px-3 py-1 rounded-lg text-xs font-medium transition"
                                                            style={
                                                                effectiveDays === d
                                                                    ? {
                                                                          background: 'rgba(153,62,33,0.18)',
                                                                          color: '#993e21',
                                                                          border: '1px solid rgba(153,62,33,0.40)',
                                                                      }
                                                                    : {
                                                                          background: '#faf8f4',
                                                                          color: '#665f56',
                                                                          border: '1px solid rgba(153,62,33,0.22)',
                                                                      }
                                                            }
                                                        >
                                                            {d} days
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                        {item.mode === 'gift' && (
                                            <div className="mt-3 pt-3" style={{ borderTop: '1px solid rgba(0,0,0,0.08)' }}>
                                                <p className="text-xs font-medium mb-1.5 text-muted">Recipient Email</p>
                                                <input
                                                    aria-label="Gift recipient email"
                                                    type="email"
                                                    onFocus={() => setEditingGift(item.lineId)}
                                                    onBlur={() => setEditingGift(null)}
                                                    value={giftEmailMap[item.lineId] ?? item.giftEmail ?? ''}
                                                    onChange={(e) => setGiftEmailMap((m) => ({ ...m, [item.lineId]: e.target.value }))}
                                                    placeholder="recipient@email.com"
                                                    className="field py-2"
                                                />
                                            </div>
                                        )}
                                    </div>
                                );
                            })}

                            {/* Shipping speed selector (buy mode only) */}
                            {orderMode === 'buy' && (
                                <div className="card p-4">
                                    <h3 className="text-sm font-semibold text-ink mb-3">Delivery Speed</h3>
                                    <div className="space-y-2">
                                        {SHIPPING_OPTIONS.map((opt) => (
                                            <label
                                                key={opt.value}
                                                className={`flex items-center justify-between p-3 rounded-lg border cursor-pointer transition ${shippingSpeed === opt.value ? 'border-brand-rust/60 bg-brand-rust/5' : 'border-line hover:border-line'}`}
                                            >
                                                <div className="flex items-center gap-3">
                                                    <input
                                                        type="radio"
                                                        name="delivery"
                                                        value={opt.value}
                                                        checked={shippingSpeed === opt.value}
                                                        onChange={() => setShippingSpeed(opt.value)}
                                                        className="w-4 h-4"
                                                    />
                                                    <span className="text-sm text-ink">{opt.label}</span>
                                                </div>
                                                <span className="text-sm text-brand-rust">+{money(opt.fee)}</span>
                                            </label>
                                        ))}
                                    </div>
                                </div>
                            )}

                            <button onClick={() => setStep(1)} className="btn-primary w-full mt-2">
                                {orderMode === 'buy' ? 'Select Delivery Address' : 'Select Payment'} →
                            </button>
                        </div>
                    )}

                    {step === 1 && orderMode === 'buy' && (
                        <div>
                            <h2 className="text-lg font-semibold text-ink mb-4">Delivery Address</h2>
                            <div className="space-y-3">
                                {addresses.map((a) => (
                                    <div
                                        key={a.id}
                                        className={`card cursor-pointer p-4 flex gap-3 transition ${selectedAddr === a.id ? 'border-brand-rust/60 bg-brand-rust/5' : 'hover:border-line'}`}
                                    >
                                        <label className="flex gap-3 flex-1 min-w-0 cursor-pointer">
                                            <input
                                                type="radio"
                                                name="address"
                                                value={a.id}
                                                checked={selectedAddr === a.id}
                                                onChange={() => setSelectedAddr(a.id)}
                                                className="shrink-0 w-4 h-4 mt-1"
                                            />
                                            <span className="flex-1 min-w-0 break-words">
                                                <span className="flex flex-wrap items-center gap-2 mb-1">
                                                    <span className="tag tag-rust text-xs">{a.label}</span>
                                                    <span className="text-sm font-medium text-ink">{a.recipient}</span>
                                                </span>
                                                <span className="text-sm text-muted">
                                                    {a.street}, {a.city}, {a.state} {a.zip}
                                                </span>
                                            </span>
                                        </label>
                                        <button
                                            aria-label={`Delete ${a.label} address`}
                                            onClick={() => handleDeleteAddress(a.id)}
                                            className="icon-btn text-red-700 self-start"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                ))}
                            </div>

                            {showNewAddr ? (
                                <AddressForm
                                    token={token}
                                    onCancel={() => setShowNewAddr(false)}
                                    onSave={(address) => {
                                        setAddresses((prev) => [address, ...prev]);
                                        setSelectedAddr(address.id);
                                        setShowNewAddr(false);
                                    }}
                                />
                            ) : (
                                <button
                                    onClick={() => setShowNewAddr(true)}
                                    className="flex items-center gap-2 text-sm text-brand-rust hover:underline mt-3"
                                >
                                    <Plus className="w-4 h-4" /> Add new address
                                </button>
                            )}

                            <div className="flex gap-3 mt-6">
                                <button onClick={() => setStep(0)} className="btn-ghost text-sm px-1 sm:px-5">
                                    ← Back
                                </button>
                                <button
                                    onClick={() => setStep(2)}
                                    disabled={!selectedAddr || showNewAddr}
                                    className="btn-primary flex-1 min-w-0 px-2 sm:px-4"
                                >
                                    Select Payment →
                                </button>
                            </div>
                        </div>
                    )}

                    {step === paymentStep && (
                        <div>
                            <h2 className="text-lg font-semibold text-ink mb-4">Payment</h2>
                            <div className="space-y-3">
                                {[
                                    { value: 'razorpay', label: 'Razorpay (Card / UPI / Netbanking)', icon: CreditCard },
                                    ...(orderMode === 'buy'
                                        ? [{ value: 'cod', label: `Cash on Delivery (+${money(COD_FEE)})`, icon: Truck }]
                                        : []),
                                ].map(({ value, label, icon: Icon }) => (
                                    <label
                                        key={value}
                                        className={`card cursor-pointer p-4 flex items-center gap-3 transition ${payMode === value ? 'border-brand-rust/60 bg-brand-rust/5' : 'hover:border-line'}`}
                                    >
                                        <input
                                            type="radio"
                                            name="payment"
                                            value={value}
                                            checked={payMode === value}
                                            onChange={() => setPayMode(value)}
                                            className="w-4 h-4 shrink-0"
                                        />
                                        <Icon className="w-4 h-4 text-muted" />
                                        <span className="text-sm text-ink">{label}</span>
                                    </label>
                                ))}
                            </div>
                            <div className="flex gap-3 mt-6">
                                <button onClick={() => setStep(paymentStep - 1)} className="btn-ghost text-sm px-1 sm:px-5">
                                    ← Back
                                </button>
                                <button onClick={handlePlaceOrder} disabled={loading} className="btn-primary flex-1 min-w-0 px-2 sm:px-4">
                                    {loading ? 'Placing order…' : `Place Order · ${money(total)}`}
                                </button>
                            </div>
                        </div>
                    )}
                </div>

                {/* Order summary */}
                <div className="panel rounded-xl p-5 h-fit">
                    <h3 className="text-sm font-semibold text-ink mb-4">Order Summary</h3>
                    <div className="space-y-2 text-sm">
                        {cart.map((c) => {
                            const price = priceFor(c);
                            return (
                                <div key={c.lineId} className="flex justify-between gap-2">
                                    <span className="text-muted truncate">
                                        {c.book.title} ×{c.qty}
                                    </span>
                                    <span className="text-ink flex-shrink-0">{money(price * c.qty)}</span>
                                </div>
                            );
                        })}
                    </div>
                    <div className="h-px bg-brand-soft my-3" />
                    <div className="space-y-1.5 text-sm">
                        <div className="flex justify-between">
                            <span className="text-muted">Subtotal</span>
                            <span className="text-ink">{money(subtotal)}</span>
                        </div>
                        {orderMode === 'buy' && (
                            <div className="flex justify-between">
                                <span className="text-muted">Shipping ({shippingSpeed})</span>
                                <span className="text-ink">+{money(shippingFee)}</span>
                            </div>
                        )}
                        {orderMode === 'buy' && payMode === 'cod' && (
                            <div className="flex justify-between">
                                <span className="text-muted">COD fee</span>
                                <span className="text-ink">+{money(codFee)}</span>
                            </div>
                        )}
                    </div>
                    <div className="h-px bg-brand-soft my-3" />
                    <div className="flex justify-between font-semibold">
                        <span className="text-ink">Total</span>
                        <span className="price-text text-lg">{money(total)}</span>
                    </div>
                </div>
            </div>
        </div>
    );
}
