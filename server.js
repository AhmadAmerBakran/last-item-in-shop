const express = require('express');
const path = require('node:path');
const { experiment } = require('./experiment');
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
let run = null;
let advance = null;
app.get('/api/state', (req, res) => res.json(run));
app.post('/api/start', (req, res) => {
    if (run?.status === 'running') return res.status(409).json({ error: 'An experiment is already running' });
    const { mode, manual } = req.body || {};
    if (!['unsafe', 'conditional'].includes(mode)) return res.status(400).json({ error: 'Unknown mode' });
    run = { mode, status: 'running', phase: 0, message: 'Connecting to PostgreSQL', events: [], waiting: false };
    const current = run;
    const stage = async (phase, message, snapshot) => {
        current.snapshot = snapshot;
        current.phase = phase;
        current.message = message;
        if (manual) {
            current.waiting = true;
            await new Promise((resolve, reject) => {
                const timer = setTimeout(() => {
                    advance = null;
                    reject(new Error('Experiment paused for more than five minutes'));
                }, 300000);
                advance = () => { clearTimeout(timer); advance = null; resolve(); };
            });
            current.waiting = false;
        } else {
            await new Promise(resolve => setTimeout(resolve, 600));
        }
    };
    experiment(mode, event => current.events.push({ time: new Date().toISOString(), ...event }), stage)
        .then(result => Object.assign(current, { result, status: 'done', phase: 5, message: 'Experiment finished' }))
        .catch(error => Object.assign(current, { status: 'error', message: error.message, waiting: false }))
        .finally(() => { advance = null; });
    res.status(202).json(current);
});
app.post('/api/next', (req, res) => {
    if (!advance) return res.status(409).json({ error: 'No paused step' });
    run.waiting = false;
    advance();
    res.json({ ok: true });
});
if (require.main === module) app.listen(3000, () => console.log('Open http://localhost:3000'));
module.exports = app;
