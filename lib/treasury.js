// The treasury: what it holds, who lost money this week, and each week's refunds.
// Refunds are signed by the treasury wallet, never by the server. The server can sign for the
// payout wallet only, which holds nothing but creators' and pools' halves of the fees.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import * as src from './sources.js';
import * as launch from './launch.js';
import * as reg from './registry.js';
import { cached } from './http.js';
import * as liq from './liquidity.js';
import * as pairs from './pairs.js';
import { WEEK, weekStart, readTrade, results, share, held } from './losses.js';

const require = createRequire(import.meta.url);
export const POT = 0.5;       // share of the treasury paid out each week
const MIN_LP_USD = 10;        // pool top-ups wait until there's this much for a coin
const MIN_CLAIM = 0.01;      // dollars. Creators pay the network cost themselves, so this can be tiny
const MIN_USD = 1;            // refunds smaller than this aren't sent
const PER_TX = 5;
const { TREASURY, PAYOUT, PUMP } = launch;
const bad = (m) => Object.assign(new Error(m), { status: 400 });

/* ---------- storage ---------- */
const file = (n) => path.join(reg.DIR, n);
const lines = (n) => (reg.canWrite() && fs.existsSync(file(n)) ? fs.readFileSync(file(n), 'utf8').split('\n').flatMap((l) => { try { return l ? [JSON.parse(l)] : []; } catch { return []; } }) : []);
let memo = null; // the treasury page's numbers, until something changes
const append = (n, r) => { memo = null; return fs.appendFileSync(file(n), `${JSON.stringify(r)}\n`); };
const trades = [], seen = new Set();
for (const t of lines('trades.jsonl')) if (!seen.has(t.key)) { seen.add(t.key); trades.push(t); }
const cursors = new Map(lines('cursors.jsonl').map((c) => [c.venue, c]));
const rounds = new Map();   // id -> round
const paid = new Map();     // round|wallet -> { tx, status }
const fees = [];            // every move through a coin's fee account, in order: { key, mint, fromPool, out, at }
for (const f of lines('fees.jsonl')) if (!seen.has(f.key)) { seen.add(f.key); fees.push(f); }
const adds = new Map();     // tx -> { mint, tx, pump, at, status }
for (const a of lines('liquidity.jsonl')) adds.set(a.tx, a);
const pays = new Map();     // tx -> { tx, items: [{ mint, pump }], at, status }, creators' halves
for (const c of lines('creators.jsonl')) pays.set(c.tx, c);
for (const r of lines('rounds.jsonl')) rounds.set(r.id, r);
for (const p of lines('payouts.jsonl')) for (const w of p.wallets) paid.set(`${p.round}|${w}`, p);

// In all of these files `pump` is an amount of the coin's own pair token. The name is from when every coin was on PUMP.

/* ---------- balances and prices ---------- */
const used = () => [...new Set(launch.live().filter((r) => r.quote !== 'SOL').map((r) => launch.pairOf(r.mint).id))];
// How much PUMP one of a coin's pair token is worth.
export const rates = (maxAge) => pairs.rates(used(), maxAge);
async function money(maxAge) {
  const [p, r] = await Promise.all([prices(), rates(maxAge)]);
  return { p: { ...p, pairs: r }, rate: (mint) => { const { id } = launch.pairOf(mint); return id === 'PUMP' ? 1 : (r[id] ?? 0) / p.pump; } };
}
// Half of a stock-paired coin's fees arrive as stock tokens. They're counted here, but refunds only use
// SOL and PUMP, so they join the pot once the treasury wallet has swapped them.
const stocks = async () => Object.fromEntries((await Promise.all(used().filter((id) => id !== 'PUMP').map(async (id) => {
  const { mint, decimals } = await pairs.ready(id), acc = await src.rpc('getTokenAccountsByOwner', [TREASURY, { mint }, { encoding: 'jsonParsed' }]);
  return [id, acc.value.reduce((n, a) => n + (Number(a.account.data.parsed.info.tokenAmount.amount) || 0), 0) / 10 ** decimals];
}))).filter(([, n]) => n > 0));
export const holdings = () => cached('treasury', 20_000, async () => {
  const [bal, acc, stock] = await Promise.all([src.rpc('getBalance', [TREASURY]), src.rpc('getTokenAccountsByOwner', [TREASURY, { mint: PUMP }, { encoding: 'jsonParsed' }]), stocks()]);
  return { stock, sol: bal.value / 1e9, pump: acc.value.reduce((n, a) => n + (a.account.data.parsed.info.tokenAmount.uiAmount || 0), 0) };
});
export const prices = src.usdPrices;

