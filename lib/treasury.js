// The treasury: what it holds, who lost money this week, and each week's refunds.
// The server only ever works out the numbers. Payments are signed by the treasury wallet.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import * as src from './sources.js';
import * as launch from './launch.js';
import * as reg from './registry.js';
import { cached } from './http.js';
import { WEEK, weekStart, readTrade, results, share } from './losses.js';

const require = createRequire(import.meta.url);
export const POT = 0.5;       // share of the treasury paid out each week
const MIN_USD = 1;            // refunds smaller than this aren't sent
const PER_TX = 5;
const { TREASURY, PUMP } = launch;
const bad = (m) => Object.assign(new Error(m), { status: 400 });

/* ---------- storage ---------- */
const file = (n) => path.join(reg.DIR, n);
const lines = (n) => (reg.canWrite() && fs.existsSync(file(n)) ? fs.readFileSync(file(n), 'utf8').split('\n').flatMap((l) => { try { return l ? [JSON.parse(l)] : []; } catch { return []; } }) : []);
const append = (n, r) => fs.appendFileSync(file(n), `${JSON.stringify(r)}\n`);
const trades = [], seen = new Set();
for (const t of lines('trades.jsonl')) if (!seen.has(t.key)) { seen.add(t.key); trades.push(t); }
const cursors = new Map(lines('cursors.jsonl').map((c) => [c.venue, c]));
const rounds = new Map();   // id -> round
const paid = new Map();     // round|wallet -> { tx, status }
for (const r of lines('rounds.jsonl')) rounds.set(r.id, r);
for (const p of lines('payouts.jsonl')) for (const w of p.wallets) paid.set(`${p.round}|${w}`, p);

/* ---------- balances and prices ---------- */
export const holdings = () => cached('treasury', 20_000, async () => {
  const [bal, acc] = await Promise.all([src.rpc('getBalance', [TREASURY]), src.rpc('getTokenAccountsByOwner', [TREASURY, { mint: PUMP }, { encoding: 'jsonParsed' }])]);
  return { sol: bal.value / 1e9, pump: acc.value.reduce((n, a) => n + (a.account.data.parsed.info.tokenAmount.uiAmount || 0), 0) };
});
export const prices = () => cached('prices', 30_000, async () => {
  const list = await src.jupMints([src.SOL, PUMP]);
  const of = (m) => list.find((t) => t.id === m)?.usdPrice;
  if (!(of(src.SOL) > 0) || !(of(PUMP) > 0)) throw new Error('prices missing');
  return { sol: of(src.SOL), pump: of(PUMP) };
});

/* ---------- reading trades from the chain ---------- */
const venues = (mint) => {
  const { w, P } = launch.load(), m = new w.PublicKey(mint), q = new w.PublicKey(PUMP);
  return [P.bondingCurvePda(m), P.canonicalPumpPoolPdaWithQuote(m, q)].map(String);
};
// Reads everything new for one pool, oldest first, and only moves the bookmark once it's saved.
async function scan(mint, venue, budget) {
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
    const txs = await Promise.all(batch.map((s) => (s.err ? null : src.rpc('getTransaction', [s.signature, { encoding: 'jsonParsed', commitment: 'finalized', maxSupportedTransactionVersion: 0 }]))));
    batch.forEach((s, j) => {
      if (!s.err && !txs[j]) throw new Error('transaction not ready'); // retry next round rather than skip it
      const t = s.err ? null : readTrade(txs[j], mint, PUMP, venue), key = `${s.signature}|${mint}`;
      if (t && !seen.has(key)) { const rec = { key, ...t }; append('trades.jsonl', rec); seen.add(key); trades.push(rec); }
    });
    const c = { venue, tx: batch.at(-1).signature };
    append('cursors.jsonl', c); cursors.set(venue, c);
  }
  return { read: todo.length, done: todo.length === list.length };
}
let caughtUpTo = 0, scanning = null;
export const index = () => (scanning ||= (async () => {
  const started = Date.now();
  let left = 1500, complete = true;
  const pools = launch.live().flatMap((r) => { try { return venues(r.mint).map((v) => [r, v]); } catch { return []; } });
  for (const [r, v] of pools) {
    if (left <= 0) { complete = false; break; }
    try { const s = await scan(r.mint, v, left); left -= s.read; complete &&= s.done; } catch (e) { complete = false; console.error('index', r.mint, e.message); }
  }
  if (complete) caughtUpTo = started - 60_000; // finalized blocks trail by a few seconds
})().finally(() => { scanning = null; }));

