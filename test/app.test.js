import test from 'node:test';
import assert from 'node:assert/strict';
import { MINT, WALLET, SIGN, LIST, down } from './mock.js';
process.env.NODE_ENV = 'test';
const { app } = await import('../server.js');
const { checks, normalize } = await import('../lib/token.js');
const server = app.listen(0);
const get = async (p) => { const r = await fetch(`http://127.0.0.1:${server.address().port}${p}`); return { status: r.status, body: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text() }; };
test.after(() => { server.close(); setTimeout(() => process.exit(), 50).unref(); });

test('screener filters, sorts and hides flagged tokens', async () => {
  const { body } = await get('/api/screener?mcapMin=50000&liqMin=3000&sort=mcap');
  assert.ok(body.rows.length > 10);
  assert.ok(body.rows.every((t) => t.mcap >= 50000 && t.liquidity >= 3000 && t.flags === 0));
  assert.ok(body.rows.every((t, i, a) => !i || a[i - 1].mcap >= t.mcap));
  assert.ok(body.rows.every((t) => t.holders != null));
  const all = (await get('/api/screener?mcapMin=50000&liqMin=3000&flagged=1')).body;
  assert.ok(all.total > body.total);
  assert.ok((await get('/api/screener?launchpad=stonkfun')).body.rows.every((t) => t.launchpad === 'stonkfun'));
});
test('pulse separates new from graduated', async () => {
  const { body } = await get('/api/pulse');
  assert.ok(body.fresh.length && body.graduated.length);
  const g = new Set(body.graduated.map((t) => t.mint));
  assert.ok(body.fresh.every((t) => !g.has(t.mint)));
});
test('token profile, holders, candles and trades', async () => {
  const { body } = await get(`/api/token/${MINT}`);
  assert.equal(body.token.mint, MINT); assert.equal(body.pools.length, 1);
  const h = (await get(`/api/token/${MINT}/holders`)).body;
  assert.equal(h.rows[0].label, 'PumpSwap pool'); assert.equal(h.rows[3].kind, 'lock');
  const w = h.rows.filter((r) => r.kind === 'wallet').slice(0, 10).reduce((n, r) => n + r.pct, 0);
  assert.ok(Math.abs(h.top10 - w) < 1e-9, 'pools and locks are not counted as top-10 wallets');
  const c = (await get(`/api/token/${MINT}/candles?pool=${body.token.pool}&frame=1h`)).body;
  assert.ok(c.every((x, i) => !i || x.time > c[i - 1].time));
  const tr = (await get(`/api/token/${MINT}/trades?pool=${body.token.pool}`)).body;
  assert.equal(tr[0].side, 'sell'); assert.equal(tr[1].side, 'buy');
});
test('wallet total equals SOL plus priced tokens', async () => {
  const { body: w } = await get(`/api/wallet/${WALLET}`);
  assert.equal(w.sol, 42.7);
  assert.ok(Math.abs(w.total - (w.solValue + w.tokens.reduce((n, t) => n + (t.value || 0), 0))) < 1e-6);
  assert.ok(w.unpriced >= 1); assert.equal(w.label, null);
});
test('transaction shows balance changes', async () => {
  const { body } = await get(`/api/tx/${SIGN}`);
  assert.equal(body.changes.find((c) => c.mint === MINT).delta, 125000);
  assert.equal(body.changes[0].delta, -1);
});
test('search routes addresses and signatures', async () => {
  assert.equal((await get(`/api/search?q=${MINT}`)).body.go, `/token/${MINT}`);
  assert.equal((await get(`/api/search?q=${WALLET}`)).body.go, `/wallet/${WALLET}`);
  assert.equal((await get(`/api/search?q=${SIGN}`)).body.go, `/tx/${SIGN}`);
  assert.ok((await get('/api/search?q=TEST1')).body.results.length);
});
test('Solscan adds labels, paging and transfers when a key is set', async () => {
  assert.equal((await get(`/api/token/${MINT}/transfers`)).status, 501);
  process.env.SOLSCAN_API_KEY = 'test';
  assert.equal((await get(`/api/wallet/${WALLET}`)).body.label, 'Test label');
  assert.equal((await get(`/api/token/${MINT}/holders?page=2`)).body.rows[0].rank, 41);
  assert.equal((await get(`/api/token/${MINT}/transfers`)).body.rows[0].amount, 125000);
  down.add('solscan'); // key rejected or out of quota: pages still work
  assert.equal((await get(`/api/token/${LIST[2].id}/holders`)).status, 200);
  assert.equal((await get(`/api/wallet/${LIST[2].dev}`)).status, 200);
  down.clear(); delete process.env.SOLSCAN_API_KEY;
});
test('an upstream outage never blanks the screener', async () => {
  down.add('jup.ag'); down.add('dexscreener');
  assert.ok((await get('/api/screener')).body.rows.length > 10);
  down.clear();
});
test('bad input is rejected', async () => {
  assert.equal((await get('/api/token/nope')).status, 400);
  assert.equal((await get('/api/tx/nope')).status, 400);
  assert.equal((await get('/api/none')).status, 404);
});
test('checks', () => {
  const t = normalize({ ...LIST[1], website: 'javascript:alert(1)', audit: { mintAuthorityDisabled: false, devMints: 900, devMigrations: 0 } });
  assert.equal(t.links.website, null);
  assert.equal(checks(t).filter((c) => c.level === 'bad').length, 2);
});
