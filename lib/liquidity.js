// Half of a coin's fees belong to its creator until it graduates to PumpSwap, and to the coin's
// own pool after that. This file tells the two apart and builds the pool top-up. Buying the
// coin, adding both sides to the pool and burning the pool tokens is one transaction, so nobody
// (us included) can take the liquidity out again.
import { createRequire } from 'node:module';
import * as launch from './launch.js';

const require = createRequire(import.meta.url);
const SLIP = 2;                 // percent the price may move before the top-up is refused
const CAP = 0.05;               // never put in more than 5% of the pool's pair side at once
let amm; const A = () => (amm ||= require('@pump-fun/pump-swap-sdk'));
const spl = () => require('@solana/spl-token');

// The accounts a coin's fees pass through: PumpSwap's own fee account once it has graduated,
// then `vault`, which is emptied into the treasury and the payout wallet whenever someone collects.
export function vaults(mint, quoteProgram, quote = launch.PUMP) {
  const { w, P } = launch.load(), q = new w.PublicKey(quote), sharing = P.feeSharingConfigPda(new w.PublicKey(mint));
  return { vault: String(spl().getAssociatedTokenAddressSync(q, P.creatorVaultPda(sharing), true, quoteProgram)), pool: String(A().coinCreatorVaultAtaPda(A().coinCreatorVaultAuthorityPda(sharing), q, quoteProgram)) };
}
// What one transaction did to a coin's vault: fees in from its pool, and fees out to the payout wallet (half of what was there).
export function readFees(tx, { vault, pool, decimals = 6 }, home) {
  if (!tx?.meta || tx.meta.err) return null;
  const all = [...(tx.transaction?.message?.instructions || []), ...(tx.meta.innerInstructions || []).flatMap((i) => i.instructions)];
  const sum = (from, to) => all.filter((i) => /^transfer/.test(i.parsed?.type || '') && i.parsed.info?.source === from && i.parsed.info.destination === to).reduce((a, { parsed: { info } }) => a + (Number(info.tokenAmount?.amount ?? info.amount) || 0), 0) / 10 ** decimals;
  const r = { fromPool: sum(pool, vault), out: sum(vault, home), at: tx.blockTime * 1000 };
  return r.fromPool || r.out ? r : null;
}
// Splits what the payout wallet has received for a coin into fees earned before graduation and fees earned after.
// It goes by where the money came from, not when it was collected, so a creator never loses
// fees they earned before graduation because nobody had collected them yet.
export function divide(events) {
  let waiting = 0, pre = 0, post = 0;
  for (const e of events) { waiting += e.fromPool; if (!e.out) continue; const p = Math.min(e.out, waiting / 2); waiting = 0; post += p; pre += e.out - p; }
  return { pre, post, waiting };
}
const tokens = (a, d = 6) => (a && a.data.length >= 165 ? Number(spl().AccountLayout.decode(a.data.subarray(0, 165)).amount) / 10 ** d : 0);
const onCurve = (a, d = 6) => (a ? Number(launch.load().P.PUMP_SDK.decodeBondingCurve(a).creatorFee) / 10 ** d : 0);
// Everything waiting to be collected, for many coins at once.
export async function waitingFees(coins) {
  const { w, P } = launch.load(), out = [];
  for (let i = 0; i < coins.length; i += 25) {
    const part = coins.slice(i, i + 25), got = await launch.raw(part.flatMap((c) => { const m = new w.PublicKey(c.mint); return [c.vault, c.pool, P.bondingCurvePda(m), P.canonicalPumpPoolPdaWithQuote(m, new w.PublicKey(c.quote || launch.PUMP))]; }));
    part.forEach((c, j) => { const [v, a, curve, pool] = got.slice(j * 4, j * 4 + 4); out.push({ mint: c.mint, pump: tokens(v, c.decimals) + tokens(a, c.decimals) + onCurve(curve, c.decimals) + (pool ? Number(A().PUMP_AMM_SDK.decodePool(pool).creatorFees) / 10 ** (c.decimals ?? 6) : 0) }); });
  }
  return out;
}
// The creator's half of fees nobody has collected yet: whatever isn't from the pool.
export async function uncollected(mint, { vault, decimals = 6 }, waiting) {
  const { w, P } = launch.load(), [v, c] = await launch.raw([vault, P.bondingCurvePda(new w.PublicKey(mint))]);
  return Math.max(0, Math.floor(((tokens(v, decimals) + onCurve(c, decimals) - waiting) / 2) * 10 ** decimals - 2) / 10 ** decimals);
}

