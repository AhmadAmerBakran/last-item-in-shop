const { Pool } = require('pg');
const fs = require('node:fs/promises');
const path = require('node:path');
const pool = new Pool({
    connectionString: process.env.DATABASE_URL || 'postgres://shop:shop@localhost:5432/shop',
    max: 5,
    connectionTimeoutMillis: 5000
});
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function setup() {
    await pool.query(await fs.readFile(path.join(__dirname, 'setup.sql'), 'utf8'));
}
async function reset() {
    await setup();
    await pool.query("BEGIN; DELETE FROM purchases; DELETE FROM products; INSERT INTO products VALUES (1, 'Game console', 1); COMMIT;");
}
async function purchase(query, client, customer, mode) {
    const update = 'UPDATE products SET stock = stock - 1 WHERE id = $1'
        + (mode === 'conditional' ? ' AND stock > 0' : '') + ' RETURNING stock';
    const result = await query(client, customer, update, [1]);
    if (result.rowCount === 1) {
        await query(client, customer, 'INSERT INTO purchases (product_id, customer) VALUES ($1, $2)', [1, customer]);
    }
    return result.rowCount;
}
async function experiment(mode, log = () => {}, stage = async () => {}) {
    if (!['unsafe', 'conditional'].includes(mode)) throw new Error('Unknown mode');
    const clients = [];
    let pending;
    async function query(client, session, sql, params = []) {
        log({ session, sql, params, type: 'query' });
        try {
            const result = await client.query(sql, params);
            log({ session, type: 'result', command: result.command, rowCount: result.rowCount, rows: result.rows });
            return result;
        } catch (error) {
            log({ session, type: 'error', message: error.message });
            throw error;
        }
    }
    const buy = (client, customer) => purchase(query, client, customer, mode);
    try {
        // This is a dedicated demo database. Reset before each run.
        await reset();
        const a = await pool.connect(); clients.push(a);
        const b = await pool.connect(); clients.push(b);
        const observer = await pool.connect(); clients.push(observer);
        const version = (await query(observer, 'Observer', 'SHOW server_version')).rows[0].server_version;
        const pidA = (await query(a, 'A', 'SELECT pg_backend_pid() AS pid')).rows[0].pid;
        const pidB = (await query(b, 'B', 'SELECT pg_backend_pid() AS pid')).rows[0].pid;
        await query(a, 'A', 'BEGIN ISOLATION LEVEL READ COMMITTED');
        await query(b, 'B', 'BEGIN ISOLATION LEVEL READ COMMITTED');
        const read = 'SELECT stock FROM products WHERE id = $1';
        const first = await query(a, 'A', read, [1]);
        const second = await query(b, 'B', read, [1]);
        const reads = [first.rows[0].stock, second.rows[0].stock];
        async function checkpoint(phase, message) {
            const snapshot = (await query(observer, 'Observer',
                'SELECT stock, (SELECT count(*)::int FROM purchases) AS purchases FROM products WHERE id = $1', [1])).rows[0];
            await stage(phase, message, snapshot);
        }
        await checkpoint(1, 'Both customers read the available stock');
        if (reads[0] !== 1 || reads[1] !== 1) throw new Error('Unexpected starting stock');
        const updatedA = await buy(a, 'A');
        await checkpoint(2, 'A updated stock and recorded a purchase, but has not committed');
        // Start B without awaiting it; A still holds the row lock.
        pending = buy(b, 'B').then(value => ({ value }), error => ({ error }));
        let blockers = [];
        for (let i = 0; i < 50; i++) {
            const result = await observer.query('SELECT pg_blocking_pids($1) AS blockers', [pidB]);
            blockers = result.rows[0].blockers;
            if (blockers.includes(pidA)) break;
            await pause(100);
        }
        if (!blockers.includes(pidA)) throw new Error('Expected blocking was not observed');
        log({ session: 'Observer', type: 'lock', sql: 'SELECT pg_blocking_pids($1) AS blockers', params: [pidB], blockers });
        await checkpoint(3, 'B is waiting for A (confirmed by PostgreSQL)');
        await query(a, 'A', 'COMMIT');
        const outcome = await pending;
        if (outcome.error) throw outcome.error;
        const updatedB = outcome.value;
        await checkpoint(4, 'A committed. B finished its update, but has not committed');
        await query(b, 'B', 'COMMIT');
        const stock = (await query(observer, 'Observer', read, [1])).rows[0].stock;
        const purchases = (await query(observer, 'Observer', 'SELECT customer FROM purchases ORDER BY customer')).rows.map(row => row.customer);
        return { mode, version, isolation: 'READ COMMITTED', reads, pidA, pidB, blockers, updatedA, updatedB, stock, purchases };
    } finally {
        // Release A first so a pending update on B can finish.
        if (clients[0]) await clients[0].query('ROLLBACK').catch(() => {});
        if (pending) await pending;
        if (clients[1]) await clients[1].query('ROLLBACK').catch(() => {});
        for (const client of clients) client.release();
    }
}
module.exports = { pool, setup, reset, purchase, experiment };
