import { loadScript } from '../lib/sdk';
import { useState, useEffect, useRef } from 'react';
import { X, ChevronLeft, ChevronRight, ZoomIn, ZoomOut, RotateCcw, Maximize2, Minimize2, Cpu } from 'lucide-react';
import toast from 'react-hot-toast';
import useStore from '../store/useStore';
import { getBookReadingAccess, saveReadingProgress, getBookProgress, generateBookSummary } from '../lib/api';

function SummaryMarkdown({ text }) {
    if (!text) return null;
    function parseInline(str) {
        const result = [];
        let key = 0;
        const parts = str.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g);
        parts.forEach(part => {
            if (part.startsWith('**') && part.endsWith('**'))
                result.push(<strong key={key++}>{part.slice(2, -2)}</strong>);
            else if (part.startsWith('*') && part.endsWith('*'))
                result.push(<em key={key++}>{part.slice(1, -1)}</em>);
            else if (part.startsWith('`') && part.endsWith('`'))
                result.push(<code key={key++} className="bg-black/[0.07] px-1 py-0.5 rounded text-xs font-mono">{part.slice(1, -1)}</code>);
            else if (part) result.push(<span key={key++}>{part}</span>);
        });
        return result;
    }
    const lines = text.split('\n');
    const elements = [];
    let listItems = [];
    function pushList() {
        if (!listItems.length) return;
        elements.push(<ul key={`ul${elements.length}`} className="list-disc pl-5 space-y-1.5 my-2 text-sm text-ink">{listItems.map((item, i) => <li key={i}>{parseInline(item)}</li>)}</ul>);
        listItems = [];
    }
    lines.forEach((line, idx) => {
        const trim = line.trim();
        if (/^---+$/.test(trim)) { pushList(); elements.push(<hr key={idx} className="my-3" style={{ borderColor: 'rgba(153,62,33,0.20)' }} />); }
        else if (trim.startsWith('### ')) { pushList(); elements.push(<h4 key={idx} className="text-xs font-bold uppercase tracking-widest mt-4 mb-1 text-brand-rust">{parseInline(trim.slice(4))}</h4>); }
        else if (trim.startsWith('## ')) { pushList(); elements.push(<h3 key={idx} className="text-sm font-bold mt-4 mb-1 text-ink">{parseInline(trim.slice(3))}</h3>); }
        else if (trim.startsWith('# ')) { pushList(); elements.push(<h2 key={idx} className="text-base font-extrabold mt-3 mb-1 text-ink">{parseInline(trim.slice(2))}</h2>); }
        else if (/^[-*•]\s+/.test(trim)) { listItems.push(trim.replace(/^[-*•]\s+/, '')); }
        else if (trim === '') { pushList(); if (elements.length) elements.push(<div key={`sp${idx}`} className="h-1.5" />); }
        else { pushList(); elements.push(<p key={idx} className="text-sm leading-relaxed text-ink">{parseInline(trim)}</p>); }
    });
    pushList();
    return <>{elements}</>;
}

