import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { MINT, WALLET, SIGN, LIST, SIGNER, DEV, down, chain } from './mock.js';
Object.assign(process.env, { NODE_ENV: 'test', FEE_WALLET: WALLET, SOLANA_RPC_URL: 'https://rpc.test', PUBLIC_URL: 'https://owl.test' });
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'owl-'));
// Coins launched here, using the mock feed's mints so they have live numbers.
export const seed = (list) => list.map((t, i) => JSON.stringify({ mint: t.id, wallet: t.dev, name: t.name, symbol: t.symbol, uri: 'x', tx: 'x', profile: { logo: 'https://owl.test/a.png' }, at: Date.now() - i * 6e4, status: 'live' })).join('\n') + '\n';
fs.writeFileSync(path.join(process.env.DATA_DIR, 'launches.jsonl'), seed(LIST.slice(0, 20)));
const { app } = await import('../server.js');
const { checks, normalize } = await import('../lib/token.js');
const server = app.listen(0);
const get = async (p) => { const r = await fetch(`http://127.0.0.1:${server.address().port}${p}`); return { status: r.status, body: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text() }; };
test.after(() => { server.close(); setTimeout(() => process.exit(), 50).unref(); });

test('only coins launched here are listed, searchable or given a page', async () => {
  const { body } = await get('/api/coins?sort=mcap');
  assert.equal(body.totals.coins, 20); assert.equal(body.rows.length, 20);
  assert.ok(body.rows.every((t, i, a) => !i || a[i - 1].mcap >= t.mcap));
  assert.ok(body.rows.every((t) => t.holders != null), 'they carry live numbers');
  const age = (await get('/api/coins')).body.rows; assert.equal(age[0].mint, LIST[0].id, 'newest first');
  const other = LIST[50];
  for (const x of ['', '/holders', '/trades', '/candles']) assert.equal((await get(`/api/token/${other.id}${x}`)).status, 404);
  assert.deepEqual((await get(`/api/search?q=${other.symbol}`)).body.results, []);
  assert.match((await get(`/api/search?q=${other.id}`)).body.note, /wasn’t launched/);
  assert.equal((await get(`/api/tokens?mints=${other.id},${MINT}`)).body.length, 1);
  for (const gone of ['/api/screener', '/api/pulse']) assert.equal((await get(gone)).status, 404);
  assert.ok(Array.isArray((await get('/api/coins?sort=constructor&window=x')).body.rows));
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
test('an upstream outage never blanks the list', async () => {
  down.add('jup.ag');
  assert.ok((await get('/api/coins')).body.rows.length === 20 || (await get('/api/coins')).body.rows.length > 20);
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

/* ---------- $100 launches ---------- */
const require = createRequire(import.meta.url);
const w3 = require('@solana/web3.js'), pump = require('@pump-fun/pump-sdk'), { BorshCoder } = require('@coral-xyz/anchor');
const launch = await import('../lib/launch.js');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const devKey = w3.Keypair.generate(), dev = devKey.publicKey.toBase58();
const upload = async (buf) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api/launch/image`, { method: 'POST', body: buf }); return { status: r.status, body: await r.json() }; };
const coin = async (over = {}) => ({ wallet: dev, name: 'Owl Coin', symbol: '$owl', description: 'Hoot', twitter: '@owlcoin', telegram: 'owlchat', logo: (await upload(PNG)).body.id, banner: (await upload(PNG)).body.id, ...over });
const signed = (b64, edit) => { let t = w3.VersionedTransaction.deserialize(Buffer.from(b64, 'base64')); if (edit) { const m = w3.TransactionMessage.decompile(t.message); edit(m); t = new w3.VersionedTransaction(m.compileToLegacyMessage()); } t.signatures[0] = new w3.VersionedTransaction(t.message).signatures[0]; t.sign([devKey]); return Buffer.from(t.serialize()).toString('base64'); };

test('a launch charges $100 and creates the coin in the same transaction', async () => {
  const q = (await get('/api/launch')).body;
  assert.equal(q.open, true); assert.ok(Math.abs(q.sol * q.solPrice - 100) < 0.02);
  const p = await post('/api/launch/prepare', await coin());
  assert.equal(p.status, 200, JSON.stringify(p.body));
  const m = w3.TransactionMessage.decompile(w3.VersionedTransaction.deserialize(Buffer.from(p.body.tx, 'base64')).message);
  const pay = m.instructions.find((i) => i.programId.equals(w3.SystemProgram.programId));
  const t = w3.SystemInstruction.decodeTransfer(pay);
  assert.equal(t.toPubkey.toBase58(), WALLET); assert.equal(Number(t.lamports), Math.round(q.sol * 1e9));
  assert.ok(m.instructions.some((i) => i.programId.equals(pump.PUMP_PROGRAM_ID)));
  assert.equal((await get(`/api/token/${p.body.mint}`)).status, 404, 'no page until it is on chain');
  const s = await post('/api/launch/submit', { id: p.body.id, tx: signed(p.body.tx) });
  assert.equal(s.body.status, 'live', JSON.stringify(s.body));
  const page = (await get(`/api/token/${p.body.mint}`)).body;
  assert.equal(page.token.symbol, 'OWL'); 
  assert.equal(page.profile.twitter, 'https://x.com/owlcoin'); assert.equal(page.profile.telegram, 'https://t.me/owlchat');
  assert.equal(page.profile.website, `https://owl.test/token/${p.body.mint}`);
  assert.match(page.profile.logo, /^https:\/\/owl\.test\/media\/[0-9a-f]{32}\.png$/); assert.ok(page.profile.banner);
  assert.equal((await get('/api/coins')).body.rows[0].mint, p.body.mint);
  const rec = launch.get(p.body.mint);
  const meta = (await get(new URL(rec.uri).pathname)).body;
  assert.equal(meta.name, 'Owl Coin'); assert.equal(meta.image, page.profile.logo);
  assert.equal((await post('/api/launch/submit', { id: p.body.id, tx: signed(p.body.tx) })).status, 400, 'a launch cannot be sent twice');
  // The dev can edit straight away, before any feed knows the coin.
  assert.equal((await post('/v1/profiles/prepare', { mint: p.body.mint, wallet: dev, profile: {} })).status, 200);
  assert.equal((await post('/v1/profiles/prepare', { mint: p.body.mint, wallet: DEV, profile: {} })).status, 403);
});
test('a wallet may add its own instructions but cannot drop or change ours', async () => {
  const sent = chain.sent.length;
  const less = (await post('/api/launch/prepare', await coin())).body;
  assert.equal((await post('/api/launch/submit', { id: less.id, tx: signed(less.tx, (m) => { m.instructions = m.instructions.filter((i) => !i.programId.equals(w3.SystemProgram.programId)); }) })).status, 400);
  assert.equal((await post('/api/launch/submit', { id: less.id, tx: signed(less.tx, (m) => { m.instructions.find((i) => i.programId.equals(w3.SystemProgram.programId)).data = w3.SystemProgram.transfer({ fromPubkey: devKey.publicKey, toPubkey: devKey.publicKey, lamports: 1 }).data; }) })).status, 400);
  assert.equal(chain.sent.length, sent, 'nothing was sent');
  const more = await post('/api/launch/submit', { id: less.id, tx: signed(less.tx, (m) => { m.instructions.push(w3.ComputeBudgetProgram.setLoadedAccountsDataSizeLimit?.({ bytes: 1e6 }) || w3.SystemProgram.transfer({ fromPubkey: devKey.publicKey, toPubkey: devKey.publicKey, lamports: 0 })); }) });
  assert.equal(more.body.status, 'live', JSON.stringify(more.body));
});
test('a launch that would fail is stopped before anyone signs', async () => {
  chain.simError = { InstructionError: [2, { Custom: 1 }] };
  const r = await post('/api/launch/prepare', await coin()); chain.simError = null;
  assert.equal(r.status, 502); assert.match(r.body.error, /Nothing was charged/);
});
test('an unconfirmed launch stays open and settles later', async () => {
  chain.status = null;
  const p = (await post('/api/launch/prepare', await coin())).body;
  const s = await post('/api/launch/submit', { id: p.id, tx: signed(p.tx) });
  assert.equal(s.body.status, 'sent');
  assert.equal(JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, 'launches.jsonl'), 'utf8').trim().split('\n').at(-1)).status, 'sent', 'it is on disk before it confirms');
  chain.status = { confirmationStatus: 'confirmed', err: null };
  launch.startLoops(); await new Promise((r) => setTimeout(r, 60));
  assert.equal((await get(`/api/launch/${p.mint}`)).body.status, 'live');
});
test('launch input is checked', async () => {
  for (const over of [{ logo: '' }, { logo: '../../etc/passwd' }, { name: '' }, { name: 'x'.repeat(33) }, { symbol: 'A B' }, { twitter: 'https://evil.com/a' }, { website: 'javascript:alert(1)' }, { buy: -1 }, { buy: 'x' }, { wallet: 'nope' }]) assert.equal((await post('/api/launch/prepare', await coin(over))).status, 400, JSON.stringify(over));
  assert.equal((await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'))).status, 400);
  assert.equal((await upload(Buffer.concat([PNG, Buffer.alloc(2.2e6)]))).status, 413);
});
test('a first buy fits, using one frozen lookup table', async () => {
  const coder = new BorshCoder(pump.pumpIdl), fees = new BorshCoder(pump.pumpFees || pump.pumpIdl);
  void fees;
  const zero = Buffer.alloc(pump.GLOBAL_SIZE), disc = Buffer.from(pump.pumpIdl.accounts.find((a) => /^global$/i.test(a.name)).discriminator);
  disc.copy(zero);
  const g = pump.PUMP_SDK.decodeGlobal({ data: zero, owner: pump.PUMP_PROGRAM_ID, lamports: 1, executable: false });
  const BN = require('bn.js'), K = () => w3.Keypair.generate().publicKey;
  Object.assign(g, { initialVirtualTokenReserves: new BN('1073000000000000'), initialVirtualSolReserves: new BN('30000000000'), initialRealTokenReserves: new BN('793100000000000'), tokenTotalSupply: new BN('1000000000000000'), feeRecipient: K(), feeRecipients: Array.from({ length: 7 }, K), reservedFeeRecipient: K(), reservedFeeRecipients: Array.from({ length: 7 }, K) });
  if (g.buybackFeeRecipients) g.buybackFeeRecipients = g.buybackFeeRecipients.map(K);
  const put = (k, data, owner) => chain.accounts.set(String(k), { data: [Buffer.from(data).toString('base64'), 'base64'], owner: String(owner), lamports: 1e9, executable: false });
  let data = await coder.accounts.encode(pump.pumpIdl.accounts.find((a) => /^global$/i.test(a.name)).name, g);
  if (data.length < pump.GLOBAL_SIZE) data = Buffer.concat([data, Buffer.alloc(pump.GLOBAL_SIZE - data.length)]);
  put(pump.GLOBAL_PDA, data, pump.PUMP_PROGRAM_ID);
  const fc = Buffer.alloc(pump.FEE_CONFIG_INITIALIZE_SIZE); createHashDisc('FeeConfig').copy(fc);
  put(pump.PUMP_FEE_CONFIG_PDA, fc, pump.PUMP_FEE_PROGRAM_ID);
  const body = await coin({ name: 'N'.repeat(32), symbol: 'S'.repeat(10), buy: 1 });
  const a = await post('/api/launch/prepare', body);
  assert.ok(a.body.setup, JSON.stringify(a.body));
  assert.equal((await post('/api/launch/submit', { id: a.body.setup.id, tx: signed(a.body.setup.tx) })).body.setup, true);
  assert.equal((await post('/api/launch/prepare', { ...body, table: a.body.setup.table })).status, 425, 'waits for the table to land');
  // Land it: a frozen table with the addresses from the setup transaction.
  const m = w3.TransactionMessage.decompile(w3.VersionedTransaction.deserialize(Buffer.from(a.body.setup.tx, 'base64')).message);
  const addresses = w3.AddressLookupTableInstruction.decodeExtendLookupTable(m.instructions.filter((i) => i.programId.equals(w3.AddressLookupTableProgram.programId))[1]).addresses;
  const head = Buffer.alloc(56); head.writeUInt32LE(1, 0); head.writeBigUInt64LE(2n ** 64n - 1n, 4); head.writeBigUInt64LE(1000n, 12);
  put(a.body.setup.table, Buffer.concat([head, ...addresses.map((x) => x.toBuffer())]), w3.AddressLookupTableProgram.programId);
  const b = await post('/api/launch/prepare', { ...body, table: a.body.setup.table });
  assert.equal(b.status, 200, JSON.stringify(b.body));
  const size = Buffer.from(b.body.tx, 'base64').length;
  assert.ok(size <= 1232, `${size} bytes`);
  assert.equal((await post('/api/launch/submit', { id: b.body.id, tx: signed(b.body.tx) })).body.status, 'live');
  assert.ok((await post('/api/launch/prepare', body)).body.tx, 'the next launch needs no setup');
});
const createHashDisc = (n) => crypto.createHash('sha256').update(`account:${n}`).digest().subarray(0, 8);
test('launch profiles are proven by their transaction', async () => {
  const text = await (await fetch(`http://127.0.0.1:${server.address().port}/v1/profiles/export`)).text();
  const r = text.split('\n').map((l) => JSON.parse(l)).find((x) => x.kind === 'launch');
  const real = globalThis.fetch;
  const enc = require('bs58').encode;
  globalThis.fetch = async (u, o) => (o?.body?.includes?.('getTransaction') ? new Response(JSON.stringify({ result: { meta: { err: null }, transaction: { message: { accountKeys: [{ pubkey: r.wallet, signer: true }, { pubkey: r.mint, signer: true }], instructions: [{ programId: '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P', data: enc(Buffer.from(`xx${r.uri}`)) }] } } } })) : real(u, o));
  assert.equal(await reg.verifyLaunch(r), true);
  assert.equal(await reg.verifyLaunch({ ...r, profile: { ...r.profile, website: 'https://scam.com' } }), false);
  assert.equal(await reg.verifyLaunch({ ...r, wallet: WALLET }), false);
  globalThis.fetch = real;
});
