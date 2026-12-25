import BookCover from '../BookCover';
import { useState, useRef, useEffect } from 'react';
import { Camera, Trash2, X, Upload, Search, Loader2, ShoppingCart, Eye } from 'lucide-react';
import toast from 'react-hot-toast';
import useStore from '../../store/useStore';
import { searchBookByImage } from '../../lib/api';

export default function BookSearchWidget() {
    const token = useStore((s) => s.token);
    const addToCart = useStore((s) => s.addToCart);
    const setActiveBook = useStore((s) => s.setActiveBook);
    const open = useStore((s) => s.panel === 'camera');
    const close = useStore((s) => s.closePanel);
    const [source, setSource] = useState('');
    const [results, setResults] = useState([]);
    const [loading, setLoading] = useState(false);
    const [preview, setPreview] = useState(null);
    const fileRef = useRef(null);
    const search = useRef(null);
    useEffect(() => () => search.current?.abort(), []);
    useEffect(
        () => () => {
            if (preview) URL.revokeObjectURL(preview);
        },
        [preview]
    );

    function handleFile(file) {
        if (!file || !file.type.startsWith('image/')) {
            toast.error('Please select an image file');
            return;
        }
        if (file.size > 5 * 1024 * 1024) {
            toast.error('Image must be under 5MB');
            return;
        }
        const url = URL.createObjectURL(file);
        setSource('');
        setPreview(url);
        setResults([]);
        uploadAndSearch(file);
    }

    async function uploadAndSearch(file) {
        search.current?.abort();
        const controller = new AbortController();
        search.current = controller;
        setLoading(true);
        try {
            const res = await searchBookByImage(token, file, controller.signal);
            if (controller.signal.aborted) return;
            if (res?.success === false) throw new Error(res.message || 'Image recognition is unavailable. Try searching by title.');
            const { source, page } = res?.result || {};
            setSource([res?.agentInsights?.ocr?.agent, source, page && 'Page ' + page].filter(Boolean).join(' / '));
            if (res?.found && res?.result?.book) {
                // Backend found an exact match in our catalog
                const b = res.result.book;
                const coverUrl =
                    b.image_url ||
                    b.cover ||
                    (b.google_books_id
                        ? `https://books.google.com/books/content?id=${b.google_books_id}&printsec=frontcover&img=1&zoom=1`
                        : null);
                setResults([{ ...b, image_url: coverUrl }]);
            } else if (res?.result?.identifiedTitle) {
                // Identified by AI but not in our catalog
                toast(`AI suggests "${res.result.identifiedTitle}" but not in our catalog`, { icon: '📚' });
                setResults([]);
            } else {
                toast('No matching books found', { icon: '📚' });
                setResults([]);
            }
        } catch (e) {
            if (!controller.signal.aborted) toast.error(e.message || 'Image search failed');
        } finally {
            if (!controller.signal.aborted) setLoading(false);
        }
    }

    function reset() {
        search.current?.abort();
        setLoading(false);
        setSource('');
        setPreview(null);
        setResults([]);
        if (fileRef.current) fileRef.current.value = '';
    }

    function onDrop(e) {
        e.preventDefault();
        const file = e.dataTransfer.files?.[0];
        if (file) handleFile(file);
    }

    return (
        <>
            <input
                aria-label="Book image"
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) handleFile(file);
                }}
            />
            {open && (
                <div role="dialog" aria-label="Visual book search" className="assistant-panel">
                    {/* Header */}
                    <div
                        className="flex items-center justify-between px-4 py-3 border-b border-black/[0.07]"
                        style={{ background: 'rgba(153,62,33,0.08)' }}
                    >
                        <div className="flex items-center gap-2">
                            <Camera className="w-4 h-4 text-brand-rust" />
                            <div>
                                <p className="text-xs text-muted">Upload a cover or a page</p>
                                <p className="text-xs text-muted">Upload a book cover image</p>
                            </div>
                        </div>
                        <button aria-label="Close visual search" onClick={() => close('camera')} className="icon-btn">
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    <div className="flex-1 overflow-y-auto p-3 space-y-3">
                        {/* Upload zone */}
                        {!preview ? (
                            <button
                                type="button"
                                className="w-full border-2 border-dashed border-line rounded-xl p-6 text-center hover:border-brand-rust/40 hover:bg-brand-rust/5 transition group"
                                onDrop={onDrop}
                                onDragOver={(e) => e.preventDefault()}
                                onClick={() => fileRef.current?.click()}
                            >
                                <Upload className="w-8 h-8 text-muted group-hover:text-brand-rust/50 mx-auto mb-2 transition" />
                                <p className="text-xs text-muted">Drop an image or click to browse</p>
                                <p className="text-xs text-muted mt-1">Supports JPG, PNG, WEBP · max 5MB</p>
                            </button>
                        ) : (
                            <div className="relative">
                                <img
                                    src={preview}
                                    alt="Search preview"
                                    className="w-full h-40 object-contain rounded-xl bg-brand-soft border border-black/[0.07]"
                                />
                                <button
                                    aria-label="Remove image"
                                    onClick={reset}
                                    className="absolute top-2 right-2 w-7 h-7 rounded-full bg-white/90 border border-black/[0.10] flex items-center justify-center text-muted hover:text-ink transition"
                                >
                                    <Trash2 size={15} />
                                </button>
                            </div>
                        )}

                        {/* Loading state */}
                        {loading && (
                            <div className="flex items-center justify-center gap-2 py-4">
                                <Loader2 className="w-5 h-5 text-brand-rust animate-spin" />
                                <span className="text-xs text-muted">Searching catalog...</span>
                            </div>
                        )}

                        {source && (
                            <p className="text-xs text-muted" role="status">
                                {source}
                            </p>
                        )}
                        {/* Results */}
                        {results.length > 0 && (
                            <div className="space-y-2">
                                <p className="text-xs font-medium text-brand-rust">
                                    {results.length} match{results.length !== 1 ? 'es' : ''} found
                                </p>
                                {results.map((book, i) => (
                                    <div
                                        key={book._id || book.id || i}
                                        className="flex gap-2.5 bg-brand-soft rounded-xl p-2.5 border border-black/[0.06] hover:border-brand-rust/25 transition"
                                    >
                                        <div className="w-10 h-14 rounded overflow-hidden shrink-0">
                                            <BookCover book={book} compact />
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-xs font-medium text-ink truncate">{book.title}</p>
                                            <p className="text-xs text-muted truncate">{book.author}</p>
                                            {book.price !== undefined && <p className="text-xs text-brand-rust mt-0.5">₹{book.price}</p>}
                                            <div className="flex gap-1.5 mt-1.5">
                                                <button
                                                    onClick={() => setActiveBook(book._id || book.id)}
                                                    className="flex items-center gap-1 text-xs bg-black/[0.05] hover:bg-black/[0.09] text-muted px-2 py-0.5 rounded-lg transition"
                                                >
                                                    <Eye className="w-3 h-3" /> View
                                                </button>
                                                <button
                                                    disabled={book.stock === 0}
                                                    onClick={() => {
                                                        addToCart(book);
                                                        toast.success('Added to cart');
                                                    }}
                                                    className="flex items-center gap-1 text-xs bg-brand-rust/20 hover:bg-brand-rust/30 text-brand-rust px-2 py-0.5 rounded-lg transition"
                                                >
                                                    <ShoppingCart className="w-3 h-3" /> {book.stock === 0 ? 'Out of stock' : 'Buy'}
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}

                        {!loading && preview && results.length === 0 && (
                            <button
                                onClick={() => fileRef.current?.click()}
                                className="w-full py-2 text-xs text-brand-rust border border-brand-rust/30 rounded-xl hover:bg-brand-rust/10 transition flex items-center justify-center gap-2"
                            >
                                <Search className="w-3.5 h-3.5" /> Try another image
                            </button>
                        )}
                    </div>
                </div>
            )}
        </>
    );
}