// How much to buy and add so that the whole top-up costs at most `budget` even if the price slips.
// Everything here is in raw units. cost(base) is what the pool charges for that many coins, fees included.
export function plan({ base, quote, supply, budget, cost }) {
  const slip = (n) => (n * BigInt(100 + SLIP)) / 100n;
  const at = (b) => {
    const paid = cost(b), lp = (((b * supply) / (base - b)) * 985n) / 1000n; // a little under, so a small dip doesn't break it
    const add = ((quote + paid) * lp) / supply + 1n;
    return { buy: b, lp, maxQuote: slip(add), spend: slip(paid) + slip(add) };
  };
  let lo = 0n, hi = base / 20n, best = null;
  for (let i = 0; i < 64 && lo <= hi; i++) {
    const mid = (lo + hi) / 2n; if (mid <= 0n) { lo = 1n; if (hi < 1n) break; continue; }
    const p = at(mid);
    if (p.spend <= budget && p.lp > 0n) { best = p; lo = mid + 1n; } else hi = mid - 1n;
  }
  return best;
}

// `owner` is the payout wallet, whose money this is. `payer` covers the network costs.
export async function topUp({ mint, owner, payer, pump, connection, quote: pairMint = launch.PUMP, decimals = 6 }) {
  const { w, P, BN } = launch.load(), S = A(), T = spl(), user = new w.PublicKey(owner);
  const key = P.canonicalPumpPoolPdaWithQuote(new w.PublicKey(mint), new w.PublicKey(pairMint));
  const online = new S.OnlinePumpAmmSdk(connection), [swap, liq] = await Promise.all([online.swapSolanaState(key, user), online.liquiditySolanaState(key, user)]);
  const { pool } = swap, big = (n) => BigInt(n.toString()), quote = big(swap.poolQuoteAmount);
  const want = BigInt(Math.floor(pump * 10 ** decimals)), most = (quote * BigInt(CAP * 1000)) / 1000n, budget = want < most ? want : most;
  const v2 = S.supportsTradeV2(pool);
  const cost = (b) => big(S.buyBaseInput({ base: new BN(b.toString()), slippage: 0, quoteTransferFee: swap.quoteTransferFee, tradeV2: v2, baseReserve: swap.poolBaseAmount, quoteReserve: swap.poolQuoteAmount, virtualQuoteReserves: pool.virtualQuoteReserves, baseMintAccount: swap.baseMintAccount, baseMint: swap.baseMint, coinCreator: pool.coinCreator, creator: pool.creator, feeConfig: swap.feeConfig, globalConfig: swap.globalConfig, quoteMint: pool.quoteMint, isMayhemMode: pool.isMayhemMode, creatorFeeBps: pool.creatorFeeBps }).maxQuote);
  const p = plan({ base: big(swap.poolBaseAmount), quote, supply: big(pool.lpSupply), budget, cost });
  if (!p) return null;
  const n = (x) => new BN(x.toString());
  const from = new w.PublicKey(payer), open = (account, m, program) => T.createAssociatedTokenAccountIdempotentInstruction(from, account, user, m, program);
  const ixs = [
    open(liq.userBaseTokenAccount, pool.baseMint, liq.baseTokenProgram), open(liq.userPoolTokenAccount, pool.lpMint, T.TOKEN_2022_PROGRAM_ID),
    ...await S.PUMP_AMM_SDK.buyBaseInput(swap, n(p.buy), SLIP, { v2 }),
    ...await S.PUMP_AMM_SDK.depositInstructionsInternal(liq, n(p.lp), n(p.buy), n(p.maxQuote)),
    T.createBurnInstruction(liq.userPoolTokenAccount, pool.lpMint, user, p.lp, [], T.TOKEN_2022_PROGRAM_ID),
  ];
  return { ixs, spend: Number(p.spend) / 10 ** decimals };
}
