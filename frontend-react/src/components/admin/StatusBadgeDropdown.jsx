import { useState } from 'react';
import toast from 'react-hot-toast';
import { updateOrderStatus } from '../../lib/api';

// ---------- Inline status dropdown ----------
const STATUS_STYLES = {
    Pending: { color: '#92580a', background: 'rgba(254,243,199,0.9)', borderColor: 'rgba(217,119,6,0.35)' },
    Delivered: { color: '#166534', background: 'rgba(220,252,231,0.9)', borderColor: 'rgba(22,163,74,0.35)' },
    Cancelled: { color: '#b91c1c', background: 'rgba(254,226,226,0.9)', borderColor: 'rgba(239,68,68,0.35)' },
    Active: { color: '#1d4ed8', background: 'rgba(219,234,254,0.9)', borderColor: 'rgba(59,130,246,0.35)' },
    Completed: { color: '#7e22ce', background: 'rgba(237,233,254,0.9)', borderColor: 'rgba(139,92,246,0.35)' },
};
export default function StatusBadgeDropdown({ orderId, currentStatus, token, onUpdated }) {
    const [loading, setLoading] = useState(false);
    const statuses = Object.keys(STATUS_STYLES);
    const badge = STATUS_STYLES[currentStatus] || { color: '#5c4a30', background: 'rgba(0,0,0,0.06)', borderColor: 'rgba(0,0,0,0.15)' };
    async function pick(s) {
        if (s === currentStatus || loading) return;
        setLoading(true);
        try {
            await updateOrderStatus(token, orderId, s);
            onUpdated(orderId, s);
            toast.success(`Order #${orderId} → ${s}`);
        } catch (e) { toast.error(e.message || 'Update failed'); }
        finally { setLoading(false); }
    }
    return (
        <select value={currentStatus} disabled={loading} aria-label={`Status for order ${orderId}`}
            onChange={event => pick(event.target.value)}
            className="text-xs border rounded-lg font-semibold p-2 cursor-pointer" style={badge}>
            {!statuses.includes(currentStatus) && <option value={currentStatus}>{currentStatus}</option>}
            {statuses.map(status => <option key={status} value={status}>{status}</option>)}
        </select>
    );
}
