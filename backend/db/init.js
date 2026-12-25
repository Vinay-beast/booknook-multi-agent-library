const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');

async function initialize(connectionString) {
    const url = new URL(connectionString);
    if (!url.hostname.endsWith('.neon.tech') && !['localhost', '127.0.0.1'].includes(url.hostname)) {
        throw new Error('Set DATABASE_URL to the new Neon database before initializing.');
    }
    const client = new Client({ connectionString, connectionTimeoutMillis: 15000 });
    await client.connect();
    try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock(421347)');
        const migrations = ['schema.sql', '002-jobs.sql'];
        await client.query('CREATE TABLE IF NOT EXISTS booknook_migrations (version text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
        const { rows } = await client.query('SELECT version FROM booknook_migrations');
        for (const file of migrations) {
            if (rows.some(row => row.version === file)) continue;
            await client.query(fs.readFileSync(path.join(__dirname, file), 'utf8'));
            await client.query('INSERT INTO booknook_migrations(version) VALUES ($1)', [file]);
        }
        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
    } finally { await client.end(); }
}

module.exports = initialize;
if (require.main === module) {
    require('dotenv').config({ path: path.join(__dirname, '../.env') });
    initialize(process.env.DATABASE_URL).then(() => console.log('BookNook schema ready'))
        .catch(err => { console.error('Schema initialization failed', err.code || 'Check DATABASE_URL and database permissions'); process.exitCode = 1; });
}
