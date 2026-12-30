import express from 'express';
import compression from 'compression';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as src from './lib/sources.js';
import * as market from './lib/market.js';
import { health } from './lib/http.js';
import { normalize } from './lib/token.js';
import { v1 } from './lib/v1.js';
import * as registry from './lib/registry.js';
import * as launch from './lib/launch.js';
import * as treasury from './lib/treasury.js';
import * as build from './lib/build.js';
import * as apps from './lib/apps.js';
import * as games from './lib/games.js';
import * as tape from './lib/tape.js';
import * as vanity from './lib/vanity.js';
import * as site from './lib/site.js';
import { ipOf } from './lib/http.js';
import { page } from './lib/page.js';

const root = path.dirname(fileURLToPath(import.meta.url));
export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(compression());
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; connect-src 'self' https://openrouter.ai; img-src 'self' https: data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  next();
});

app.use('/v1', v1);

const hits = new Map();
setInterval(() => hits.clear(), 60_000).unref();
app.use('/api', (req, res, next) => {
  const n = (hits.get(ipOf(req)) || 0) + 1;
  hits.set(ipOf(req), n);
  if (n > (process.env.NODE_ENV === 'test' ? 1e4 : 240)) return res.status(429).json({ error: 'Too many requests. Wait a minute and try again.' });
  res.set('Cache-Control', 'no-store');
  next();
});

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SIG = /^[1-9A-HJ-NP-Za-km-z]{80,90}$/;
const settle = async (p) => { try { return await p; } catch { return null; } };
const route = (url, fn) => app.get(url, async (req, res) => {
  try { await fn(req, res); } catch (e) {
    console.error(req.path, e.message);
    if (!res.headersSent) res.status(502).json({ error: 'The data source for this section isn’t responding.' });
  }
});
app.param('address', (req, res, next, v) => (ADDRESS.test(v) ? next() : res.status(400).json({ error: 'That isn’t a valid Solana address.' })));

route('/api/coins', async (req, res) => { await market.touch(); res.json(market.list(req.query)); });
route('/api/pulse', async (req, res) => { treasury.watch(); await market.touch(); res.json(market.pulse()); });
route('/api/tokens', async (req, res) => {
  await market.touch();
  res.json(String(req.query.mints || '').split(',').slice(0, 100).map(market.get).filter(Boolean));
});

route('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (!q) return res.json({ results: [] });
  if (SIG.test(q)) return res.json({ go: `/tx/${q}` });
  if (ADDRESS.test(q)) {
    if (market.listed(q)) return res.json({ go: `/token/${q}` });
    const k = await settle(src.accountKind(q));
    return res.json(k?.kind === 'token' ? { results: [], note: 'That coin wasn’t launched on Slopless.' } : { go: `/wallet/${k?.owner || q}` });
  }
  res.json({ results: market.search(q) });
});

// Coin pages exist only for coins launched here.
const ours = (req, res, next) => (market.listed(req.params.address) ? next() : res.status(404).json({ error: 'This coin wasn’t launched on Slopless.' }));
app.use('/api/token/:address', ours);
route('/api/token/:address', async (req, res) => {
  const { address } = req.params;
  treasury.watch();
  const [, pools] = await Promise.all([settle(market.fresh(address)), settle(src.pools(address))]);
  if (pools?.length) market.enrich(address, pools);
  if (launch.isSoon(address)) await settle(launch.checkHouse());
  res.json({ token: market.get(address), pools: pools || [], profile: registry.profile(address), claims: registry.canWrite(), split: launch.enabled() ? await settle(launch.checkSplit(address)) : null, devPct: launch.get(address)?.devPct || null, build: build.on(address), app: build.app(address), pair: (({ id, symbol, name, issuer, mint, icon }) => ({ id, symbol, name, issuer, mint, icon }))(launch.pairOf(address)), liquidity: launch.TREASURY ? treasury.liquidity(address) : null, owed: await settle(treasury.creatorOwed(address)) });
});

