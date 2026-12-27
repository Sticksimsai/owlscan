// The $100 launch. One transaction pays the fee and creates the coin on Pump.fun,
// so a launch that fails takes no fee. The coin's metadata link contains a hash of
// its whole profile, which means the launch transaction itself signs the profile.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import * as src from './sources.js';
import * as reg from './registry.js';

const require = createRequire(import.meta.url);
const { env } = process;
export const PRICE_USD = Number(env.LAUNCH_PRICE_USD) > 0 ? Number(env.LAUNCH_PRICE_USD) : 100;
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const WALLET = ADDRESS.test(env.FEE_WALLET || '') ? env.FEE_WALLET : null;
const MAX_BUY = 50;
const bad = (m) => Object.assign(new Error(m), { status: 400 });

// Loaded on first use. The SDK is large and most visits never need it.
let kit;
const load = () => (kit ||= { w: require('@solana/web3.js'), P: require('@pump-fun/pump-sdk'), BN: require('bn.js') });

export const enabled = () => Boolean(WALLET && reg.canWrite() && env.SOLANA_RPC_URL);
export const baseUrl = (req) => (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || `https://${req.hostname}`).replace(/\/$/, '');

/* ---------- images ---------- */
const dir = (n) => { const d = path.join(reg.DIR, n); fs.mkdirSync(d, { recursive: true }); return d; };
const TYPES = [
  ['png', (b) => b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))],
  ['jpg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['gif', (b) => /^GIF8[79]a/.test(b.subarray(0, 6).toString('latin1'))],
  ['webp', (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'],
];
const MEDIA = /^[0-9a-f]{32}\.(png|jpg|gif|webp)$/;
export function saveImage(buf) {
  if (!reg.canWrite()) throw bad('Uploads open soon. Storage is still being set up.');
  if (!Buffer.isBuffer(buf) || buf.length < 32) throw bad('That file is empty.');
  const type = TYPES.find(([, is]) => is(buf))?.[0]; // trust the bytes, not the name
  if (!type) throw bad('Use a PNG, JPG, GIF or WebP image.');
  const id = `${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 32)}.${type}`;
  const file = path.join(dir('media'), id);
  if (fs.existsSync(file)) fs.utimesSync(file, new Date(), new Date()); else fs.writeFileSync(file, buf);
  return id;
}
export const mediaPath = (id) => (reg.DIR && MEDIA.test(id) ? path.join(dir('media'), id) : null);
export const metaPath = (id) => (reg.DIR && /^[0-9a-f]{32}$/.test(id) ? path.join(dir('meta'), `${id}.json`) : null);

/* ---------- price ---------- */
export async function quote() {
  const sol = (await src.jupSearch(src.SOL)).find((t) => t.id === src.SOL)?.usdPrice;
  if (!(sol > 0)) throw new Error('No SOL price right now.');
  return { usd: PRICE_USD, sol: Math.ceil((PRICE_USD / sol) * 1e4) / 1e4, solPrice: sol };
}

/* ---------- records ---------- */
// launches.jsonl is append-only. The last line for a mint wins.
const launches = new Map();
const save = (r) => { fs.appendFileSync(path.join(reg.DIR, 'launches.jsonl'), `${JSON.stringify(r)}\n`); launches.set(r.mint, r); };
if (reg.canWrite()) {
  const f = path.join(reg.DIR, 'launches.jsonl');
  if (fs.existsSync(f)) for (const l of fs.readFileSync(f, 'utf8').split('\n')) if (l) try { const r = JSON.parse(l); launches.set(r.mint, r); } catch { /* torn last line */ }
}
export const get = (mint) => launches.get(mint) || null;
export const isLive = (mint) => launches.get(mint)?.status === 'live';
export const live = () => [...launches.values()].filter((r) => r.status === 'live').sort((a, b) => b.at - a.at);
// Shaped like the market feed, so a coin has a page before any feed has seen it.
export const asToken = (r) => ({ id: r.mint, name: r.name, symbol: r.symbol, icon: r.profile.logo, decimals: 6, dev: r.wallet, launchpad: 'pump.fun', createdAt: new Date(r.at).toISOString(), totalSupply: 1e9, circSupply: 1e9, tokenProgram: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', audit: { mintAuthorityDisabled: true, freezeAuthorityDisabled: true } });

/* ---------- build ---------- */
const raw = async (keys, at) => {
  const { value, context } = await src.rpc('getMultipleAccounts', [keys.map(String), { encoding: 'base64' }]);
  const { w } = load();
  if (at) at.slot = context?.slot;
  return value.map((a) => a && { data: Buffer.from(a.data[0], 'base64'), owner: new w.PublicKey(a.owner), lamports: a.lamports, executable: a.executable });
};
async function createIxs({ w, P, BN }, { mint, owner, name, symbol, uri, buy }) {
  const base = { mint, name, symbol, uri, creator: owner, user: owner, mayhemMode: false, holderReward: false };
  if (!buy) return [await P.PUMP_SDK.createV2Instruction(base)];
  const [g, f] = await raw([P.GLOBAL_PDA, P.PUMP_FEE_CONFIG_PDA]);
  if (!g || !f) throw new Error('Pump.fun config missing');
  const global = P.PUMP_SDK.decodeGlobal(g), feeConfig = P.PUMP_SDK.decodeFeeConfig(f), solAmount = new BN(buy);
  const amount = P.getBuyTokenAmountFromSolAmount({ global, feeConfig, mintSupply: null, bondingCurve: null, amount: solAmount, quoteMint: new w.PublicKey(src.SOL) });
  return P.PUMP_SDK.createV2AndBuyInstructions({ ...base, global, amount, solAmount });
}

// A first buy makes the transaction too big unless its fixed accounts come from a
// lookup table. The first launch with a buy creates one, then freezes it so nobody
// can change it. Every later launch reuses it.
const tableFile = () => path.join(reg.DIR, 'table.txt');
async function fixedAccounts(k) {
  const sets = [];
  for (let i = 0; i < 2; i++) {
    const ixs = await createIxs(k, { mint: k.w.Keypair.generate().publicKey, owner: k.w.Keypair.generate().publicKey, name: 'x', symbol: 'X', uri: 'https://x.x', buy: 1e7 });
    const top = new Set(ixs.map((x) => String(x.programId)));
    sets.push(new Set(ixs.flatMap((x) => x.keys.map((a) => String(a.pubkey))).filter((a) => !top.has(a))));
  }
  return [...sets[0]].filter((a) => sets[1].has(a)).sort();
}
async function readTable({ w }, address, wanted) {
  if (!ADDRESS.test(address || '')) return null;
  const at = {}, [a] = await raw([address], at);
  if (!a || !a.owner.equals(w.AddressLookupTableProgram.programId)) return null;
  const t = new w.AddressLookupTableAccount({ key: new w.PublicKey(address), state: w.AddressLookupTableAccount.deserialize(a.data) });
  const have = new Set(t.state.addresses.map(String));
  // Must be frozen and hold everything we need, whoever made it.
  // A table works from the slot after it was filled.
  return t.isActive() && !(at.slot <= t.state.lastExtendedSlot) && !t.state.authority && wanted.every((x) => have.has(x)) ? t : null;
}

const pending = new Map();
const sweep = () => { for (const [id, p] of pending) if (p.until < Date.now()) pending.delete(id); };

function explain(err, logs = []) {
  const l = `${JSON.stringify(err)} ${logs.join(' ')}`;
  if (/insufficient (lamports|funds)|AccountNotFound|InsufficientFundsForRent|InsufficientFundsForFee/i.test(l)) return bad('This wallet doesn’t have enough SOL for the launch. Nothing was charged.');
  return Object.assign(new Error('Pump.fun didn’t accept this launch. Nothing was charged. Try again in a minute.'), { status: 502 });
}

export async function prepare(body, base) {
  if (!enabled()) throw bad('Launches open soon.');
  sweep();
  if (pending.size > 500) throw bad('Lots of coins are launching right now. Try again in a minute.');
  const k = load(), { w } = k;
  if (!ADDRESS.test(body.wallet || '')) throw bad('Connect a wallet first.');
  const owner = new w.PublicKey(body.wallet);
  const text = (v) => String(v ?? '').replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ').trim();
  const name = text(body.name), symbol = text(body.symbol).replace(/^\$/, '').toUpperCase();
  if (!name || Buffer.byteLength(name) > 32) throw bad('Give the coin a name of up to 32 characters.');
  if (!symbol || Buffer.byteLength(symbol) > 10 || /\s/.test(symbol)) throw bad('Give the coin a ticker of up to 10 characters, with no spaces.');
  const image = (id, what, need) => {
    if (!id && !need) return '';
    const p = mediaPath(String(id || ''));
    if (!p || !fs.existsSync(p)) throw bad(`Add ${what} image.`);
    fs.utimesSync(p, new Date(), new Date());
    return `${base}/media/${id}`;
  };
  const buySol = body.buy ? Number(body.buy) : 0;
  if (!Number.isFinite(buySol) || buySol < 0 || buySol > MAX_BUY) throw bad(`The first buy must be between 0 and ${MAX_BUY} SOL.`);
  const buy = Math.round(buySol * 1e9);

  const mintKey = w.Keypair.generate(), mint = mintKey.publicKey;
  let profile;
  try {
    profile = reg.clean({
      ...Object.fromEntries(['description', 'website', 'twitter', 'telegram', 'discord'].map((f) => [f, body[f]])),
      website: body.website || `${base}/token/${mint}`, logo: image(body.logo, 'a profile', true), banner: image(body.banner, 'a banner', false),
    });
  } catch (e) { throw bad(e.message); }

  const cost = await quote(), fee = Math.round(cost.sol * 1e9);
  const { json, hash } = metadata({ name, symbol, profile });
  const uri = `${base}/m/${hash}`;
  const [{ value: latest }, launch] = await Promise.all([src.rpc('getLatestBlockhash', [{ commitment: 'confirmed' }]), createIxs(k, { mint, owner, name, symbol, uri, buy })]);

  const compile = (ixs, units, tables) => {
    const m = new w.TransactionMessage({ payerKey: owner, recentBlockhash: latest.blockhash, instructions: [w.ComputeBudgetProgram.setComputeUnitLimit({ units }), w.ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 200_000 }), ...ixs] });
    return new w.VersionedTransaction(tables ? m.compileToV0Message(tables) : m.compileToLegacyMessage());
  };
  const b64 = (tx) => Buffer.from(tx.serialize()).toString('base64');

  let tables = null;
  if (buy) {
    const wanted = await fixedAccounts(k);
    const saved = fs.existsSync(tableFile()) ? fs.readFileSync(tableFile(), 'utf8').trim() : null;
    let table = await readTable(k, saved, wanted);
    if (!table && body.table) { table = await readTable(k, String(body.table), wanted); if (table) fs.writeFileSync(tableFile(), String(table.key)); }
    if (!table) {
      if (body.table) throw Object.assign(new Error('Setup is still landing.'), { status: 425 });
      const slot = await src.rpc('getSlot', [{ commitment: 'finalized' }]);
      const [make, address] = w.AddressLookupTableProgram.createLookupTable({ authority: owner, payer: owner, recentSlot: slot });
      const setup = [make,
        w.AddressLookupTableProgram.extendLookupTable({ payer: owner, authority: owner, lookupTable: address, addresses: wanted.map((a) => new w.PublicKey(a)) }),
        w.AddressLookupTableProgram.freezeLookupTable({ lookupTable: address, authority: owner })];
      const id = crypto.randomBytes(16).toString('hex');
      pending.set(id, { until: Date.now() + 5 * 60_000, setup: true, ixs: setup, owner: String(owner) });
      return { setup: { id, tx: b64(compile(setup, 60_000)), table: String(address) } };
    }
    tables = [table];
  }

  const ixs = [w.SystemProgram.transfer({ fromPubkey: owner, toPubkey: new w.PublicKey(WALLET), lamports: fee }), ...launch];
  // Run it against the real chain first, so nobody is asked to sign something that would fail.
  const { value: sim } = await src.rpc('simulateTransaction', [b64(compile(ixs, 1_000_000, tables)), { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed', accounts: { encoding: 'base64', addresses: [String(owner)] } }]);
  if (sim.err) { console.error('launch simulation', JSON.stringify(sim.err), (sim.logs || []).slice(-4).join(' | ')); throw explain(sim.err, sim.logs); }
  const { value: balance } = await src.rpc('getBalance', [String(owner), { commitment: 'confirmed' }]);
  const after = sim.accounts?.[0]?.lamports;

  const tx = compile(ixs, Math.min(1_400_000, Math.ceil((sim.unitsConsumed || 400_000) * 1.25) + 10_000), tables);
  const bytes = tx.serialize();
  if (bytes.length > 1232) throw bad('This launch is slightly too large for Solana. Shorten the name or skip the first buy.');
  fs.writeFileSync(metaPath(hash), json);
  const id = crypto.randomBytes(16).toString('hex');
  pending.set(id, { until: Date.now() + 5 * 60_000, mintKey, ixs, tables, owner: String(owner), rec: { mint: String(mint), wallet: String(owner), name, symbol, uri, profile, buy: buySol, feeSol: cost.sol, feeUsd: cost.usd } });
  return { id, mint: String(mint), tx: Buffer.from(bytes).toString('base64'), feeSol: cost.sol, buySol, totalSol: after == null ? null : Math.max(0, balance - after) / 1e9 };
}

// Same input, same bytes: the hash in the link proves the contents.
export function metadata({ name, symbol, profile: p }) {
  const json = JSON.stringify({ name, symbol, description: p.description || '', image: p.logo, banner: p.banner || '', website: p.website || '', twitter: p.twitter || '', telegram: p.telegram || '', discord: p.discord || '', showName: true });
  return { json, hash: crypto.createHash('sha256').update(json).digest('hex').slice(0, 32) };
}

/* ---------- send ---------- */
const same = (a, b) => a.programId.equals(b.programId) && Buffer.from(a.data).equals(Buffer.from(b.data)) && a.keys.length === b.keys.length && a.keys.every((x, i) => x.pubkey.equals(b.keys[i].pubkey));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function submit({ id, tx }) {
  sweep();
  const p = pending.get(String(id)), again = () => src.rpc('sendTransaction', [String(tx), { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 5 }]);
  if (!p) throw bad('This launch expired. Press launch again. Nothing was charged.');
  const { w } = load();
  let t, got;
  try {
    t = w.VersionedTransaction.deserialize(Buffer.from(String(tx), 'base64'));
    got = w.TransactionMessage.decompile(t.message, { addressLookupTableAccounts: p.tables || [] });
  } catch { throw bad('Your wallet sent back something we couldn’t read. Nothing was charged.'); }
  // Wallets may add their own guard instructions, but ours must all be there, untouched and in order.
  let i = 0; for (const x of got.instructions) if (i < p.ixs.length && same(x, p.ixs[i])) i++;
  if (i < p.ixs.length || String(got.payerKey) !== p.owner) throw bad('The signed launch doesn’t match what you filled in. Nothing was charged.');
  if (p.setup) { pending.delete(String(id)); try { await again(); } catch (e) { throw explain(e.message); } return { setup: true }; }
  try { t.sign([p.mintKey]); } catch { throw bad('Your wallet changed the launch in a way we can’t complete. Nothing was charged.'); }
  if (!t.signatures[0]?.some(Boolean)) throw bad('Your wallet didn’t sign the launch. Nothing was charged.');
  pending.delete(String(id));

  const signature = encode58(t.signatures[0]), wire = Buffer.from(t.serialize()).toString('base64');
  // Written down before it is sent, so a restart can never lose a paid launch.
  const rec = { ...p.rec, tx: signature, at: Date.now(), status: 'sent' };
  save(rec);
  const send = (skip) => src.rpc('sendTransaction', [wire, { encoding: 'base64', skipPreflight: skip, preflightCommitment: 'confirmed', maxRetries: 3 }]);
  try { await send(false); } catch (e) {
    // The node may have taken it even though the reply was lost. Only a clear refusal counts as failed.
    // The record stays open either way and the chain decides, so a charge can't go missing.
    if (!/already been processed/i.test(e.message) && /simulation failed|insufficient|blockhash not found|signature verification/i.test(e.message)) throw explain(e.message);
  }
  for (let n = 0; n < 25; n++) {
    await wait(env.NODE_ENV === 'test' ? 1 : n < 6 ? 500 : 1200);
    const s = await settle(rec); if (s !== 'sent') return { mint: rec.mint, status: s, tx: signature };
    if (n % 3 === 2) send(true).catch(() => {});
  }
  return { mint: rec.mint, status: 'sent', tx: signature };
}
async function settle(rec) {
  let s;
  try { s = (await src.rpc('getSignatureStatuses', [[rec.tx], { searchTransactionHistory: true }])).value[0]; } catch { return 'sent'; }
  let status = 'sent';
  if (s?.err) status = 'failed';
  else if (s && ['confirmed', 'finalized'].includes(s.confirmationStatus)) status = 'live';
  else if (!s && Date.now() - rec.at > 5 * 60_000) {
    // Its blockhash is long dead. Look for the coin itself before giving up on it.
    try { status = (await raw([rec.mint]))[0] ? 'live' : 'failed'; } catch { return 'sent'; }
  }
  if (status !== 'sent' && get(rec.mint)?.status !== status) {
    const done = { ...rec, status }; save(done);
    if (status === 'live') reg.addLaunch(done);
  }
  return status;
}
const encode58 = (b) => require('bs58').encode(b);

export function startLoops() {
  const loop = async () => {
    for (const r of [...launches.values()].filter((x) => x.status === 'sent')) await settle(r);
  };
  setInterval(loop, 20_000).unref(); loop();
  // Drop images and metadata that never became a coin.
  setInterval(() => {
    if (!reg.canWrite()) return;
    const used = [...launches.values()].filter((r) => r.status !== 'failed').map((r) => JSON.stringify(r)).join();
    for (const d of ['media', 'meta']) for (const f of fs.readdirSync(dir(d))) {
      const p = path.join(dir(d), f);
      if (Date.now() - fs.statSync(p).mtimeMs > 24 * 3600e3 && !used.includes(f.replace('.json', '')) && !reg.mentions(f)) fs.unlinkSync(p);
    }
  }, 3600e3).unref();
}
