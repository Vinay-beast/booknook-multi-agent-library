import { money } from '../../lib/utils';
import { AlertTriangle } from 'lucide-react';

// ---------- Mini stats card ----------
export function StatCard({ label, value, sub, accent }) {
    return (
        <div className="card p-3 sm:p-5 min-w-0">
            <p className="text-muted text-sm">{label}</p>
            <p className="text-xl sm:text-2xl xl:text-3xl font-bold mt-1 break-words" style={{ color: accent || '#1a1208' }}>{value}</p>
            {sub && <p className="text-xs text-brand-rust mt-1">{sub}</p>}
        </div>
    );
}

// ---------- Revenue bar chart (SVG-free, CSS bars) ----------
export function RevenueChart({ orders }) {
    const STATUS_COLORS = { Pending: '#993e21', Delivered: '#21624b', Cancelled: '#ac342e', Active: '#2455a0', Completed: '#8b5cf6' };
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
            <h3 className="text-sm font-semibold uppercase tracking-wider mb-4 text-muted">Revenue by Status</h3>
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
            <h3 className="text-sm font-semibold uppercase tracking-wider mb-3 text-muted">Revenue — Last 7 Days</h3>
            {!hasData ? (
                <p className="text-xs text-muted py-6 text-center">No completed orders in last 7 days</p>
            ) : (
                <svg width="100%" viewBox={`0 0 ${W} ${H + 18}`} style={{ overflow: 'visible' }}>
                    <defs>
                        <linearGradient id="rev-grad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#993e21" stopOpacity="0.28" />
                            <stop offset="100%" stopColor="#993e21" stopOpacity="0.02" />
                        </linearGradient>
                    </defs>
                    <path d={area} fill="url(#rev-grad)" />
                    <polyline points={polyline} fill="none" stroke="#993e21" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                    {pts.map(([x, y], i) => days[i].rev > 0 && (
                        <g key={i}>
                            <circle cx={x} cy={y} r="3.5" fill="#993e21" stroke="white" strokeWidth="1.5" />
                            <text x={x} y={y - 7} textAnchor="middle" fontSize="7" fill="#993e21" fontWeight="600">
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
    const COLORS = { completed: '#21624b', failed: '#ac342e', pending: '#993e21', unknown: '#6b7280' };
    let cumDeg = -90;
    return (
        <div className="card p-5">
            <h3 className="text-sm font-semibold uppercase tracking-wider mb-4 text-muted">Orders by Payment Status</h3>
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
                            <span className="capitalize flex-1 truncate text-muted">{d.status || 'unknown'}</span>
                            <span className="font-semibold text-ink">{d.count}</span>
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
            <h3 className="text-sm font-semibold uppercase tracking-wider mb-4 text-muted">Top 5 Best-Selling Books</h3>
            <div className="space-y-3">
                {data.map((d, i) => (
                    <div key={i} className="flex items-center gap-3">
                        <span className="text-xs font-bold w-4 shrink-0 text-brand-rust">#{i + 1}</span>
                        <div className="flex-1 min-w-0">
                            <p className="text-xs truncate mb-1 text-ink">{d.title}</p>
                            <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(0,0,0,0.25)' }}>
                                <div className="h-full rounded-full" style={{ width: `${(Number(d.total_sold) / max) * 100}%`, background: 'linear-gradient(90deg, #993e21, #873419)' }} />
                            </div>
                        </div>
                        <span className="text-xs font-semibold shrink-0 text-brand-rust">{d.total_sold} sold</span>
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
            <h3 className="text-xs font-semibold uppercase tracking-wider mb-3 flex items-center gap-1.5" style={{ color: '#ac342e' }}>
                <AlertTriangle className="w-3.5 h-3.5" /> Low Stock Alerts ({data.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {data.map(b => (
                    <div key={b.id} className="card p-3 flex items-center gap-3"
                        style={{ borderColor: b.stock === 0 ? 'rgba(239,68,68,0.35)' : 'rgba(234,179,8,0.30)' }}>
                        <div className="flex-1 min-w-0">
                            <p className="text-sm truncate text-ink">{b.title}</p>
                            <p className="text-xs text-muted truncate">{b.author}</p>
                        </div>
                        <span className="text-sm font-bold px-2 py-0.5 rounded-lg shrink-0"
                            style={{ color: b.stock === 0 ? '#ac342e' : '#ca8a04', background: b.stock === 0 ? 'rgba(239,68,68,0.12)' : 'rgba(234,179,8,0.12)' }}>
                            {b.stock === 0 ? 'Out' : `${b.stock} left`}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
}
