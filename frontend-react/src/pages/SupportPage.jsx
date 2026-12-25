import { useState, useEffect, useRef } from 'react';
import { HeadphonesIcon, Send, CheckCircle, RefreshCcw, ShoppingBag, CreditCard, Package, History } from 'lucide-react';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import useStore from '../store/useStore';
import { processResolutionQuery, getPaymentIssues, resolvePayment, simulatePaymentFailure } from '../lib/api';

const QUICK_ACTIONS = [
    { label: 'Payment issue', icon: CreditCard, text: 'I have a payment issue with my recent order' },
    { label: 'Order status', icon: Package, text: 'What is the status of my order?' },
    { label: 'Last order', icon: History, text: 'Show me details about my last order' },
];

export default function SupportPage() {
    const token = useStore(s => s.token);
    const tab = useStore(s => s.supportTab);
    const setTab = useStore(s => s.setSupportTab);
    const messages = useStore(s => s.supportMessages);
    const setMessages = useStore(s => s.setSupportMessages);
    const navigate = useNavigate();
    const [input, setInput] = useState('');
    const [loading, setLoading] = useState(false);
    const [simulating, setSimulating] = useState(false);
    const [resolving, setResolving] = useState(null); // orderId being resolved
    const [issues, setIssues] = useState([]);
    const [issuesLoading, setIssuesLoading] = useState(false);
    const [issuesError, setIssuesError] = useState(false);
    const issueRequest = useRef(0);
    const endRef = useRef(null);

    useEffect(() => {
        if (tab === 'issues') loadIssues();
        return () => { issueRequest.current++; };
    }, [tab, token]);

    useEffect(() => {
        endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages]);

    async function loadIssues() {
        if (!token) return;
        const request = ++issueRequest.current;
        setIssuesLoading(true);
        setIssuesError(false);
        try {
            const { orders } = await getPaymentIssues(token);
            if (request === issueRequest.current) setIssues(orders);
        } catch {
            if (request === issueRequest.current) setIssuesError(true);
        } finally {
            if (request === issueRequest.current) setIssuesLoading(false);
        }
    }

    async function sendMessage(presetText) {
        const msg = (presetText || input).trim();
        if (!msg || loading) return;
        setInput('');
        setMessages(m => [...m, { role: 'user', text: msg }]);
        setLoading(true);
        try {
            const res = await processResolutionQuery(token, msg);
            if (useStore.getState().token !== token) return;
            const reply = res?.response || res?.resolution || res?.message || "Please try again or check Payment issues.";
            const action = res?.showActionButton
                ? { type: res.actionType, label: res.actionButtonText, orderId: res.failedOrders?.[0]?.id }
                : null;
            setMessages(m => [...m, { role: 'bot', text: reply, action }]);
        } catch {
            if (useStore.getState().token !== token) return;
            setMessages(m => [...m, { role: 'bot', text: 'Unable to process your request right now. Please try again shortly.' }]);
        } finally { setLoading(false); }
    }

    async function handleResolve(orderId) {
        setResolving(orderId);
        try {
            const result = await resolvePayment(token, orderId);
            if (useStore.getState().token !== token) return;
            if (result.resolved || result.already_resolved) toast.success(result.message || 'Payment confirmed');
            else toast(result.message || 'Payment review requested');
            if (tab === 'issues') await loadIssues();
            else setMessages(m => [...m.map(item => item.action?.orderId === orderId ? { ...item, action: null } : item),
                { role: 'bot', text: result.message }]);
        } catch (e) { toast.error(e.message || 'Failed to resolve'); }
        finally { setResolving(null); }
    }

    async function handleSimulate() {
        setSimulating(true);
        try {
            await simulatePaymentFailure(token);
            if (useStore.getState().token !== token) return;
            toast.success('Payment failure simulated — check Issues tab');
            if (tab === 'issues') await loadIssues();
            else setTab('issues');
        } catch (e) { toast.error(e.message || 'Simulation failed'); }
        finally { setSimulating(false); }
    }

    function handleKey(e) {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
    }

    const statusColor = s =>
        s === 'resolved' ? '#206044' : s === 'failed' ? '#b91c1c' : '#854d0e';

    return (
        <div className="page max-w-3xl">
            <h1 className="text-4xl mb-6">Support</h1>
            <div className="panel overflow-hidden flex flex-col">
                {/* Header */}
                <div
                    className="flex items-center gap-3 px-5 py-4"
                    style={{ background: 'rgba(153,62,33,0.07)', borderBottom: '1px solid rgba(0,0,0,0.07)' }}
                >
                    <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: 'rgba(153,62,33,0.14)' }}>
                        <HeadphonesIcon className="w-5 h-5 text-brand-rust" />
                    </div>
                    <h2 className="font-semibold">Resolution agent</h2>
                </div>

                {/* Tabs */}
                <div className="flex" style={{ borderBottom: '1px solid rgba(0,0,0,0.07)' }}>
                    {[{ id: 'chat', label: 'Chat support' }, { id: 'issues', label: 'Payment issues' }].map(t => (
                        <button
                            key={t.id} aria-pressed={tab === t.id}
                            onClick={() => setTab(t.id)}
                            className={`flex-1 py-3 text-sm font-medium transition border-b-2 ${tab === t.id ? 'text-brand-rust border-brand-rust' : 'text-muted border-transparent hover:bg-brand-soft'}`}
                        >
                            {t.label}
                        </button>
                    ))}
                </div>

                {/* Chat tab */}
                {tab === 'chat' && (
                    <>
                        <div
                            className="overflow-y-auto p-4 space-y-3 min-h-[12rem] h-[34dvh] max-h-[28rem]"
                        >
                            {messages.map((m, i) => (
                                <div key={i} className={`flex gap-2 ${m.role === 'user' ? 'flex-row-reverse' : ''}`}>
                                    <div
                                        className="w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 text-xs font-bold"
                                        style={m.role === 'user'
                                            ? { background: 'rgba(153,62,33,0.18)', color: '#993e21' }
                                            : { background: 'rgba(135,52,25,0.13)', color: '#873419' }}
                                    >
                                        {m.role === 'user' ? 'U' : 'S'}
                                    </div>
                                    <div
                                        className="max-w-[78%] rounded-xl px-3 py-2 text-xs leading-relaxed"
                                        style={m.role === 'user'
                                            ? { background: 'rgba(153,62,33,0.12)', color: '#1a1208', borderRadius: '12px 0 12px 12px' }
                                            : { background: '#f5f0e8', color: '#2a1f14', borderRadius: '0 12px 12px 12px' }}
                                    >
                                        <span className="whitespace-pre-line">{m.text}</span>
                                        {m.action && (
                                            <button
                                                onClick={async () => {
                                                    if (m.action.type === 'resolve_payment' && m.action.orderId) {
                                                        await handleResolve(m.action.orderId);
                                                    } else if (m.action.type === 'view_order') {
                                                        navigate('/orders');
                                                    } else {
                                                        navigate('/catalog');
                                                    }
                                                }}
                                                disabled={resolving === m.action.orderId}
                                                className="mt-2 block w-full text-center rounded-lg px-2 py-1 text-xs transition disabled:opacity-60"
                                                style={{ background: 'rgba(153,62,33,0.12)', color: '#993e21', border: '1px solid rgba(153,62,33,0.20)' }}
                                            >
                                                {resolving === m.action.orderId ? '⏳ Resolving…' : (m.action.label || 'Browse & Order')}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                            {loading && (
                                <div className="flex gap-2">
                                    <div
                                        className="w-6 h-6 rounded-full flex items-center justify-center text-xs flex-shrink-0"
                                        style={{ background: 'rgba(135,52,25,0.13)', color: '#873419' }}
                                    >S</div>
                                    <div className="rounded-xl rounded-tl-none px-3 py-2" style={{ background: '#f5f0e8' }}>
                                        <div className="flex gap-1">
                                            <span className="w-1.5 h-1.5 bg-[#993e21]/40 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                                            <span className="w-1.5 h-1.5 bg-[#993e21]/40 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                                            <span className="w-1.5 h-1.5 bg-[#993e21]/40 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                                        </div>
                                    </div>
                                </div>
                            )}
                            <div ref={endRef} />
                        </div>

                        {/* Quick action chips */}
                        <div className="px-4 pb-3 flex flex-wrap gap-2">
                            {QUICK_ACTIONS.map(a => (
                                <button
                                    key={a.label}
                                    onClick={() => sendMessage(a.text)}
                                    className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-deep bg-orange-50 border border-brand-rust/20 px-3 py-2 rounded-full hover:bg-brand-soft">
                                    <a.icon size={14} />{a.label}
                                </button>
                            ))}
                        </div>

                        {/* Input */}
                        <div
                            className="flex items-center gap-2 px-4 pb-4 pt-3"
                            style={{ borderTop: '1px solid rgba(0,0,0,0.07)' }}
                        >
                            <input aria-label="Describe your issue"
                                value={input}
                                onChange={e => setInput(e.target.value)}
                                onKeyDown={handleKey}
                                placeholder="Describe your issue" className="field flex-1 py-2.5"
                            />
                            <button aria-label="Send message"
                                onClick={() => sendMessage()}
                                disabled={!input.trim() || loading}
                                className="btn-primary w-11 px-0"
                            >
                                <Send className="w-4 h-4" />
                            </button>
                        </div>
                    </>
                )}

                {/* Issues tab */}
                {tab === 'issues' && (
                    <div className="overflow-y-auto" style={{ minHeight: '300px', maxHeight: '460px' }}>
                        <div className="flex items-center justify-between px-4 pt-4 pb-2">
                            <span className="text-xs text-muted">
                                {issuesError ? 'Issues unavailable' : issuesLoading ? 'Checking payments…'
                                    : `${issues.length} issue${issues.length === 1 ? '' : 's'} found`}
                            </span>
                            <div className="flex gap-2">
                                <button
                                    onClick={() => navigate('/catalog')}
                                    className="text-xs px-2 py-1 rounded-lg flex items-center gap-1 transition hover:opacity-80"
                                    style={{ color: '#993e21', border: '1px solid rgba(153,62,33,0.25)', background: 'rgba(153,62,33,0.06)' }}
                                >
                                    <ShoppingBag className="w-3 h-3" /> New Order
                                </button>
                                <button
                                    onClick={loadIssues}
                                    className="p-1.5 rounded-lg transition hover:opacity-80"
                                    style={{ color: '#665f56', background: 'rgba(0,0,0,0.04)' }}
                                    title="Refresh"
                                >
                                    <RefreshCcw className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        </div>

                        {/* Simulate failure */}
                        <div className="px-4 pb-3">
                            <button
                                onClick={handleSimulate}
                                disabled={simulating}
                                className="w-full py-2.5 rounded-xl text-sm font-medium transition hover:opacity-80 flex items-center justify-center gap-2 disabled:opacity-70"
                                style={{ background: 'rgba(153,62,33,0.08)', border: '1px solid rgba(153,62,33,0.25)', color: '#993e21' }}
                            >
                                {simulating ? '⏳ Simulating…' : '⚠ Simulate Payment Failure (Demo)'}
                            </button>
                        </div>

                        {issuesLoading ? (
                            <div className="flex justify-center py-8">
                                <div className="w-6 h-6 border-2 border-t-transparent rounded-full animate-spin" style={{ borderColor: '#993e21', borderTopColor: 'transparent' }} />
                            </div>
                        ) : issuesError ? (
                            <div className="text-center py-8 text-sm" role="alert">
                                <p>Couldn’t check payment issues.</p>
                                <button className="btn-secondary mt-3" onClick={loadIssues}>Retry</button>
                            </div>
                        ) : issues.length === 0 ? (
                            <div className="text-center py-8">
                                <CheckCircle className="w-8 h-8 text-emerald-800 mx-auto mb-2" />
                                <p className="text-sm text-muted">No payment issues found</p>
                            </div>
                        ) : (
                            <div className="px-4 pb-4 space-y-2">
                                {issues.map((issue, i) => (
                                    <div key={issue.id || i} className="p-3 rounded-xl" style={{ background: '#faf8f4', border: '1px solid rgba(0,0,0,0.07)' }}>
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                                <p className="text-xs font-medium truncate text-ink">Payment reference #{issue.id}</p>
                                                <p className="text-xs mt-0.5 truncate text-muted">{issue.book_titles || 'Payment issue'}</p>
                                                <p className="text-xs font-medium mt-1 capitalize" style={{ color: statusColor(issue.payment_status) }}>{issue.review_requested_at ? 'Review requested' : issue.payment_status}</p>
                                            </div>
                                            {!issue.review_requested_at && (
                                                <button
                                                    onClick={() => handleResolve(issue.order_id || issue.id)}
                                                    disabled={resolving === (issue.order_id || issue.id)}
                                                    className="text-xs px-2 py-1 rounded-lg flex-shrink-0 transition hover:opacity-80 disabled:opacity-60"
                                                    style={{ background: 'rgba(22,163,74,0.10)', color: '#166534', border: '1px solid rgba(22,163,74,0.22)' }}
                                                >
                                                    {resolving === (issue.order_id || issue.id) ? '⏳ Resolving…' : issue.is_demo ? 'Resolve demo' : 'Request review'}
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
