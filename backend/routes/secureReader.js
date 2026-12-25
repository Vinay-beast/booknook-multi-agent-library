const trace = require('../services/log');
const { pipeline } = require('node:stream/promises');
// Secure PDF reader endpoint that prevents downloads
const express = require('express');
const router = express.Router();
const checkBookAccess = require('../services/bookAccess');
const fetch = require('node-fetch');

router.get(['/:bookId', '/pdf/:bookId'], async (req, res) => {
    try {
        const { bookId } = req.params;
        const token = req.query.token || req.headers.authorization?.split(' ')[1] || req.headers['x-auth-token'];

        if (!token) {
            return res.status(401).json({ message: 'Authentication required' });
        }

        // Verify token and get user
        const jwt = require('jsonwebtoken');
        const secret = process.env.JWT_SECRET || 'dev_secret';
        let decoded;
        try {
            decoded = jwt.verify(token, secret);
        } catch (err) {
            return res.status(401).json({ message: 'Invalid token' });
        }

        const userId = decoded.userId || decoded.id || decoded.user?.id;
        if (!userId) {
            return res.status(401).json({ message: 'Invalid token payload' });
        }

        // ✅ Check if user has access (purchase, rent, or gift)
        trace(`Secure PDF access requested: bookId=${bookId}, userId=${userId}`);
        const order = await checkBookAccess(bookId, userId);

        if (!order) {
            return res.status(403).json({ message: 'You do not have access to this book' });
        }

        trace(`Access granted: content_url=${order.content_url ? 'exists' : 'missing'}, mode=${order.mode}`);

        // Check rental expiry
        if (order.mode === 'rent' && order.rental_end) {
            const now = new Date();
            const expiryDate = new Date(order.rental_end);
            if (now > expiryDate) {
                return res.status(403).json({ message: 'Your rental period has expired' });
            }
        }

        if (!order.content_url) {
            trace(`No content URL found for book ${bookId}`);
            // Return a simple PDF message instead of error
            const pdfContent = `%PDF-1.4
1 0 obj
<< /Type /Catalog /Pages 2 0 R >>
endobj
2 0 obj
<< /Type /Pages /Kids [3 0 R] /Count 1 >>
endobj
3 0 obj
<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>
endobj
4 0 obj
<< /Length 100 >>
stream
BT
/F1 24 Tf
100 700 Td
(Book content not uploaded yet) Tj
50 650 Td
(Please upload PDF via admin panel) Tj
ET
endstream
endobj
5 0 obj
<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>
endobj
xref
0 6
0000000000 65535 f 
0000000010 00000 n 
0000000053 00000 n 
0000000110 00000 n 
0000000244 00000 n 
0000000394 00000 n 
trailer
<< /Size 6 /Root 1 0 R >>
startxref
464
%%EOF`;

            res.set({
                'Content-Type': 'application/pdf',
                'Content-Disposition': 'inline; filename="no-content.pdf"',
                'Cache-Control': 'no-store',
                'Access-Control-Allow-Origin': '*',
                'X-Frame-Options': 'ALLOWALL'
            });
            return res.send(Buffer.from(pdfContent));
        }

        // Fetch the PDF from Azure
        const controller = new AbortController();
        res.once('close', () => controller.abort());
        const response = await fetch(order.content_url, {
            headers: req.headers.range ? { Range: req.headers.range } : {},
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(120000)])
        });
        trace(`Azure response status: ${response.status} ${response.statusText}`);
        if (response.status === 416) {
            response.body.destroy();
            const range = response.headers.get('content-range');
            if (range) res.set('Content-Range', range);
            return res.status(416).end();
        }

        if (!response.ok) {
            trace(`Failed to fetch PDF from Azure: ${response.status} ${response.statusText}`);
            return res.status(404).json({ message: 'Book content not found on server' });
        }

        if (response.status === 206) res.status(206);
        for (const name of ['accept-ranges', 'content-range', 'content-length']) {
            const value = response.headers.get(name);
            if (value) res.set(name, value);
        }
        res.set({
            'Content-Type': 'application/pdf',
            'Content-Disposition': 'inline; filename="protected-book.pdf"',
            'Access-Control-Allow-Origin': '*', // Allow cross-origin for iframe
            'X-Frame-Options': 'ALLOWALL', // Allow iframe embedding
            'Cache-Control': 'no-store, no-cache, must-revalidate, no-transform',
            'Pragma': 'no-cache'
        });

        // Stream the PDF with error handling
        trace('Starting PDF stream...');
        await pipeline(response.body, res);

    } catch (error) {
        console.error('Error serving secure PDF:', error);
        if (!res.headersSent && !res.destroyed) {
            res.status(500).json({ message: 'Failed to load book content' });
        }
    }
});



module.exports = router;
