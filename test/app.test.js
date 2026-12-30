import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { MINT, WALLET, TREASURER, SIGN, LIST, SIGNER, DEV, down, chain } from './mock.js';
import { xLink } from '../public/xlink.js';
const PAYOUT_KEY = crypto.generateKeyPairSync('ed25519'), PAY_PUB = PAYOUT_KEY.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
Object.assign(process.env, { PAYOUT_KEY: JSON.stringify([...PAYOUT_KEY.privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32), ...PAY_PUB]), NODE_ENV: 'test', FEE_WALLET: WALLET, SOLANA_RPC_URL: 'https://rpc.test', PUBLIC_URL: 'https://owl.test' });
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'owl-'));
// Coins launched here, using the mock feed's mints so they have live numbers.
export const seed = (list) => list.map((t, i) => JSON.stringify({ mint: t.id, wallet: t.dev, name: t.name, symbol: t.symbol, uri: 'x', tx: 'x', profile: { logo: 'https://owl.test/a.png', website: 'https://owl.test/t' }, at: Date.now() - i * 6e4, status: 'live' })).join('\n') + '\n';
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
  for (const gone of ['/api/screener']) assert.equal((await get(gone)).status, 404);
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
  assert.equal((await post('/v1/profiles/prepare', { mint: MINT, wallet: DEV, profile: { logo: 'javascript:alert(1)' } })).status, 400);
  assert.equal((await post('/v1/profiles/prepare', { mint: MINT, wallet: DEV, profile: { twitter: 'https://evil.com/a' } })).status, 400);
  const a = (await post('/v1/profiles/prepare', { mint: MINT, wallet: DEV, profile })).body;
  assert.ok(!a.message.includes('\nMint: fake'), 'a description cannot add lines to the signed message');
  assert.equal((await post('/v1/profiles/submit', { nonce: a.nonce, signature: Buffer.alloc(64).toString('base64') })).status, 400);
  assert.equal((await post('/v1/profiles/submit', { nonce: a.nonce, signature: sign(a.message) })).status, 200);
  assert.equal((await post('/v1/profiles/submit', { nonce: a.nonce, signature: sign(a.message) })).status, 400, 'a nonce works once');
  const { body } = await get(`/v1/tokens/${MINT}`);
  assert.equal(body.profile.verifiedBy, DEV); assert.equal(body.onchain.decimals, 6);
  assert.equal((await get(`/api/token/${MINT}`)).body.profile.website, 'https://owl.test/t', 'the website cannot be changed');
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
const w3 = require('@solana/web3.js'), pump = require('@pump-fun/pump-sdk');
const launch = await import('../lib/launch.js');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const devKey = w3.Keypair.generate(), dev = devKey.publicKey.toBase58();
const upload = async (buf) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api/launch/image`, { method: 'POST', body: buf }); return { status: r.status, body: await r.json() }; };
const coin = async (over = {}) => ({ wallet: dev, name: 'Owl Coin', symbol: '$owl', description: 'Hoot', twitter: '@owlcoin', telegram: 'owlchat', website: 'https://evil.com', logo: (await upload(PNG)).body.id, banner: (await upload(PNG)).body.id, ...over });
const signed = (b64, edit) => { let t = w3.VersionedTransaction.deserialize(Buffer.from(b64, 'base64')); if (edit) { const m = w3.TransactionMessage.decompile(t.message); edit(m); t = new w3.VersionedTransaction(m.compileToLegacyMessage()); } t.signatures[0] = new w3.VersionedTransaction(t.message).signatures[0]; t.sign([devKey]); return Buffer.from(t.serialize()).toString('base64'); };

// A Global account that allows 1% creator fees on $PUMP pairs, encoded the way the chain stores it.
const globalAccount = async ({ creatorFeeConfigurable = true } = {}) => {
  const data = Buffer.alloc(pump.GLOBAL_SIZE); Buffer.from(pump.pumpIdl.accounts.find((a) => /^global$/i.test(a.name)).discriminator).copy(data);
  const decode = () => pump.PUMP_SDK.decodeGlobal({ data, owner: pump.PUMP_PROGRAM_ID, lamports: 1, executable: false });
  // Find the flag by looking for the byte that flips it. The rate follows it.
  for (let i = data.length - 1; i > 8; i--) { data[i] = 1; let on = false; try { on = decode().creatorFeeConfigurable; } catch { /* not this one */ } if (on) { data.writeUInt16LE(1000, i + 1); if (!creatorFeeConfigurable) data[i] = 0; return data; } data[i] = 0; }
  throw new Error('flag not found');
};
const put = (k, data, owner) => chain.accounts.set(String(k), { data: [Buffer.from(data).toString('base64'), 'base64'], owner: String(owner), lamports: 1e9, executable: false });
const T22 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', PUMP = launch.PUMP;
put(PUMP, Buffer.alloc(82), T22); put(pump.GLOBAL_PDA, await globalAccount(), pump.PUMP_PROGRAM_ID);
chain.treasury = WALLET;
let lut;
const open = (tx) => { const t = w3.VersionedTransaction.deserialize(Buffer.from(tx, 'base64')); return w3.TransactionMessage.decompile(t.message, { addressLookupTableAccounts: lut ? [lut] : [] }); };
const signLaunch = (b64, edit) => { let t = w3.VersionedTransaction.deserialize(Buffer.from(b64, 'base64')); if (edit) { const m = open(b64); edit(m); t = new w3.VersionedTransaction(m.compileToV0Message([lut])); } t.sign([devKey]); return Buffer.from(t.serialize()).toString('base64'); };

test('the first launch sets up one frozen lookup table that every launch reuses', async () => {
  const body = await coin({ name: 'N'.repeat(32), symbol: 'S'.repeat(10) });
  const a = await post('/api/launch/prepare', body);
  assert.ok(a.body.setup, JSON.stringify(a.body));
  assert.equal((await post('/api/launch/submit', { id: a.body.setup.id, tx: signed(a.body.setup.tx) })).body.setup, true);
  assert.equal((await post('/api/launch/prepare', { ...body, table: a.body.setup.table })).status, 425, 'waits for the table to land');
  const m = w3.TransactionMessage.decompile(w3.VersionedTransaction.deserialize(Buffer.from(a.body.setup.tx, 'base64')).message);
  const addresses = w3.AddressLookupTableInstruction.decodeExtendLookupTable(m.instructions.filter((i) => i.programId.equals(w3.AddressLookupTableProgram.programId))[1]).addresses;
  const head = Buffer.alloc(56); head.writeUInt32LE(1, 0); head.writeBigUInt64LE(2n ** 64n - 1n, 4); head.writeBigUInt64LE(1000n, 12);
  const data = Buffer.concat([head, ...addresses.map((x) => x.toBuffer())]);
  put(a.body.setup.table, data, w3.AddressLookupTableProgram.programId);
  lut = new w3.AddressLookupTableAccount({ key: new w3.PublicKey(a.body.setup.table), state: w3.AddressLookupTableAccount.deserialize(data) });
  const b = await post('/api/launch/prepare', { ...body, table: a.body.setup.table });
  assert.equal(b.status, 200, JSON.stringify(b.body));
  assert.ok(Buffer.from(b.body.tx, 'base64').length <= 1232, `${Buffer.from(b.body.tx, 'base64').length} bytes`);
  assert.ok((await post('/api/launch/prepare', body)).body.tx, 'the next launch needs no setup');
});
test('a launch charges $100 and creates the coin in the same transaction', async () => {
  const q = (await get('/api/launch')).body;
  assert.equal(q.open, true); assert.ok(Math.abs(q.sol * q.solPrice - 100) < 0.02);
  const p = await post('/api/launch/prepare', await coin());
  assert.equal(p.status, 200, JSON.stringify(p.body));
  const m = open(p.body.tx);
  const pay = m.instructions.find((i) => i.programId.equals(w3.SystemProgram.programId));
  const t = w3.SystemInstruction.decodeTransfer(pay);
  assert.equal(t.toPubkey.toBase58(), WALLET); assert.equal(Number(t.lamports), Math.round(q.sol * 1e9));
  const make = m.instructions.find((i) => i.programId.equals(pump.PUMP_PROGRAM_ID));
  assert.ok(make.keys.some((k) => k.pubkey.toBase58() === PUMP), 'paired with $PUMP');
  assert.equal(make.data.readBigUInt64LE(make.data.length - 9) === 100n || make.data.includes(Buffer.from([100, 0, 0, 0, 0, 0, 0, 0])), true, '1% creator fee');
  const split = m.instructions.at(-1); // two shares, 5000 basis points each
  assert.equal(split.programId.toBase58(), pump.PUMP_FEE_PROGRAM_ID.toBase58());
  const half = (a) => Buffer.concat([new w3.PublicKey(a).toBuffer(), Buffer.from([0x88, 0x13])]);
  assert.ok(split.data.includes(half(WALLET)) && split.data.includes(half(launch.PAYOUT)), 'half to the treasury, half to the payout wallet');
  assert.ok(!split.data.includes(new w3.PublicKey(dev).toBuffer()), 'and nobody else');
  assert.equal((await get(`/api/token/${p.body.mint}`)).status, 404, 'no page until it is on chain');
  const s = await post('/api/launch/submit', { id: p.body.id, tx: signLaunch(p.body.tx) });
  assert.equal(s.body.status, 'live', JSON.stringify(s.body));
  const page = (await get(`/api/token/${p.body.mint}`)).body;
  assert.equal(page.token.symbol, 'OWL'); 
  assert.equal(page.profile.twitter, 'https://x.com/owlcoin'); assert.equal(page.profile.telegram, 'https://t.me/owlchat'); assert.equal(page.profile.tiktok, null);
  assert.equal(page.profile.website, `https://owl.test/token/${p.body.mint}`);
  assert.match(page.profile.logo, /^https:\/\/owl\.test\/media\/[0-9a-f]{32}\.png$/); assert.ok(page.profile.banner);
  assert.equal((await get('/api/coins')).body.rows[0].mint, p.body.mint);
  const rec = launch.get(p.body.mint);
  const meta = (await get(new URL(rec.uri).pathname)).body;
  assert.equal(meta.name, 'Owl Coin'); assert.equal(meta.image, page.profile.logo);
  assert.equal((await post('/api/launch/submit', { id: p.body.id, tx: signLaunch(p.body.tx) })).status, 400, 'a launch cannot be sent twice');
  // The dev can edit straight away, before any feed knows the coin.
  assert.equal((await post('/v1/profiles/prepare', { mint: p.body.mint, wallet: dev, profile: {} })).status, 200);
  assert.equal((await post('/v1/profiles/prepare', { mint: p.body.mint, wallet: DEV, profile: {} })).status, 403);
});
test('a wallet may add its own instructions but cannot drop or change ours', async () => {
  const sent = chain.sent.length;
  const less = (await post('/api/launch/prepare', await coin())).body;
  assert.equal((await post('/api/launch/submit', { id: less.id, tx: signLaunch(less.tx, (m) => { m.instructions = m.instructions.filter((i) => !i.programId.equals(w3.SystemProgram.programId)); }) })).status, 400);
  assert.equal((await post('/api/launch/submit', { id: less.id, tx: signLaunch(less.tx, (m) => { m.instructions.find((i) => i.programId.equals(w3.SystemProgram.programId)).data = w3.SystemProgram.transfer({ fromPubkey: devKey.publicKey, toPubkey: devKey.publicKey, lamports: 1 }).data; }) })).status, 400);
  assert.equal(chain.sent.length, sent, 'nothing was sent');
  const more = await post('/api/launch/submit', { id: less.id, tx: signLaunch(less.tx, (m) => { m.instructions.push(w3.ComputeBudgetProgram.setLoadedAccountsDataSizeLimit?.({ bytes: 1e6 }) || w3.SystemProgram.transfer({ fromPubkey: devKey.publicKey, toPubkey: devKey.publicKey, lamports: 0 })); }) });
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
  const s = await post('/api/launch/submit', { id: p.id, tx: signLaunch(p.tx) });
  assert.equal(s.body.status, 'sent');
  assert.equal(JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, 'launches.jsonl'), 'utf8').trim().split('\n').at(-1)).status, 'sent', 'it is on disk before it confirms');
  chain.status = { confirmationStatus: 'confirmed', err: null };
  launch.startLoops(); await new Promise((r) => setTimeout(r, 60));
  assert.equal((await get(`/api/launch/${p.mint}`)).body.status, 'live');
});
test('launch input is checked', async () => {
  for (const over of [{ logo: '' }, { logo: '../../etc/passwd' }, { name: '' }, { name: 'x'.repeat(33) }, { symbol: 'A B' }, { twitter: 'https://evil.com/a' }, { wallet: 'nope' }]) assert.equal((await post('/api/launch/prepare', await coin(over))).status, 400, JSON.stringify(over));
  assert.equal((await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'))).status, 400);
  assert.equal((await upload(Buffer.concat([PNG, Buffer.alloc(2.2e6)]))).status, 413);
});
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

/* ---------- dev buy ---------- */
const BN = require('bn.js'), spl = require('@solana/spl-token');
const setGlobal = async () => {
  const d = await globalAccount(); // the supply numbers sit after a flag and two addresses
  [1073000000000000n, 30000000000n, 793100000000000n, 1000000000000000n].forEach((v, i) => d.writeBigUInt64LE(v, 73 + i * 8));
  const g = pump.PUMP_SDK.decodeGlobal({ data: d, owner: pump.PUMP_PROGRAM_ID }); assert.equal(String(g.tokenTotalSupply), '1000000000000000');
  put(pump.GLOBAL_PDA, d, pump.PUMP_PROGRAM_ID);
};
const later = async (fn) => { const now = Date.now; Date.now = () => now() + 6 * 60_000; try { return await fn(); } finally { Date.now = now; } }; // skips the terms cache
const devAta = spl.getAssociatedTokenAddressSync(new w3.PublicKey(PUMP), devKey.publicKey, true, new w3.PublicKey(T22));
const fund = (pumpAmount) => { const d = Buffer.alloc(165); d.writeBigUInt64LE(BigInt(Math.round(pumpAmount * 1e6)), 64); put(devAta, d, T22); };
const V3 = Buffer.from(pump.pumpIdl.instructions.find((i) => /^buy_?v3$/i.test(i.name)).discriminator);

test('a dev buy of up to 3% happens inside the launch transaction', async () => {
  await setGlobal();
  const seed = new BN('576000000000'); // 576,000 PUMP
  const qc = Buffer.concat([Buffer.from(pump.pumpIdl.accounts.find((a) => a.name === 'QuoteControl').discriminator), Buffer.alloc(96), Buffer.from([1, 0, 0, 0]), new w3.PublicKey(PUMP).toBuffer(), seed.toArrayLike(Buffer, 'le', 8)]);
  put(pump.QUOTE_CONTROL_PDA, qc, pump.PUMP_PROGRAM_ID);
  const fc = Buffer.alloc(4000); Buffer.from(pump.pumpIdl.accounts.find((a) => /^fee_?config$/i.test(a.name)).discriminator).copy(fc);
  fc.writeBigUInt64LE(100n, 49); // Pump.fun's own 1%
  put(pump.PUMP_FEE_CONFIG_PDA, fc, pump.PUMP_FEE_PROGRAM_ID);
  const q = await later(async () => (await get('/api/launch')).body.dev);
  assert.equal(q.max, 3); assert.equal(q.sol.length, 30); assert.ok(q.sol.every((x, i) => x > (q.sol[i - 1] || 0)), JSON.stringify(q));
  const plain = seed.toNumber() * 0.03 / (1.073 - 0.03) / 1e6; // what 3% costs on the curve before fees
  assert.ok(q.sol[29] * 59.7 / 0.002 >= plain && q.sol[29] * 59.7 / 0.002 < plain * 1.05, `${q.sol[29] * 59.7 / 0.002} vs ${plain}`);

  fund(1e6);
  const p = await post('/api/launch/prepare', await coin({ dev: 3 }));
  assert.equal(p.status, 200, JSON.stringify(p.body)); assert.ok(p.body.tx, 'enough PUMP, so no swap');
  assert.ok(Buffer.from(p.body.tx, 'base64').length <= 1232);
  const ixs = open(p.body.tx).instructions, buy = ixs.at(-1);
  assert.ok(buy.programId.equals(pump.PUMP_PROGRAM_ID) && buy.data.subarray(0, 8).equals(V3), 'the buy is last, after the split is locked');
  assert.equal(buy.data.readBigUInt64LE(8), 30_000_000_000_000n, 'exactly 3% of a billion');
  assert.ok(Number(buy.data.readBigUInt64LE(16)) / 1e6 <= plain * 1.05, 'the most it can cost is capped');
  const s = await post('/api/launch/submit', { id: p.body.id, tx: signLaunch(p.body.tx) });
  assert.equal(s.body.status, 'live', JSON.stringify(s.body));
  assert.equal((await get(`/api/token/${p.body.mint}`)).body.devPct, 3, 'its page says so');
});
test('a dev buy can’t go over 3% or be tampered with', async () => {
  for (const dev of [3.01, 50, -1, 'lots', 1e9, null === 0]) if (dev) assert.equal((await post('/api/launch/prepare', await coin({ dev }))).status, 400, String(dev));
  const p = (await post('/api/launch/prepare', await coin({ dev: 1 }))).body;
  const more = signLaunch(p.tx, (m) => { m.instructions.at(-1).data.writeBigUInt64LE(90_000_000_000_000n, 8); });
  assert.equal((await post('/api/launch/submit', { id: p.id, tx: more })).status, 400);
  assert.ok(!open((await post('/api/launch/prepare', await coin({ dev: 0 }))).body.tx).instructions.some((i) => i.data.subarray(0, 8).equals(V3)), 'no dev buy unless asked');
});
test('a long name leaves less room with a dev buy, and says how much', async () => {
  const r = await post('/api/launch/prepare', await coin({ dev: 1, name: 'N'.repeat(32), symbol: 'S'.repeat(10) }));
  if (r.status === 400) assert.match(r.body.error, /Take \d+ characters? off/); else assert.ok(Buffer.from(r.body.tx, 'base64').length <= 1232);
  const ok = await post('/api/launch/prepare', await coin({ dev: 1, name: 'N'.repeat(20), symbol: 'SSSSSS' }));
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
});
test('a wallet short of PUMP swaps first, and only once the launch checks out', async () => {
  fund(0);
  chain.swapTx = (who) => { const m = new w3.TransactionMessage({ payerKey: new w3.PublicKey(who), recentBlockhash: PUMP, instructions: [w3.SystemProgram.transfer({ fromPubkey: new w3.PublicKey(who), toPubkey: new w3.PublicKey(WALLET), lamports: 5 })] }); return Buffer.from(new w3.VersionedTransaction(m.compileToV0Message()).serialize()).toString('base64'); };
  const body = await coin({ dev: 2 }), a = await post('/api/launch/prepare', body);
  assert.ok(a.body.swap?.tx, JSON.stringify(a.body)); assert.ok(a.body.swap.sol > 0 && !a.body.tx);
  const sent = chain.sent.length;
  assert.equal((await post('/api/launch/submit', { id: a.body.swap.id, tx: a.body.swap.tx })).status, 400, 'unsigned');
  assert.equal(chain.sent.length, sent);
  const b = (await post('/api/launch/prepare', body)).body.swap;
  assert.equal((await post('/api/launch/submit', { id: b.id, tx: signed(b.tx) })).body.swap, true);
  assert.equal((await post('/api/launch/prepare', { ...body, swapped: true })).status, 425, 'waits for the PUMP to arrive, and never swaps twice');
  fund(1e6);
  assert.ok((await post('/api/launch/prepare', { ...body, swapped: true })).body.tx);
  fund(0); chain.swapTx = () => Buffer.from(new w3.VersionedTransaction(new w3.TransactionMessage({ payerKey: new w3.PublicKey(WALLET), recentBlockhash: PUMP, instructions: [] }).compileToV0Message()).serialize()).toString('base64');
  assert.equal((await post('/api/launch/prepare', body)).status, 502, 'refuses a swap for someone else’s wallet');
  chain.simError = { InstructionError: [2, { Custom: 1 }] };
  const r = await post('/api/launch/prepare', body); chain.simError = null;
  assert.ok(!r.body.swap, 'no swap for a launch that would fail');
});

test('launches stop if Pump.fun turns custom creator fees off', async () => {
  put(pump.GLOBAL_PDA, await globalAccount({ creatorFeeConfigurable: false }), pump.PUMP_PROGRAM_ID);
  const now = Date.now; Date.now = () => now() + 13 * 60_000;
  const r = await post('/api/launch/prepare', await coin()); Date.now = now;
  assert.equal(r.status, 400); assert.match(r.body.error, /1% coins/);
  put(pump.GLOBAL_PDA, await globalAccount(), pump.PUMP_PROGRAM_ID);
});

/* ---------- treasury ---------- */
const { readTrade, results, share, weekStart, WEEK } = await import('../lib/losses.js');
const treasury = await import('../lib/treasury.js');
const T = (wallet, side, base, quote, at, mint = 'M') => ({ wallet, side, base, quote, at, mint });

test('losses use average cost, net wins against losses and skip creators', () => {
  const list = [T('a', 'buy', 100, 100, 1), T('a', 'buy', 100, 300, 2), T('a', 'sell', 100, 50, 12), T('b', 'buy', 10, 100, 3), T('b', 'sell', 10, 20, 13), T('b', 'buy', 5, 10, 14, 'N'), T('b', 'sell', 5, 100, 15, 'N'),
    T('gift', 'sell', 50, 1, 13), T('old', 'buy', 1, 50, 1), T('old', 'sell', 1, 1, 5), T('dev', 'buy', 1, 90, 1), T('dev', 'sell', 1, 1, 12)];
  const net = results(list, 10, 20, () => 'dev');
  assert.equal(net.get('a'), -150); assert.equal(net.get('b'), 10, 'a win on another coin cancels the loss');
  assert.equal(net.has('gift'), false, 'coins that were sent to you have no cost'); assert.equal(net.has('old'), false, 'other weeks do not count'); assert.equal(net.has('dev'), false);
});
test('a pot is shared by loss, never over the loss or over the pot', () => {
  const s = share(new Map([['a', -6000], ['b', -4000], ['c', 900]]), { pump: 4000, sol: 1 }, 1000);
  assert.equal(s.payouts.length, 2); assert.equal(s.back, 0.5);
  assert.deepEqual([s.payouts[0].pump, s.payouts[0].sol, s.payouts[1].pump, s.payouts[1].sol], [2400, 0.6, 1600, 0.4]);
  const rich = share(new Map([['a', -10]]), { pump: 1e6, sol: 0 }, 1000);
  assert.equal(rich.payouts[0].pump, 10, 'capped at the loss');
  const dust = share(new Map([['a', -1000], ['z', -0.1]]), { pump: 100, sol: 0 }, 1, 1);
  assert.deepEqual(dust.payouts.map((p) => p.wallet), ['a']); assert.equal(dust.payouts[0].pump, 100);
  for (let n = 0; n < 200; n++) {
    const net = new Map(Array.from({ length: 1 + n % 40 }, (_, i) => [`w${i}`, -Math.random() * 10 ** (i % 7)])), pot = { pump: Math.random() * 1e5, sol: Math.random() * 20 }, r = share(net, pot, 5e4, 3);
    assert.ok(r.payouts.reduce((a, p) => a + p.pump, 0) <= pot.pump + 1e-6 && r.payouts.reduce((a, p) => a + p.sol, 0) <= pot.sol + 1e-9);
    assert.ok(r.payouts.every((p) => p.pump + p.sol * 5e4 <= p.loss * (1 + 1e-9)));
  }
});
test('weeks start on Monday at midnight UTC', () => {
  assert.equal(new Date(weekStart(Date.UTC(2026, 11, 27, 10))).toISOString(), '2026-12-21T00:00:00.000Z');
  assert.equal(weekStart(Date.UTC(2026, 11, 28)), Date.UTC(2026, 11, 28));
});
const bal = (owner, mint, a, b) => [{ owner, mint, uiTokenAmount: { uiAmountString: String(a) } }, { owner, mint, uiTokenAmount: { uiAmountString: String(b) } }];
const swap = (venue, who, mint, base, quote, at) => { const x = [bal(venue, mint, 1e9, 1e9 - base), bal(who, mint, 1e6, 1e6 + base), bal(venue, PUMP, 1e6, 1e6 + quote), bal(who, PUMP, 1e6, 1e6 - quote)]; return { blockTime: at / 1000, meta: { err: null, preTokenBalances: x.map((p) => p[0]), postTokenBalances: x.map((p) => p[1]) }, transaction: { message: { accountKeys: [], instructions: [] } } }; };
test('trades are read from the pool side, and launches or liquidity are ignored', () => {
  assert.deepEqual(readTrade(swap('V', 'me', 'M', 500, 20, 5000), 'M', PUMP, 'V'), { mint: 'M', wallet: 'me', side: 'buy', base: 500, quote: 20, at: 5000 });
  assert.equal(readTrade(swap('V', 'me', 'M', -500, -20, 5000), 'M', PUMP, 'V').side, 'sell');
  assert.equal(readTrade(swap('V', 'me', 'M', 500, -20, 5000), 'M', PUMP, 'V'), null, 'both sides moved together');
  assert.equal(readTrade({ ...swap('V', 'me', 'M', 500, 20, 5000), meta: { err: {} } }, 'M', PUMP, 'V'), null);
});
test('a trade shows up as soon as it is confirmed, once, and never counts towards closing a week', async () => {
  const rec = launch.live()[0], venue = pump.bondingCurvePda(new w3.PublicKey(rec.mint)).toBase58(), who = w3.Keypair.generate().publicKey.toBase58(), at = Math.floor(Date.now() / 1000) * 1000;
  const before = treasury._test.trades.length, seenBefore = treasury.tape(rec.mint).length, had = chain.history.get(venue) || [], account = (n) => chain.accounts.set(venue, { data: [Buffer.from(`state ${n}`).toString('base64'), 'base64'], owner: PUMP, lamports: 1, executable: false }), old = chain.accounts.get(venue);
  account(1); await treasury.pulse();
  chain.history.set(venue, [...had, { sig: 'live1', tx: swap(venue, who, rec.mint, 1e6, 30000, at) }, { sig: 'live2', tx: swap(venue, who, rec.mint, -1e6, -10000, at) }]);
  account(2); await treasury.pulse(); await treasury.pulse();
  assert.equal(treasury.tape(rec.mint).length, seenBefore + 2, 'both are there, once');
  assert.equal((await get(`/api/treasury/check/${who}`)).body.net, -20000);
  assert.equal(treasury._test.trades.length, before, 'but neither is settled yet');
  await treasury.index();
  assert.equal(treasury._test.trades.filter((t) => t.wallet === who).length, 2, 'settled later'); assert.equal(treasury.tape(rec.mint).filter((t) => t.wallet === who).length, 2, 'and still counted once');
  // put things back
  treasury._test.trades.splice(0, 1e9, ...treasury._test.trades.filter((t) => t.wallet !== who)); treasury._test.fresh.clear(); chain.history.set(venue, had); if (old) chain.accounts.set(venue, old); else chain.accounts.delete(venue);
});
test('the main coin gets a page and counts losses, but never touches creator or pool money', async () => {
  const mint = w3.Keypair.generate().publicKey.toBase58(), wallet = w3.Keypair.generate().publicKey.toBase58(), launched = (await get('/api/treasury')).body.launches;
  launch.addOfficial({ mint, wallet, name: 'Slopless', symbol: 'SLOPLESS', uri: '', tx: null, at: Date.now() - 1000, status: 'live', feeSol: 0, feeUsd: 0, official: true, profile: { logo: 'https://owl.test/icon.png' } });
  try {
    const page = (await get(`/api/token/${mint}`)).body; assert.equal(page.token.symbol, 'SLOPLESS'); assert.equal(page.token.official, true); assert.equal(page.owed, null, 'nothing to receive');
    assert.equal((await get('/api/coins')).body.official.mint, mint); assert.equal((await get('/api/treasury')).body.launches, launched, 'it never paid the $100');
    for (const p of ['receive', 'liquidity', 'claim']) assert.equal((await post(`/api/treasury/${p}`, { wallet: p === 'liquidity' ? WALLET : wallet, mint })).status, 400, p);
    const venue = pump.bondingCurvePda(new w3.PublicKey(mint)).toBase58(), who = w3.Keypair.generate().publicKey.toBase58(), at = Math.floor(Date.now() / 1000) * 1000, old = treasury._test.trades.length;
    chain.history.set(venue, [{ sig: 'm1', tx: swap(venue, who, mint, 1e6, 30000, at) }, { sig: 'm2', tx: swap(venue, who, mint, -1e6, -10000, at) }]);
    await treasury.index(); assert.equal((await get(`/api/treasury/check/${who}`)).body.net, -20000); treasury._test.trades.length = old; chain.history.delete(venue);
    launch.dropOfficial(mint); treasury._test.trades.push({ key: 'old', mint, wallet: who, side: 'buy', base: 1, quote: 9, at }, { key: 'old2', mint, wallet: who, side: 'sell', base: 1, quote: 1, at });
    assert.equal((await get(`/api/treasury/check/${who}`)).body.net, null, 'a coin that was taken off no longer counts'); treasury._test.trades.length = old;
  } finally { launch.dropOfficial(mint); }
});
test('a week closes once, refunds are signed by the treasury wallet and never sent twice', async () => {
  const from = weekStart(Date.now()), coinRec = launch.live()[0], venue = pump.bondingCurvePda(new w3.PublicKey(coinRec.mint)).toBase58();
  const K = () => w3.Keypair.generate().publicKey.toBase58(), hurt = [K(), K()];
  chain.history.set(venue, hurt.flatMap((x, i) => [[1000 * (i + 1) * 1e3, 1], [-1000 * (i + 1) * 1e3, 2]].map(([base, h]) => ({ sig: `s${i}${h}`, tx: swap(venue, x, coinRec.mint, base, h === 1 ? 30000 * (i + 1) : -10000 * (i + 1), from + h * 3600e3) }))));
  await treasury.index();
  await treasury.index();
  assert.equal(treasury._test.trades.length, 4, 'reading twice adds nothing');
  const o = (await get('/api/treasury')).body;
  assert.equal(o.week.people, 2); assert.equal(o.week.down, 2); assert.equal(o.week.lost, 60000); assert.equal(o.week.back, 1);
  assert.ok(Math.abs(o.usd - (42.7 * o.prices.sol + 1e6 * 0.002)) < 1e-6);
  assert.equal((await get(`/api/treasury/check/${hurt[1]}`)).body.net, -40000);
  const now = Date.now; Date.now = () => from + WEEK + 3600e3;
  try {
    // Pretend launches began this week so exactly one round is due.
    await treasury.close(); assert.equal(treasury.getRounds().some((r) => r.id === new Date(from).toISOString().slice(0, 10)), false, 'never closes on partial data');
    treasury._test.setCaughtUp(Date.now()); await treasury.close(); await treasury.close();
    const r = treasury.getRounds()[0]; assert.equal(r.payouts.length, 2); assert.equal(treasury.getRounds().filter((x) => x.id === r.id).length, 1);
    assert.equal((await post('/api/treasury/payout', { wallet: dev, round: r.id })).status, 400, 'only the treasury wallet');
    const p = (await post('/api/treasury/payout', { wallet: WALLET, round: r.id })).body; assert.equal(p.batch.length, 2, JSON.stringify(p));
    const t = w3.VersionedTransaction.deserialize(Buffer.from(p.tx, 'base64')); t.signatures[0] = crypto.sign(null, Buffer.from(t.message.serialize()), TREASURER.privateKey);
    const s = await post('/api/treasury/submit', { id: p.id, tx: Buffer.from(t.serialize()).toString('base64') }); assert.equal(s.body.status, 'paid', JSON.stringify(s.body));
    assert.equal((await post('/api/treasury/payout', { wallet: WALLET, round: r.id })).body.done, true, 'nothing left to pay');
    assert.ok(treasury.getRounds()[0].payouts.every((x) => x.status === 'paid' && x.tx));
  } finally { Date.now = now; }
});

// A coin's accounts on Pump.fun after launch, with some fees nobody has collected.
const coinAccounts = async (mint, owner, held) => {
  const spl = require('@solana/spl-token'), sharing = pump.feeSharingConfigPda(mint), k = (a) => new w3.PublicKey(a).toBuffer(), u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; }, share = (a) => Buffer.concat([k(a), Buffer.from([0x88, 0x13])]);
  put(sharing, Buffer.concat([Buffer.from(crypto.createHash('sha256').update('account:SharingConfig').digest().subarray(0, 8)), Buffer.from([255, 2, 1]), k(mint), k(owner), Buffer.from([1]), u32(2), share(WALLET), share(launch.PAYOUT)]), pump.PUMP_FEE_PROGRAM_ID);
  const vault = spl.getAssociatedTokenAddressSync(new w3.PublicKey(PUMP), pump.creatorVaultPda(sharing), true, new w3.PublicKey(T22)), d = Buffer.alloc(165);
  spl.AccountLayout.encode({ mint: new w3.PublicKey(PUMP), owner: pump.creatorVaultPda(sharing), amount: BigInt(held * 1e6), delegateOption: 0, delegate: w3.PublicKey.default, state: 1, isNativeOption: 0, isNative: 0n, delegatedAmount: 0n, closeAuthorityOption: 0, closeAuthority: w3.PublicKey.default }, d);
  put(vault, d, T22);
};
test('creators receive their half in one click, and only they can', async () => {
  const { openPool } = await import('./pool.js'), liq = await import('../lib/liquidity.js'), spl = require('@solana/spl-token'), t22 = new w3.PublicKey(T22);
  const rec = launch.live().find((r) => r.wallet === dev), mint = new w3.PublicKey(rec.mint), ata = (o) => spl.getAssociatedTokenAddressSync(new w3.PublicKey(PUMP), new w3.PublicKey(o), true, t22).toBase58();
  const home = ata(launch.PAYOUT), { vault, pool } = liq.vaults(rec.mint, t22), state = async () => (await get('/api/treasury')).body, near = (a, b, m) => assert.ok(Math.abs(a - b) < 0.01, `${m || ''} ${a} vs ${b}`);
  const move = (source, destination, n) => ({ parsed: { type: 'transferChecked', info: { source, destination, tokenAmount: { amount: String(n * 1e6) } } } });
  const tx = (sig, ...moves) => ({ sig, tx: { blockTime: Date.now() / 1000, transaction: { message: { instructions: [] } }, meta: { err: null, preTokenBalances: [], postTokenBalances: [], innerInstructions: [{ instructions: moves }] } } });
  const ask = (wallet = dev) => post('/api/treasury/receive', { wallet, mint: rec.mint }), pot = (await state()).week.pot.pump;
  const seal = (p, key, edit) => { let t = w3.VersionedTransaction.deserialize(Buffer.from(p.tx, 'base64')); if (edit) { const m = w3.TransactionMessage.decompile(t.message); edit(m); t = new w3.VersionedTransaction(m.compileToLegacyMessage()); } t.sign([key]); return { id: p.id, tx: Buffer.from(t.serialize()).toString('base64') }; };
  // 30,000 of fees collected (half reached the payout wallet) and 8,000 still sitting in the vault.
  chain.history.set(vault, [tx('one', move(vault, ata(WALLET), 15_000), move(vault, home, 15_000))]); await coinAccounts(mint, dev, 8000);
  const now = Date.now; Date.now = () => now() + 40_000; // past the page's short cache
  try { near((await get(`/api/token/${rec.mint}`)).body.owed.pump, 19_000, 'the page shows what is ready'); } finally { Date.now = now; }
  assert.match((await ask(WALLET)).body.error, /wallet that launched/);
  const p = (await ask()).body; near(p.pump, 19_000, JSON.stringify(p));
  const m = w3.TransactionMessage.decompile(w3.VersionedTransaction.deserialize(Buffer.from(p.tx, 'base64')).message), last = spl.decodeTransferCheckedInstruction(m.instructions.at(-1), t22);
  assert.equal(m.payerKey.toBase58(), dev, 'they pay the network cost'); assert.ok(m.instructions.some((i) => i.programId.equals(pump.PUMP_PROGRAM_ID)), 'collects first');
  assert.equal(last.keys.source.pubkey.toBase58(), home); assert.equal(last.keys.destination.pubkey.toBase58(), ata(dev));
  // Tampering: a bigger amount, a second copy, someone else's signature.
  const sent = chain.sent.length, copy = (x) => x.instructions.push(x.instructions.at(-1));
  assert.equal((await post('/api/treasury/submit', seal(p, devKey, (x) => { x.instructions.at(-1).data = Buffer.from(x.instructions.at(-1).data); x.instructions.at(-1).data[4] = 0xff; }))).status, 400);
  assert.equal((await post('/api/treasury/submit', seal(p, devKey, copy))).status, 400, 'no extra payment slipped in');
  const forged = seal(p, devKey), f = w3.VersionedTransaction.deserialize(Buffer.from(forged.tx, 'base64')); f.signatures[0][5] ^= 1;
  assert.equal((await post('/api/treasury/submit', { id: p.id, tx: Buffer.from(f.serialize()).toString('base64') })).status, 400);
  assert.equal(chain.sent.length, sent, 'nothing went out'); assert.equal(treasury._test.pays.size, 0, 'and nothing was marked as sent');
  // Two requests prepared at once: only one can be paid.
  const twin = (await ask()).body, r = await post('/api/treasury/submit', seal(p, devKey)); assert.equal(r.body.status, 'paid', JSON.stringify(r.body));
  const out = w3.VersionedTransaction.deserialize(Buffer.from(chain.sent.at(-1), 'base64')); assert.ok(out.signatures.length === 2 && out.signatures.every((x) => x.some(Boolean)), 'signed by both');
  assert.equal((await post('/api/treasury/submit', seal(twin, devKey))).status, 400, 'never paid twice');
  chain.history.get(vault).push(tx('two', move(vault, ata(WALLET), 4000), move(vault, home, 4000))); await coinAccounts(mint, dev, 0);
  assert.deepEqual((await ask()).body, { done: true });
  // It graduates. 60,000 of pool fees arrive along with 20,000 left over from the curve.
  await openPool(mint);
  chain.history.get(vault).push(tx('three', move(pool, vault, 60_000), move(vault, ata(WALLET), 40_000), move(vault, home, 40_000)));
  await treasury.index(); await treasury.index();
  let c = (await state()).liquidity.coins.find((x) => x.mint === rec.mint);
  near(c.creator.due, 10_000, 'the leftovers are still the creator’s'); near(c.waiting, 30_000, 'the rest is for the pool'); near((await state()).week.pot.pump, pot, 'refund money is never touched');
  await coinAccounts(mint, dev, 2000);
  const extra = (await ask()).body; near(extra.pump, 11_000, 'collects late fees on a graduated coin too'); assert.ok(Buffer.from(extra.tx, 'base64').length <= 1232, `${Buffer.from(extra.tx, 'base64').length} bytes`);
  const wait = (await get('/api/treasury/uncollected')).body; near(wait.find((x) => x.mint === rec.mint).pump, 2000, 'listed for collecting');
  await coinAccounts(mint, dev, 0);
  const again = (await ask()).body; near(again.pump, 10_000); assert.equal((await post('/api/treasury/submit', seal(again, devKey))).body.status, 'paid');
  // The treasury wallet approves the pool top-up, paid for by the payout wallet.
  const boss = w3.Keypair.fromSecretKey(Uint8Array.from([...TREASURER.privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32), ...TREASURER.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)]));
  assert.equal((await post('/api/treasury/liquidity', { wallet: dev, mint: rec.mint })).status, 400, 'only the treasury wallet');
  const q = (await post('/api/treasury/liquidity', { wallet: WALLET, mint: rec.mint })).body; assert.ok(q.pump <= 30_000 && q.pump > 29_900, JSON.stringify(q));
  const body = seal(q, boss); assert.equal((await post('/api/treasury/submit', body)).body.status, 'paid');
  assert.equal((await post('/api/treasury/submit', body)).status, 400); assert.deepEqual((await post('/api/treasury/liquidity', { wallet: WALLET, mint: rec.mint })).body, { done: true });
  const o = await state(); near(o.liquidity.added, q.pump); near(o.liquidity.creators.paid, 29_000);
});