/* ---------- reading trades from the chain ---------- */
const inPump = () => launch.live().filter((r) => r.quote !== 'SOL' && !launch.isCleared(r.mint)); // the only trades read here
const venues = (mint) => {
  const { w, P } = launch.load(), m = new w.PublicKey(mint), q = new w.PublicKey(launch.pairOf(mint).mint);
  return [P.bondingCurvePda(m), P.canonicalPumpPoolPdaWithQuote(m, q)].map(String);
};
// Reads everything new for one pool, oldest first, and only moves the bookmark once it's saved.
async function scan(venue, budget, read) {
  const until = cursors.get(venue)?.tx, list = [];
  for (let before; ;) {
    const page = await src.rpc('getSignaturesForAddress', [venue, { limit: 1000, commitment: 'finalized', ...(until ? { until } : {}), ...(before ? { before } : {}) }]);
    list.push(...page);
    if (page.length < 1000) break;
    before = page.at(-1).signature;
  }
  const todo = list.reverse().slice(0, budget);
  for (let i = 0; i < todo.length; i += 5) {
    const batch = todo.slice(i, i + 5);
    const txs = await Promise.all(batch.map((s) => (s.err ? null : src.rpc('getTransaction', [s.signature, { encoding: 'jsonParsed', commitment: 'finalized', maxSupportedTransactionVersion: 1 }]))));
    batch.forEach((s, j) => {
      if (!s.err && !txs[j]) throw new Error('transaction not ready'); // retry next round rather than skip it
      if (!s.err) read(txs[j], s.signature);
    });
    const c = { venue, tx: batch.at(-1).signature };
    append('cursors.jsonl', c); cursors.set(venue, c);
  }
  return { read: todo.length, done: todo.length === list.length };
}
const keep = (file, list, rec) => { if (!seen.has(rec.key)) { append(file, rec); seen.add(rec.key); list.push(rec); } };
const readTrades = (mint, venue) => (tx, sig) => {
  const key = `${sig}|${mint}`, t = readTrade(tx, mint, launch.pairOf(mint).mint, venue); if (t) keep('trades.jsonl', trades, { key, ...t });
  fresh.delete(key);
};
/* ---------- the live view ---------- */
// Settled trades take about 15 seconds. Until then a trade is held here so pages can show it within a
// second or two. Weeks are only ever closed on settled trades, never on these.
const fresh = new Map(); // key -> { t, at }, where t is null if it wasn't a trade
const unsettled = () => [...fresh].flatMap(([key, x]) => (x.t && !seen.has(key) ? [x.t] : []));
const marks = new Map(), hot = new Map(); let watched = 0, pulsing = null, nudge = () => {};
export const watch = () => { watched = Date.now(); };
async function readFresh(mint, venue) {
  const until = cursors.get(venue)?.tx, page = await src.rpc('getSignaturesForAddress', [venue, { limit: 1000, commitment: 'confirmed', ...(until ? { until } : {}) }]);
  const todo = page.filter((s) => !s.err && !seen.has(`${s.signature}|${mint}`) && !fresh.has(`${s.signature}|${mint}`)).slice(0, 100).reverse();
  for (let i = 0; i < todo.length; i += 10) {
    const batch = todo.slice(i, i + 10), txs = await Promise.allSettled(batch.map((s) => src.rpc('getTransaction', [s.signature, { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 1 }])));
    batch.forEach((s, j) => { // one that isn't ready is picked up on the next pass
      const tx = txs[j].value, key = `${s.signature}|${mint}`; if (!tx || seen.has(key)) return;
      const t = readTrade(tx, mint, launch.pairOf(mint).mint, venue); fresh.set(key, { t: t && { key, ...t }, at: Date.now() }); if (t) memo = null;
    });
  }
}
// One call covers 100 accounts. A coin's trades are only read when its balance has moved.
export const pulse = () => (pulsing ||= (async () => {
  const { w } = launch.load(), T = require('@solana/spl-token'), list = [];
  if (!inPump().length) return;
  const at = Object.fromEntries((await Promise.all(used().map((id) => pairs.ready(id).catch(() => null)))).filter(Boolean).map((p) => [p.id, p]));
  for (const r of inPump()) try { const [curve, pool] = venues(r.mint), q = at[launch.pairOf(r.mint).id]; list.push([r.mint, curve, curve], [r.mint, pool, String(T.getAssociatedTokenAddressSync(new w.PublicKey(q.mint), new w.PublicKey(pool), true, q.program))]); } catch { /* not a real mint */ }
  for (let i = 0; i < list.length; i += 100) {
    const part = list.slice(i, i + 100), { value } = await src.rpc('getMultipleAccounts', [part.map((x) => x[2]), { encoding: 'base64', commitment: 'confirmed', dataSlice: { offset: 0, length: 120 } }]);
    part.forEach(([mint, venue], j) => {
      const now = value[j]?.data?.[0] ?? '';
      if (marks.get(venue) === now) return;
      if (!marks.has(venue) && now) nudge(); // a new coin: read its history now
      marks.set(venue, now); if (now) hot.set(venue, { mint, tries: 4 });
    });
  }
  // The balance can move a moment before the trade can be read, so look more than once.
  await Promise.allSettled([...hot].map(([venue, h]) => { if (!--h.tries) hot.delete(venue); return readFresh(h.mint, venue).catch((e) => { h.tries = Math.max(h.tries, 1); hot.set(venue, h); throw e; }); }));
  for (const [k, x] of fresh) if (caughtUpTo > x.at + 30_000) fresh.delete(k); // settled history has passed it by
})().finally(() => { pulsing = null; }));
// Each coin's fees pass through one account of its own, so that account tells the whole story.
async function feeAccounts(live) {
  const { w } = launch.load(), T = require('@solana/spl-token'), ours = live.filter((r) => !launch.noSplit(r.mint));
  const list = await Promise.all(ours.map(async (r) => {
    const q = await pairs.ready(launch.pairOf(r.mint).id);
    try { return { mint: r.mint, quote: q.mint, decimals: q.decimals, home: String(T.getAssociatedTokenAddressSync(new w.PublicKey(q.mint), new w.PublicKey(PAYOUT), true, q.program)), ...liq.vaults(r.mint, q.program, q.mint) }; } catch { return null; }
  }));
  return list.filter(Boolean);
}
const readVault = (c) => (tx, sig) => { const f = liq.readFees(tx, c, c.home); if (f) keep('fees.jsonl', fees, { key: `fee|${sig}|${c.mint}`, mint: c.mint, ...f }); };
const busy = new Map();
const scanVault = (c, budget) => { if (!busy.has(c.mint)) busy.set(c.mint, scan(c.vault, budget, readVault(c)).finally(() => busy.delete(c.mint))); return busy.get(c.mint); };
// A coin's own trades, read from the chain. Charts and prices fall back to these.
const byMint = new Map(); let sorted = 0;
export function tape(mint) {
  if (sorted > trades.length) { byMint.clear(); sorted = 0; }
  for (; sorted < trades.length; sorted++) { const t = trades[sorted]; byMint.has(t.mint) ? byMint.get(t.mint).push(t) : byMint.set(t.mint, [t]); }
  const now = unsettled().filter((t) => t.mint === mint), list = byMint.get(mint) || [];
  return now.length ? [...list, ...now] : list;
}
export const curveOf = (mint) => { try { return venues(mint)[0]; } catch { return null; } };
// How far up its Pump.fun curve a coin is, from the account `pulse` already reads. Curves start with
// 793.1M coins for sale and graduate when they're all sold. Null until we've seen the account.
const FOR_SALE = 793_100_000_000_000;
export function curve(mint) {
  let c, p; try { [c, p] = venues(mint).map((v) => marks.get(v)); } catch { return null; }
  if (c === '') return p ? { progress: 100, graduated: true } : null; // the curve is gone and the pool is open
  const b = Buffer.from(c || '', 'base64'); if (b.length < 49) return null;
  const left = Number(b.readBigUInt64LE(24)), graduated = b[48] === 1 || b.readBigUInt64LE(8) === 0n;
  return { progress: graduated ? 100 : Math.min(99.9, Math.max(0, (1 - left / FOR_SALE) * 100)), graduated };
}
let caughtUpTo = 0, scanning = null;
export const index = () => (scanning ||= (async () => {
  const started = Date.now();
  let left = 1500, complete = true;
  const pools = inPump().flatMap((r) => { try { return venues(r.mint).map((v) => [r, v]); } catch { return []; } });
  for (const [r, v] of pools) {
    if (left <= 0) { complete = false; break; }
    try { const s = await scan(v, left, readTrades(r.mint, v)); left -= s.read; complete &&= s.done; } catch (e) { complete = false; console.error('index', r.mint, e.message); }
  }
  let accounts = [];
  if (pools.length) try { accounts = await feeAccounts(launch.live()); } catch (e) { complete = false; console.error('fees', e.message); }
  for (const c of accounts) {
    if (left <= 0) { complete = false; break; }
    try { const s = await scanVault(c, left); left -= s.read; complete &&= s.done; } catch (e) { complete = false; console.error('fees', c.mint, e.message); }
  }
  if (complete) caughtUpTo = started - 60_000; // finalized blocks trail by a few seconds
})().finally(() => { scanning = null; }));

