// After a coin graduates to PumpSwap, the treasury's half of its fees goes back into that
// coin's own pool. This file works out which fees those are and builds the top-up. Buying
// the coin, adding both sides to the pool and burning the pool tokens is one transaction, so
// nobody (us included) can take the liquidity out again.
import { createRequire } from 'node:module';
import * as launch from './launch.js';

const require = createRequire(import.meta.url);
const SLIP = 2;                 // percent the price may move before the top-up is refused
const CAP = 0.05;               // never put in more than 5% of the pool's PUMP at once
let amm; const A = () => (amm ||= require('@pump-fun/pump-swap-sdk'));
const spl = () => require('@solana/spl-token');

// The account a coin's fees sit in until they're paid out to its creator and the treasury.
export function vault(mint, quoteProgram) {
  const { w, P } = launch.load(), sharing = P.feeSharingConfigPda(new w.PublicKey(mint));
  return String(spl().getAssociatedTokenAddressSync(new w.PublicKey(launch.PUMP), P.creatorVaultPda(sharing), true, quoteProgram));
}
// Reads one fee payout: what the treasury got from each coin. Money from anywhere else is ignored.
export function readFees(tx, coins, home) {
  if (!tx?.meta || tx.meta.err) return [];
  const all = [...(tx.transaction?.message?.instructions || []), ...(tx.meta.innerInstructions || []).flatMap((i) => i.instructions)];
  const moves = all.filter((i) => /^transfer/.test(i.parsed?.type || '') && i.parsed.info?.destination === home).map(({ parsed: { info } }) => ({ from: info.source, n: Number(info.tokenAmount?.amount ?? info.amount) || 0 }));
  return coins.flatMap((c) => { const got = moves.filter((m) => m.from === c.vault).reduce((a, m) => a + m.n, 0); return got ? [{ mint: c.mint, pump: got / 1e6, at: tx.blockTime * 1000 }] : []; });
}
// True for the transaction that opened a coin's PumpSwap pool. Dust sent to the pool early doesn't count.
export function opensPool(tx, mint, pool) {
  if (!tx?.meta || tx.meta.err) return false;
  const has = (list, m) => (list || []).filter((b) => b.owner === pool && b.mint === m).reduce((n, b) => n + Number(b.uiTokenAmount.uiAmountString || 0), 0);
  return has(tx.meta.postTokenBalances, mint) > 1e7 && has(tx.meta.postTokenBalances, launch.PUMP) > 0 && has(tx.meta.preTokenBalances, mint) < 1e7;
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

export async function topUp({ mint, owner, pump, connection }) {
  const { w, P, BN } = launch.load(), S = A(), T = spl(), user = new w.PublicKey(owner);
  const key = P.canonicalPumpPoolPdaWithQuote(new w.PublicKey(mint), new w.PublicKey(launch.PUMP));
  const online = new S.OnlinePumpAmmSdk(connection), [swap, liq] = await Promise.all([online.swapSolanaState(key, user), online.liquiditySolanaState(key, user)]);
  const { pool } = swap, big = (n) => BigInt(n.toString()), quote = big(swap.poolQuoteAmount);
  const want = BigInt(Math.floor(pump * 1e6)), most = (quote * BigInt(CAP * 1000)) / 1000n, budget = want < most ? want : most;
  const v2 = S.supportsTradeV2(pool);
  const cost = (b) => big(S.buyBaseInput({ base: new BN(b.toString()), slippage: 0, quoteTransferFee: swap.quoteTransferFee, tradeV2: v2, baseReserve: swap.poolBaseAmount, quoteReserve: swap.poolQuoteAmount, virtualQuoteReserves: pool.virtualQuoteReserves, baseMintAccount: swap.baseMintAccount, baseMint: swap.baseMint, coinCreator: pool.coinCreator, creator: pool.creator, feeConfig: swap.feeConfig, globalConfig: swap.globalConfig, quoteMint: pool.quoteMint, isMayhemMode: pool.isMayhemMode, creatorFeeBps: pool.creatorFeeBps }).maxQuote);
  const p = plan({ base: big(swap.poolBaseAmount), quote, supply: big(pool.lpSupply), budget, cost });
  if (!p) return null;
  const n = (x) => new BN(x.toString());
  const ixs = [
    ...await S.PUMP_AMM_SDK.buyBaseInput(swap, n(p.buy), SLIP, { v2 }),
    ...await S.PUMP_AMM_SDK.depositInstructionsInternal(liq, n(p.lp), n(p.buy), n(p.maxQuote)),
    T.createBurnInstruction(liq.userPoolTokenAccount, pool.lpMint, user, p.lp, [], T.TOKEN_2022_PROGRAM_ID),
  ];
  return { ixs, spend: Number(p.spend) / 1e6 };
}