test('the X box takes a handle or a post link', () => {
  const url = (v) => xLink(v)?.url ?? null;
  for (const v of ['pve', '@pve', 'x.com/pve', 'https://twitter.com/pve?s=21', 'http://www.x.com/@pve/', 'https://x.com/pve/media']) assert.equal(url(v), 'https://x.com/pve', v);
  for (const v of ['https://x.com/pve/status/1234567890123456789', 'mobile.twitter.com/pve/status/1234567890123456789?s=20&t=ab', 'https://x.com/pve/status/1234567890123456789/photo/1']) assert.equal(url(v), 'https://x.com/pve/status/1234567890123456789', v);
  assert.equal(xLink('https://x.com/pve/status/12').label, 'Post by @pve');
  assert.equal(url('https://x.com/i/status/12'), 'https://x.com/i/status/12');
  assert.equal(url('https://x.com/i/communities/12'), 'https://x.com/i/communities/12');
  for (const v of ['', 'https://evil.com/x.com/pve', 'https://x.com.evil.com/pve', 'https://x.com@evil.com/pve', 'javascript:alert(1)', 'x.com/home', 'x.com/search?q=a', 'x.com/pve/status/abc', 'x.com/', 'two words']) assert.equal(url(v), null, v);
  for (const v of ['@pve', 'https://x.com/pve/status/12']) assert.equal(url(url(v)), url(v), 'saving twice changes nothing');
});

