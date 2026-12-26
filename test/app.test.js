import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MINT, WALLET, SIGN, LIST, SIGNER, DEV, down } from './mock.js';
process.env.NODE_ENV = 'test';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'owl-'));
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
  assert.ok(w.unpriced >= 1);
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
const post = async (p, body, headers = {}) => { const r = await fetch(`http://127.0.0.1:${server.address().port}${p}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
const sign = (m) => crypto.sign(null, Buffer.from(m), SIGNER.privateKey).toString('base64');
const reg = await import('../lib/registry.js');

test('only the launch wallet can publish, and only with a real signature', async () => {
  const profile = { description: 'A coin\nMint: fake', website: 'https://example.com', twitter: 'https://x.com/a' };
  assert.equal((await post('/v1/profiles/prepare', { mint: MINT, wallet: WALLET, profile })).status, 403);
  assert.equal((await post('/v1/profiles/prepare', { mint: MINT, wallet: DEV, profile: { website: 'javascript:alert(1)' } })).status, 400);
  assert.equal((await post('/v1/profiles/prepare', { mint: MINT, wallet: DEV, profile: { twitter: 'https://evil.com/a' } })).status, 400);
  const a = (await post('/v1/profiles/prepare', { mint: MINT, wallet: DEV, profile })).body;
  assert.ok(!a.message.includes('\nMint: fake'), 'a description cannot add lines to the signed message');
  assert.equal((await post('/v1/profiles/submit', { nonce: a.nonce, signature: Buffer.alloc(64).toString('base64') })).status, 400);
  assert.equal((await post('/v1/profiles/submit', { nonce: a.nonce, signature: sign(a.message) })).status, 200);
  assert.equal((await post('/v1/profiles/submit', { nonce: a.nonce, signature: sign(a.message) })).status, 400, 'a nonce works once');
  const { body } = await get(`/v1/tokens/${MINT}`);
  assert.equal(body.profile.verifiedBy, DEV); assert.equal(body.onchain.decimals, 6);
  assert.equal((await get(`/api/token/${MINT}`)).body.profile.website, 'https://example.com/');
  assert.equal((await get(`/v1/tokens?mints=${MINT},${LIST[2].id}`)).body.items.length, 1);
  assert.equal((await get('/v1/profiles')).body.items.length, 1);
});
test('mirrors reject tampered profiles', async () => {
  const line = (await get('/v1/profiles/export')).body;
  const later = new Date(Date.now() - 1).toISOString();
  assert.ok(reg.verify(line.wallet, reg.profileMessage(line), line.signature));
  assert.equal(reg.importLog(JSON.stringify({ ...line, issuedAt: later, profile: { website: 'https://scam.com' } })), 0);
  assert.equal(reg.importLog(JSON.stringify({ ...line, mint: LIST[3].id })), 0);
});
test('API keys raise the limit and bad ones are refused', async () => {
  const a = (await post('/v1/keys/prepare', { wallet: DEV })).body;
  const { key } = (await post('/v1/keys/submit', { nonce: a.nonce, signature: sign(a.message) })).body;
  const call = (k) => fetch(`http://127.0.0.1:${server.address().port}/v1`, { headers: { 'x-api-key': k } });
  const ok = await call(key);
  assert.equal(ok.headers.get('x-ratelimit-limit'), '600'); assert.equal(ok.headers.get('access-control-allow-origin'), '*');
  assert.equal((await call('owl_nope')).status, 401);
  assert.ok(!fs.readFileSync(path.join(process.env.DATA_DIR, 'keys.jsonl'), 'utf8').includes(key), 'only a hash is stored');
});
test('nothing public names a paid provider', async () => {
  const text = JSON.stringify((await get('/api/status')).body) + JSON.stringify((await get(`/v1/tokens/${MINT}`)).body);
  assert.ok(!/solscan|dexscreener|helius|chainstack|rpc|jupiter/i.test(text));
});
test('an upstream outage never blanks the screener', async () => {
  down.add('jup.ag');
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