/* ---------- rounds ---------- */
const creatorOf = (mint) => launch.get(mint)?.wallet;
const owed = () => [...rounds.values()].flatMap((r) => r.payouts.filter((p) => paid.get(`${r.id}|${p.wallet}`)?.status !== 'paid')).reduce((a, p) => ({ sol: a.sol + p.sol, pump: a.pump + p.pump }), { sol: 0, pump: 0 });
// What the payout wallet collects is the creator's if the coin earned it before graduating, and
// goes to the coin's pool if it was earned after. In Build mode all of it is the creator's, for good.
const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
const earned = (mint) => { const e = liq.divide(fees.filter((f) => f.mint === mint)); return launch.get(mint)?.build ? { pre: e.pre + e.post, post: 0, waiting: 0 } : e; };
const creatorPays = (mint, ok) => sum([...pays.values()].filter(ok).flatMap((c) => c.items).filter((i) => i.mint === mint), (i) => i.pump);
const creatorPaid = (mint) => creatorPays(mint, (c) => c.status === 'paid');
const creatorDue = (mint) => Math.max(0, earned(mint).pre - creatorPays(mint, (c) => c.status !== 'failed'));
const spent = (mint) => sum([...adds.values()].filter((a) => a.mint === mint && a.status !== 'failed'), (a) => a.pump);
const setAside = (mint) => Math.max(0, earned(mint).post - spent(mint));
export function liquidity(mint) {
  const done = [...adds.values()].filter((a) => a.mint === mint && a.status === 'paid').sort((a, b) => b.at - a.at);
  return { started: earned(mint).post > 0, waiting: setAside(mint), added: sum(done, (a) => a.pump), adds: done.slice(0, 20), creator: { due: creatorDue(mint), paid: creatorPaid(mint) } };
}
const counted = (list) => list.filter((t) => !launch.isCleared(t.mint) && (!launch.isHouse(t.mint) || !launch.noSplit(t.mint)));
async function calculate(from, to, list = trades, maxAge) {
  const [h, { p, rate }] = await Promise.all([holdings(), money(maxAge)]), o = owed();
  const pot = { sol: Math.max(0, h.sol - o.sol) * POT, pump: Math.max(0, h.pump - o.pump) * POT };
  const net = results(counted(list), from, to, creatorOf, rate);
  net.delete(TREASURY);
  // Everyone who lost, including people whose refund would be too small to send.
  const losers = [...net].filter(([, v]) => v < 0).map(([wallet, v]) => ({ wallet, loss: -v })).sort((a, b) => b.loss - a.loss);
  return { from, to, pot, prices: p, down: losers.length, losers: losers.slice(0, 50), ...share(net, pot, p.sol / p.pump, MIN_USD / p.pump) };
}
const first = () => { const l = launch.live().at(-1); return l ? weekStart(l.at) : null; };
export async function close() {
  const start = first(); if (start == null) return;
  for (let from = start; from + WEEK <= Date.now(); from += WEEK) {
    const to = from + WEEK, id = new Date(from).toISOString().slice(0, 10);
    if (rounds.has(id)) continue;
    if (caughtUpTo < to) return; // never close a week on partial data
    const r = { id, ...(await calculate(from, to, trades, 3600e3)), closedAt: Date.now() };
    append('rounds.jsonl', r); rounds.set(id, r);
  }
}
const publicRound = (r) => ({ id: r.id, from: r.from, to: r.to, pot: r.pot, lost: r.lost, back: r.back, down: r.down ?? r.payouts.length, prices: r.prices, payouts: r.payouts.map((p) => { const s = paid.get(`${r.id}|${p.wallet}`); return { ...p, status: s?.status || 'due', tx: s?.status === 'paid' ? s.tx : null }; }) });
export const getRounds = () => [...rounds.values()].sort((a, b) => b.from - a.from).map(publicRound);

