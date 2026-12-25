import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import toast from 'react-hot-toast';
import { updateOrderStatus } from '../../lib/api';

// ---------- Inline status dropdown ----------
const STATUS_STYLES = {
    Pending: { color: '#92580a', background: 'rgba(254,243,199,0.9)', borderColor: 'rgba(217,119,6,0.35)' },
    Delivered: { color: '#15803d', background: 'rgba(220,252,231,0.9)', borderColor: 'rgba(22,163,74,0.35)' },
    Cancelled: { color: '#b91c1c', background: 'rgba(254,226,226,0.9)', borderColor: 'rgba(239,68,68,0.35)' },
    Active: { color: '#1d4ed8', background: 'rgba(219,234,254,0.9)', borderColor: 'rgba(59,130,246,0.35)' },
    Completed: { color: '#7e22ce', background: 'rgba(237,233,254,0.9)', borderColor: 'rgba(139,92,246,0.35)' },
};
export default function StatusBadgeDropdown({ orderId, currentStatus, token, onUpdated }) {
    const [open, setOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const statuses = Object.keys(STATUS_STYLES);
    const badge = STATUS_STYLES[currentStatus] || { color: '#5c4a30', background: 'rgba(0,0,0,0.06)', borderColor: 'rgba(0,0,0,0.15)' };
    async function pick(s) {
        if (s === currentStatus) { setOpen(false); return; }
        setLoading(true); setOpen(false);
        try {
            await updateOrderStatus(token, orderId, s);
            onUpdated(orderId, s);
            toast.success(`Order #${orderId} → ${s}`);
        } catch (e) { toast.error(e.message || 'Update failed'); }
        finally { setLoading(false); }
    }
    return (
        <div className="relative">
            <button disabled={loading} onClick={() => setOpen(o => !o)}
                className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg border font-medium transition"
                style={{ color: badge.color, background: badge.background, borderColor: badge.borderColor, minWidth: '96px', justifyContent: 'space-between' }}>
                {loading ? <span className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin inline-block" /> : currentStatus}
                <ChevronDown className="w-3 h-3 opacity-60" />
            </button>
            {open && (
                <div className="absolute right-0 top-8 z-20 rounded-xl shadow-lg min-w-[130px] py-1 overflow-hidden" style={{ background: '#fff', border: '1px solid rgba(0,0,0,0.12)' }}>
                    {statuses.map(s => {
                        const st = STATUS_STYLES[s];
                        return (
                            <button key={s} onClick={() => pick(s)}
                                className="w-full text-left px-3 py-1.5 text-xs transition"
                                style={{ color: s === currentStatus ? st.color : '#2a1f14', fontWeight: s === currentStatus ? 600 : 400, background: s === currentStatus ? st.background : 'transparent' }}
                                onMouseEnter={e => { if (s !== currentStatus) e.currentTarget.style.background = 'rgba(0,0,0,0.04)'; }}
                                onMouseLeave={e => { if (s !== currentStatus) e.currentTarget.style.background = 'transparent'; }}>
                                {s}
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
