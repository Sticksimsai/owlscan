import express from 'express';
import compression from 'compression';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as src from './lib/sources.js';
import * as market from './lib/market.js';
import { health } from './lib/http.js';

const root = path.dirname(fileURLToPath(import.meta.url));
export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(compression());
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  next();
});

const hits = new Map();
setInterval(() => hits.clear(), 60_000).unref();
app.use('/api', (req, res, next) => {
  const n = (hits.get(req.ip) || 0) + 1;
  hits.set(req.ip, n);
  if (n > 240) return res.status(429).json({ error: 'Too many requests. Wait a minute and try again.' });
  res.set('Cache-Control', 'no-store');
  next();
});

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SIG = /^[1-9A-HJ-NP-Za-km-z]{80,90}$/;
const settle = async (p) => { try { return await p; } catch { return null; } };
const page = (req) => Math.min(100, Math.max(1, parseInt(req.query.page) || 1));
const route = (url, fn) => app.get(url, async (req, res) => {
  try { await fn(req, res); } catch (e) {
    console.error(req.path, e.message);
    if (!res.headersSent) res.status(502).json({ error: 'The data source for this section isn’t responding.' });
  }
});
app.param('address', (req, res, next, v) => (ADDRESS.test(v) ? next() : res.status(400).json({ error: 'That isn’t a valid Solana address.' })));

route('/api/screener', async (req, res) => { await market.touch(); res.json(market.screen(req.query)); });
route('/api/pulse', async (req, res) => { await market.touch(); res.json(market.pulse(req.query)); });
route('/api/tokens', async (req, res) => {
  const mints = String(req.query.mints || '').split(',').filter((m) => ADDRESS.test(m)).slice(0, 100);
  if (!mints.length) return res.json([]);
  const fresh = mints.filter((m) => !(market.get(m)?.at > Date.now() - 30_000));
  if (fresh.length) await settle(src.jupMints(fresh).then((l) => l.forEach(market.put)));
  res.json(mints.map(market.get).filter(Boolean));
});

route('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (!q) return res.json({ results: [] });
  if (SIG.test(q)) return res.json({ go: `/tx/${q}` });
  if (ADDRESS.test(q)) {
    const list = await settle(src.jupSearch(q));
    if (list?.some((t) => t.id === q)) return res.json({ go: `/token/${q}` });
    const k = await settle(src.accountKind(q));
    return res.json({ go: k?.kind === 'token' ? `/token/${q}` : `/wallet/${k?.owner || q}` });
  }
  res.json({ results: (await src.jupSearch(q)).slice(0, 8).map(market.put) });
});

route('/api/token/:address', async (req, res) => {
  const { address } = req.params;
  const [list, pairs, meta] = await Promise.all([
    src.jupSearch(address), settle(src.dexPools(address)), src.hasSolscan() ? settle(src.ssTokenMeta(address)) : null,
  ]);
  const raw = list.find((t) => t.id === address);
  if (!raw) return res.status(404).json({ error: 'No token found at this address.' });
  const t = market.put(raw);
  if (pairs?.length) market.enrich(t, pairs);
  res.json({
    token: t,
    pools: (pairs || []).map((p) => ({
      address: p.pairAddress, dex: p.dexId, label: p.labels?.[0] || null, base: p.baseToken?.symbol, quote: p.quoteToken?.symbol, price: +p.priceUsd || null,
      liquidity: p.liquidity?.usd ?? null, volume: p.volume?.h24 ?? null, txns: (p.txns?.h24?.buys || 0) + (p.txns?.h24?.sells || 0), createdAt: p.pairCreatedAt || null,
    })).sort((a, b) => (b.liquidity || 0) - (a.liquidity || 0)),
    solscan: src.hasSolscan(),
    onchain: meta ? { creator: meta.creator || null, createdAt: meta.created_time ? meta.created_time * 1000 : null, mintTx: meta.first_mint_tx || meta.create_tx || null, mintAuthority: meta.mint_authority || null, freezeAuthority: meta.freeze_authority || null } : null,
  });
});