/* ---------- rounds ---------- */
const creatorOf = (mint) => launch.get(mint)?.wallet;
const owed = () => [...rounds.values()].flatMap((r) => r.payouts.filter((p) => paid.get(`${r.id}|${p.wallet}`)?.status !== 'paid')).reduce((a, p) => ({ sol: a.sol + p.sol, pump: a.pump + p.pump }), { sol: 0, pump: 0 });
async function calculate(from, to) {
  const [h, p] = await Promise.all([holdings(), prices()]), o = owed();
  const pot = { sol: Math.max(0, h.sol - o.sol) * POT, pump: Math.max(0, h.pump - o.pump) * POT };
  const net = results(trades, from, to, creatorOf);
  net.delete(TREASURY);
  return { from, to, pot, prices: p, ...share(net, pot, p.sol / p.pump, MIN_USD / p.pump) };
}
const first = () => { const l = launch.live().at(-1); return l ? weekStart(l.at) : null; };
export async function close() {
  const start = first(); if (start == null) return;
  for (let from = start; from + WEEK <= Date.now(); from += WEEK) {
    const to = from + WEEK, id = new Date(from).toISOString().slice(0, 10);
    if (rounds.has(id)) continue;
    if (caughtUpTo < to) return; // never close a week on partial data
    const r = { id, ...(await calculate(from, to)), closedAt: Date.now() };
    append('rounds.jsonl', r); rounds.set(id, r);
  }
}
const publicRound = (r) => ({ id: r.id, from: r.from, to: r.to, pot: r.pot, lost: r.lost, back: r.back, prices: r.prices, payouts: r.payouts.map((p) => { const s = paid.get(`${r.id}|${p.wallet}`); return { ...p, status: s?.status || 'due', tx: s?.status === 'paid' ? s.tx : null }; }) });
export const getRounds = () => [...rounds.values()].sort((a, b) => b.from - a.from).map(publicRound);

export async function overview() {
  if (!TREASURY) return { open: false, pot: POT, minUsd: MIN_USD };
  const from = weekStart(Date.now());
  const [h, p, now] = await Promise.all([holdings(), prices(), calculate(from, from + WEEK)]);
  const live = launch.live(), done = getRounds();
  const sent = done.flatMap((r) => r.payouts.filter((x) => x.status === 'paid').map((x) => x.pump * r.prices.pump + x.sol * r.prices.sol)).reduce((a, b) => a + b, 0);
  return {
    open: true, wallet: TREASURY, pot: POT, minUsd: MIN_USD, holdings: h, prices: p, usd: h.sol * p.sol + h.pump * p.pump,
    launches: live.length, fromLaunches: live.reduce((n, r) => n + (r.feeUsd || 0), 0), refunded: sent,
    week: { ...now, payouts: now.payouts.slice(0, 50), people: now.payouts.length, upToDate: caughtUpTo > Date.now() - 10 * 60_000 }, rounds: done.slice(0, 26).map((r) => ({ ...r, people: r.payouts.length, payouts: r.payouts.slice(0, 100) })),
  };
}
// One wallet's position this week, for the "check a wallet" box.
export async function check(wallet) {
  const from = weekStart(Date.now()), now = await calculate(from, from + WEEK);
  return { wallet, net: results(trades, from, from + WEEK, creatorOf).get(wallet) ?? null, due: now.payouts.find((p) => p.wallet === wallet) || null, prices: now.prices, past: getRounds().flatMap((r) => r.payouts.filter((p) => p.wallet === wallet).map((p) => ({ ...p, id: r.id }))) };
}

