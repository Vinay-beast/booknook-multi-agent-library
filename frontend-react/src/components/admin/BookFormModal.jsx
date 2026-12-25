import { useState } from 'react';
import Modal from '../Modal';
import { X } from 'lucide-react';
import toast from 'react-hot-toast';
import useStore from '../../store/useStore';
import { updateBookAdmin, createBookAdmin, uploadBookCover, uploadBookContent } from '../../lib/api';

// ---------- Book form modal ----------
export default function BookFormModal({ book, onClose, onSave }) {
    const token = useStore((s) => s.token);
    const [form, setForm] = useState({
        title: book?.title || '',
        author: book?.author || '',
        price: book?.price ?? '',
        stock: book?.stock ?? '',
        description: book?.description || '',
        image_url: book?.image_url || '',
    });
    const [coverFile, setCoverFile] = useState(null);
    const [pdfFile, setPdfFile] = useState(null);
    const [loading, setLoading] = useState(false);
    const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

    async function handleSubmit(e) {
        e.preventDefault();
        if (!form.title || !form.author || !form.price) {
            toast.error('Title, author, price required');
            return;
        }
        setLoading(true);
        try {
            const payload = { ...form, price: Number(form.price), stock: Number(form.stock) || 0 };
            const saved = book?.id ? await updateBookAdmin(token, book.id, payload) : await createBookAdmin(token, payload);
            const bookId = saved?.book?.id || saved?.id || saved?.book_id || book?.id;
            const uploads = [];
            if (coverFile && bookId) uploads.push(uploadBookCover(token, bookId, coverFile));
            if (pdfFile && bookId) uploads.push(uploadBookContent(token, bookId, pdfFile));
            const results = await Promise.allSettled(uploads);
            if (results.some((result) => result.status === 'rejected')) {
                toast.error('Book saved, but an upload failed. Edit the book to retry.');
            } else {
                toast.success(book?.id ? 'Book updated' : 'Book created');
            }
            onSave?.();
            onClose();
        } catch (e) {
            toast.error(e.message || 'Failed');
        } finally {
            setLoading(false);
        }
    }

    return (
        <Modal label="Book editor" onClose={onClose}>
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
                <div className="relative w-full max-w-lg bg-brand-panel rounded-2xl p-6 shadow-2xl overflow-y-auto max-h-[90vh]">
                    <button aria-label="Close book editor" onClick={onClose} className="icon-btn absolute top-2 right-2">
                        <X />
                    </button>
                    <h2 className="text-lg font-bold text-ink mb-5">{book?.id ? 'Edit Book' : 'Add Book'}</h2>
                    <form onSubmit={handleSubmit} className="space-y-3">
                        {[
                            { k: 'title', label: 'Title', required: true },
                            { k: 'author', label: 'Author', required: true },
                            { k: 'price', label: 'Price (₹)', type: 'number', required: true },
                            { k: 'stock', label: 'Stock', type: 'number' },
                            { k: 'image_url', label: 'Cover Image URL' },
                        ].map(({ k, label, type = 'text', required }) => (
                            <div key={k}>
                                <label htmlFor={k} className="form-label">
                                    {label}
                                </label>
                                <input id={k} type={type} value={form[k]} onChange={set(k)} required={required} className="field py-2" />
                            </div>
                        ))}
                        <div>
                            <label className="form-label" htmlFor="description">
                                Description
                            </label>
                            <textarea
                                id="description"
                                value={form.description}
                                onChange={set('description')}
                                rows={3}
                                className="field py-2 resize-none"
                            />
                        </div>
                        <div>
                            <label className="block text-xs text-muted mb-1">Upload Cover Image</label>
                            <input
                                aria-label="Upload cover image"
                                type="file"
                                accept="image/*"
                                onChange={(e) => setCoverFile(e.target.files?.[0])}
                                className="w-full text-xs text-muted file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:bg-brand-rust/20 file:text-brand-rust cursor-pointer"
                            />
                        </div>
                        <div>
                            <label className="block text-xs text-muted mb-1">Upload PDF (Book Content)</label>
                            <input
                                aria-label="Upload PDF"
                                type="file"
                                accept="application/pdf"
                                onChange={(e) => setPdfFile(e.target.files?.[0])}
                                className="w-full text-xs text-muted file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:bg-brand-rust/20 file:text-brand-rust cursor-pointer"
                            />
                        </div>
                        <button type="submit" disabled={loading} className="btn-primary w-full mt-2">
                            {loading ? 'Saving…' : book?.id ? 'Update Book' : 'Create Book'}
                        </button>
                    </form>
                </div>
            </div>
        </Modal>
    );
}