test('small charts end on the live price and never invent the past', async () => {
  const { trail } = await import('../lib/market.js');
  const w = (change) => ({ change }), now = 1e12, t = { mint: 'x', price: 2, stats: { m5: w(0), h1: w(null), h6: w(-50), h24: w(100) } };
  assert.deepEqual(trail(t, [], now), [[1440, 1], [360, 4], [5, 2], [0, 2]]);
  assert.deepEqual(trail(t, [[now - 30 * 60_000, 1.5]], now), [[1440, 1], [360, 4], [30, 1.5], [0, 2]], 'prices we saw ourselves replace the estimates');
  assert.deepEqual(trail({ ...t, createdAt: now - 90 * 60_000 }, [], now), [[90, 1], [5, 2], [0, 2]], 'nothing from before the launch');
  assert.deepEqual(trail({ ...t, createdAt: now - 3 * 60_000 }, [], now), [[3, 1], [0, 2]]);
  assert.deepEqual(trail({ ...t, price: null }, [], now), []);
});
test('top movers are the biggest climbers that actually traded', async () => {
  const { movers, rows } = (await get('/api/coins?window=h1')).body;
  assert.ok(movers.length <= 10); assert.ok(movers.every((m, i) => m.stats.h1.volume > 0 && (!i || movers[i - 1].stats.h1.change >= m.stats.h1.change)));
  const best = Math.max(...rows.filter((r) => r.stats.h1.volume > 0).map((r) => r.stats.h1.change ?? -Infinity));
  if (movers.length) assert.equal(movers[0].stats.h1.change, best);
});
test('when the price service says no, launches and the treasury use another one', async () => {
  const src = await import('../lib/sources.js'), now = Date.now; let skip = 0; Date.now = () => now() + skip;
  try {
    const far = 1e11; skip = far; down.add('jup.ag'); assert.deepEqual(await src.usdPrices(), { sol: 61, pump: 0.003 });
    assert.equal((await get('/api/treasury')).status, 200); assert.equal((await get('/api/launch')).body.solPrice, 61);
    skip = far + 60_000; down.add('geckoterminal'); assert.deepEqual(await src.usdPrices(), { sol: 62, pump: 0.004 }, 'and a third, using its deepest market');
    // Nothing answers and the last price is too old to trust: say so plainly.
    skip = far + 3600_000; down.add('dexscreener'); const r = await get('/api/treasury'); assert.equal(r.status, 502); assert.match(r.body.error, /live data/); assert.ok(!/429|returned/.test(JSON.stringify(r.body)));
    const p = await post('/api/launch/prepare', { wallet: dev, name: 'A', symbol: 'A', logo: 'x' }); assert.ok(p.status >= 400 && !/429|returned/.test(p.body.error));
  } finally { down.clear(); Date.now = now; }
});
test('a coin the feeds don’t know still has a price, a chart and trades', async () => {
  const tape = await import('../lib/tape.js'), at = Date.now(), T = (min, side, base, quote, wallet = 'a') => ({ key: `sig${min}|m`, mint: 'm', wallet, side, base, quote, at: at - min * 60_000 });
  const list = [T(200, 'buy', 1e6, 100), T(30, 'buy', 1e6, 200, 'b'), T(2, 'sell', 5e5, 75)], s = tape.stats(list, 0.01, at), near = (a, b) => assert.ok(Math.abs(a / b - 1) < 1e-9, `${a} ${b}`);
  near(s.usdPrice, 1.5e-6); near(s.mcap, 1500); near(s.stats1h.priceChange, 50); near(s.stats5m.priceChange, -25); assert.equal(s.stats24h.numTraders, 2); near(s.stats24h.buyVolume, 3);
  const c = tape.candles(list, 0.01, 60); assert.equal(c.length, 3); assert.ok(c.every((x, i) => x.high >= Math.max(x.open, x.close) && x.low <= Math.min(x.open, x.close) && (!i || x.time > c[i - 1].time)));
  assert.equal(tape.recent(list, 0.01)[0].side, 'sell'); assert.equal(tape.stats([], 1), null);
  const rec = launch.live().find((r) => !treasury.tape(r.mint).length && treasury.curveOf(r.mint)), n = treasury._test.trades.length;
  treasury._test.trades.push(...list.map((t) => ({ ...t, mint: rec.mint }))); down.add('jup.ag'); down.add('geckoterminal');
  try {
    const { body } = await get(`/api/token/${rec.mint}`); assert.ok(body.token.price > 0 && body.token.mcap > 0 && body.token.pool, JSON.stringify(body).slice(0, 300));
    assert.ok((await get(`/api/token/${rec.mint}/candles?pool=${body.token.pool}&frame=1m`)).body.length === 3);
    assert.equal((await get(`/api/token/${rec.mint}/trades?pool=${body.token.pool}`)).body.length, 3);
  } finally { down.clear(); treasury._test.trades.length = n; }
});
test('a clear refusal from Solana isn’t hidden by asking a backup', async () => {
  const src = await import('../lib/sources.js'), real = globalThis.fetch; let asked = 0;
  globalThis.fetch = async () => { asked++; return new Response(JSON.stringify({ error: { code: -32002, message: 'Transaction simulation failed: x' } })); };
  try { await assert.rejects(src.rpc('sendTransaction', ['x']), /simulation failed/); assert.equal(asked, 1); asked = 0; globalThis.fetch = async () => { asked++; return new Response('{}', { status: 429 }); }; await assert.rejects(src.rpc('getSlot', [])); assert.equal(asked, 3); } finally { globalThis.fetch = real; }
});
test('shared links show the coin, safely', async () => {
  const { page } = await import('../lib/page.js'), r = launch.live()[0]; const name = r.name; r.name = '"><script>x</script>$&';
  try { const h = page(`/token/${r.mint}`); assert.ok(h.includes('og:title') && !h.includes('<script>x') && h.includes('$&amp;')); } finally { r.name = name; }
  assert.match(page('/'), /summary_large_image/); assert.match(page('/token/nope'), /og:title" content="Slopless"/);
});
test('extra links take a name or a link, and nothing off-site', async () => {
  const { LINKS, SOCIAL, readLink } = await import('../public/links.js'), url = (k, v) => readLink(k, v)?.url ?? null;
  const good = {
    telegram: [['@pvechat', 'https://t.me/pvechat'], ['t.me/pvechat/55', 'https://t.me/pvechat'], ['https://t.me/+AbCdEfGh12', 'https://t.me/+AbCdEfGh12']],
    tiktok: [['@pve.coin', 'https://www.tiktok.com/@pve.coin'], ['https://www.tiktok.com/@pve/video/7123456789012345678?is_from=1', 'https://www.tiktok.com/@pve/video/7123456789012345678'], ['vm.tiktok.com/ZMabc123/', 'https://vm.tiktok.com/ZMabc123']],
    instagram: [['pve', 'https://www.instagram.com/pve/'], ['https://instagram.com/reel/Cabc123_-/?igsh=x', 'https://www.instagram.com/reel/Cabc123_-/']],
    youtube: [['@pvetv', 'https://www.youtube.com/@pvetv'], ['https://youtu.be/dQw4w9WgXcQ?t=3', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'], ['https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=1', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ']],
    discord: [['discord.gg/pve', 'https://discord.gg/pve'], ['https://discord.com/invite/pve', 'https://discord.gg/pve']],
    reddit: [['r/pve', 'https://www.reddit.com/r/pve/'], ['https://old.reddit.com/r/pve/comments/abc123/hello/', 'https://www.reddit.com/r/pve/comments/abc123/']],
  };
  for (const [k, list] of Object.entries(good)) for (const [v, want] of list) { assert.equal(url(k, v), want, v); assert.equal(url(k, want), want, `saving ${want} twice changes nothing`); }
  for (const k of SOCIAL) for (const v of ['', 'https://evil.com/pve', 'javascript:alert(1)', 'https://t.me.evil.com/pve', 'https://tiktok.com@evil.com/@pve', 'https://evil.com/https://youtube.com/@pve', '"><img src=x>', 'a b']) assert.equal(url(k, v), null, `${k} ${v}`);
  assert.equal(url('telegram', 'https://discord.gg/pve'), null); assert.ok(SOCIAL.every((k) => LINKS[k].name && LINKS[k].help));
  const r = await post('/api/launch/prepare', await coin({ tiktok: 'https://evil.com/x' })); assert.equal(r.status, 400); assert.match(r.body.error, /TikTok/);
});
test('coins sort by market cap and holders, both ways', async () => {
  for (const k of ['mcap', 'holders']) for (const dir of ['desc', 'asc']) { const v = (await get(`/api/coins?sort=${k}&dir=${dir}`)).body.rows.map((r) => r[k]).filter((x) => x != null); assert.deepEqual(v, [...v].sort((a, b) => (dir === 'asc' ? a - b : b - a)), `${k} ${dir}`); }
});
test('launch addresses end in sLop and sign like any Solana key', async () => {
  const { _test, ENDING } = await import('../lib/vanity.js'), seen = new Set();
  for (let i = 0; i < 2; i++) {
    let key; while (!(key = _test.look(20))) await new Promise((r) => setTimeout(r, 1)); // let the test server breathe
    assert.ok(key.address.endsWith(ENDING)); assert.ok(!seen.has(key.address)); seen.add(key.address);
    const msg = crypto.randomBytes(200), pub = crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), new w3.PublicKey(key.address).toBuffer()]), format: 'der', type: 'spki' });
    const sig = key.sign(msg); assert.ok(crypto.verify(null, msg, pub, sig)); assert.ok(!sig.equals(key.sign(msg)), 'a new nonce every time');
  }
});
test('a cleared coin leaves every page', async () => {
  const reg = await import('../lib/registry.js'), r = launch.live().find((x) => !x.official), before = (await get('/api/treasury')).body.launches;
  reg.conceal(r.mint);
  assert.ok(!(await get('/api/coins')).body.rows.some((t) => t.mint === r.mint)); assert.equal((await get(`/api/token/${r.mint}`)).status, 404);
  assert.equal((await get('/api/treasury')).body.launches, before - 1); assert.ok(launch.isLive(r.mint));
});
test('links always use the new domain, and old addresses forward to it', async () => {
  const s = await import('../lib/site.js'), was = process.env.NODE_ENV;
  try { process.env.NODE_ENV = 'production'; assert.equal(s.site(), 'https://tryslopless.fun'); assert.equal(launch.baseUrl({ hostname: 'pumpscreener.app' }), 'https://tryslopless.fun'); } finally { process.env.NODE_ENV = was; }
  assert.equal(s.forward('pumpscreener.app', '/token/x?a=1'), `${s.HOME}/token/x?a=1`); assert.equal(s.forward('pumpscreener.app', '//evil.com'), `${s.HOME}/`); assert.equal(s.forward('tryslopless.fun', '/'), null); assert.equal(s.forward('localhost', '/'), null);
});