const STEP = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 };
// Uses the chart feed, or the coin's own trades from the chain if the feed is empty or down.
async function orChain(feed, mint, make, first) {
  let list = null, error = null;
  treasury.watch();
  // Our own reading of the chain is seconds behind a trade. The feeds are a minute or more.
  if (first) { const mine = treasury.tape(mint), usd = mine.length ? await settle(launch.pairPrice(launch.pairOf(mint).id)) : null; if (usd) return make(mine, usd); }
  try { list = await feed(); if (list.length) return list; } catch (e) { error = e; }
  const own = treasury.tape(mint), usd = own.length ? await settle(launch.pairPrice(launch.pairOf(mint).id)) : null;
  if (usd) return make(own, usd);
  if (error && error.upstream !== 404) throw error;
  return [];
}
route('/api/token/:address/candles', async (req, res) => {
  const { pool } = req.query;
  if (!ADDRESS.test(pool || '')) return res.json([]);
  const frame = src.FRAMES[req.query.frame] ? req.query.frame : '15m';
  res.json(await orChain(() => src.candles(pool, req.params.address, frame), req.params.address, (list, usd) => tape.candles(list, usd, STEP[frame]), market.young(req.params.address)));
});
route('/api/token/:address/trades', async (req, res) => {
  if (!ADDRESS.test(req.query.pool || '')) return res.json([]);
  res.json(await orChain(() => src.trades(req.query.pool, req.params.address), req.params.address, tape.recent, true));
});
route('/api/token/:address/holders', async (req, res) => {
  const { address } = req.params;
  const t = market.get(address);
  const rows = await settle(src.holders(address, t?.supply));
  if (!rows) return res.status(503).json({ error: process.env.SOLANA_RPC_URL ? 'The Solana network connection isn’t responding. Try again shortly.' : 'Holder lists aren’t switched on yet.' });
  const share = (list) => list.reduce((n, h) => n + (h.pct || 0), 0);
  res.json({
    rows, total: t?.holders ?? null, price: t?.price ?? null, dev: t?.dev || null,
    top10: share(rows.filter((h) => h.kind === 'wallet').slice(0, 10)), pools: share(rows.filter((h) => h.kind === 'pool')), locked: share(rows.filter((h) => h.kind === 'lock')),
  });
});
const lookup = async (mints) => new Map(((await settle(src.jupMints(mints))) || []).map((r) => [r.id, normalize(r)]));
const named = async (rows) => {
  const info = await lookup([...new Set(rows.map((r) => r.mint))].slice(0, 100));
  return rows.map((r) => { const t = market.get(r.mint) || info.get(r.mint); return { ...r, symbol: t?.symbol || null, icon: t?.icon || null, price: t?.price ?? null, here: market.listed(r.mint) }; });
};
route('/api/wallet/:address', async (req, res) => {
  const { address } = req.params;
  const [held, kind] = await Promise.all([src.walletHoldings(address), settle(src.accountKind(address))]);
  const mints = held.tokens.map((t) => t.mint).slice(0, 500);
  const info = await lookup([src.SOL, ...mints]);
  const sol = info.get(src.SOL)?.price ?? null;
  const tokens = held.tokens.map(({ mint, amount }) => {
    const t = info.get(mint);
    // A price with no liquidity behind it is not value. Leave those unpriced.
    const worth = t?.price != null ? t.price * amount : null;
    const real = worth != null && (t.liquidity || 0) >= 1000 && (t.verified || worth < t.liquidity * 20);
    return { mint, amount, name: t?.name || null, symbol: t?.symbol || null, icon: t?.icon || null, price: t?.price ?? null, change: t?.stats.h24.change ?? null, value: real ? worth : null, isDev: t?.dev === address, here: market.listed(mint), flags: t?.flags || 0 };
  }).sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  const solValue = sol != null ? held.sol * sol : null;
  res.json({
    address, kind: kind?.kind || 'wallet', sol: held.sol, solPrice: sol, solValue,
    total: solValue == null && held.sol > 0 ? null : (solValue || 0) + tokens.reduce((n, t) => n + (t.value || 0), 0),
    tokenCount: tokens.length, accounts: held.accounts, unpriced: tokens.filter((t) => t.value == null).length, tokens: tokens.slice(0, 200),
    launches: market.byDev(address).slice(0, 50),
  });
});
route('/api/wallet/:address/transactions', async (req, res) => {
  const before = SIG.test(req.query.before || '') ? req.query.before : undefined;
  res.json(await src.signatures(req.params.address, before));
});
route('/api/tx/:sig', async (req, res) => {
  if (!SIG.test(req.params.sig)) return res.status(400).json({ error: 'That isn’t a valid transaction signature.' });
  const t = await src.transaction(req.params.sig);
  if (!t) return res.status(404).json({ error: 'No confirmed transaction found with this signature.' });
  res.json({ ...t, changes: await named(t.changes) });
});

