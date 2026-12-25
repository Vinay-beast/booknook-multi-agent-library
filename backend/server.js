const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

async function start() {
    const url = new URL(process.env.DATABASE_URL);
    if (url.hostname.endsWith('.neon.tech') || ['localhost', '127.0.0.1'].includes(url.hostname)) {
        await require('./db/init')(process.env.DATABASE_URL);
    }
    const app = require('./app');
    await require('./config/database').query('SELECT 1');
    require('./jobs/background').wake();
    const port = process.env.PORT || 5000;
    app.listen(port, () => console.log('Database connected. Listening on port', port));
}

start().catch(err => {
    console.error('Startup failed', err.code || err.name);
    process.exit(1);
});
