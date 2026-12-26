// Public API. It only serves the open registry and facts read from the chain,
// never figures licensed from a market data provider.
import express from 'express';
import * as reg from './registry.js';
import * as src from './sources.js';

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const LIMITS = { open: 60, key: 600 };
const hits = new Map();
setInterval(() => hits.clear(), 60_000).unref();

export const v1 = express.Router();
v1.use((req, res, next) => {
  res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, x-api-key', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Expose-Headers': 'x-ratelimit-limit, x-ratelimit-remaining' });
  if (req.method === 'OPTIONS') return res.status(204).end();
  const sent = req.get('x-api-key');
  const owner = reg.keyOwner(sent);
  if (sent && !owner) return res.status(401).json({ error: 'Unknown API key.' });
  const id = owner ? `k:${owner}` : `i:${req.ip}`, max = owner ? LIMITS.key : LIMITS.open;
  const n = (hits.get(id) || 0) + 1; hits.set(id, n);
  res.set({ 'X-RateLimit-Limit': String(max), 'X-RateLimit-Remaining': String(Math.max(0, max - n)) });
  if (n > max) return res.status(429).set('Retry-After', '60').json({ error: owner ? 'Rate limit reached. Wait a minute.' : 'Rate limit reached. Create a free API key for a higher limit.' });
  next();
});
v1.use(express.json({ limit: '8kb' }));

const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) { console.error('v1', req.path, e.message); if (!res.headersSent) res.status(502).json({ error: 'The network is busy. Try again shortly.' }); }
};
const fail = (res, e) => res.status(400).json({ error: e.message });
const needDisk = (req, res, next) => (reg.canWrite() ? next() : res.status(503).json({ error: 'Submissions open soon. Storage is still being set up.' }));

v1.get('/', (req, res) => res.json({ name: 'Owlscan open token registry', profiles: reg.total(), docs: '/developers', limits: { perMinute: LIMITS.open, perMinuteWithKey: LIMITS.key } }));
v1.get('/profiles', (req, res) => {
  const limit = Math.min(500, Math.max(1, parseInt(req.query.limit) || 100));
  const items = reg.list(String(req.query.since || ''), limit);
  res.json({ items, next: items.length === limit ? items.at(-1).updatedAt : null });
});
v1.get('/profiles/export', (req, res) => res.type('application/x-ndjson').send(reg.exportLog()));
v1.get('/tokens', (req, res) => {
  const mints = String(req.query.mints || '').split(',').filter((m) => ADDRESS.test(m)).slice(0, 100);
  res.json({ items: mints.map(reg.profile).filter(Boolean) });
});
v1.get('/tokens/:mint', wrap(async (req, res) => {
  const { mint } = req.params;
  if (!ADDRESS.test(mint)) return res.status(400).json({ error: 'That isn’t a valid mint address.' });
  const onchain = await src.mintInfo(mint);
  if (!onchain) return res.status(404).json({ error: 'No token at this address.' });
  res.json({ mint, onchain, profile: reg.profile(mint) });
}));

v1.post('/profiles/prepare', needDisk, wrap(async (req, res) => {
  const { mint, wallet, profile } = req.body || {};
  if (!ADDRESS.test(mint || '') || !ADDRESS.test(wallet || '')) return res.status(400).json({ error: 'Send a valid mint and wallet.' });
  const raw = (await src.jupSearch(mint)).find((t) => t.id === mint);
  if (!raw?.dev) return res.status(404).json({ error: 'We can’t tell which wallet launched this token yet. New coins can take a few minutes.' });
  if (raw.dev !== wallet) return res.status(403).json({ error: `Only the wallet that launched this token can edit it (${raw.dev.slice(0, 4)}…${raw.dev.slice(-4)}).` });
  try { res.json(reg.prepareProfile({ site: req.hostname, mint, wallet, profile })); } catch (e) { fail(res, e); }
}));
v1.post('/keys/prepare', needDisk, (req, res) => {
  if (!ADDRESS.test(req.body?.wallet || '')) return res.status(400).json({ error: 'Send a valid wallet.' });
  try { res.json(reg.prepareKey({ site: req.hostname, wallet: req.body.wallet })); } catch (e) { fail(res, e); }
});
for (const [url, kind] of [['/profiles/submit', 'profile'], ['/keys/submit', 'key']]) {
  v1.post(url, needDisk, (req, res) => { try { res.json(reg.submit(kind, req.body?.nonce, req.body?.signature)); } catch (e) { fail(res, e); } });
}
v1.post('/admin/hide', needDisk, (req, res) => {
  if (!process.env.ADMIN_TOKEN || req.get('authorization') !== `Bearer ${process.env.ADMIN_TOKEN}`) return res.status(401).json({ error: 'Not allowed.' });
  if (!ADDRESS.test(req.body?.mint || '')) return res.status(400).json({ error: 'Send a valid mint.' });
  reg.hide(req.body.mint, req.body.hidden !== false); res.json({ ok: true });
});
v1.use((req, res) => res.status(404).json({ error: 'Not found. See /developers.' }));
v1.use((e, req, res, next) => res.status(400).json({ error: 'Send valid JSON under 8 KB.' })); // eslint-disable-line no-unused-vars