/* ---------- launches ---------- */
const tries = new Map();
setInterval(() => tries.clear(), 10 * 60_000).unref();
const limit = (name, max) => (req, res, next) => {
  const k = `${name}:${ipOf(req)}`, n = (tries.get(k) || 0) + 1; tries.set(k, n);
  return n > (process.env.NODE_ENV === 'test' ? 1e4 : max) ? res.status(429).json({ error: 'That’s a lot of tries. Wait a few minutes and try again.' }) : next();
};
const act = (fn) => async (req, res) => {
  try { res.json(await fn(req)); } catch (e) {
    if (!e.status) console.error(req.path, e.message);
    res.status(e.status || 502).json({ error: e.status ? e.message : req.method === 'GET' ? 'We couldn’t reach the live data just now. Try again in a minute.' : 'The Solana network isn’t responding. Nothing was charged. Try again shortly.' });
  }
};
app.get('/api/launch', act(async () => ({ open: launch.enabled(), claims: registry.canWrite(), usd: launch.PRICE_USD, ...(await settle(launch.quote()) || { sol: null }), dev: await settle(launch.devQuote()), pairs: await settle(launch.pairList()) || [] })));
app.post('/api/launch/image', limit('img', 30), express.raw({ type: () => true, limit: '2mb' }), act(async (req) => { const id = launch.saveImage(req.body); return { id, url: `/media/${id}` }; }));
app.post('/api/launch/prepare', limit('prep', 60), express.json({ limit: '8kb' }), act((req) => launch.prepare(req.body || {}, launch.baseUrl(req))));
app.post('/api/launch/submit', limit('send', 20), express.json({ limit: '8kb' }), act((req) => launch.submit(req.body || {})));
// Apps only ever load inside our own page around them. Opened directly, you're sent to that page.
const boxed = (res, html) => res.set({ 'Content-Security-Policy': apps.BOX, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }).type('html').send(html);
const framed = (to) => (req, res, next) => { const d = req.get('sec-fetch-dest'); return d === 'iframe' ? next() : res.redirect(302, to(req)); };
app.get('/box/preview', framed(() => '/studio'), (req, res) => boxed(res, apps.PREVIEW));
app.get('/box/play/:game', framed((req) => `/play/${encodeURIComponent(req.params.game)}`), (req, res) => (games.game(req.params.game) ? boxed(res, games.game(req.params.game).html) : res.status(404).type('text').send('Not found')));
app.get('/box/:address', ours, framed((req) => `/app/${req.params.address}`), (req, res) => { const html = build.appPage(req.params.address); return html ? boxed(res, html) : res.status(404).type('text').send('This app was taken down.'); });
app.get('/api/builds/:address', (req, res) => res.json(market.byDev(req.params.address).filter((t) => t.build).map((t) => ({ mint: t.mint, symbol: t.symbol, name: t.name, icon: t.icon }))));
app.get('/api/apps', act(async () => build.allApps().filter((a) => market.listed(a.mint)).map((a) => { const t = market.get(a.mint); return { mint: a.mint, title: a.title, at: a.at, symbol: t.symbol, icon: t.icon, mcap: t.mcap }; })));
app.get('/api/play/:game', (req, res) => { const r = launch.houseGame(req.params.game); res.json(r && !launch.isSoon(r.mint) ? { mint: r.mint, symbol: r.symbol } : { mint: null }); });
app.get('/api/build/:address', ours, act((req) => build.view(req.params.address)));
app.post('/api/build/prepare', limit('build', 60), express.json({ limit: '1mb' }), act((req) => build.prepare(req.body || {})));
app.post('/api/build/submit', limit('build', 60), express.json({ limit: '8kb' }), act((req) => build.submit(req.body || {})));
app.get('/api/launch/:address', (req, res) => { const r = launch.get(req.params.address); return r ? res.json({ mint: r.mint, status: r.status, tx: r.tx }) : res.status(404).json({ error: 'Not found' }); });
app.get('/api/treasury', act(() => { treasury.watch(); return treasury.overview(); }));
app.get('/api/treasury/check/:address', limit('check', 60), act((req) => { if (!launch.TREASURY) throw Object.assign(new Error('The treasury isn’t open yet.'), { status: 400 }); return treasury.check(req.params.address); }));
app.post('/api/treasury/payout', limit('pay', 200), express.json({ limit: '8kb' }), act((req) => treasury.preparePayout(req.body || {})));
app.post('/api/treasury/liquidity', limit('pay', 200), express.json({ limit: '8kb' }), act((req) => treasury.prepareLiquidity(req.body || {})));
app.post('/api/treasury/receive', limit('pay', 200), express.json({ limit: '8kb' }), act((req) => treasury.prepareCreator(req.body || {})));
app.get('/api/treasury/uncollected', act(() => treasury.uncollected()));
app.post('/api/treasury/claim', limit('claim', 20), express.json({ limit: '8kb' }), act((req) => { const { wallet, mint } = req.body || {}; if (!ADDRESS.test(wallet || '') || !ADDRESS.test(mint || '')) throw Object.assign(new Error('Connect a wallet first.'), { status: 400 }); return treasury.prepareClaim({ wallet, mint }); }));
app.post('/api/treasury/swap', limit('pay', 200), express.json({ limit: '8kb' }), act((req) => treasury.prepareSwap(req.body || {})));
app.post('/api/treasury/submit', limit('pay', 200), express.json({ limit: '8kb' }), act((req) => treasury.submit(req.body || {})));
const open = (type) => ({ headers: { 'Access-Control-Allow-Origin': '*', ...(type ? { 'Content-Type': type } : {}) }, maxAge: '365d', immutable: true, dotfiles: 'allow' });
const file = (find, type) => (req, res) => { const p = find(req.params.id); return p ? res.sendFile(p, open(type), (e) => { if (e && !res.headersSent) res.status(404).end(); }) : res.status(404).end(); };
app.get('/media/:id', file(launch.mediaPath));
app.get('/m/:id', file(launch.metaPath, 'application/json; charset=utf-8'));

