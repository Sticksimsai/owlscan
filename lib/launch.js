// The $100 launch. One transaction pays the treasury, creates the coin on Pump.fun
// paired with $PUMP or a stock token at a 1% creator fee, and locks half of that fee to the treasury and half to
// the payout wallet, which pays creators. If the creator wants a dev buy of up to 3%, it happens in that same
// transaction, so nobody can get in between. A launch that fails takes no fee. The coin's metadata link contains a hash of
// its whole profile, which means the launch transaction itself signs the profile.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import * as src from './sources.js';
import * as reg from './registry.js';
import * as vanity from './vanity.js';
import * as pairs from './pairs.js';
import { site } from './site.js';
import { cached } from './http.js';
import { SOCIAL } from '../public/links.js';

const require = createRequire(import.meta.url);
const { env } = process;
export const PRICE_USD = Number(env.LAUNCH_PRICE_USD) > 0 ? Number(env.LAUNCH_PRICE_USD) : 100;
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const TREASURY = [env.TREASURY_WALLET, env.FEE_WALLET].find((a) => ADDRESS.test(a || '')) || null;
export const PUMP = 'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn';
export const FEE_BPS = 100, DEV_MAX_BPS = 300;
// The payout wallet collects the half of every coin's fees that goes to its creator, then its pool.
// The server holds this one key so creators can be paid the moment they ask. It is never the
// treasury's key, and that wallet never holds refund money.
const secret = (() => {
  const s = (env.PAYOUT_KEY || '').trim(); if (!s) return null;
  try { const b = Uint8Array.from(s.startsWith('[') ? JSON.parse(s) : require('bs58').decode(s)); if (b.length === 64) {
    // The key has to really control the address it claims, or fees would be locked to a wallet nobody can use.
    const pub = crypto.createPublicKey(crypto.createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), b.slice(0, 32)]), format: 'der', type: 'pkcs8' })).export({ format: 'der', type: 'spki' }).subarray(-32);
    if (pub.equals(Buffer.from(b.slice(32)))) return b;
  } } catch { /* said below, without the key */ }
  console.error('PAYOUT_KEY isn’t a Solana private key, so launches stay off.'); return null;
})();
export const PAYOUT = secret && require('bs58').encode(secret.slice(32));
if (PAYOUT && PAYOUT === TREASURY) console.error('PAYOUT_KEY must be a different wallet from the treasury, so launches stay off.');
export const payer = () => load().w.Keypair.fromSecretKey(secret); // checks the two halves of the key match
const bad = (m) => Object.assign(new Error(m), { status: 400 });

// Loaded on first use. The SDK is large and most visits never need it.
let kit;
export const load = () => (kit ||= { w: require('@solana/web3.js'), P: require('@pump-fun/pump-sdk'), BN: require('bn.js') });

export const enabled = () => Boolean(TREASURY && PAYOUT && PAYOUT !== TREASURY && reg.canWrite() && env.SOLANA_RPC_URL);
export const baseUrl = (req) => site() || `https://${req.hostname}`;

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
export const metaPath = (id) => (reg.DIR && /^[\w-]{20}$/.test(id) ? path.join(dir('meta'), `${id}.json`) : null);