export default function ReaderModal() {
    const readerBookId = useStore(s => s.readerBookId);
    const closeReader = useStore(s => s.closeReader);
    const token = useStore(s => s.token);
    const [pdfUrl, setPdfUrl] = useState(null);
    const [pdfError, setPdfError] = useState(false);
    const [retry, setRetry] = useState(0);
    const [pageInput, setPageInput] = useState(null);
    const [pageWidth, setPageWidth] = useState(0);
    const scrollArea = useRef(null);
    const [currentPage, setCurrentPage] = useState(1);
    const [totalPages, setTotalPages] = useState(0);
    const [scale, setScale] = useState(1.0);
    const [loading, setLoading] = useState(false);
    const [rendering, setRendering] = useState(false);
    const [pdfLoaded, setPdfLoaded] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const [summary, setSummary] = useState('');
    const [summaryPage, setSummaryPage] = useState(null);
    const [summaryLoading, setSummaryLoading] = useState(false);
    const [showSummary, setShowSummary] = useState(false);
    const [blurred, setBlurred] = useState(false);
    const [bookTitle, setBookTitle] = useState('');
    const readerRef = useRef(null);
    useEffect(() => {
        const sync = () => setFullscreen(!!readerRef.current && document.fullscreenElement === readerRef.current);
        sync();
        document.addEventListener('fullscreenchange', sync);
        return () => document.removeEventListener('fullscreenchange', sync);
    }, [readerBookId]);

    async function toggleFullscreen() {
        try {
            if (document.fullscreenElement === readerRef.current) await document.exitFullscreen();
            else await readerRef.current.requestFullscreen();
        } catch { toast.error('Fullscreen is unavailable in this browser.'); }
    }

    const canvasRef = useRef(null);
    const pdfRef = useRef(null);
    const pendingSave = useRef(null);

    useEffect(() => {
        const area = scrollArea.current;
        const resize = new ResizeObserver(([entry]) => setPageWidth(Math.floor(entry.contentRect.width)));
        resize.observe(area);
        return () => resize.disconnect();
    }, []);

    // Load PDF when modal opens
    useEffect(() => {
        if (!readerBookId) return;
        setLoading(true);
        setPdfError(false);
        setCurrentPage(1);
        setTotalPages(0);
        setPdfUrl(null);
        setPdfLoaded(false);
        setSummary('');
        setSummaryPage(null);
        setShowSummary(false);
        setBlurred(false);
        pdfRef.current = null;

        let disposed = false;
        Promise.all([getBookReadingAccess(token, readerBookId), getBookProgress(token, readerBookId).catch(() => null)])
            .then(([data, progress]) => {
                if (disposed) return;
                if (!data?.readingUrl && !data?.title) { toast.error(data?.message || 'No reading access'); closeReader(); return; }
                // Use backend proxy to avoid Azure CORS issues
                setPdfUrl(`${import.meta.env.VITE_API_URL ?? '/api'}/secure-reader/${readerBookId}`);
                setBookTitle(data.title || '');
                if (progress?.current_page) setCurrentPage(Number(progress.current_page));
            })
            .catch(e => {
                if (!disposed) { toast.error(e.message || 'Failed to load book'); closeReader(); }
            })
            .finally(() => { if (!disposed) setLoading(false); });
        return () => { disposed = true; };
    }, [readerBookId, token, closeReader, retry]);

    useEffect(() => {
        if (!pdfUrl) return;
        let disposed = false;
        let task;
        async function loadPdf() {
            const base = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
            if (!window.pdfjsLib) await loadScript(base + 'pdf.min.js');
            if (disposed) return;
            const lib = window.pdfjsLib;
            lib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.js';
            task = lib.getDocument({ url: pdfUrl, httpHeaders: { Authorization: "Bearer " + token }, withCredentials: false });
            const pdf = await task.promise;
            if (disposed) return;
            pdfRef.current = pdf;
            setTotalPages(pdf.numPages);
            setCurrentPage(n => Math.max(1, Math.min(n, pdf.numPages)));
            setPdfLoaded(true);
        }
        loadPdf().catch(() => { if (!disposed) setPdfError(true); });
        return () => {
            disposed = true;
            pdfRef.current = null;
            task?.destroy().catch(() => {});
        };
    }, [pdfUrl, token]);

    useEffect(() => {
        const canvas = canvasRef.current;
        const pdf = pdfRef.current;
        if (loading || !pdfLoaded || !pdf || !canvas || !pageWidth) return;
        let disposed = false;
        let render;
        setRendering(true);
        pdf.getPage(currentPage).then(page => {
            if (disposed) return;
            // 100% fits a narrow screen. Render extra pixels on high-density displays.
            const fit = Math.min(1, pageWidth / page.getViewport({ scale: 1 }).width);
            const zoom = fit * scale;
            const density = Math.min(2, window.devicePixelRatio || 1);
            const viewport = page.getViewport({ scale: zoom * density });
            canvas.height = Math.ceil(viewport.height);
            canvas.width = Math.ceil(viewport.width);
            canvas.style.width = Math.floor(viewport.width / density) + 'px';
            canvas.style.height = Math.floor(viewport.height / density) + 'px';
            render = page.render({ canvasContext: canvas.getContext('2d'), viewport });
            return render.promise;
        }).catch(() => {
            if (!disposed) toast.error('Could not render page');
        }).finally(() => { if (!disposed) setRendering(false); });
        return () => {
            disposed = true;
            render?.cancel();
            canvas.width = canvas.height = 0;
        };
    }, [currentPage, scale, pdfLoaded, loading, pageWidth]);

    // Flush the last position even if the reader closes before the debounce fires.
    useEffect(() => () => pendingSave.current?.(), []);
    useEffect(() => {
        if (!token || !readerBookId || !totalPages || !pdfLoaded || loading) return;
        pendingSave.current = () => {
            pendingSave.current = null;
            saveReadingProgress(token, readerBookId, currentPage, totalPages).catch(() => {});
        };
        const timer = setTimeout(pendingSave.current, 2000);
        return () => clearTimeout(timer);
    }, [token, readerBookId, currentPage, totalPages, pdfLoaded, loading]);

    function goPage(n) {
        if (!totalPages) return;
        const p = Math.max(1, Math.min(Math.trunc(n), totalPages));
        scrollArea.current?.scrollTo(0, 0);
        setCurrentPage(p);
    }

    async function handleSummary(refresh = false) {
        setSummaryLoading(true);
        setShowSummary(false);
        try {
            const res = await generateBookSummary(token, readerBookId, currentPage, currentPage, refresh === true);
            const text = res?.summary || res?.content || 'No summary available.';
            setSummary(res?.pageRange?.includes('(excerpt)') ? `${res.pageRange}\n\n${text}` : text);
            setSummaryPage(currentPage);
            setShowSummary(true);
        } catch (e) { toast.error(e.message || 'Summary failed'); }
        finally { setSummaryLoading(false); }
    }

    // Keyboard nav
    useEffect(() => {
        function h(e) {
            if (!readerBookId || e.target instanceof HTMLInputElement) return;
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') goPage(currentPage + 1);
            if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') goPage(currentPage - 1);
        }
        document.addEventListener('keydown', h);
        return () => document.removeEventListener('keydown', h);
    }, [currentPage, totalPages, readerBookId]);

    if (!readerBookId) return null;

    return (
        <div
            ref={readerRef} className="fixed inset-0 z-50 bg-brand-paper flex flex-col"
            onCopy={e => e.preventDefault()}
            onCut={e => e.preventDefault()}
        >
            {/* Top bar */}
            <div className="flex flex-wrap items-center justify-between px-2 sm:px-4 py-2 bg-white border-b border-line gap-2">
                <div className="flex items-center min-w-0 w-full sm:w-auto sm:flex-1">
                    <span className="text-sm font-medium truncate text-ink">{bookTitle || 'Reading'}</span>
                </div>

                {/* Controls */}
                <div className="flex items-center gap-1 justify-center w-full sm:w-auto">
                    <button onClick={() => setScale(s => Math.max(0.5, s - 0.1))} className="pdf-reader-ctrl" title="Zoom out"><ZoomOut className="w-4 h-4" /></button>
                    <span className="text-xs text-muted w-11 text-center">{Math.round(scale * 100)}%</span>
                    <button onClick={() => setScale(s => Math.min(3, s + 0.1))} className="pdf-reader-ctrl" title="Zoom in"><ZoomIn className="w-4 h-4" /></button>
                    <button onClick={() => setScale(1.0)} className="pdf-reader-ctrl" title="Reset zoom"><RotateCcw className="w-4 h-4" /></button>
                    <div className="w-px h-5 bg-brand-soft mx-1" />
                    <button onClick={handleSummary} disabled={summaryLoading} className="pdf-reader-ctrl" title="AI Summary for current page">
                        <Cpu className={`w-4 h-4 ${summaryLoading ? 'animate-pulse text-brand-rust' : ''}`} />
                    </button>
                    <button onClick={toggleFullscreen} className="pdf-reader-ctrl" title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}>
                        {fullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                    </button>
                    <button aria-label="Close reader" onClick={closeReader} className="pdf-reader-ctrl"><X size={17} /></button>
                </div>
            </div>

            {/* Page area */}
            <div className="relative flex-1 overflow-hidden flex">
                {showSummary && summary && (
                    <div className="absolute inset-0 z-10 lg:static lg:w-[390px] shrink-0 flex flex-col border-r border-line overflow-hidden bg-brand-soft">
                        <div className="flex items-center gap-2 px-4 py-2.5 border-b border-brand-rust/20 shrink-0 bg-brand-panel/60">
                            <Cpu className="w-4 h-4 text-brand-rust shrink-0" />
                            <span className="text-xs font-semibold text-brand-rust flex-1">AI Summary — Page {summaryPage}</span>
                            <button onClick={() => handleSummary(true)} disabled={summaryLoading} title="Refresh summary" className="text-muted hover:text-brand-rust transition text-xs px-1">↺</button>
                            <button onClick={() => setShowSummary(false)} className="btn-ghost text-xs px-2">Back to book</button>
                        </div>
                        <div className="overflow-y-auto px-4 py-3 flex-1">
                            <SummaryMarkdown text={summary} />
                        </div>
                    </div>
                )}

                {/* RIGHT: PDF canvas */}
                <div ref={scrollArea} className="flex-1 overflow-auto flex items-start p-4 relative">
                    {pdfError ? (
                        <div role="alert" className="mx-auto text-center py-16">
                            <p className="mb-3">Couldn’t load this book.</p>
                            <button className="btn-secondary" onClick={() => setRetry(n => n + 1)}>Retry</button>
                        </div>
                    ) : loading || (pdfUrl && !pdfLoaded) ? (
                        <div className="flex items-center justify-center w-full h-full">
                            <div role="status" aria-label="Loading book" className="w-10 h-10 border-2 border-brand-rust border-t-transparent rounded-full animate-spin" />
                        </div>
                    ) : pdfUrl ? (
                        <div
                            className="relative mx-auto shrink-0"
                            onContextMenu={e => { e.preventDefault(); setBlurred(true); setTimeout(() => setBlurred(false), 1500); }}
                        >
                            <canvas ref={canvasRef} className={`shadow-2xl rounded transition-[filter] duration-300 ${blurred ? 'blur-xl select-none' : ''}`} style={{ userSelect: 'none', WebkitUserSelect: 'none' }} />
                            {/* Watermark overlay */}
                            <div className="absolute inset-0 pointer-events-none flex items-center justify-center rounded overflow-hidden" style={{ zIndex: 1 }}>
                                <div style={{
                                    transform: 'rotate(-30deg)',
                                    color: 'rgba(153,62,33,0.12)',
                                    fontSize: '1.3rem',
                                    fontWeight: '700',
                                    letterSpacing: '0.15em',
                                    whiteSpace: 'nowrap',
                                    userSelect: 'none',
                                    WebkitUserSelect: 'none',
                                }}>
                                    BookNook · Licensed Copy
                                </div>
                            </div>
                            {rendering && (
                                <div className="absolute inset-0 flex items-center justify-center bg-brand-paper/60 rounded">
                                    <div className="w-8 h-8 border-2 border-brand-rust border-t-transparent rounded-full animate-spin" />
                                </div>
                            )}
                            {blurred && (
                                <div className="absolute inset-0 flex items-center justify-center rounded bg-brand-paper/80">
                                    <p className="text-sm text-muted">Protected content</p>
                                </div>
                            )}
                        </div>
                    ) : !loading && (
                        <div className="text-center text-muted py-20">
                            <p>No PDF content available for this book.</p>
                        </div>
                    )}
                </div>
            </div>

            {/* Bottom navigation */}
            {totalPages > 0 && (
                <div className="flex items-center justify-center gap-1 sm:gap-3 px-2 py-3 bg-white border-t border-line">
                    <button aria-label="First page" onClick={() => goPage(1)} disabled={currentPage === 1} className="pdf-reader-ctrl disabled:opacity-30">⏮</button>
                    <button aria-label="Previous page" onClick={() => goPage(currentPage - 1)} disabled={currentPage === 1} className="pdf-reader-ctrl disabled:opacity-30">
                        <ChevronLeft className="w-4 h-4" />
                    </button>

                    <div className="flex items-center gap-2">
                        <input aria-label="Page number"
                            type="number" min={1} max={totalPages} value={pageInput ?? currentPage}
                            onChange={e => setPageInput(e.target.value)}
                            onBlur={() => {
                                if (pageInput) goPage(Number(pageInput));
                                setPageInput(null);
                            }}
                            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                            className="w-14 text-center bg-brand-paper border border-black/10 rounded-lg py-1 text-sm focus:outline-none focus:border-brand-rust/60 [appearance:textfield] [&::-webkit-inner-spin-button]:hidden [&::-webkit-outer-spin-button]:hidden"
                        />
                        <span className="text-muted text-sm">/ {totalPages}</span>
                    </div>

                    <button aria-label="Next page" onClick={() => goPage(currentPage + 1)} disabled={currentPage === totalPages} className="pdf-reader-ctrl disabled:opacity-30">
                        <ChevronRight className="w-4 h-4" />
                    </button>
                    <button aria-label="Last page" onClick={() => goPage(totalPages)} disabled={currentPage === totalPages} className="pdf-reader-ctrl disabled:opacity-30">⏭</button>

                    {/* Progress */}
                    <div className="hidden sm:flex items-center gap-2 ml-4">
                        <div className="w-32 progress-track">
                            <div className="progress-fill" style={{ width: `${Math.round((currentPage / totalPages) * 100)}%` }} />
                        </div>
                        <span className="text-xs text-muted">{Math.round((currentPage / totalPages) * 100)}%</span>
                    </div>
                </div>
            )}
        </div>
    );
}
