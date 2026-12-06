const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { pool, reset, purchase, experiment } = require('./experiment');
const app = require('./server');
after(() => pool.end());
test('Two customers buying the last item', async () => {
    for (const mode of ['unsafe', 'conditional']) {
        const result = await experiment(mode);
        console.log(JSON.stringify(result));
        assert.deepEqual(result.reads, [1, 1]);
        assert.notEqual(result.pidA, result.pidB);
        assert.ok(result.blockers.includes(result.pidA));
        assert.equal(result.updatedA, 1);
        assert.equal(result.updatedB, mode === 'unsafe' ? 1 : 0);
        assert.equal(result.stock, mode === 'unsafe' ? -1 : 0);
        assert.deepEqual(result.purchases, mode === 'unsafe' ? ['A', 'B'] : ['A']);
    }
});
test('Manual demo through HTTP', async () => {
    const server = app.listen(0, '127.0.0.1');
    try {
        await new Promise(resolve => server.once('listening', resolve));
        const base = 'http://127.0.0.1:' + server.address().port;
        const post = (route, body) => fetch(base + '/api/' + route, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        });
        assert.equal((await fetch(base)).status, 200);
        assert.equal((await post('start', { mode: 'conditional', manual: true })).status, 202);
        async function waitFor(condition) {
            for (let i = 0; i < 200; i++) {
                const state = await (await fetch(base + '/api/state')).json();
                if (state.status === 'error') throw new Error(state.message);
                if (condition(state)) return state;
                await new Promise(resolve => setTimeout(resolve, 50));
            }
            throw new Error('Timed out waiting for demo step');
        }
        for (let phase = 1; phase <= 4; phase++) {
            const state = await waitFor(s => s.phase === phase && s.waiting);
            assert.deepEqual(state.snapshot, phase < 4
                ? { stock: 1, purchases: 0 } : { stock: 0, purchases: 1 });
            assert.equal((await post('next', {})).status, 200);
        }
        const state = await waitFor(s => s.status === 'done');
        assert.equal(state.result.stock, 0);
        assert.deepEqual(state.result.purchases, ['A']);
        assert.ok(state.events.some(event => event.type === 'lock'));
        assert.equal((await post('start', { mode: 'unsafe', manual: false })).status, 202);
        const automatic = await waitFor(s => s.status === 'done');
        assert.equal(automatic.result.stock, -1);
        assert.deepEqual(automatic.result.purchases, ['A', 'B']);
    } finally {
        await new Promise(resolve => server.close(resolve));
    }
});

test('Single purchase, empty stock and rollback', async () => {
    await reset();
    const client = await pool.connect();
    const query = (connection, customer, sql, params) => connection.query(sql, params);
    async function snapshot() {
        return (await pool.query('SELECT stock, (SELECT count(*)::int FROM purchases) AS purchases FROM products WHERE id = 1')).rows[0];
    }
    try {
        await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
        assert.equal(await purchase(query, client, 'A', 'conditional'), 1);
        assert.deepEqual(await snapshot(), { stock: 1, purchases: 0 });
        await client.query('ROLLBACK');
        const rolledBack = await snapshot();
        assert.deepEqual(rolledBack, { stock: 1, purchases: 0 });
        console.log('Rollback:', JSON.stringify(rolledBack));
        await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
        assert.equal(await purchase(query, client, 'A', 'conditional'), 1);
        await client.query('COMMIT');
        const single = await snapshot();
        assert.deepEqual(single, { stock: 0, purchases: 1 });
        console.log('Single purchase:', JSON.stringify(single));
        await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
        assert.equal(await purchase(query, client, 'B', 'conditional'), 0);
        await client.query('COMMIT');
        const empty = await snapshot();
        assert.deepEqual(empty, { stock: 0, purchases: 1 });
        console.log('Empty stock:', JSON.stringify(empty));
    } finally {
        await client.query('ROLLBACK').catch(() => {});
        client.release();
    }
});