// Says what is healthy without naming who supplies it.
app.get('/api/status', async (req, res) => res.json({ ...market.status(), solana: await src.ownRpc(), payout: launch.PAYOUT, profiles: registry.total(), claims: registry.canWrite(), launches: launch.enabled(), addressesReady: vanity.count(), address: site.site(), sources: Object.fromEntries(Object.entries(health).map(([k, h]) => [k, h.lastFail && h.lastFail > (h.lastOk || 0) ? 'slow' : 'live'])) }));
app.get('/healthz', (req, res) => res.json({ ok: true, site: 'slopless' }));
app.use('/api', (e, req, res, next) => res.status(e.type === 'entity.too.large' ? 413 : 400).json({ error: e.type === 'entity.too.large' ? 'That image is over 2 MB. Pick a smaller one.' : 'That request wasn’t valid.' })); // eslint-disable-line no-unused-vars
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

app.get('/vendor/charts.js', (req, res) => res.sendFile('node_modules/lightweight-charts/dist/lightweight-charts.standalone.production.mjs', { root, headers: { 'Content-Type': 'text/javascript' }, maxAge: '7d' }));
for (const f of ['inter', 'inter-tight']) app.get(`/vendor/${f}.woff2`, (req, res) => res.sendFile(`node_modules/@fontsource-variable/${f}/files/${f}-latin-wght-normal.woff2`, { root, maxAge: '365d' }));
app.use(express.static(path.join(root, 'public'), { index: false, maxAge: 0 }));
app.get(/.*/, (req, res, next) => { const to = !path.extname(req.path) && site.forward(req.hostname, req.originalUrl); return to ? res.redirect(302, to) : next(); });
app.get(/.*/, (req, res) => (path.extname(req.path) ? res.status(404).end() : res.set('Cache-Control', 'no-cache').type('html').send(page(req.path))));

if (process.env.NODE_ENV !== 'test') {
  // One forgotten error in the background should never take the site down.
  process.on('unhandledRejection', (e) => console.error('unhandled', e?.message || e));
  market.startLoops();
  launch.startLoops();
  treasury.startLoops();
  if (process.env.MIRROR_URL) registry.startMirror(process.env.MIRROR_URL);
  const port = process.env.PORT || 3000;
  app.listen(port, '0.0.0.0', () => { console.log(`Slopless listening on ${port}`); market.touch(); });
}
