import { placeOrder, createRazorpayOrder, verifyPayment } from './api.js';
import { loadPayments, openPayment } from './sdk.js';

// Both checkout entry points keep the same checkout_key when retrying an unchanged order.
export async function submitOrder(token, payload, user) {
    const cod = payload.payment_method === 'cod';
    if (!cod) {
        await loadPayments();
        if (!window.Razorpay) throw new Error('Could not load Razorpay');
    }
    const { order } = await placeOrder(token, payload);
    if (!order?.id) throw new Error('Failed to create order');
    if (cod || order.payment_status === 'completed') return order;

    const payment = await createRazorpayOrder(token, order.id);
    const key = payment?.key || import.meta.env?.VITE_RAZORPAY_KEY;
    if (!payment?.orderId || !key) throw new Error('Could not start payment');
    return openPayment({
        key,
        amount: payment.amount,
        currency: payment.currency || 'INR',
        name: 'BookNook',
        description: 'Book order payment',
        order_id: payment.orderId,
        prefill: { name: user?.name, email: user?.email },
        theme: { color: '#d4af37' },
        async handler(response) {
            const result = await verifyPayment(token, response, order.id);
            if (!result?.success) throw new Error('Payment verification failed');
            return order;
        }
    });
}
