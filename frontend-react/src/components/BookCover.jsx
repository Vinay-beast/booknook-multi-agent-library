import { useState } from 'react';
import { Feather, Leaf, MoonStar, Sprout, Sun, Trees } from 'lucide-react';

const colors = ['#795416', '#7c3540', '#314d66', '#904521', '#504261', '#683d2c'];
const motifs = [Leaf, Feather, MoonStar, Sun, Trees, Sprout];

// Keep a book identifiable even when an external cover is missing or unavailable.
export default function BookCover({ book, compact = false }) {
    const [failed, setFailed] = useState(null);
    const url = book.image_url || book.cover || book.cover_image;
    if (url && url !== failed) {
        return <img src={url} alt="" className="w-full h-full object-cover" onError={() => setFailed(url)}
            loading="lazy" decoding="async" />;
    }
    const title = book.title || 'Untitled';
    const key = String(book.book_id ?? book.id ?? title);
    const index = [...key].reduce((n, c) => (n * 31 + c.codePointAt(0)) >>> 0, 0) % colors.length;
    const Motif = motifs[index];
    return (
        <span aria-hidden="true" className="jacket" style={{ backgroundColor: colors[index] }}>
            <span className="jacket-frame">
                {compact ? <Motif size="58%" strokeWidth={1.15} /> : <>
                    <span className="font-display leading-tight line-clamp-4 text-white">{title}</span>
                    <Motif size="30%" strokeWidth={1.2} />
                    <span className="text-[clamp(10px,7cqw,14px)] leading-tight line-clamp-2">{book.author}</span>
                </>}
            </span>
        </span>
    );
}
