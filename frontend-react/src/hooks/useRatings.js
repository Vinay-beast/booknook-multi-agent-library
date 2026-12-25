import { useEffect, useState } from 'react';
import { getBulkRatings } from '../lib/api';

// Request ratings once per collection, independent of sort order or card rerenders.
export default function useRatings(books) {
    const [ratings, setRatings] = useState({});
    useEffect(() => {
        const ids = [...new Set(books.map(book => book.book_id ?? book.id).filter(Boolean))];
        if (!ids.length) return;
        let active = true;
        getBulkRatings(ids).then(data => {
            if (active) setRatings(data || {});
        }).catch(() => { if (active) setRatings({}); });
        return () => { active = false; };
    }, [books]);
    return ratings;
}