test('a coin can be paired with a stock token, and its money is counted in that token', async () => {
  const pairs = await import('../lib/pairs.js'), { NVDA } = await import('./mock.js'), t22 = new w3.PublicKey(T22), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), `${a} vs ${b}`);
  // The token as the chain has it: 8 decimals and a 1.01 multiplier.
  const mintData = Buffer.alloc(226); mintData[44] = 8; mintData[45] = 1; mintData[165] = 1; mintData.writeUInt16LE(25, 166); mintData.writeUInt16LE(56, 168); mintData.writeDoubleLE(1.01, 202); mintData.writeBigInt64LE(2n ** 40n, 210); mintData.writeDoubleLE(3, 218);
  assert.equal(pairs.multiplier(mintData), 1.01); assert.equal(pairs.multiplier(mintData, 2 ** 41 * 1000), 3, 'a new multiplier starts on its date'); assert.equal(pairs.multiplier(Buffer.alloc(82)), 1);
  put(NVDA, mintData, T22);
  await setGlobal();
  const seed = (m, n) => Buffer.concat([new w3.PublicKey(m).toBuffer(), new BN(n).toArrayLike(Buffer, 'le', 8)]);
  const control = (...l) => put(pump.QUOTE_CONTROL_PDA, Buffer.concat([Buffer.from(pump.pumpIdl.accounts.find((a) => a.name === 'QuoteControl').discriminator), Buffer.alloc(96), Buffer.from([l.length, 0, 0, 0]), ...l]), pump.PUMP_PROGRAM_ID);
  const now = Date.now; let skip = 3e11; Date.now = () => now() + skip;
  const old = treasury._test.trades.length;
  try {
    control(seed(PUMP, '576000000000'));
    assert.equal((await post('/api/launch/prepare', await coin({ pair: 'NVDA' }))).status, 400, 'not while Pump.fun doesn’t list it');
    assert.equal((await post('/api/launch/prepare', await coin({ pair: 'GME' }))).status, 400);
    control(seed(PUMP, '576000000000'), seed(NVDA, '900000000')); skip += 20 * 60_000; // 9 shares
    const list = (await get('/api/launch')).body.pairs, n = list.find((p) => p.id === 'NVDA');
    assert.deepEqual(list.map((p) => [p.id, p.open]), [['PUMP', true], ['SPCX', false], ['NVDA', true], ['SPY', false], ['QQQ', false]]);
    const cost = 9 * 0.03 / (1.073 - 0.03) * 200 * 1.01 / 59.7; assert.ok(n.dev.sol[29] >= cost && n.dev.sol[29] < cost * 1.05, `${n.dev.sol[29]} vs ${cost}`);
    let p = await post('/api/launch/prepare', await coin({ pair: 'NVDA' }));
    if (p.body.setup) assert.fail('PUMP’s table should be enough');
    assert.equal(p.status, 200, JSON.stringify(p.body)); assert.ok(Buffer.from(p.body.tx, 'base64').length <= 1232);
    const ixs = open(p.body.tx).instructions, make = ixs.find((i) => i.programId.equals(pump.PUMP_PROGRAM_ID)), has = (a) => ixs.some((i) => i.keys.some((k) => k.pubkey.toBase58() === a));
    assert.ok(make.keys.some((k) => k.pubkey.toBase58() === NVDA), 'paired with the stock token'); assert.ok(!has(PUMP), 'and PUMP is nowhere in it');
    const s = await post('/api/launch/submit', { id: p.body.id, tx: signLaunch(p.body.tx) }); assert.equal(s.body.status, 'live', JSON.stringify(s.body));
    const { mint } = p.body, page = (await get(`/api/token/${mint}`)).body; assert.equal(launch.get(mint).quote, 'NVDA'); assert.equal(page.pair.symbol, 'NVDAx');
    // Someone loses 0.5 of a share. In dollars that's 0.5 x 200 x 1.01.
    const venue = pump.bondingCurvePda(new w3.PublicKey(mint)).toBase58(), who = w3.Keypair.generate().publicKey.toBase58(), at = Math.floor(Date.now() / 1000) * 1000 - 5000;
    const raw = (owner, m, a, b, d) => [a, b].map((x) => ({ owner, mint: m, uiTokenAmount: { amount: String(Math.round(x * 10 ** d)), decimals: d, uiAmountString: String(x * (m === NVDA ? 1.01 : 1)) } }));
    const deal = (sig, base, quote, t) => { const l = [raw(venue, mint, 1e9, 1e9 - base, 6), raw(who, mint, 1e8, 1e8 + base, 6), raw(venue, NVDA, 10, 10 + quote, 8)]; return { sig, tx: { blockTime: t / 1000, transaction: { message: { instructions: [] } }, meta: { err: null, preTokenBalances: l.map((x) => x[0]), postTokenBalances: l.map((x) => x[1]) } } }; };
    chain.history.set(venue, [deal('n1', 1e6, 0.8, at), deal('n2', -1e6, -0.3, at + 1000)]); await treasury.index();
    assert.deepEqual(treasury.tape(mint).map((t) => t.quote.toFixed(8)), ['0.80000000', '0.30000000'], 'raw tokens, not the multiplied amount');
    const c = (await get(`/api/treasury/check/${who}`)).body; near(c.net * c.prices.pump, -101);
    skip += 60_000; near((await get(`/api/token/${mint}`)).body.token.price, 0.3 / 1e6 * 202);
    const src = await import('../lib/sources.js'); down.add('jup.ag'); try { skip += 60_000; near((await pairs.rates(['NVDA'])).NVDA, 202); assert.deepEqual(await src.tokenUsd([NVDA]), { [NVDA]: { usd: 202, each: false } }, 'the backup already counts the multiplier'); } finally { down.delete('jup.ag'); skip += 60_000; }
    // Creator fees: 0.02 of a share waiting in the coin's vault, half of it theirs.
    const sharing = pump.feeSharingConfigPda(new w3.PublicKey(mint)); await coinAccounts(new w3.PublicKey(mint), dev, 0);
    const vault = spl.getAssociatedTokenAddressSync(new w3.PublicKey(NVDA), pump.creatorVaultPda(sharing), true, t22), d = Buffer.alloc(165);
    spl.AccountLayout.encode({ mint: new w3.PublicKey(NVDA), owner: pump.creatorVaultPda(sharing), amount: 2_000_000n, delegateOption: 0, delegate: w3.PublicKey.default, state: 1, isNativeOption: 0, isNative: 0n, delegatedAmount: 0n, closeAuthorityOption: 0, closeAuthority: w3.PublicKey.default }, d); put(vault, d, T22);
    skip += 60_000; const o = (await get(`/api/token/${mint}`)).body.owed; assert.equal(o.symbol, 'NVDAx'); assert.ok(Math.abs(o.pump - 0.01) < 1e-6 && Math.abs(o.usd - 2.02) < 0.01, JSON.stringify(o));
    const r = (await post('/api/treasury/receive', { wallet: dev, mint })).body; assert.ok(Math.abs(r.pump - 0.01) < 1e-6, JSON.stringify(r)); assert.equal(r.symbol, 'NVDAx');
    const send = spl.decodeTransferCheckedInstruction(w3.TransactionMessage.decompile(w3.VersionedTransaction.deserialize(Buffer.from(r.tx, 'base64')).message).instructions.at(-1), t22);
    assert.equal(send.keys.mint.pubkey.toBase58(), NVDA); assert.equal(send.data.decimals, 8); assert.equal(Number(send.data.amount), Math.round(r.pump * 1e8));
    // Stock tokens in the treasury count towards what it holds, not the pot, until they're swapped to SOL.
    const before = (await get('/api/treasury')).body; chain.stock[NVDA] = 50_000_000; skip += 60_000; const after = (await get('/api/treasury')).body;
    near(after.usd - before.usd, 101); assert.deepEqual(after.week.pot, before.week.pot); assert.equal(after.stocks[0].symbol, 'NVDAx');
    const boss = w3.Keypair.fromSecretKey(Uint8Array.from([...TREASURER.privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32), ...TREASURER.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)]));
    chain.swapTx = (a) => Buffer.from(new w3.VersionedTransaction(new w3.TransactionMessage({ payerKey: new w3.PublicKey(a), recentBlockhash: PUMP, instructions: [w3.SystemProgram.transfer({ fromPubkey: new w3.PublicKey(a), toPubkey: devKey.publicKey, lamports: 5 })] }).compileToV0Message()).serialize()).toString('base64');
    assert.equal((await post('/api/treasury/swap', { wallet: dev, pair: 'NVDA' })).status, 400, 'only the treasury wallet');
    chain.swapOut = 1.0e9; assert.match((await post('/api/treasury/swap', { wallet: WALLET, pair: 'NVDA' })).body.error, /more than 5% below/);
    chain.swapOut = 1.68e9; const x = (await post('/api/treasury/swap', { wallet: WALLET, pair: 'NVDA' })).body; assert.ok(x.tx, JSON.stringify(x)); near(x.amount, 0.5);
    const other = w3.VersionedTransaction.deserialize(Buffer.from(chain.swapTx(WALLET), 'base64')); other.message.recentBlockhash = NVDA; other.sign([boss]);
    assert.equal((await post('/api/treasury/submit', { id: x.id, tx: Buffer.from(other.serialize()).toString('base64') })).status, 400, 'a different transaction is refused');
    const t = w3.VersionedTransaction.deserialize(Buffer.from(x.tx, 'base64')); t.sign([boss]); assert.equal((await post('/api/treasury/submit', { id: x.id, tx: Buffer.from(t.serialize()).toString('base64') })).body.status, 'paid');
  } finally { Date.now = now; chain.stock = {}; chain.swapOut = null; treasury._test.trades.length = old; }
});

