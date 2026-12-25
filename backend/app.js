const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const morgan = require('morgan');
const compression = require('compression');

const pool = require('./config/database');

const { initializeApp, cert } = require('firebase-admin/app');

const serviceAccount = JSON.parse(process.env.GOOGLE_CREDENTIALS);

initializeApp({
    credential: cert(serviceAccount)
});

const app = express();
const revision = process.env.RENDER_GIT_COMMIT;
let buildCheck;
if (revision) {
    try {
        const report = require('./.render-check.json');
        if (report.commit === revision) buildCheck = report;
    } catch {
        console.warn('No provider check for this build');
    }
}

app.use(compression());
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" }
}));

app.use(cors(require('./config/cors')));

app.use(express.json({ limit: '10mb', verify(req, res, buffer) {
    if (req.path === '/api/payments/webhook') req.rawBody = buffer;
} }));
// Log paths without query parameters (reader URLs can contain credentials).
morgan.token('pathname', req => req.path);
app.use(morgan(':method :pathname :status :response-time ms', {
    skip: (_, res) => process.env.NODE_ENV === 'production' && res.statusCode < 400
}));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.get('/', (_, res) => res.json({ service: 'BookNook', status: 'ok' }));
app.get('/live', (_, res) => res.sendStatus(200));
app.use(['/api/orders', '/api/admin/orders', '/api/library', '/api/resolution-agent'], require('./jobs/orderMaintenance'));
app.use((req, res, next) => {
    const path = req.path;
    if (/^\/api\/(orders|book-content|admin)\b/.test(path)) {
        const enqueuesJob = req.method === 'POST' &&
            (path === '/api/orders' || /^\/api\/book-content\/[^/]+\/content$/.test(path));
        res.once('finish', () => require('./jobs/background').wake(enqueuesJob && res.statusCode < 400));
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        res.once('finish', () => {
            if (res.statusCode < 400 && path.startsWith('/api/reviews/') && path !== '/api/reviews/ratings/bulk') require('./routes/recommendations').invalidate();
            if (res.statusCode < 400 && /^\/api\/(admin\/(books|orders\/unpaid)|google-books|book-content|orders)\b/.test(path)) {
                require('./routes/books').clearCache();
            }
        });
    }
    next();
});

app.get('/api/health', async (req, res) => {
  try {
    const [r] = await pool.query('SELECT EXISTS (SELECT 1 FROM books LIMIT 1) AS has_books');
    res.set('Cache-Control', 'no-store').json({
        status: 'ok', db: !!r.length, timestamp: new Date().toISOString(),
        revision, buildCheck: buildCheck && { checkedAt: buildCheck.checkedAt, services: buildCheck.services }
    });
  } catch (e) {
    res.status(500).json({ status: 'down', revision });
  }
});

app.use('/api/users/addresses', require('./routes/addresses'));

app.use('/api/auth',              require('./routes/auth'));
app.use('/api/users',             require('./routes/users'));
app.use('/api/books',             require('./routes/books'));
app.use('/api/book-content',      require('./routes/bookContent'));
app.use('/api/secure-reader',     require('./routes/secureReader'));
app.use('/api/orders',            require('./routes/orders'));
app.use('/api/payments',          require('./routes/payments'));
app.use('/api/gifts',             require('./routes/gifts'));
app.use('/api/library',           require('./routes/library'));
app.use('/api/wishlist',          require('./routes/wishlist'));
app.use('/api/reviews',           require('./routes/reviews'));
app.use('/api/admin',             require('./routes/admin'));
app.use('/api/google-books',      require('./routes/googleBooks'));
app.use('/api/recommendations',   require('./routes/recommendations'));
app.use('/api/reading-progress',  require('./routes/readingProgress'));
app.use('/api/summaries',         require('./routes/summaries'));

app.use('/api/book-search',       require('./routes/bookSearch'));
app.use('/api/indexing',          require('./routes/indexing'));

app.use('/api/shopping-agent',    require('./routes/shoppingAgent'));

app.use('/api/resolution-agent',  require('./routes/resolutionAgent'));

app.use((req, res, next) => {
  res.status(404).json({ message: 'Not found' });
});

app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Invalid JSON body' });
  }
  return next(err);
});
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  const status = err.status || 500;
  res.status(status).json({ message: err.message || 'Something went wrong!' });
});

module.exports = app;
