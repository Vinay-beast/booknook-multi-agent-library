import BookCover from '../BookCover';
import { useState, useEffect, useRef } from 'react';
import { X, Send, Bot, User, Sparkles, ShoppingCart } from 'lucide-react';
import toast from 'react-hot-toast';
import useStore from '../../store/useStore';
import { chatRecommendation } from '../../lib/api';

const WELCOME = 'Tell me a book you loved or a genre you enjoy, and I’ll suggest what to read next.';

export default function AIChatWidget() {
    const token = useStore((s) => s.token);
    const addToCart = useStore((s) => s.addToCart);
    const setActiveBook = useStore((s) => s.setActiveBook);
    const open = useStore((s) => s.panel === 'chat');
    const toggleAiChat = useStore((s) => s.toggleAiChat);
    const [messages, setMessages] = useState([{ role: 'bot', text: WELCOME }]);
    const [input, setInput] = useState('');
    const [loading, setLoading] = useState(false);
    const endRef = useRef(null);
    const inputRef = useRef(null);

    useEffect(() => {
        if (open) inputRef.current?.focus({ preventScroll: true });
    }, [open]);
    useEffect(() => {
        if (open) endRef.current?.scrollIntoView({ block: 'nearest' });
    }, [open, messages]);

    async function send() {
        const text = input.trim();
        if (!text || loading) return;
        setInput('');
        setMessages((m) => [...m, { role: 'user', text }]);
        setLoading(true);
        try {
            const res = await chatRecommendation(token, text);
            const reply = res?.response || res?.message || res?.recommendation || 'I found some great options for you! Check out our catalog.';
            const recs = Array.isArray(res?.recommendations) ? res.recommendations : [];
            setMessages((m) => [...m, { role: 'bot', text: reply, recommendations: recs }]);
        } catch {
            setMessages((m) => [...m, { role: 'bot', text: "Sorry, I'm having trouble right now. Try searching the catalog directly!" }]);
        } finally {
            setLoading(false);
        }
    }

    function handleKey(e) {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            send();
        }
    }

    return (
        <>
            {/* Chat panel */}
            {open && (
                <div role="dialog" aria-label="Book assistant" className="assistant-panel">
                    {/* Header */}
                    <div
                        className="flex items-center justify-between px-4 py-3 border-b border-black/[0.07]"
                        style={{ background: 'rgba(153,62,33,0.08)' }}
                    >
                        <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-full bg-brand-rust/20 flex items-center justify-center">
                                <Sparkles className="w-4 h-4 text-brand-rust" />
                            </div>
                            <div>
                                <p className="text-sm font-semibold text-ink">Book Assistant</p>
                                <p className="text-xs text-muted">AI-powered recommendations</p>
                            </div>
                        </div>
                        <button aria-label="Close book assistant" onClick={toggleAiChat} className="icon-btn">
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    {/* Messages */}
                    <div className="flex-1 overflow-y-auto p-3 space-y-3" style={{ maxHeight: '300px' }}>
                        {messages.map((m, i) => (
                            <div key={i} className={`flex gap-2 ${m.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}>
                                <div
                                    className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 ${m.role === 'user' ? 'bg-brand-rust/20' : 'bg-brand-deep/30'}`}
                                >
                                    {m.role === 'user' ? (
                                        <User className="w-3.5 h-3.5 text-brand-rust" />
                                    ) : (
                                        <Bot className="w-3.5 h-3.5 text-red-700" />
                                    )}
                                </div>
                                <div className="max-w-[85%] space-y-2">
                                    <div
                                        className={`rounded-xl px-3 py-2 text-xs leading-relaxed ${
                                            m.role === 'user'
                                                ? 'bg-brand-rust/20 text-ink rounded-tr-none'
                                                : 'bg-brand-soft text-muted rounded-tl-none'
                                        }`}
                                    >
                                        {m.text}
                                    </div>
                                    {m.recommendations?.length > 0 && (
                                        <div className="space-y-1.5">
                                            {m.recommendations.map((book) => {
                                                const score = book.match_score ?? 75;
                                                return (
                                                    <div
                                                        key={book.id}
                                                        className="relative flex gap-2 bg-brand-paper border border-line hover:border-brand-rust/20 rounded-xl p-2 transition"
                                                    >
                                                        <div className="w-9 h-12 rounded overflow-hidden shrink-0">
                                                            <BookCover book={book} compact />
                                                        </div>
                                                        <div className="flex-1 min-w-0 space-y-0.5">
                                                            <button
                                                                className="block max-w-full text-xs font-semibold truncate after:absolute after:inset-0"
                                                                onClick={() => setActiveBook(book.id)}
                                                            >
                                                                {book.title}
                                                            </button>
                                                            <p className="text-xs text-muted truncate">{book.author}</p>
                                                            {book.recommendation_reason && (
                                                                <p className="text-xs text-brand-rust truncate">{book.recommendation_reason}</p>
                                                            )}
                                                            <div className="flex items-center gap-1">
                                                                <div className="h-1 flex-1 bg-brand-soft rounded-full overflow-hidden">
                                                                    <div
                                                                        className="h-1 bg-brand-rust rounded-full"
                                                                        style={{ width: `${score}%` }}
                                                                    />
                                                                </div>
                                                                <span className="text-xs text-muted flex-shrink-0">{score}%</span>
                                                            </div>
                                                            <div className="flex items-center justify-between">
                                                                <span className="text-xs text-brand-rust font-medium">₹{book.price}</span>
                                                                <button
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        addToCart({ ...book, id: book.id }, 'buy');
                                                                        toast.success('Added to cart!');
                                                                    }}
                                                                    className="relative flex items-center gap-1 text-xs text-brand-rust hover:text-ink bg-brand-rust/10 hover:bg-brand-rust/20 rounded-lg px-1.5 py-0.5 transition"
                                                                >
                                                                    <ShoppingCart className="w-2.5 h-2.5" /> Add
                                                                </button>
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            </div>
                        ))}
                        {loading && (
                            <div className="flex gap-2">
                                <div className="w-7 h-7 rounded-full bg-brand-deep/30 flex items-center justify-center flex-shrink-0">
                                    <Bot className="w-3.5 h-3.5 text-red-700" />
                                </div>
                                <div className="bg-brand-soft rounded-xl rounded-tl-none px-3 py-2">
                                    <div className="flex gap-1">
                                        <span
                                            className="w-1.5 h-1.5 bg-[#993e21]/40 rounded-full animate-bounce"
                                            style={{ animationDelay: '0ms' }}
                                        />
                                        <span
                                            className="w-1.5 h-1.5 bg-[#993e21]/40 rounded-full animate-bounce"
                                            style={{ animationDelay: '150ms' }}
                                        />
                                        <span
                                            className="w-1.5 h-1.5 bg-[#993e21]/40 rounded-full animate-bounce"
                                            style={{ animationDelay: '300ms' }}
                                        />
                                    </div>
                                </div>
                            </div>
                        )}
                        <div ref={endRef} />
                    </div>

                    {/* Input */}
                    <div className="flex items-center gap-2 p-3 border-t border-black/[0.07]">
                        <input
                            aria-label="Ask for a book recommendation"
                            ref={inputRef}
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            onKeyDown={handleKey}
                            placeholder="What do you like to read?"
                            className="field flex-1 py-2.5"
                        />
                        <button aria-label="Send message" onClick={send} disabled={!input.trim() || loading} className="btn-primary w-11 px-0">
                            <Send className="w-4 h-4" />
                        </button>
                    </div>
                </div>
            )}
        </>
    );
}