export async function overview() {
  if (memo && Date.now() - memo.at < 5_000 && process.env.NODE_ENV !== 'test') return memo.value;
  const value = await count(); memo = { at: Date.now(), value };
  return value;
}
const stockUsd = (h, p) => sum(Object.entries(h.stock), ([id, n]) => n * (p.pairs[id] ?? 0));
async function count() {
  if (!TREASURY) return { open: false, pot: POT, minUsd: MIN_USD };
  const from = weekStart(Date.now());
  const [h, { p, rate }, now] = await Promise.all([holdings(), money(), calculate(from, from + WEEK, [...trades, ...unsettled()])]);
  const live = launch.live(), shown = live.filter((r) => !reg.isHidden(r.mint)), done = getRounds();
  const sent = done.flatMap((r) => r.payouts.filter((x) => x.status === 'paid').map((x) => x.pump * r.prices.pump + x.sol * r.prices.sol)).reduce((a, b) => a + b, 0);
  return {
    open: true, wallet: TREASURY, pot: POT, minUsd: MIN_USD, holdings: h, prices: p, usd: h.sol * p.sol + h.pump * p.pump + stockUsd(h, p), stocks: Object.entries(h.stock).map(([id, n]) => ({ id, symbol: pairs.pair(id).symbol, amount: n, usd: n * p.pairs[id] })),
    liquidity: { waiting: sum(live, (r) => setAside(r.mint) * rate(r.mint)), creators: { due: sum(shown, (r) => creatorDue(r.mint) * rate(r.mint)), paid: sum(shown, (r) => creatorPaid(r.mint) * rate(r.mint)) }, added: sum([...adds.values()].filter((a) => a.status === 'paid'), (a) => a.pump * rate(a.mint)), minUsd: MIN_LP_USD, coins: shown.map((r) => ({ mint: r.mint, symbol: r.symbol, pair: launch.pairOf(r.mint).symbol, usd: rate(r.mint) * p.pump, ...liquidity(r.mint) })).filter((c) => c.started || c.waiting || c.creator.due || c.creator.paid).sort((a, b) => b.waiting * b.usd - a.waiting * a.usd) },
    launches: shown.filter((r) => !launch.elsewhere(r.mint)).length, fromLaunches: shown.reduce((n, r) => n + (r.feeUsd || 0), 0), refunded: sent,
    week: { ...now, payouts: now.payouts.slice(0, 50), people: now.payouts.length, upToDate: !live.length || caughtUpTo > Date.now() - 10 * 60_000 }, rounds: done.slice(0, 26).map((r) => ({ ...r, people: r.payouts.length, payouts: r.payouts.slice(0, 100) })),
  };
}
// One wallet's position this week, for the "check a wallet" box.
export async function check(wallet) {
  const from = weekStart(Date.now()), list = [...trades, ...unsettled()], [now, { rate }] = await Promise.all([calculate(from, from + WEEK, list), money()]);
  return { wallet, net: results(counted(list), from, from + WEEK, creatorOf, rate).get(wallet) ?? null, due: now.payouts.find((p) => p.wallet === wallet) || null, prices: now.prices, past: getRounds().flatMap((r) => r.payouts.filter((p) => p.wallet === wallet).map((p) => ({ ...p, id: r.id }))) };
}

