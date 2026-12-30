// Public API. It only serves the open registry and facts read from the chain,
// never figures licensed from a market data provider.
import { SOCIAL } from '../public/links.js';
import express from 'express';
import * as reg from './registry.js';
import * as src from './sources.js';
import * as launch from './launch.js';
import * as build from './build.js';
import { ipOf } from './http.js';

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const LIMIT = 120;
const hits = new Map();
setInterval(() => hits.clear(), 60_000).unref();

export const v1 = express.Router();
v1.use((req, res, next) => {
  res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' });
  if (req.method === 'OPTIONS') return res.status(204).end();
  const n = (hits.get(ipOf(req)) || 0) + 1; hits.set(ipOf(req), n);
  if (n > LIMIT) return res.status(429).set('Retry-After', '60').json({ error: 'Rate limit reached. Wait a minute.' });
  next();
});
v1.use(express.json({ limit: '8kb' }));

const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) { console.error('v1', req.path, e.message); if (!res.headersSent) res.status(502).json({ error: 'The network is busy. Try again shortly.' }); }
};
const fail = (res, e) => res.status(400).json({ error: e.message });
const needDisk = (req, res, next) => (reg.canWrite() ? next() : res.status(503).json({ error: 'Submissions open soon. Storage is still being set up.' }));

v1.get('/', (req, res) => res.json({ name: 'Slopless launches', profiles: reg.total() }));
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

// Lets a builder's own app ask whether a wallet holds their coin.
v1.get('/holders/:mint/:wallet', wrap(async (req, res) => {
  const { mint, wallet } = req.params, min = Number(req.query.min ?? 0);
  if (!ADDRESS.test(mint) || !ADDRESS.test(wallet)) return res.status(400).json({ error: 'Send a valid mint and wallet.' });
  if (!(min >= 0)) return res.status(400).json({ error: 'min has to be a number.' });
  if (!(build.on(mint) || (launch.isHouse(mint) && launch.isLive(mint))) || reg.isHidden(mint)) return res.status(404).json({ error: 'This only works for coins launched in Build mode.' });
  const amount = await build.holding(mint, wallet);
  res.set('Cache-Control', 'no-store').json({ mint, wallet, holds: amount > 0 && amount >= min, amount, share: amount / 1e9 });
}));
v1.post('/profiles/prepare', needDisk, wrap(async (req, res) => {
  const { mint, wallet, profile } = req.body || {};
  if (!ADDRESS.test(mint || '') || !ADDRESS.test(wallet || '')) return res.status(400).json({ error: 'Send a valid mint and wallet.' });
  const rec = launch.isLive(mint) && launch.get(mint);
  if (!rec) return res.status(404).json({ error: 'This coin wasn’t launched on Slopless.' });
  if (!rec.wallet) return res.status(403).json({ error: 'This page is looked after by Slopless.' });
  if (rec.wallet !== wallet) return res.status(403).json({ error: `Only the wallet that launched this coin can edit it (${rec.wallet.slice(0, 4)}…${rec.wallet.slice(-4)}).` });
  try { res.json(reg.prepareProfile({ site: req.hostname, mint, wallet, profile: { ...Object.fromEntries(['description', 'logo', 'banner', ...SOCIAL].map((f) => [f, profile?.[f]])), website: rec.profile.website } })); } catch (e) { fail(res, e); }
}));
v1.post('/profiles/submit', needDisk, (req, res) => { try { res.json(reg.submit('profile', req.body?.nonce, req.body?.signature)); } catch (e) { fail(res, e); } });
v1.post('/admin/hide', needDisk, (req, res) => {
  if (!process.env.ADMIN_TOKEN || req.get('authorization') !== `Bearer ${process.env.ADMIN_TOKEN}`) return res.status(401).json({ error: 'Not allowed.' });
  if (!ADDRESS.test(req.body?.mint || '')) return res.status(400).json({ error: 'Send a valid mint.' });
  reg.hide(req.body.mint, req.body.hidden !== false); res.json({ ok: true });
});
v1.use((req, res) => res.status(404).json({ error: 'Not found.' }));
v1.use((e, req, res, next) => res.status(400).json({ error: 'Send valid JSON under 8 KB.' })); // eslint-disable-line no-unused-vars