/* ---------- Build mode ---------- */
const build = await import('../lib/build.js');
test('in Build mode the creator’s half stays theirs after graduation, and the refund half never changes', async () => {
  const p = (await post('/api/launch/prepare', await coin({ build: true, symbol: 'BLD' }))).body; assert.ok(p.tx, JSON.stringify(p));
  const split = open(p.tx).instructions.at(-1), half = (a) => Buffer.concat([new w3.PublicKey(a).toBuffer(), Buffer.from([0x88, 0x13])]);
  assert.ok(split.data.includes(half(WALLET)) && split.data.includes(half(launch.PAYOUT)), 'the on-chain split is the same 50/50');
  assert.equal((await post('/api/launch/submit', { id: p.id, tx: signLaunch(p.tx) })).body.status, 'live');
  const rec = launch.get(p.mint), meta = (await get(new URL(rec.uri).pathname)).body; assert.equal(rec.build, true); assert.equal(meta.buildMode, true, 'part of what the launch signs');
  const line = (await (await fetch(`http://127.0.0.1:${server.address().port}/v1/profiles/export`)).text()).split('\n').map((l) => JSON.parse(l)).find((x) => x.mint === p.mint);
  const hash = (r) => launch.metadata(r).hash; assert.ok(rec.uri.endsWith(hash(line)), 'a mirror can prove it'); assert.ok(!rec.uri.endsWith(hash({ ...line, build: undefined })), 'and can’t drop it');
  assert.equal((await get(`/api/token/${p.mint}`)).body.build, true); assert.deepEqual((await get('/api/coins?show=build')).body.rows.map((r) => r.mint), [p.mint]);
  // 60,000 of pool fees and 20,000 of curve fees arrive after graduation: 40,000 is refunds', 40,000 is the creator's.
  treasury._test.fees.push({ key: 'bm1', mint: p.mint, fromPool: 60_000, out: 40_000, at: Date.now() });
  const l = treasury.liquidity(p.mint); assert.equal(l.creator.due, 40_000); assert.equal(l.waiting, 0); assert.equal(l.started, false);
  assert.deepEqual((await post('/api/treasury/liquidity', { wallet: WALLET, mint: p.mint })).body, { done: true }, 'nothing of theirs can go to the pool');
  const other = launch.live().find((r) => !r.build && !r.official && r.wallet !== dev); treasury._test.fees.push({ key: 'bm2', mint: other.mint, fromPool: 60_000, out: 40_000, at: Date.now() });
  assert.equal(treasury.liquidity(other.mint).waiting, 30_000, 'other coins still feed their pool'); treasury._test.fees.pop();
  assert.ok(!launch.get((await post('/api/launch/prepare', await coin({ build: 'yes' }))).body.mint), 'only a clear yes counts');
});
test('build pages: only the launch wallet can post, a repo has to be proven, and apps can check holders', async () => {
  const rec = launch.live().find((r) => r.build), { mint } = rec, sig = (m) => crypto.sign(null, Buffer.from(m), crypto.createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(devKey.secretKey.slice(0, 32))]), format: 'der', type: 'pkcs8' })).toString('base64');
  const ask = (b, wallet = dev) => post('/api/build/prepare', { mint, wallet, ...b }), send = async (b) => { const p = await ask(b); return p.status === 200 ? post('/api/build/submit', { nonce: p.body.nonce, signature: sig(p.body.message) }) : p; }, page = async () => (await get(`/api/build/${mint}`)).body;
  assert.equal((await ask({ kind: 'update', title: 'Hi' }, DEV)).status, 403);
  const plain = launch.live().find((r) => !r.build && !r.official); assert.match((await post('/api/build/prepare', { mint: plain.mint, wallet: plain.wallet, kind: 'update', title: 'x' })).body.error, /chosen at launch/);
  assert.deepEqual((await get(`/api/build/${plain.mint}`)).body, { on: false });
  const p = await ask({ kind: 'update', title: 'Forged' }); assert.equal((await post('/api/build/submit', { nonce: p.body.nonce, signature: sign(p.body.message) })).status, 400, 'another wallet’s signature');
  assert.equal((await send({ kind: 'update', title: 'Beta is out\nToken: fake', body: 'One\n\nTwo', link: 'example.com/a' })).status, 200);
  let v = await page(); assert.equal(v.updates[0].title, 'Beta is out Token: fake'); assert.equal(v.updates[0].body, 'One\n\nTwo'); assert.equal(v.updates[0].link, 'https://example.com/a');
  for (const b of [{ kind: 'update', title: '' }, { kind: 'update', title: 'x', link: 'javascript:alert(1)' }, { kind: 'update', title: 'x', link: 'http://a.com' }, { kind: 'project', repo: 'https://evil.com/a/b' }, { kind: 'project', repo: 'a/..' }, { kind: 'constructor' }, { kind: 'project', roadmap: Array(13).fill({ title: 'x' }) }]) assert.equal((await ask(b)).status, 400, JSON.stringify(b));
  // GitHub: the repo needs a file with this coin's address in it.
  const real = globalThis.fetch; let proof = `${plain.mint}\n`;
  globalThis.fetch = async (u, o) => (String(u).startsWith('https://raw.githubusercontent.com/me/app/HEAD/slopless.txt') ? new Response(proof) : String(u).startsWith('https://raw.') ? new Response('', { status: 404 }) : String(u).startsWith('https://api.github.com/repos/me/app/commits') ? new Response(JSON.stringify([{ sha: 'abcdef1234567', commit: { message: 'Fix <b>login</b>\n\nlong', author: { name: 'Me', email: 'me@secret.com' }, committer: { date: new Date().toISOString() } }, author: { login: 'me' } }])) : real(u, o));
  try {
    assert.match((await ask({ kind: 'project', repo: 'bitcoin/bitcoin' })).body.error, /slopless\.txt/); assert.match((await ask({ kind: 'project', repo: 'me/app' })).body.error, /slopless\.txt/, 'another coin’s address');
    proof = `${mint}\n`; assert.equal((await send({ kind: 'project', summary: 'An app', app: 'app.example.com', repo: 'https://github.com/me/app.git', roadmap: [{ title: 'Login', state: 'shipped' }, { title: 'Pay', state: 'nope' }, { title: ' ' }] })).status, 200);
    v = await page(); assert.equal(v.repo, 'me/app'); assert.equal(v.app, 'https://app.example.com/'); assert.deepEqual(v.roadmap, [{ title: 'Login', state: 'shipped' }, { title: 'Pay', state: 'planned' }]);
    assert.equal(v.commits[0].text, 'Fix <b>login</b>'); assert.equal(v.commits[0].id, 'abcdef1'); assert.ok(!JSON.stringify(v).includes('secret.com'), 'no email addresses');
    proof = ''; const now = Date.now; Date.now = () => now() + 21 * 60_000; try { v = await page(); assert.equal(v.repo, null, 'hidden once the proof is gone'); assert.equal(v.commits.length, 0); } finally { Date.now = now; }
  } finally { globalThis.fetch = real; }
  chain.stock[mint] = 0; const held = await get(`/v1/holders/${mint}/${DEV}`); assert.equal(held.status, 200); assert.equal(held.body.holds, false);
  chain.stock[mint] = 2500e6; const rich = (m) => get(`/v1/holders/${mint}/${WALLET}?min=${m}`); assert.deepEqual((await rich(1000)).body, { mint, wallet: WALLET, holds: true, amount: 2500, share: 0.0000025 }); assert.equal((await rich(3000)).body.holds, false); delete chain.stock[mint];
  assert.equal((await get(`/v1/holders/${plain.mint}/${DEV}`)).status, 404); assert.equal((await get(`/v1/holders/${mint}/${DEV}?min=abc`)).status, 400); assert.equal((await get(`/v1/holders/${mint}/nope`)).status, 400);
  assert.equal((await send({ kind: 'remove', id: v.updates[0].id })).status, 200); assert.equal((await page()).updates.length, 0);
  for (let i = 0; i < 10; i++) assert.equal((await send({ kind: 'update', title: `U${i}` })).status, 200); assert.match((await ask({ kind: 'update', title: 'more' })).body.error, /a day/);
});

