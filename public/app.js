const el = id => document.getElementById(id);
let busy = false;
let refreshing = false;
const requests = [];
async function send(route, body) {
    if (busy) return;
    busy = true;
    try {
        const response = await fetch('/api/' + route, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        const data = await response.json();
        requests.push('POST /api/' + route + '\n' + JSON.stringify(body)
            + '\nHTTP ' + response.status + '\n' + JSON.stringify(data));
        el('http').textContent = requests.join('\n\n');
        if (!response.ok) throw new Error(data.error);
    } catch (error) {
        el('status').textContent = error.message;
    } finally {
        busy = false;
        await refresh();
    }
}
async function refresh() {
    if (refreshing) return;
    refreshing = true;
    try {
        const response = await fetch('/api/state', { cache: 'no-store' });
        const run = await response.json();
        const active = run?.status === 'running';
        el('manual').disabled = el('auto').disabled = el('mode').disabled = active || busy;
        el('next').disabled = !run?.waiting || busy;
        if (!run) return;
        el('status').textContent = 'Step ' + run.phase + '/5: ' + run.message;
        for (const customer of ['A', 'B']) {
            const events = run.events.filter(event => event.session === customer);
            const last = events.at(-1);
            const pid = events.find(event => event.rows?.[0]?.pid)?.rows[0].pid;
            el(customer.toLowerCase()).textContent = (pid ? 'PID ' + pid + ' | ' : '')
                + (last ? (last.type === 'query' ? last.sql : last.type === 'result' ? last.command + ' (' + last.rowCount + ' rows)' : last.message) : 'Ready');
        }
        if (run.phase === 3 && run.status === 'running') el('b').textContent += ' | Waiting for A';
        el('result').textContent = run.result
            ? 'Stock: ' + run.result.stock + ' | Purchases: ' + run.result.purchases.length
              + ' (' + run.result.purchases.join(', ') + ') | Rows updated by B: ' + run.result.updatedB
            : run.snapshot ? 'Stock: ' + run.snapshot.stock + ' | Purchases: ' + run.snapshot.purchases : 'No experiment result yet.';
        el('sql').textContent = run.events.map(event => {
            const { time, session, type, ...data } = event;
            return time.slice(11, 23) + ' [' + session + '] ' + type + '\n' + JSON.stringify(data, null, 2);
        }).join('\n\n');
    } catch (error) {
        el('status').textContent = error.message;
    } finally { refreshing = false; }
}
el('manual').onclick = () => send('start', { mode: el('mode').value, manual: true });
el('auto').onclick = () => send('start', { mode: el('mode').value, manual: false });
el('next').onclick = () => send('next', {});
refresh();
setInterval(refresh, 400);
