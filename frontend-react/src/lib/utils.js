// Money formatter
export function money(n) {
    return '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

// Add N days to ISO date string
function addDaysISO(isoDate, days) {
    const d = new Date(isoDate);
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
}

// Format date nicely
export function formatDate(iso) {
    if (!iso) return '–';
    try {
        return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    } catch { return iso; }
}

// Shipping ETA — prefer backend-stored delivery_eta, fall back to status estimate
export function calcETA(order) {
    // Use stored delivery_eta from the database if available (priority=1d, express=3d, standard=5d)
    if (order.delivery_eta) return order.delivery_eta;
    const placed = order.created_at || new Date().toISOString();
    const status = (order.status || '').toLowerCase();
    const map = { pending: 5, confirmed: 4, processing: 3, shipped: 2, out_for_delivery: 1 };
    const days = map[status] ?? 0;
    if (days === 0) return null;
    return addDaysISO(placed, days);
}

// Validate email
export function isValidEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email); }

export function truncate(s, max = 80) { return s?.length > max ? s.slice(0, max) + '…' : (s || ''); }
