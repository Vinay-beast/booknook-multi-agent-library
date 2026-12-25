import { money } from '../../lib/utils';
import React from 'react';
import { AlertTriangle } from 'lucide-react';

// ---------- Mini stats card ----------
export function StatCard({ label, value, sub, accent }) {
    return (
        <div className="card p-5">
            <p className="text-muted text-sm">{label}</p>
            <p className="text-3xl font-bold mt-1" style={{ color: accent || '#1a1208' }}>{value}</p>
            {sub && <p className="text-xs text-brand-gold mt-1">{sub}</p>}
        </div>
    );
}

// ---------- Revenue bar chart (SVG-free, CSS bars) ----------
export function RevenueChart({ orders }) {
    const STATUS_COLORS = { Pending: '#a07830', Delivered: '#22c55e', Cancelled: '#ef4444', Active: '#3b82f6', Completed: '#8b5cf6' };
    const statuses = Object.keys(STATUS_COLORS);
    const data = statuses.map(s => ({
        label: s,
        value: orders.filter(o => (o.status || 'Pending') === s).reduce((sum, o) => sum + Number(o.total_amount || o.total || 0), 0),
        color: STATUS_COLORS[s],
    })).filter(d => d.value > 0);
    if (data.length === 0) return null;
    const max = Math.max(...data.map(d => d.value), 1);
    return (
        <div className="card p-5">
            <h3 className="text-sm font-semibold uppercase tracking-wider mb-4" style={{ color: '#7a6550' }}>Revenue by Status</h3>
            <div className="flex items-end gap-3 h-28">
                {data.map(d => (
                    <div key={d.label} className="flex-1 flex flex-col items-center gap-1 min-w-0">
                        <span className="text-xs text-muted text-center leading-tight" style={{ fontSize: '10px' }}>{money(d.value)}</span>
                        <div className="w-full rounded-t-md transition-all" style={{ height: `${Math.max((d.value / max) * 80, 4)}px`, backgroundColor: d.color }} />
                        <span className="text-center text-muted truncate w-full" style={{ fontSize: '9px' }}>{d.label}</span>
                    </div>
                ))}
            </div>
        </div>
    );
}

// ---------- Order status distribution ----------
export function OrderStatusChart({ orders }) {
    const STATUS_COLORS = { Pending: '#a07830', Delivered: '#22c55e', Cancelled: '#ef4444', Active: '#3b82f6', Completed: '#8b5cf6' };
    const data = Object.entries(STATUS_COLORS).map(([label, color]) => ({
        label, color, count: orders.filter(o => (o.status || 'Pending') === label).length,
    })).filter(d => d.count > 0);
    if (data.length === 0) return null;
    const total = data.reduce((s, d) => s + d.count, 0);
    return (
        <div className="card p-5">
            <h3 className="text-sm font-semibold uppercase tracking-wider mb-4" style={{ color: '#7a6550' }}>Order Distribution</h3>
            <div className="space-y-2.5">
                {data.map(d => (
                    <div key={d.label} className="flex items-center gap-2">
                        <span className="text-xs text-muted" style={{ width: 68, textAlign: 'right' }}>{d.label}</span>
                        <div className="flex-1 h-2.5 rounded-full overflow-hidden" style={{ background: 'rgba(0,0,0,0.15)' }}>
                            <div className="h-full rounded-full transition-all" style={{ width: `${(d.count / total) * 100}%`, backgroundColor: d.color }} />
                        </div>
                        <span className="text-xs font-semibold" style={{ width: 24, textAlign: 'right', color: '#1a1208' }}>{d.count}</span>
                    </div>
                ))}
            </div>
        </div>
    );
}

// ---------- Revenue 7-day line chart ----------
export function RevenueDailyChart({ data }) {
    const days = [];
    for (let i = 6; i >= 0; i--) {
        const d = new Date(); d.setDate(d.getDate() - i);
        const key = d.toISOString().slice(0, 10);
        const label = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
        const found = data?.find(r => r.day?.slice(0, 10) === key);
        days.push({ label, rev: found ? Number(found.revenue) : 0 });
    }
    const W = 280, H = 70, padX = 10, padY = 8;
    const maxRev = Math.max(...days.map(d => d.rev), 1);
    const pts = days.map((d, i) => [
        padX + (i / 6) * (W - 2 * padX),
        H - padY - (d.rev / maxRev) * (H - 2 * padY),
    ]);
    const polyline = pts.map(([x, y]) => `${x},${y}`).join(' ');
    const area = `M ${pts[0][0]},${H - padY} ${pts.map(([x, y]) => `L ${x},${y}`).join(' ')} L ${pts[6][0]},${H - padY} Z`;
    const hasData = days.some(d => d.rev > 0);
    return (
        <div className="card p-5">
            <h3 className="text-sm font-semibold uppercase tracking-wider mb-3" style={{ color: '#7a6550' }}>Revenue — Last 7 Days</h3>
            {!hasData ? (
                <p className="text-xs text-muted py-6 text-center">No completed orders in last 7 days</p>
            ) : (
                <svg width="100%" viewBox={`0 0 ${W} ${H + 18}`} style={{ overflow: 'visible' }}>
                    <defs>
                        <linearGradient id="rev-grad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#a07830" stopOpacity="0.28" />
                            <stop offset="100%" stopColor="#a07830" stopOpacity="0.02" />
                        </linearGradient>
                    </defs>
                    <path d={area} fill="url(#rev-grad)" />
                    <polyline points={polyline} fill="none" stroke="#a07830" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                    {pts.map(([x, y], i) => days[i].rev > 0 && (
                        <g key={i}>
                            <circle cx={x} cy={y} r="3.5" fill="#a07830" stroke="white" strokeWidth="1.5" />
                            <text x={x} y={y - 7} textAnchor="middle" fontSize="7" fill="#a07830" fontWeight="600">
                                {days[i].rev >= 1000 ? `₹${(days[i].rev / 1000).toFixed(1)}k` : `₹${Math.round(days[i].rev)}`}
                            </text>
                        </g>
                    ))}
                    {days.map((d, i) => (
                        <text key={i} x={pts[i][0]} y={H + 14} textAnchor="middle" fontSize="8.5" fill="rgba(42,31,20,0.50)">{d.label}</text>
                    ))}
                </svg>
            )}
        </div>
    );
}

