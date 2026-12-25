const { Pool } = require('pg');

const connectionString = process.env.DATABASE_URL;
const pool = new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 15000,
    connectionTimeoutMillis: 15000,
    // Neon supplies sslmode in its URL. Local PostgreSQL fixtures use loopback.
    ...(!connectionString || /[?&]sslmode=/.test(connectionString) || /@(127\.0\.0\.1|localhost)[:/]/.test(connectionString)
        ? {} : { ssl: { rejectUnauthorized: true } })
});
pool.on('error', err => console.error('Idle PostgreSQL connection closed', err.code));

// Helper function to convert MySQL '?' to Postgres '$1, $2...'
const convertQuery = (text) => {
    let index = 1;
    let pgQuery = text.replace(/\?/g, () => '$' + index++);

    // Automatically append 'RETURNING id' to INSERT statements if not present
    if (/INSERT\s+INTO/i.test(pgQuery) && !/\bRETURNING\b/i.test(pgQuery)) {
        pgQuery = pgQuery.replace(/;+\s*$/, '') + ' RETURNING id';
    }
    return pgQuery;
};

const handleResult = result => {
    if (result.command === 'SELECT') {
        return [result.rows, result.fields];
    }
    // For INSERT, UPDATE, DELETE, mysql2 returns an object
    const mysqlResult = {
        rows: result.rows,
        insertId: result.rows[0]?.id ?? null,
        affectedRows: result.rowCount
    };
    return [mysqlResult, result.fields];
};

const queryWith = client => async (text, params) =>
    handleResult(await client.query(convertQuery(text), params));

module.exports = {
    end: () => pool.end(),
    query: queryWith(pool),
    async getConnection() {
        const client = await pool.connect();
        return {
            query: queryWith(client),
            beginTransaction: () => client.query('BEGIN'),
            commit: () => client.query('COMMIT'),
            rollback: () => client.query('ROLLBACK'),
            release: () => client.release()
        };
    }
};
