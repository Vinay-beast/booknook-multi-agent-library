// Browser origins contain a scheme and hostname, never the Pages repository path.
const configured = process.env.FRONTEND_URLS || process.env.FRONTEND_URL || '';
const origins = new Set([
    'https://vinay-beast.github.io',
    ...(process.env.NODE_ENV === 'development' ? ['http://localhost:3000'] : []),
    ...configured.split(',').map(value => value.trim()).filter(Boolean),
].map(value => new URL(value).origin));

module.exports = {
    maxAge: 600,
    exposedHeaders: ['Accept-Ranges', 'Content-Range', 'Content-Length'],
    origin(origin, callback) {
        callback(null, !origin || origins.has(origin));
    },
};