/* ---------- transactions people sign ---------- */
const pending = new Map();
async function build(owner, ixs, extra) {
  const { w } = launch.load(), payer = new w.PublicKey(owner);
  const { value: b } = await src.rpc('getLatestBlockhash', [{ commitment: 'confirmed' }]);
  const make = (units) => new w.VersionedTransaction(new w.TransactionMessage({ payerKey: payer, recentBlockhash: b.blockhash, instructions: [w.ComputeBudgetProgram.setComputeUnitLimit({ units }), w.ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }), ...ixs] }).compileToLegacyMessage());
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
// Pays out a coin's creator fees: half to its creator, half here. Anyone may trigger it.
export async function prepareClaim({ wallet, mint }) {
  if (!launch.isLive(mint)) throw bad('This coin wasn’t launched here.');
  const { w, P } = launch.load();
  const conn = new w.Connection(process.env.SOLANA_RPC_URL, { commitment: 'confirmed', fetch: (...a) => globalThis.fetch(...a) });
  const { instructions } = await new P.OnlinePumpSdk(conn).buildDistributeCreatorFeesInstructions(new w.PublicKey(mint), { quoteMint: new w.PublicKey(PUMP), payer: new w.PublicKey(wallet) }).catch((e) => { console.error('claim', e.message); throw bad('There are no fees to claim yet.'); });
  return build(wallet, instructions, {});
}
export async function submit({ id, tx }) {
  const p = pending.get(String(id)); if (!p || p.until < Date.now()) throw bad('This expired. Start again. Nothing was sent.');
  const { w } = launch.load();
  let t, got; try { t = w.VersionedTransaction.deserialize(Buffer.from(String(tx), 'base64')); got = w.TransactionMessage.decompile(t.message); } catch { throw bad('Your wallet sent back something we couldn’t read. Nothing was sent.'); }
  let i = 0; for (const x of got.instructions) if (i < p.ixs.length && launch.same(x, p.ixs[i])) i++;
  if (i < p.ixs.length || String(got.payerKey) !== p.owner || !t.signatures[0]?.some(Boolean)) throw bad('The signed transaction doesn’t match. Nothing was sent.');
  pending.delete(String(id));
  const signature = launch.encode58(t.signatures[0]);
  // Marked before sending, so a refund can't go out twice.
  if (p.payout) mark({ ...p.payout, tx: signature, at: Date.now(), status: 'sent' });
  try { await src.rpc('sendTransaction', [String(tx), { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 5 }]); } catch (e) { if (!/already been processed/i.test(e.message)) console.error('treasury send', e.message); }
  for (let n = 0; n < 25; n++) {
    await launch.wait(process.env.NODE_ENV === 'test' ? 1 : 1000);
    const s = await statusOf(signature); if (s) { if (p.payout) mark({ ...p.payout, tx: signature, at: Date.now(), status: s }); if (s === 'failed') throw bad('Solana rejected it. Nothing was sent.'); return { status: s, tx: signature }; }
  }
  return { status: 'sent', tx: signature };
}
const mark = (rec) => { append('payouts.jsonl', rec); for (const x of rec.wallets) paid.set(`${rec.round}|${x}`, rec); };
async function statusOf(sig) {
  try { const s = (await src.rpc('getSignatureStatuses', [[sig], { searchTransactionHistory: true }])).value[0]; return s?.err ? 'failed' : s && s.confirmationStatus !== 'processed' ? 'paid' : null; } catch { return null; }
}
async function settlePayouts() {
  for (const rec of new Set([...paid.values()].filter((p) => p.status === 'sent'))) {
    const s = await statusOf(rec.tx);
    if (s) mark({ ...rec, status: s });
    else if (Date.now() - rec.at > 10 * 60_000) {
      const t = await src.rpc('getTransaction', [rec.tx, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]);
      mark({ ...rec, status: t ? (t.meta.err ? 'failed' : 'paid') : 'failed' }); // its blockhash is long dead
    }
  }
}
export function startLoops() {
  const go = async () => { if (!launch.enabled() || !launch.live().length) return; try { await index(); await close(); await settlePayouts(); } catch (e) { console.error('treasury', e.message); } };
  setInterval(go, 60_000).unref(); setTimeout(go, 5000).unref();
}
export const _test = { trades, rounds, setCaughtUp: (t) => { caughtUpTo = t; } };