route('/api/token/:address/candles', async (req, res) => {
  const { pool } = req.query;
  if (!ADDRESS.test(pool || '')) return res.json([]);
  res.json(await src.candles(pool, req.params.address, src.FRAMES[req.query.frame] ? req.query.frame : '15m'));
});
route('/api/token/:address/trades', async (req, res) => {
  if (!ADDRESS.test(req.query.pool || '')) return res.json([]);
  res.json(await src.trades(req.query.pool, req.params.address));
});
route('/api/token/:address/holders', async (req, res) => {
  const { address } = req.params;
  let t = market.get(address);
  if (!t) { const raw = (await src.jupSearch(address)).find((x) => x.id === address); if (raw) t = market.put(raw); }
  // The labelled top 20 comes from chain; Solscan adds every page after that.
  const top = await settle(src.holders(address, t?.supply));
  const p = page(req);
  const full = src.hasSolscan() ? await settle(src.ssHolders(address, p)) : null;
  if (!top && !full) return res.status(503).json({ error: process.env.SOLANA_RPC_URL ? 'The Solana RPC isn’t responding. Try again shortly.' : 'Holder lists need a private Solana RPC, which isn’t connected yet.' });
  const label = new Map((top || []).map((h) => [h.owner, h]));
  const rows = full ? full.items.map((h) => ({ rank: h.rank, owner: h.owner, account: h.address, amount: h.amount / 10 ** h.decimals, pct: h.percentage, label: label.get(h.owner)?.label || null, kind: label.get(h.owner)?.kind || 'wallet' })) : top;
  const wallets = (top || rows).filter((h) => h.kind === 'wallet');
  res.json({
    rows, page: p, more: Boolean(full && p * 40 < full.total), total: full?.total ?? t?.holders ?? null, price: t?.price ?? null, dev: t?.dev || null,
    top10: p === 1 ? wallets.slice(0, 10).reduce((n, h) => n + (h.pct || 0), 0) : null,
    pools: p === 1 ? (top || []).filter((h) => h.kind === 'pool').reduce((n, h) => n + (h.pct || 0), 0) : null,
    locked: p === 1 ? (top || []).filter((h) => h.kind === 'lock').reduce((n, h) => n + (h.pct || 0), 0) : null,
  });
});
const named = async (rows) => {
  const mints = [...new Set(rows.map((r) => r.mint))].filter((m) => !market.get(m)).slice(0, 100);
  if (mints.length) await settle(src.jupMints(mints).then((l) => l.forEach(market.put)));
  return rows.map((r) => { const t = market.get(r.mint); return { ...r, symbol: t?.symbol || null, icon: t?.icon || null, price: t?.price ?? null }; });
};
for (const kind of ['token', 'account']) {
  route(`/api/${kind === 'token' ? 'token' : 'wallet'}/:address/transfers`, async (req, res) => {
    if (!src.hasSolscan()) return res.status(501).json({ error: 'Transfers need a Solscan Pro key.' });
    const rows = await src.ssTransfers(kind, req.params.address, page(req));
    res.json({ rows: await named(rows), more: rows.length === 40, page: page(req) });
  });
}

route('/api/wallet/:address', async (req, res) => {
  const { address } = req.params;
  const [held, meta, kind] = await Promise.all([
    src.walletHoldings(address), src.hasSolscan() ? settle(src.ssAccountMeta(address)) : null, settle(src.accountKind(address)),
  ]);
  const mints = held.tokens.map((t) => t.mint).slice(0, 500);
  const info = new Map(((await settle(src.jupMints([src.SOL, ...mints]))) || []).map((r) => [r.id, market.put(r)]));
  const sol = info.get(src.SOL)?.price ?? null;
  const tokens = held.tokens.map(({ mint, amount }) => {
    const t = info.get(mint);
    // A price with no liquidity behind it is not value. Leave those unpriced.
    const worth = t?.price != null ? t.price * amount : null;
    const real = worth != null && (t.liquidity || 0) >= 1000 && (t.verified || worth < t.liquidity * 20);
    return { mint, amount, name: t?.name || null, symbol: t?.symbol || null, icon: t?.icon || null, price: t?.price ?? null, change: t?.stats.h24.change ?? null, value: real ? worth : null, isDev: t?.dev === address, flags: t?.flags || 0 };
  }).sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  const solValue = sol != null ? held.sol * sol : null;
  res.json({
    address, kind: kind?.kind || 'wallet', sol: held.sol, solPrice: sol, solValue,
    total: (solValue || 0) + tokens.reduce((n, t) => n + (t.value || 0), 0),
    tokenCount: tokens.length, accounts: held.accounts, unpriced: tokens.filter((t) => t.value == null).length, tokens: tokens.slice(0, 200),
    launches: market.byDev(address).sort((a, b) => b.createdAt - a.createdAt).slice(0, 50),
    solscan: src.hasSolscan(),
    label: meta?.account_label || null, tags: meta?.account_tags || [],
    fundedBy: meta?.funded_by?.funded_by || null, fundedAt: meta?.funded_by?.block_time ? meta.funded_by.block_time * 1000 : null, activeDays: meta?.active_age ?? null,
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
app.get('/api/status', (req, res) => res.json({ ...market.stats(), solscan: src.hasSolscan(), privateRpc: Boolean(process.env.SOLANA_RPC_URL), sources: health }));
app.get('/healthz', (req, res) => res.json({ ok: true }));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

app.get('/vendor/charts.js', (req, res) => res.sendFile('node_modules/lightweight-charts/dist/lightweight-charts.standalone.production.mjs', { root, headers: { 'Content-Type': 'text/javascript' }, maxAge: '7d' }));
app.get('/vendor/hanken.woff2', (req, res) => res.sendFile('node_modules/@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2', { root, maxAge: '365d' }));
app.use(express.static(path.join(root, 'public'), { index: false, maxAge: '5m' }));
app.get(/.*/, (req, res) => (path.extname(req.path) ? res.status(404).end() : res.sendFile('public/index.html', { root, maxAge: 0 })));

if (process.env.NODE_ENV !== 'test') {
  market.startLoops();
  const port = process.env.PORT || 3000;
  app.listen(port, '0.0.0.0', () => { console.log(`Owlscan listening on ${port}`); market.touch(); });
}