/* ---------- price ---------- */
export async function quote() {
  const { sol } = await src.usdPrices();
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
// Our own main coin. It was launched straight on Pump.fun, so it paid no launch fee here and its
// fees aren't split by us. It gets a page, and losses on it count towards refunds. Nothing more.
export const OFFICIAL = {
  mint: 'G6PTsJo7EjJysfRkUgwBRpixLRUCSa4QSosPhZ2Apump', wallet: '4EfPQuujdeoLjuBFZvEQn11TFUvGVHezc8BKcRpsRcet', name: 'Slopless', symbol: 'SLOPLESS', quote: 'PUMP',
  uri: '', tx: null, at: Date.parse('2026-12-30T01:04:00Z'), status: 'live', feeSol: 0, feeUsd: 0, official: true,
  profile: { description: 'The coin behind Slopless, where launching a coin costs $100 so slop stays out.', logo: `${site()}/icon.png`, banner: `${site()}/slopless.png`, website: `${site()}/`, twitter: 'https://x.com/SloplessFun' },
};
export const addOfficial = (r) => { launches.set(r.mint, r); reg.seed(r); };
// Coins of our own that launch somewhere else, at an address we made beforehand. The page is ready early
// and says so. Once the coin exists on the chain it becomes a normal page by itself. Like the main coin,
// they paid no launch fee here. `split` means their fees are locked half to the treasury and half to the payout
// wallet, read from the chain after launch. Then they work like any coin launched here. Without it, losses on
// them don't draw on the treasury and there's nothing to pay out.
const HOUSE = [{
  mint: '5eNdPJv3Mx5s6X7JzA5eWwZjPiQT7eKhLMJPx69HsLop', wallet: 'J7oFrY4cuTGytD5r5nnUiEHM8BhJDcR3ifcgYCoJfrET', name: 'Trashy', symbol: 'TRASHY', quote: 'PUMP', game: 'trashy', build: true, split: true, uri: '', tx: null, issuedAt: '2026-12-30T13:45:00Z',
  profile: { description: 'A bin with a job. Bin the slop, let the good coins land. Play it right here.', logo: `${site()}/trashy.png`, banner: `${site()}/trashy-banner.png`, website: `${site()}/token/5eNdPJv3Mx5s6X7JzA5eWwZjPiQT7eKhLMJPx69HsLop`, twitter: 'https://x.com/SloplessFun' },
}];
const houseFile = () => path.join(reg.DIR, 'house.json');
const houseSeen = () => { try { return JSON.parse(fs.readFileSync(houseFile(), 'utf8')); } catch { return {}; } };
export function addHouse(r) { const s = reg.canWrite() ? houseSeen()[r.mint] : null; launches.set(r.mint, { feeSol: 0, feeUsd: 0, ...r, house: true, at: s?.at ?? null, quote: s?.quote || r.quote, status: s ? 'live' : 'soon' }); reg.seed(r); }
export const isSoon = (mint) => launches.get(mint)?.status === 'soon';
export const houseGame = (id) => [...launches.values()].find((r) => r.house && r.game === id && !reg.isHidden(r.mint)) || null;
export const isHouse = (mint) => Boolean(launches.get(mint)?.house);
// Looks for our waiting coins on the chain. The pair and the launch time are read from the coin itself.
let looked = 0;
export async function checkHouse(gap = 3000) {
  const soon = [...launches.values()].filter((r) => r.status === 'soon'); if (!soon.length || Date.now() - looked < gap) return;
  looked = Date.now(); const { w, P } = load(), at = soon.map((r) => P.bondingCurvePda(new w.PublicKey(r.mint))), got = await raw(at);
  for (const [i, r] of soon.entries()) {
    if (!got[i]) continue;
    const q = String(P.PUMP_SDK.decodeBondingCurve(got[i]).quoteMint), first = await src.rpc('getSignaturesForAddress', [String(at[i]), { limit: 1000, commitment: 'confirmed' }]).catch(() => []);
    const seen = { at: (first.at(-1)?.blockTime || Math.floor(Date.now() / 1000)) * 1000, quote: pairs.PAIRS.find((p) => p.mint === q)?.id || 'SOL' };
    launches.set(r.mint, { ...r, ...seen, status: 'live' }); console.log('house coin is live', r.symbol, seen.quote);
    if (reg.canWrite()) fs.writeFileSync(houseFile(), JSON.stringify({ ...houseSeen(), [r.mint]: seen }));
  }
}
export const dropOfficial = (mint) => launches.delete(mint); // tests only
if (env.NODE_ENV !== 'test') { addOfficial(OFFICIAL); HOUSE.forEach(addHouse); }
// The site started over at this moment. Coins launched before it are off every page and list. Their
// records stay on disk, but trades in them no longer count towards anyone's losses.
export const CLEARED = Number(env.CLEARED_BEFORE ?? Date.parse('2026-12-29T23:45:00Z'));
if (env.NODE_ENV !== 'test') for (const r of launches.values()) if (!r.official && !r.house && r.at < CLEARED) reg.conceal(r.mint);
export const isCleared = (mint) => !launches.has(mint) || (env.NODE_ENV !== 'test' && !launches.get(mint).official && !launches.get(mint).house && launches.get(mint).at < CLEARED);
export const isOfficial = (mint) => Boolean(launches.get(mint)?.official);
export const noSplit = (mint) => isOfficial(mint) || (isHouse(mint) && !launches.get(mint).split); // its fees never come through us
export const elsewhere = (mint) => isOfficial(mint) || isHouse(mint); // paid no $100 here
export const get = (mint) => launches.get(mint) || null;
export const pairOf = (mint) => pairs.pair(launches.get(mint)?.quote); // coins from before pairs existed are all on PUMP
export const isLive = (mint) => launches.get(mint)?.status === 'live';
export const live = () => [...launches.values()].filter((r) => r.status === 'live').sort((a, b) => b.at - a.at);
// Shaped like the market feed, so a coin has a page before any feed has seen it.
export const asToken = (r) => ({ id: r.mint, name: r.name, symbol: r.symbol, icon: r.profile.logo, decimals: 6, dev: r.wallet, launchpad: 'pump.fun', createdAt: r.at ? new Date(r.at).toISOString() : null, totalSupply: 1e9, circSupply: 1e9, tokenProgram: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', audit: { mintAuthorityDisabled: true, freezeAuthorityDisabled: true } });

/* ---------- build ---------- */
export const raw = async (keys, at) => {
  const { value, context } = await src.rpc('getMultipleAccounts', [keys.map(String), { encoding: 'base64' }]);
  const { w } = load();
  if (at) at.slot = context?.slot;
  return value.map((a) => a && { data: Buffer.from(a.data[0], 'base64'), owner: new w.PublicKey(a.owner), lamports: a.lamports, executable: a.executable });
};
// What every coin gets: the pair its creator chose, a 1% creator fee, and that fee split for good
// between the treasury (refunds) and the payout wallet (the creator, then the coin's pool).
// Pump.fun only lets a coin's split be set once, so sending the creator's half to the pool after
// graduation means that half has to pass through a wallet of ours (lib/treasury.js).
// The dev buy comes last: Pump.fun won't lock the split on a curve that already holds fees.
async function createIxs({ w, P, BN }, { mint, owner, name, symbol, uri, pair, dev }) {
  const T = require('@solana/spl-token'), quoteMint = new w.PublicKey(pair.mint), quoteTokenProgram = pair.program, treasury = new w.PublicKey(TREASURY);
  const vault = P.creatorVaultPda(P.feeSharingConfigPda(mint));
  return [
    await P.PUMP_SDK.createV2Instruction({ mint, name, symbol, uri, creator: owner, user: owner, mayhemMode: false, holderReward: false, quoteMint, quoteTokenProgram, creatorFeeBps: new BN(FEE_BPS) }),
    await P.PUMP_SDK.createFeeSharingConfig({ creator: owner, mint, pool: null }),
    // Locking the split first pays out whatever the coin's fee vault owes its creator, in the pair token. Pump.fun
    // refuses if the vault has no account for it, and a new coin's never does, so open it here.
    T.createAssociatedTokenAccountIdempotentInstruction(owner, T.getAssociatedTokenAddressSync(quoteMint, vault, true, quoteTokenProgram), vault, quoteMint, quoteTokenProgram),
    await P.PUMP_SDK.updateFeeSharesV2({ authority: owner, mint, currentShareholders: [owner], newShareholders: [{ address: treasury, shareBps: 5000 }, { address: new w.PublicKey(PAYOUT), shareBps: 5000 }], quoteMint, quoteTokenProgram, bondingCurveComplete: false }),
    ...(dev ? [
      T.createAssociatedTokenAccountIdempotentInstruction(owner, T.getAssociatedTokenAddressSync(mint, owner, true, T.TOKEN_2022_PROGRAM_ID), owner, mint, T.TOKEN_2022_PROGRAM_ID),
      await P.PUMP_SDK.getBuyV3InstructionRaw({ user: owner, mint, amount: dev.tokens, quoteAmount: dev.cap, tokenProgram: T.TOKEN_2022_PROGRAM_ID, quoteMint, quoteTokenProgram }),
    ] : []),
  ];
}
let terms = { at: 0 };
// Pump.fun can switch custom creator fees off. If it does, stop rather than launch on other terms.
async function checkTerms(k, id = 'PUMP') {
  await readTerms(k);
  const p = await pairs.ready(id), { global, control } = terms;
  if (!global.creatorFeeConfigurable || global.maxConfigurableCreatorFeeBps.ltn(FEE_BPS) || global.whitelistedQuoteMints?.some((x) => String(x) === p.mint) || (p.id !== 'PUMP' && !control?.mints.some((x) => String(x.mint) === p.mint))) throw bad(`Pump.fun isn’t accepting 1% coins paired with ${p.symbol} right now. Nothing was charged.`);
  return p;
}
async function readTerms({ P }) {
  if (Date.now() - terms.at < 5 * 60_000) return;
  const [g, q, f] = await raw([P.GLOBAL_PDA, P.QUOTE_CONTROL_PDA, P.PUMP_FEE_CONFIG_PDA]);
  if (!g) throw new Error('Pump.fun config missing');
  terms = { at: Date.now(), global: P.PUMP_SDK.decodeGlobal(g), control: q && P.PUMP_SDK.decodeQuoteControl(q), fees: f && P.PUMP_SDK.decodeFeeConfig(f) };
}

/* ---------- dev buy ---------- */
// What a share of the supply costs as the coin's very first buy, in the pair token with fees.
function devBuy({ w, P, BN }, bps, pair) {
  const { global, control, fees } = terms;
  if (!control || !fees) throw bad('Dev buys aren’t available right now. You can still launch without one.');
  const curve = { ...P.newBondingCurve(global, new w.PublicKey(pair.mint), control, new BN(FEE_BPS)), isMayhemMode: false, creator: new w.PublicKey(TREASURY) };
  const supply = global.tokenTotalSupply, tokens = supply.muln(bps).divn(10_000);
  const cost = P.getBuyV3QuoteAmountFromTokenAmount({ global, feeConfig: fees, mintSupply: supply, bondingCurve: curve, amount: tokens, curveBaseTokenBalance: supply });
  if (cost.lten(0)) throw bad('Dev buys aren’t available right now. You can still launch without one.');
  return { bps, tokens, cost, cap: cost.muln(101).divn(100) }; // only the real cost is taken, never the cap
}
const pairAccount = async ({ w }, owner, pair) => (await raw([require('@solana/spl-token').getAssociatedTokenAddressSync(new w.PublicKey(pair.mint), owner, true, pair.program)]))[0];
export const pairPrice = async (id) => (id === 'PUMP' ? (await src.usdPrices()).pump : (await pairs.rates([id]))[id]);
// Prices for the slider, one for each tenth of a percent.
export async function devQuote(id = 'PUMP') {
  if (!TREASURY) return null;
  const k = load(), pair = await checkTerms(k, id);
  const [usd, { solPrice }] = await Promise.all([pairPrice(id), quote()]);
  return { max: DEV_MAX_BPS / 100, sol: Array.from({ length: DEV_MAX_BPS / 10 }, (_, i) => Math.ceil((Number(devBuy(k, (i + 1) * 10, pair).cost) / 10 ** pair.decimals) * (usd / solPrice) * 1e4) / 1e4) };
}
// Every pair, and whether Pump.fun takes it right now.
export const pairList = () => cached('pairs', 30_000, () => Promise.all(pairs.PAIRS.map(async ({ id, symbol, name, issuer, icon }) => {
  let open = false, dev = null;
  if (TREASURY) { try { await checkTerms(load(), id); open = true; } catch { /* shown as closed */ } if (open) dev = await devQuote(id).catch(() => null); }
  return { id, symbol, name, issuer: issuer || null, icon, open, dev };
})));

// The launch only fits if its fixed accounts come from a lookup table. The very first
// launch creates one, then freezes it so nobody can change it. Every later launch reuses it.
const tableFile = (id = 'PUMP') => path.join(reg.DIR, id === 'PUMP' ? 'table.txt' : `table-${id}.txt`);
const savedTable = (id) => (fs.existsSync(tableFile(id)) ? fs.readFileSync(tableFile(id), 'utf8').trim() : null);
async function fixedAccounts(k, pair) {
  const sets = [];
  const dev = { tokens: new k.BN(1), cap: new k.BN(1) };
  for (let i = 0; i < 4; i++) {
    const ixs = await createIxs(k, { dev: i > 1 ? dev : null, mint: k.w.Keypair.generate().publicKey, owner: k.w.Keypair.generate().publicKey, name: 'x', symbol: 'X', uri: 'https://x.x', pair });
    const top = new Set(ixs.map((x) => String(x.programId)));
    sets.push(new Set([...ixs.flatMap((x) => x.keys.map((a) => String(a.pubkey))), TREASURY].filter((a) => !top.has(a))));
  }
  // With and without a dev buy, so one table serves both.
  return [...new Set([0, 2].flatMap((i) => [...sets[i]].filter((a) => sets[i + 1].has(a))))].sort();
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
  const bps = Math.round(Number(body.dev || 0) * 100);
  if (!(bps >= 0 && bps <= DEV_MAX_BPS)) throw bad('A dev buy can be up to 3%.');
  const image = (id, what, need) => {
    if (!id && !need) return '';
    const p = mediaPath(String(id || ''));
    if (!p || !fs.existsSync(p)) throw bad(`Add ${what} image.`);
    fs.utimesSync(p, new Date(), new Date());
    return `${base}/media/${id}`;
  };
  const pairId = body.pair || 'PUMP';
  if (!pairs.known(pairId)) throw bad('Pick a pair from the list.');
  const pair = await checkTerms(k, pairId);
  const mintKey = await vanity.take(), mint = new w.PublicKey(mintKey.address); // ends in sLop
  let profile;
  try {
    profile = reg.clean({
      ...Object.fromEntries(['description', ...SOCIAL].map((f) => [f, body[f]])),
      website: `${base}/token/${mint}`, logo: image(body.logo, 'a profile', true), banner: image(body.banner, 'a banner', false),
    });
  } catch (e) { throw bad(e.message); }

  const cost = await quote(), fee = Math.round(cost.sol * 1e9);
  const build = body.build === true; // their half of the fees stays theirs after graduation (lib/build.js)
  const { json, hash } = metadata({ name, symbol, profile, build });
  const uri = `${base}/m/${hash}`;
  const dev = bps ? devBuy(k, bps, pair) : null;
  const [{ value: latest }, launch] = await Promise.all([src.rpc('getLatestBlockhash', [{ commitment: 'confirmed' }]), createIxs(k, { mint, owner, name, symbol, uri, pair, dev })]);

  const compile = (ixs, units, tables) => {
    const m = new w.TransactionMessage({ payerKey: owner, recentBlockhash: latest.blockhash, instructions: [...(units ? [w.ComputeBudgetProgram.setComputeUnitLimit({ units })] : []), ...(units == null ? [] : [w.ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 200_000 })]), ...ixs] });
    return new w.VersionedTransaction(tables ? m.compileToV0Message(tables) : m.compileToLegacyMessage());
  };
  const b64 = (tx) => Buffer.from(tx.serialize()).toString('base64');

  let tables;
  const size = (tx) => { try { return tx.serialize().length; } catch { return Infinity; } };
  // The compute limit and priority fee help a launch land, but it works without them. Drop them, in that
  // order, when those few bytes decide whether a dev buy fits.
  const pack = (list, units) => { let t; for (const u of dev && units <= 1_000_000 ? [units, 0, null] : [units]) { t = compile(list, u, tables); if (size(t) <= 1232) break; } return t; };
  const run = async (list) => {
    const { value: sim } = await src.rpc('simulateTransaction', [b64(pack(list, 1_000_000)), { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed', accounts: { encoding: 'base64', addresses: [String(owner)] } }]);
    if (sim.err) { console.error('launch simulation', JSON.stringify(sim.err), (sim.logs || []).filter((l) => !/consumed|invoke|success/.test(l)).slice(-8).join(' | ')); throw explain(sim.err, sim.logs); }
    return sim;
  };
  const ixs = [w.SystemProgram.transfer({ fromPubkey: owner, toPubkey: new w.PublicKey(TREASURY), lamports: fee }), ...launch];
  {
    const wanted = await fixedAccounts(k, pair);
    let table = await readTable(k, savedTable(pair.id), wanted);
    // Most of the accounts are the same for every pair, so PUMP's table is often enough by itself.
    if (!table && pair.id !== 'PUMP') { const shared = await readTable(k, savedTable('PUMP'), []); if (shared) { tables = [shared]; if (size(pack(ixs, 1_000_000)) <= 1232) table = shared; } }
    if (!table && body.table) { table = await readTable(k, String(body.table), wanted); if (table) fs.writeFileSync(tableFile(pair.id), String(table.key)); }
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
  // Run it against the real chain first, so nobody is asked to sign something that would fail.
  const over = size(pack(ixs, 1_000_000)) - 1232;
  if (over > 0) throw bad(dev ? `With a dev buy, there’s less room for the name. Take ${over === Infinity ? 'a few' : over} character${over === 1 ? '' : 's'} off the name or ticker.` : 'This launch is slightly too large for Solana. Shorten the name.');
  const { value: balance } = await src.rpc('getBalance', [String(owner), { commitment: 'confirmed' }]);
  if (dev) {
    const swap = await topUp({ k, owner, dev, pair, balance, cost, swapped: body.swapped === true, launchOnly: () => run(ixs.slice(0, -2)) });
    if (swap) return { swap };
  }
  const sim = await run(ixs);
  const after = sim.accounts?.[0]?.lamports;

  const bytes = pack(ixs, Math.min(1_400_000, Math.ceil((sim.unitsConsumed || 400_000) * 1.25) + 10_000)).serialize();
  if (bytes.length > 1232) throw bad('This launch is slightly too large for Solana. Shorten the name.');
  fs.writeFileSync(metaPath(hash), json);
  const id = crypto.randomBytes(16).toString('hex');
  pending.set(id, { until: Date.now() + 5 * 60_000, mintKey, ixs, tables, owner: String(owner), rec: { mint: String(mint), wallet: String(owner), name, symbol, quote: pair.id, uri, profile, feeSol: cost.sol, feeUsd: cost.usd, ...(build ? { build } : {}), ...(dev ? { devPct: bps / 100 } : {}) } });
  return { id, mint: String(mint), tx: Buffer.from(bytes).toString('base64'), feeSol: cost.sol, totalSol: after == null ? null : Math.max(0, balance - after) / 1e9, devPay: dev ? Number(dev.cost) / 10 ** pair.decimals : null, symbol: pair.symbol };
}

// A dev buy is paid in the pair token. If the wallet is short, this returns a swap from SOL to sign first.
async function topUp({ k: { w }, owner, dev, pair, balance, cost, swapped, launchOnly }) {
  const acc = await pairAccount({ w }, owner, pair);
  const short = Number(dev.cap) - (acc ? Number(acc.data.readBigUInt64LE(64)) : 0);
  if (short <= 0) return null;
  if (swapped) throw Object.assign(new Error('The swap is still landing.'), { status: 425 });
  // Make sure the launch itself works before anyone swaps for it.
  const sim = await launchOnly(), spend = sim.accounts?.[0]?.lamports == null ? cost.sol * 1e9 : balance - sim.accounts[0].lamports;
  let lamports = Math.ceil((short / 10 ** pair.decimals) * (await pairPrice(pair.id) / cost.solPrice) * 1.02 * 1e9), s;
  for (let i = 0; i < 3; i++) {
    s = await src.swapFromSol(String(owner), pair.mint, lamports);
    if (s.least >= short) break;
    lamports = Math.ceil(lamports * (short / s.least) * 1.005);
  }
  if (s.least < short) throw bad('We couldn’t get a good price for the dev buy. Nothing was charged. Try again in a minute.');
  if (balance < lamports + spend + 0.01e9) throw bad(`This wallet needs about ${((lamports + spend + 0.01e9) / 1e9).toFixed(2)} SOL for the launch and dev buy. Nothing was charged.`);
  let payer; try { payer = String(w.VersionedTransaction.deserialize(Buffer.from(s.tx, 'base64')).message.staticAccountKeys[0]); } catch { /* unreadable */ }
  if (payer !== String(owner)) throw new Error('Unexpected swap');
  const { value: test } = await src.rpc('simulateTransaction', [s.tx, { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed' }]);
  if (test.err) { console.error('swap simulation', JSON.stringify(test.err)); throw bad('The swap for your dev buy wouldn’t go through right now. Nothing was charged. Try again in a minute.'); }
  const id = crypto.randomBytes(16).toString('hex');
  pending.set(id, { until: Date.now() + 5 * 60_000, swap: true, ixs: [], owner: String(owner) });
  return { id, tx: s.tx, sol: lamports / 1e9, symbol: pair.symbol };
}

// Same input, same bytes: the hash in the link proves the contents.
export function metadata({ name, symbol, profile: p, build }) {
  const json = reg.metaJson({ name, symbol, profile: p, build });
  return { json, hash: crypto.createHash('sha256').update(json).digest('base64url').slice(0, 20) };
}

/* ---------- send ---------- */
export const same = (a, b) => a.programId.equals(b.programId) && Buffer.from(a.data).equals(Buffer.from(b.data)) && a.keys.length === b.keys.length && a.keys.every((x, i) => x.pubkey.equals(b.keys[i].pubkey));
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function submit({ id, tx }) {
  sweep();
  const p = pending.get(String(id)), again = () => src.rpc('sendTransaction', [String(tx), { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 5 }]);
  if (!p) throw bad('This launch expired. Press launch again. Nothing was charged.');
  const { w } = load();
  let t, got;
  if (p.swap) return sendSwap(w, String(id), p, String(tx), again);
  try {
    t = w.VersionedTransaction.deserialize(Buffer.from(String(tx), 'base64'));
    got = w.TransactionMessage.decompile(t.message, { addressLookupTableAccounts: p.tables || [] });
  } catch { throw bad('Your wallet sent back something we couldn’t read. Nothing was charged.'); }
  // Wallets may add their own guard instructions, but ours must all be there, untouched and in order.
  let i = 0; for (const x of got.instructions) if (i < p.ixs.length && same(x, p.ixs[i])) i++;
  if (i < p.ixs.length || String(got.payerKey) !== p.owner) throw bad('The signed launch doesn’t match what you filled in. Nothing was charged.');
  if (p.setup) { pending.delete(String(id)); try { await again(); } catch (e) { throw explain(e.message); } return { setup: true }; }
  try { t.addSignature(new w.PublicKey(p.mintKey.address), p.mintKey.sign(t.message.serialize())); } catch { throw bad('Your wallet changed the launch in a way we can’t complete. Nothing was charged.'); }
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
async function sendSwap(w, id, p, tx, again) {
  let t; try { t = w.VersionedTransaction.deserialize(Buffer.from(tx, 'base64')); } catch { /* unreadable */ }
  if (!t || String(t.message.staticAccountKeys[0]) !== p.owner || !t.signatures[0]?.some(Boolean)) throw bad('Your wallet didn’t sign the swap. Nothing was charged.');
  pending.delete(id);
  const failed = () => bad('The swap didn’t go through, so nothing was launched and the launch fee wasn’t charged. Try again.');
  try { await again(); } catch (e) { if (/simulation failed|insufficient|blockhash not found|signature verification/i.test(e.message)) throw failed(); }
  for (let n = 0; n < 20; n++) {
    await wait(env.NODE_ENV === 'test' ? 1 : 800);
    let s; try { s = (await src.rpc('getSignatureStatuses', [[encode58(t.signatures[0])]])).value[0]; } catch { continue; }
    if (s?.err) throw failed();
    if (s && ['confirmed', 'finalized'].includes(s.confirmationStatus)) break;
    if (n % 4 === 3) again().catch(() => {});
  }
  return { swap: true };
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
    if (status === 'live') { reg.addLaunch(done); checkSplit(done.mint).catch(() => {}); }
  }
  return status;
}
// Read back from the chain, so the site only says the split is locked when it is.
const splits = new Map();
export async function checkSplit(mint) {
  if (splits.get(mint)) return splits.get(mint);
  const { w, P } = load(), [a] = await raw([P.feeSharingConfigPda(new w.PublicKey(mint))]);
  if (!a) return null;
  const c = P.PUMP_SDK.decodeSharingConfig(a);
  const of = (a) => c.shareholders.find((s) => String(s.address) === a)?.shareBps ?? 0, out = { payout: of(PAYOUT), treasury: c.shareholders.find((s) => String(s.address) === TREASURY)?.shareBps ?? 0, locked: !P.isSharingConfigEditable({ sharingConfig: c }) };
  splits.set(mint, out);
  return out;
}
export const encode58 = (b) => require('bs58').encode(b);

// A full launch, run against the real chain but never signed or sent, so a change on Pump.fun's
// side shows up in the logs before it shows up for someone launching.
export async function selfTest() {
  if (!enabled()) return;
  const k = load(), { w } = k, pump = await checkTerms(k);
  const table = await readTable(k, savedTable('PUMP'), []);
  if (!table) return console.log('launch check: waiting for the first launch to set up its lookup table');
  // Any funded wallet will do, since nothing is signed. Validators hold SOL and rarely $PUMP; exchanges hold both.
  const nodes = ((await src.rpc('getVoteAccounts', [{ commitment: 'finalized' }]).catch(() => null))?.current || []).sort((a, b) => b.activatedStake - a.activatedStake).slice(0, 60).map((v) => v.nodePubkey);
  const wallets = [...new Set(['5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9', '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM', 'AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2', '2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm', 'H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS', ...nodes])];
  const found = await raw(wallets), T = require('@solana/spl-token');
  const rich = wallets.filter((_, i) => found[i]?.lamports > 3e9 && found[i].owner.equals(w.SystemProgram.programId) && !found[i].data.length);
  const accs = rich.length ? await raw(rich.map((a) => T.getAssociatedTokenAddressSync(new w.PublicKey(PUMP), new w.PublicKey(a), true, pump.program))) : [];
  const without = rich.find((_, i) => !accs[i]), dev = devBuy(k, DEV_MAX_BPS, pump);
  const holder = rich.find((_, i) => accs[i] && accs[i].data.readBigUInt64LE(64) > BigInt(String(dev.cap)));
  const fee = Math.round((await quote()).sol * 1e9), { value: latest } = await src.rpc('getLatestBlockhash', [{ commitment: 'confirmed' }]);
  const cases = [['new wallet', without, {}], ['wallet with $PUMP', holder, {}], ['3% dev buy, longest name', holder, { dev, name: 'x'.repeat(32), symbol: 'X'.repeat(10) }]];
  for (const { id } of pairs.PAIRS.slice(1)) try {
    const pair = await checkTerms(k, id), buy = devBuy(k, DEV_MAX_BPS, pair);
    cases.push([`${pair.symbol} pair`, without, { pair }]);
    const own = await raw((await src.rpc('getTokenLargestAccounts', [pair.mint])).value.map((a) => a.address)), big = own.filter((a) => a && a.data.readBigUInt64LE(64) > BigInt(String(buy.cap))).map((a) => String(new w.PublicKey(a.data.subarray(32, 64)))), who = big.length ? await raw(big) : [];
    cases.push([`${pair.symbol} pair, 3% dev buy`, big.find((_, i) => who[i]?.lamports > 3e9 && who[i].owner.equals(w.SystemProgram.programId) && !who[i].data.length), { pair, dev: buy }]);
  } catch (e) { console.log(`launch check, ${id} pair: ${e.message}`); }
  for (const [label, address, opts] of cases) try {
    if (!address) { console.log(`launch check, ${label}: no wallet to test with`); continue; }
    const owner = new w.PublicKey(address), mint = w.Keypair.generate().publicKey;
    // A stock pair's first dev buy sets up its own table. With PUMP's it's a few bytes over, so leave the $100 out to test the rest.
    const short = opts.dev && opts.pair;
    const ixs = [...(short ? [] : [w.SystemProgram.transfer({ fromPubkey: owner, toPubkey: new w.PublicKey(TREASURY), lamports: fee })]), ...await createIxs(k, { mint, owner, name: 'Launch check', symbol: 'CHECK', uri: `${baseUrl({ hostname: 'x' })}/m/${'x'.repeat(20)}`, pair: pump, ...opts })];
    const t = new w.VersionedTransaction(new w.TransactionMessage({ payerKey: owner, recentBlockhash: latest.blockhash, instructions: [...(opts.dev ? [] : [w.ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }), w.ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 200_000 })]), ...ixs] }).compileToV0Message([table]));
    let wire; try { wire = Buffer.from(t.serialize()); } catch { console.log(`launch check, ${label}: too large`); continue; }
    const { value: sim } = await src.rpc('simulateTransaction', [wire.toString('base64'), { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed' }]);
    console.log(`launch check, ${label}: ${sim.err ? `failed ${JSON.stringify(sim.err)} ${(sim.logs || []).filter((l) => !/consumed|invoke|success/.test(l)).slice(-6).join(' | ')}` : 'ok'} (${wire.length} bytes, ${sim.unitsConsumed} units)`);
  } catch (e) { console.log(`launch check, ${label}: ${e.message}`); }
}

export function startLoops() {
  if (enabled()) vanity.stock();
  if (env.NODE_ENV !== 'test') setTimeout(() => selfTest().catch((e) => console.error('launch check', e.message)), 5000).unref();
  const loop = async () => {
    for (const r of [...launches.values()].filter((x) => x.status === 'sent')) await settle(r).catch((e) => console.error('launch', r.mint, e.message));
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