// ---------- Payment status donut ----------
export function PaymentStatusDonut({ data }) {
    if (!data || data.length === 0) return null;
    const total = data.reduce((s, d) => s + Number(d.count), 0);
    if (total === 0) return null;
    const r = 38, cx = 55, cy = 55;
    const C = 2 * Math.PI * r;
    const COLORS = { completed: '#22c55e', failed: '#ef4444', pending: '#a07830', unknown: '#6b7280' };
    let cumDeg = -90;
    return (
        <div className="card p-5">
            <h3 className="text-sm font-semibold uppercase tracking-wider mb-4" style={{ color: '#7a6550' }}>Orders by Payment Status</h3>
            <div className="flex items-center gap-6">
                <svg width="110" height="110" className="shrink-0">
                    {data.map((d, i) => {
                        const frac = Number(d.count) / total;
                        const startDeg = cumDeg;
                        cumDeg += frac * 360;
                        return (
                            <g key={i} transform={`rotate(${startDeg}, ${cx}, ${cy})`}>
                                <circle cx={cx} cy={cy} r={r} fill="none"
                                    stroke={COLORS[d.status] || '#6b7280'}
                                    strokeWidth="18"
                                    strokeDasharray={`${frac * C} ${C}`} />
                            </g>
                        );
                    })}
                    <text x={cx} y={cy - 5} textAnchor="middle" fontSize="16" fontWeight="bold" fill="#1a1208">{total}</text>
                    <text x={cx} y={cy + 9} textAnchor="middle" fontSize="8" fill="rgba(42,31,20,0.50)">orders</text>
                </svg>
                <div className="space-y-1.5 flex-1 min-w-0">
                    {data.map((d, i) => (
                        <div key={i} className="flex items-center gap-2 text-xs">
                            <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: COLORS[d.status] || '#6b7280' }} />
                            <span className="capitalize flex-1 truncate" style={{ color: '#5c4a30' }}>{d.status || 'unknown'}</span>
                            <span className="font-semibold" style={{ color: '#1a1208' }}>{d.count}</span>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

// ---------- Top 5 best-selling books ----------
export function TopBooksChart({ data }) {
    if (!data || data.length === 0) return null;
    const max = Math.max(...data.map(d => Number(d.total_sold)), 1);
    return (
        <div className="card p-5">
            <h3 className="text-sm font-semibold uppercase tracking-wider mb-4" style={{ color: '#7a6550' }}>Top 5 Best-Selling Books</h3>
            <div className="space-y-3">
                {data.map((d, i) => (
                    <div key={i} className="flex items-center gap-3">
                        <span className="text-xs font-bold w-4 shrink-0" style={{ color: '#a07830' }}>#{i + 1}</span>
                        <div className="flex-1 min-w-0">
                            <p className="text-xs truncate mb-1" style={{ color: '#1a1208' }}>{d.title}</p>
                            <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(0,0,0,0.25)' }}>
                                <div className="h-full rounded-full" style={{ width: `${(Number(d.total_sold) / max) * 100}%`, background: 'linear-gradient(90deg, #a07830, #b85c4a)' }} />
                            </div>
                        </div>
                        <span className="text-xs font-semibold shrink-0" style={{ color: '#a07830' }}>{d.total_sold} sold</span>
                    </div>
                ))}
            </div>
        </div>
    );
}

// ---------- Low stock alerts ----------
export function LowStockPanel({ data }) {
    if (!data || data.length === 0) return null;
    return (
        <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider mb-3 flex items-center gap-1.5" style={{ color: '#ef4444' }}>
                <AlertTriangle className="w-3.5 h-3.5" /> Low Stock Alerts ({data.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {data.map(b => (
                    <div key={b.id} className="card p-3 flex items-center gap-3"
                        style={{ borderColor: b.stock === 0 ? 'rgba(239,68,68,0.35)' : 'rgba(234,179,8,0.30)' }}>
                        <div className="flex-1 min-w-0">
                            <p className="text-sm truncate" style={{ color: '#1a1208' }}>{b.title}</p>
                            <p className="text-xs text-muted truncate">{b.author}</p>
                        </div>
                        <span className="text-sm font-bold px-2 py-0.5 rounded-lg shrink-0"
                            style={{ color: b.stock === 0 ? '#ef4444' : '#ca8a04', background: b.stock === 0 ? 'rgba(239,68,68,0.12)' : 'rgba(234,179,8,0.12)' }}>
                            {b.stock === 0 ? 'Out' : `${b.stock} left`}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
}