/* ---------- transactions people sign ---------- */
const connection = () => new (launch.load().w.Connection)(process.env.SOLANA_RPC_URL, { commitment: 'confirmed', fetch: (...a) => globalThis.fetch(...a) });
const pending = new Map();
const message = (owner, ixs, units, blockhash) => { const { w } = launch.load(); return new w.TransactionMessage({ payerKey: new w.PublicKey(owner), recentBlockhash: blockhash, instructions: [w.ComputeBudgetProgram.setComputeUnitLimit({ units }), w.ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }), ...ixs] }).compileToLegacyMessage(); };
const fits = (owner, ixs) => { try { const m = message(owner, ixs, 1_200_000, PUMP); return m.serialize().length + 1 + 64 * m.header.numRequiredSignatures <= 1232; } catch { return false; } };
async function build(owner, ixs, extra) {
  const { w } = launch.load();
  const { value: b } = await src.rpc('getLatestBlockhash', [{ commitment: 'confirmed' }]);
  const make = (units) => new w.VersionedTransaction(message(owner, ixs, units, b.blockhash));
  const { value: sim } = await src.rpc('simulateTransaction', [Buffer.from(make(1_200_000).serialize()).toString('base64'), { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed' }]);
  if (sim.err) { console.error('treasury simulation', JSON.stringify(sim.err), (sim.logs || []).slice(-4).join(' | ')); throw bad('Solana wouldn’t accept this right now. Nothing was sent.'); }
  const id = crypto.randomBytes(16).toString('hex');
  for (const [k, p] of pending) if (p.until < Date.now()) pending.delete(k);
  pending.set(id, { until: Date.now() + 5 * 60_000, owner, ixs, ...extra });
  return { id, tx: Buffer.from(make(Math.ceil((sim.unitsConsumed || 300_000) * 1.25) + 10_000).serialize()).toString('base64') };
}

// Next batch of refunds, for the treasury wallet to approve.
export async function preparePayout({ wallet, round }) {
  if (!TREASURY || wallet !== TREASURY) throw bad('Connect the treasury wallet to send refunds.');
  const r = rounds.get(String(round)); if (!r) throw bad('No such round.');
  await settlePayouts();
  const due = r.payouts.filter((p) => !paid.has(`${r.id}|${p.wallet}`) || paid.get(`${r.id}|${p.wallet}`).status === 'failed');
  if (r.payouts.some((p) => paid.get(`${r.id}|${p.wallet}`)?.status === 'sent')) throw bad('The last batch is still confirming. Try again in a minute.');
  if (!due.length) return { done: true };
  const { w } = launch.load(), T = require('@solana/spl-token'), mint = new w.PublicKey(PUMP), from = new w.PublicKey(TREASURY), [m] = await launch.raw([PUMP]), batch = due.slice(0, PER_TX);
  const ixs = batch.flatMap((p) => {
    const to = new w.PublicKey(p.wallet), ata = T.getAssociatedTokenAddressSync(mint, to, true, m.owner), out = [];
    if (p.sol > 0) out.push(w.SystemProgram.transfer({ fromPubkey: from, toPubkey: to, lamports: Math.floor(p.sol * 1e9) }));
    if (p.pump > 0) out.push(T.createAssociatedTokenAccountIdempotentInstruction(from, ata, to, mint, m.owner), T.createTransferCheckedInstruction(T.getAssociatedTokenAddressSync(mint, from, true, m.owner), mint, ata, from, BigInt(Math.floor(p.pump * 1e6)), 6, [], m.owner));
    return out;
  });
  return { ...(await build(wallet, ixs, { payout: { round: r.id, wallets: batch.map((p) => p.wallet) } })), batch, left: due.length - batch.length };
}
// Everything a creator can take right now, collected or not. The chain is read after our own
// records, so a collection landing in between can only make this too low, never too high.
async function owedTo(mint) {
  const [c] = await feeAccounts([{ mint }]); if (!c) return { ready: 0, later: 0 };
  await scanVault(c, 200);
  const e = earned(mint);
  return { ready: e.pre, later: await liq.uncollected(mint, c, e.waiting) };
}
export async function creatorOwed(mint) {
  if (!launch.enabled() || !launch.isLive(mint) || launch.noSplit(mint)) return null; // its fees never come through us
  const o = await cached(`owed:${mint}`, 20_000, () => owedTo(mint)), q = launch.pairOf(mint), usd = await launch.pairPrice(q.id);
  const pump = Math.max(0, o.ready + o.later - creatorPays(mint, (c) => c.status !== 'failed'));
  return { pump, symbol: q.symbol, usd: pump * usd, min: MIN_CLAIM / usd, paid: creatorPaid(mint), confirming: [...pays.values()].some((c) => c.status === 'sent' && c.items[0].mint === mint) };
}
// The creator asks for their half. They pay the network cost, and the payout wallet signs once
// they have. If the fees haven't been collected yet, the same transaction collects them first.
export async function prepareCreator({ wallet, mint }) {
  if (!launch.enabled() || !launch.isLive(mint) || launch.noSplit(mint)) throw bad('This coin wasn’t launched here.');
  if (wallet !== launch.get(mint).wallet) throw bad('Connect the wallet that launched this coin. Only that one can receive these fees.');
  await settleAdds();
  if ([...pays.values()].some((c) => c.status === 'sent' && c.items[0].mint === mint)) throw bad('Your last payment is still confirming. Try again in a minute.');
  const before = creatorPays(mint, (c) => c.status !== 'failed'), o = await owedTo(mint);
  const pair = await pairs.ready(launch.pairOf(mint).id), unit = 10 ** pair.decimals, ready = Math.floor((o.ready - before) * unit) / unit, all = Math.floor((o.ready + o.later - before) * unit) / unit, least = MIN_CLAIM / await launch.pairPrice(pair.id);
  if (all < least) return { done: true };
  const send = (pump) => build(wallet, [...(pump > ready ? collect : []), ...pay(pump)], { creator: { mint, pump, before } });
  const { w } = launch.load(), T = require('@solana/spl-token'), q = new w.PublicKey(pair.mint), from = new w.PublicKey(PAYOUT), to = new w.PublicKey(wallet), at = (o2) => T.getAssociatedTokenAddressSync(q, o2, true, pair.program);
  const pay = (pump) => [T.createAssociatedTokenAccountIdempotentInstruction(to, at(to), to, q, pair.program), T.createTransferCheckedInstruction(at(from), q, at(to), from, BigInt(Math.round(pump * unit)), pair.decimals, [], pair.program)];
  const collect = all > ready ? await collectIxs(wallet, mint) : [];
  if (all > ready && !fits(wallet, [...collect, ...pay(all)])) {
    // A graduated coin can need too much for one transaction. Pay what's here, or collect first.
    if (ready >= least) return { ...(await send(ready)), pump: ready, symbol: pair.symbol };
    return { ...(await build(wallet, collect, {})), collect: true };
  }
  return { ...(await send(all)), pump: all, symbol: pair.symbol };
}
// Buys the coin, adds it to its pool with its pair token and burns the pool tokens, for the treasury wallet to approve.
export async function prepareLiquidity({ wallet, mint }) {
  if (!TREASURY || wallet !== TREASURY) throw bad('Connect the treasury wallet to add liquidity.');
  if (!launch.isLive(mint) || launch.noSplit(mint)) throw bad('This coin wasn’t launched here.');
  await settleAdds();
  if ([...adds.values()].some((a) => a.mint === mint && a.status === 'sent')) throw bad('The last top-up is still confirming. Try again in a minute.');
  const before = spent(mint), waiting = setAside(mint), pair = await pairs.ready(launch.pairOf(mint).id);
  if (waiting * await launch.pairPrice(pair.id) < MIN_LP_USD) return { done: true };
  const t = await liq.topUp({ mint, owner: PAYOUT, payer: wallet, pump: waiting, connection: connection(), quote: pair.mint, decimals: pair.decimals }).catch((e) => { console.error('liquidity', e.message); throw bad('We couldn’t read this coin’s pool. Nothing was sent.'); });
  if (!t) throw bad('There isn’t enough here to add yet. Nothing was sent.');
  return { ...(await build(wallet, t.ixs, { lp: { mint, pump: t.spend }, before })), pump: t.spend, symbol: pair.symbol, left: Math.max(0, waiting - t.spend) };
}
// Collects a coin's fees: half to the treasury, half to the payout wallet. Anyone may trigger it.
const collectIxs = async (wallet, mint) => {
  const { w, P } = launch.load();
  const { instructions } = await new P.OnlinePumpSdk(connection()).buildDistributeCreatorFeesInstructions(new w.PublicKey(mint), { quoteMint: new w.PublicKey(launch.pairOf(mint).mint), payer: new w.PublicKey(wallet) }).catch((e) => { console.error('collect', e.message); throw bad('There are no fees to collect yet.'); });
  return instructions;
};
export const uncollected = () => cached('uncollected', 30_000, async () => {
  if (!launch.enabled()) return [];
  const live = launch.live(), [list, { p, rate }] = await Promise.all([feeAccounts(live).then(liq.waitingFees), money()]);
  return list.map((c) => ({ ...c, usd: c.pump * rate(c.mint) * p.pump, pair: launch.pairOf(c.mint).symbol, symbol: launch.get(c.mint).symbol })).filter((c) => c.usd >= MIN_USD).sort((a, b) => b.usd - a.usd).slice(0, 50);
});
export async function prepareClaim({ wallet, mint }) {
  if (!launch.isLive(mint) || launch.noSplit(mint)) throw bad('This coin wasn’t launched here.');
  return build(wallet, await collectIxs(wallet, mint), {});
}
// Turns the stock tokens in the treasury into SOL, so they can be paid out as refunds.
export async function prepareSwap({ wallet, pair: id }) {
  if (!TREASURY || wallet !== TREASURY) throw bad('Connect the treasury wallet to swap its stock tokens.');
  if (id === 'PUMP' || !pairs.known(id)) throw bad('Pick a stock token to swap.');
  const p = await pairs.ready(id), { w } = launch.load(), acc = await src.rpc('getTokenAccountsByOwner', [TREASURY, { mint: p.mint }, { encoding: 'jsonParsed' }]);
  const amount = acc.value.reduce((n, a) => n + BigInt(a.account.data.parsed.info.tokenAmount.amount || 0), 0n);
  if (!amount) return { done: true };
  const usd = Number(amount) / 10 ** p.decimals * await launch.pairPrice(id), s = await src.swap(TREASURY, p.mint, src.SOL, String(amount)), sol = s.least / 1e9;
  if (sol * (await prices()).sol < usd * 0.95) throw bad(`The best price right now is more than 5% below what your ${p.symbol} is worth. Nothing was sent. Try again later.`);
  let payer; try { payer = String(w.VersionedTransaction.deserialize(Buffer.from(s.tx, 'base64')).message.staticAccountKeys[0]); } catch { /* unreadable */ }
  if (payer !== TREASURY) throw new Error('Unexpected swap');
  const { value: sim } = await src.rpc('simulateTransaction', [s.tx, { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed' }]);
  if (sim.err) { console.error('treasury swap simulation', JSON.stringify(sim.err)); throw bad('Solana wouldn’t accept this swap right now. Nothing was sent.'); }
  const key = crypto.randomBytes(16).toString('hex'); pending.set(key, { until: Date.now() + 2 * 60_000, owner: TREASURY, swap: s.tx });
  return { id: key, tx: s.tx, amount: Number(amount) / 10 ** p.decimals, symbol: p.symbol, sol };
}
export async function submit({ id, tx }) {
  const p = pending.get(String(id)); if (!p || p.until < Date.now()) throw bad('This expired. Start again. Nothing was sent.');
  const { w } = launch.load();
  let t, got; try { t = w.VersionedTransaction.deserialize(Buffer.from(String(tx), 'base64')); if (!p.swap) got = w.TransactionMessage.decompile(t.message); } catch { throw bad('Your wallet sent back something we couldn’t read. Nothing was sent.'); }
  // Wallets may add their own instructions, but none that touch the payout wallet: we sign for it below.
  const ours = p.creator || p.lp;
  // A swap has to come back exactly as it was shown.
  if (p.swap && (!t.signatures[0]?.some(Boolean) || !Buffer.from(t.message.serialize()).equals(Buffer.from(w.VersionedTransaction.deserialize(Buffer.from(p.swap, 'base64')).message.serialize())))) throw bad('The signed transaction doesn’t match. Nothing was sent.');
  let i = 0; if (!p.swap) for (const x of got.instructions) { if (i < p.ixs.length && launch.same(x, p.ixs[i])) i++; else if (ours && x.keys.some((k) => String(k.pubkey) === PAYOUT)) throw bad('The signed transaction doesn’t match. Nothing was sent.'); }
  if (!p.swap && (i < p.ixs.length || String(got.payerKey) !== p.owner || !t.signatures[0]?.some(Boolean))) throw bad('The signed transaction doesn’t match. Nothing was sent.');
  // Checked here so a made-up signature can't mark a payment as sent and hold up the real one.
  const key = crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), new w.PublicKey(p.owner).toBuffer()]), format: 'der', type: 'spki' });
  if (!crypto.verify(null, Buffer.from(t.message.serialize()), key, Buffer.from(t.signatures[0]))) throw bad('The signature doesn’t match your wallet. Nothing was sent.');
  pending.delete(String(id));
  const signature = launch.encode58(t.signatures[0]);
  // Marked before sending, so a refund can't go out twice.
  if (p.payout) mark({ ...p.payout, tx: signature, at: Date.now(), status: 'sent' });
  // No waiting between this check and writing it down, so two requests can't both get through.
  if (ours) {
    if ((p.creator ? creatorPays(p.creator.mint, (c) => c.status !== 'failed') : spent(p.lp.mint)) !== (p.creator || p).before) throw bad('This was already sent. Reload the page.');
    if (p.lp) noteAdd({ ...p.lp, tx: signature, at: Date.now(), status: 'sent' });
    else notePay({ items: [{ mint: p.creator.mint, pump: p.creator.pump }], tx: signature, at: Date.now(), status: 'sent' });
    t.sign([launch.payer()]);
  }
  try { await src.rpc('sendTransaction', [ours ? Buffer.from(t.serialize()).toString('base64') : String(tx), { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 5 }]); } catch (e) { if (!/already been processed/i.test(e.message)) console.error('treasury send', e.message);
    // Turned down before it reached the network, and nobody else has our signature, so it can't land later.
    if (ours && /simulation failed/i.test(e.message)) { if (p.lp) noteAdd({ ...adds.get(signature), status: 'failed' }); else notePay({ ...pays.get(signature), status: 'failed' }); throw bad('Solana rejected it. Nothing was sent. Try again.'); }
  }
  for (let n = 0; n < 25; n++) {
    await launch.wait(process.env.NODE_ENV === 'test' ? 1 : 1000);
    const s = await statusOf(signature); if (s) { if (p.payout) mark({ ...p.payout, tx: signature, at: Date.now(), status: s }); if (p.lp) await finishAdd(adds.get(signature), s); if (p.creator) notePay({ ...pays.get(signature), status: s }); if (s === 'failed') throw bad('Solana rejected it. Nothing was sent.'); return { status: s, tx: signature }; }
  }
  return { status: 'sent', tx: signature };
}
const mark = (rec) => { append('payouts.jsonl', rec); for (const x of rec.wallets) paid.set(`${rec.round}|${x}`, rec); };
const notePay = (rec) => { append('creators.jsonl', rec); pays.set(rec.tx, rec); };
const noteAdd = (rec) => { append('liquidity.jsonl', rec); adds.set(rec.tx, rec); };
// Once it's in, record what it really cost instead of the most it could have.
async function finishAdd(rec, status) {
  let { pump } = rec;
  if (status === 'paid') {
    try {
      const t = await src.rpc('getTransaction', [rec.tx, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }]);
      const total = (l) => sum((l || []).filter((b) => b.owner === PAYOUT && b.mint === launch.pairOf(rec.mint).mint), held), cost = total(t.meta.preTokenBalances) - total(t.meta.postTokenBalances);
      if (cost > 0 && cost <= pump) pump = cost;
    } catch { /* keep the upper limit */ }
  }
  noteAdd({ ...rec, pump, status });
}
async function settleAdds() {
  for (const rec of [...pays.values()].filter((c) => c.status === 'sent')) {
    const s = await statusOf(rec.tx);
    if (s) notePay({ ...rec, status: s });
    else if (Date.now() - rec.at > 10 * 60_000) { const t = await src.rpc('getTransaction', [rec.tx, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }]); notePay({ ...rec, status: t && !t.meta.err ? 'paid' : 'failed' }); }
  }
  for (const rec of [...adds.values()].filter((a) => a.status === 'sent')) {
    const s = await statusOf(rec.tx);
    if (s) await finishAdd(rec, s);
    else if (Date.now() - rec.at > 10 * 60_000) { const t = await src.rpc('getTransaction', [rec.tx, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }]); await finishAdd(rec, t && !t.meta.err ? 'paid' : 'failed'); }
  }
}
async function statusOf(sig) {
  try { const s = (await src.rpc('getSignatureStatuses', [[sig], { searchTransactionHistory: true }])).value[0]; return s?.err ? 'failed' : s && s.confirmationStatus !== 'processed' ? 'paid' : null; } catch { return null; }
}
async function settlePayouts() {
  for (const rec of new Set([...paid.values()].filter((p) => p.status === 'sent'))) {
    const s = await statusOf(rec.tx);
    if (s) mark({ ...rec, status: s });
    else if (Date.now() - rec.at > 10 * 60_000) {
      const t = await src.rpc('getTransaction', [rec.tx, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }]);
      mark({ ...rec, status: t ? (t.meta.err ? 'failed' : 'paid') : 'failed' }); // its blockhash is long dead
    }
  }
}
export function startLoops() {
  const go = async () => { if (!launch.enabled() || !launch.live().length) return; try { await index(); await close(); await settlePayouts(); await settleAdds(); } catch (e) { console.error('treasury', e.message); } };
  setInterval(go, 60_000).unref(); setTimeout(go, 1000).unref();
  nudge = () => { index().catch((e) => console.error('index', e.message)); };
  // Every second and a half while someone is looking, and now and then when nobody is.
  let last = 0, said = 0;
  setInterval(() => {
    if (!launch.enabled() || Date.now() - last < (Date.now() - watched < 45_000 ? 1000 : 20_000)) return;
    last = Date.now(); launch.checkHouse().catch((e) => console.error('house', e.message)); pulse().catch((e) => { if (Date.now() - said > 60_000) { said = Date.now(); console.error('live trades', e.message); } });
  }, 1500).unref();
}
export const _test = { fresh, trades, fees, adds, pays, rounds, setCaughtUp: (t) => { caughtUpTo = t; } };