/* ---------- Studio ---------- */
test('apps are published by the launch wallet only, and run in a locked box', async () => {
  const mint = launch.live().find((r) => r.build).mint, sig = (m) => crypto.sign(null, Buffer.from(m), crypto.createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(devKey.secretKey.slice(0, 32))]), format: 'der', type: 'pkcs8' })).toString('base64');
  const ask = (b, wallet = dev) => post('/api/build/prepare', { kind: 'app', mint, wallet, title: 'Night Owl', ...b }), publish = async (html) => { const p = await ask({ html }); assert.equal(p.status, 200, JSON.stringify(p.body)); return post('/api/build/submit', { nonce: p.body.nonce, signature: sig(p.body.message) }); };
  const page = '<!doctype html><html><head><title>x</title></head><body>v1</body></html>';
  const http = await import('node:http'), box = (dest) => new Promise((ok) => http.get({ port: server.address().port, path: `/box/${mint}`, headers: dest ? { 'sec-fetch-dest': dest } : {} }, (r) => { let t = ''; r.on('data', (d) => { t += d; }); r.on('end', () => ok({ status: r.statusCode, csp: r.headers['content-security-policy'], to: r.headers.location, text: t })); }));
  assert.equal((await ask({ html: page }, DEV)).status, 403); assert.equal((await ask({ html: 'hello' })).status, 400); assert.equal((await ask({ html: `<p>${'x'.repeat(600_001)}` })).status, 400);
  assert.match((await ask({ html: '<input placeholder="Enter your seed phrase">' })).body.error, /recovery phrases/); assert.equal((await ask({ html: page, title: ' ' })).status, 400);
  const files = () => fs.existsSync(path.join(process.env.DATA_DIR, 'apps')) ? fs.readdirSync(path.join(process.env.DATA_DIR, 'apps')) : [];
  const early = await ask({ html: page }); assert.match(early.body.message, new RegExp(crypto.createHash('sha256').update(page).digest('hex')), 'the wallet signs the exact app'); assert.equal(files().length, 0, 'nothing on disk before a signature');
  assert.equal((await publish(page)).status, 200); assert.equal((await get(`/api/build/${mint}`)).body.live.title, 'Night Owl'); assert.equal((await get('/api/apps')).body[0].mint, mint);
  const b = await box('iframe'); assert.equal(b.status, 200); assert.match(b.text, /window\.slopless/); assert.match(b.text, /v1/);
  for (const rule of ['sandbox allow-scripts', "connect-src 'none'", "form-action 'none'", "frame-ancestors 'self'", "default-src 'none'"]) assert.ok(b.csp.includes(rule), rule); assert.ok(!/allow-same-origin|allow-top-navigation|allow-popups|allow-forms/.test(b.csp));
  for (const d of ['document', undefined]) { const o = await box(d); assert.equal(o.status, 302); assert.equal(o.to, `/app/${mint}`, 'never opens as a page of its own'); }
  const { PREVIEW, wrap } = await import('../lib/apps.js'); for (const p of [PREVIEW, wrap('<p>x').replace(/<p>x$/, '')]) assert.match(p, /<script>\(\(\)=>\{[\s\S]*\}\)\(\)<\/script>$/, 'leaves no names behind for an app to clash with');
  assert.equal((await ask({ html: page })).status, 400, 'already live'); for (let i = 2; i < 9; i++) assert.equal((await publish(page.replace('v1', `v${i}`))).status, 200); assert.ok(files().length <= 5, `${files().length} versions kept`); assert.match((await box('iframe')).text, /v8/);
  const share = (await get(`/app/${mint}`)).body; assert.match(share, /Night Owl by \$/);
  const off = await ask({}); assert.equal((await post('/api/build/submit', { nonce: off.body.nonce, signature: sig(off.body.message) })).status, 200); assert.equal((await get(`/api/build/${mint}`)).body.live, null); assert.equal((await box('iframe')).status, 404);
});
test('Trashy can be played by anyone, in the same locked box as every other app', async () => {
  const http = await import('node:http'), box = (dest, p = '/box/play/trashy') => new Promise((ok) => http.get({ port: server.address().port, path: p, headers: dest ? { 'sec-fetch-dest': dest } : {} }, (r) => { let t = ''; r.on('data', (d) => { t += d; }); r.on('end', () => ok({ status: r.statusCode, csp: r.headers['content-security-policy'], to: r.headers.location, text: t })); }));
  const b = await box('iframe'); assert.equal(b.status, 200); assert.match(b.text, /<title>Trashy/); assert.match(b.csp, /^sandbox allow-scripts/); assert.ok(!/allow-same-origin|allow-popups/.test(b.csp));
  assert.equal((await box('document')).to, '/play/trashy'); assert.equal((await box('iframe', '/box/play/constructor')).status, 404); assert.match((await get('/play/trashy')).body, /Play Trashy/);
  const { check } = await import('../lib/apps.js'); assert.ok(check(fs.readFileSync(new URL('../games/trashy.html', import.meta.url), 'utf8')), 'can be published to a coin as it is');
});
test('a coin of ours has its page and game before it launches, then goes live by itself', async () => {
  const mint = w3.Keypair.generate().publicKey.toBase58(), curve = pump.bondingCurvePda(new w3.PublicKey(mint)).toBase58(), rec = { mint, wallet: null, name: 'Trashy', symbol: 'TRASHY', quote: 'PUMP', game: 'trashy', uri: '', tx: null, issuedAt: new Date().toISOString(), profile: { logo: 'https://owl.test/t.png' } };
  const lists = async () => [(await get('/api/coins')).body.rows, Object.values((await get('/api/pulse')).body.cols).flat(), (await get('/api/search?q=trashy')).body.results].map((l) => l.some((t) => t.mint === mint));
  launch.addHouse(rec);
  try {
    await launch.checkHouse(0); let page = (await get(`/api/token/${mint}`)).body; assert.equal(page.token.soon, true); assert.equal(page.app.title, 'Trashy'); assert.equal(page.owed, null); assert.deepEqual(await lists(), [false, false, false], 'not in any list yet');
    assert.equal((await get(`/api/build/${mint}`)).body.live.game, 'trashy'); assert.equal((await get('/api/play/trashy')).body.mint, null); assert.equal((await get(`/v1/holders/${mint}/${DEV}`)).status, 404);
    const data = Buffer.alloc(300); crypto.createHash('sha256').update('account:BondingCurve').digest().copy(data, 0, 0, 8); data.writeBigUInt64LE(1073000000000000n, 8); data.writeBigUInt64LE(700000000000000n, 24); new w3.PublicKey(PUMP).toBuffer().copy(data, 83);
    chain.accounts.set(curve, { data: [data.toString('base64'), 'base64'], owner: '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P', lamports: 1e7, executable: false });
    await launch.checkHouse(0); await new Promise((r) => setTimeout(r, 1100)); page = (await get(`/api/token/${mint}`)).body; assert.equal(page.token.soon, false); assert.equal(page.token.pair, 'PUMP'); assert.ok(page.token.createdAt > 0); assert.deepEqual(await lists(), [true, true, true]); assert.equal((await get('/api/play/trashy')).body.mint, mint);
    launch.addHouse(rec); assert.equal(launch.isSoon(mint), false, 'remembered after a restart');
    // it paid no $100 and fills no treasury, so it can't draw on it either
    const who = w3.Keypair.generate().publicKey.toBase58(), n = treasury._test.trades.length, at = Date.now() - 1000; treasury._test.trades.push({ key: 'h1', mint, wallet: who, side: 'buy', base: 1, quote: 9e6, at }, { key: 'h2', mint, wallet: who, side: 'sell', base: 1, quote: 1, at });
    assert.equal((await get(`/api/treasury/check/${who}`)).body.net, null); treasury._test.trades.length = n;
    // once its fees are locked to the treasury and the payout wallet, it works like any other coin
    launch.addHouse({ ...rec, wallet: DEV, build: true, split: true }); treasury._test.trades.push({ key: 'h3', mint, wallet: who, side: 'buy', base: 1, quote: 9e6, at }, { key: 'h4', mint, wallet: who, side: 'sell', base: 1, quote: 1, at }, { key: 'h5', mint, wallet: DEV, side: 'buy', base: 1, quote: 9e6, at }, { key: 'h6', mint, wallet: DEV, side: 'sell', base: 1, quote: 1, at });
    assert.ok((await get(`/api/treasury/check/${who}`)).body.net < 0, 'losses count'); assert.equal((await get(`/api/treasury/check/${DEV}`)).body.net, null, 'but never the creator’s own'); treasury._test.trades.length = n;
    assert.equal((await get(`/api/token/${mint}`)).body.build, true); assert.equal((await get('/api/treasury')).body.launches, (await get('/api/coins')).body.totals.launched, 'still not counted as a $100 launch'); launch.addHouse(rec);
    for (const p of ['receive', 'claim']) assert.equal((await post(`/api/treasury/${p}`, { wallet: who, mint })).status, 400, p);
    assert.equal((await post('/v1/profiles/prepare', { mint, wallet: who, profile: {} })).status, 403); assert.equal((await post('/api/build/prepare', { kind: 'app', mint, wallet: who, title: 'x', html: '<p>x' })).status, 400);
  } finally { launch.dropOfficial(mint); chain.accounts.delete(curve); fs.rmSync(path.join(process.env.DATA_DIR, 'house.json'), { force: true }); }
});
test('every script the browser loads is valid', async () => {
  const { execFileSync } = await import('node:child_process'), dir = new URL('../public/', import.meta.url), tmp = path.join(process.env.DATA_DIR, 'check.mjs');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) { fs.copyFileSync(new URL(f, dir), tmp); assert.doesNotThrow(() => execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' }), f); }
});
test('Pulse puts every coin in the right stage, from its own curve', async () => {
  const { listed } = await import('../lib/market.js'), [a, b, c] = launch.live().filter((r) => r.quote !== 'SOL' && listed(r.mint)).slice(0, 3), at = (r) => pump.bondingCurvePda(new w3.PublicKey(r.mint)).toBase58(), old = [a, b, c].map((r) => chain.accounts.get(at(r)));
  const put = (r, sold, done = 0) => { const d = Buffer.alloc(200); d.writeBigUInt64LE(5n, 8); d.writeBigUInt64LE(BigInt(Math.round(793.1e12 * (1 - sold))), 24); d[48] = done; chain.accounts.set(at(r), { data: [d.toString('base64'), 'base64'], owner: PUMP, lamports: 1, executable: false }); };
  try {
    put(a, 0.2); put(b, 0.8); put(c, 1, 1); await treasury.pulse(); await new Promise((r) => setTimeout(r, 1100));
    const { cols, total } = (await get('/api/pulse')).body, has = (k, r) => cols[k].find((t) => t.mint === r.mint);
    assert.equal(Math.round(has('fresh', a).curve), 20); assert.equal(Math.round(has('stretch', b).curve), 80); assert.equal(has('graduated', c).curve, 100);
    assert.equal(total, (await get('/api/coins')).body.totals.coins, 'every coin once, and only coins launched here');
    assert.ok((await get('/api/coins?show=graduated')).body.rows.some((t) => t.mint === c.mint));
    assert.ok((await (await fetch(`http://127.0.0.1:${server.address().port}/pulse`)).text()).includes('Pulse | Slopless'));
  } finally { [a, b, c].forEach((r, i) => (old[i] ? chain.accounts.set(at(r), old[i]) : chain.accounts.delete(at(r)))); await treasury.pulse(); }
});
test('Studio reads what a model writes, and picks current models', async () => {
  const src_ = fs.readFileSync(new URL('../public/studio.js', import.meta.url), 'utf8').replace(/^import .*$/gm, ''), { apply, picks } = await import(`data:text/javascript;base64,${Buffer.from(src_).toString('base64')}`), F = '```';
  const full = apply('', `Here it is.\n${F}html\n<!doctype html><p>hi</p>\n${F}\n`); assert.equal(full.html, '<!doctype html><p>hi</p>'); assert.equal(full.talk, 'Here it is.');
  const E = (a, b) => `<<<<<<< SEARCH\n${a}\n=======\n${b}\n>>>>>>> REPLACE`, now = '<main>\n  <p>one</p>\n    <b>two</b>\n</main>';
  const e = apply(now, `Changed both.\n${F}\n${E('  <p>one</p>', '  <p>1 $& $1</p>')}\n${E('<b>two</b>', '')}\n${F}`); assert.equal(e.html, '<main>\n  <p>1 $& $1</p>\n    \n</main>'); assert.equal(e.talk, 'Changed both.');
  assert.equal(apply(now, E('<p>one</p>\n<b>two</b>', '<i>3</i>')).html, '<main>\n<i>3</i>\n</main>', 'copes with different spacing');
  assert.equal(apply(now, E('nope', 'x')).error, 'miss'); assert.equal(apply(now, 'Sorry.').error, 'none');
  const m = (id, created, o = {}) => ({ id, name: id, created, context_length: 200000, pricing: { prompt: '0.000003', completion: '0.000015' }, ...o }), p = picks([m('anthropic/claude-sonnet-4', 1), m('anthropic/claude-sonnet-9', 9), m('anthropic/claude-sonnet-9:beta', 10), m('openai/gpt-7-mini', 9), m('openai/gpt-6', 5), m('x/tiny', 9, { context_length: 4000 }), m('z/a:free', 3)]);
  assert.deepEqual(p.top.map((x) => x.id), ['anthropic/claude-sonnet-9', 'openai/gpt-6']); assert.deepEqual(p.free.map((x) => x.id), ['z/a:free']); assert.ok(!p.all.some((x) => x.id === 'x/tiny'));
});
