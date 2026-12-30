// Works out who lost what. Pure functions over a list of trades, so the same input
// always gives the same answer and anyone can check it.
//
// trade: { mint, wallet, side: 'buy' | 'sell', base, quote, at }   quote is in the coin's pair token

export const WEEK = 7 * 24 * 3600e3;
// Weeks run Monday 00:00 UTC to Monday 00:00 UTC. 1970-01-05 was a Monday.
export const weekStart = (t) => Math.floor((t - 4 * 24 * 3600e3) / WEEK) * WEEK + 4 * 24 * 3600e3;

// Raw token amounts, so a stock token's dividend multiplier never shows up as a trade.
export const held = (b) => (b.uiTokenAmount.amount != null && b.uiTokenAmount.decimals != null ? Number(b.uiTokenAmount.amount) / 10 ** b.uiTokenAmount.decimals : Number(b.uiTokenAmount.uiAmountString || 0));

// One transaction, seen from the coin's pool: which way the coin moved, and who took the other side.
export function readTrade(tx, mint, quoteMint, venue) {
  if (!tx?.meta || tx.meta.err) return null;
  const move = new Map(); // owner|mint -> delta
  for (const [list, sign] of [[tx.meta.preTokenBalances, -1], [tx.meta.postTokenBalances, 1]]) {
    for (const b of list || []) if (b.mint === mint || b.mint === quoteMint) {
      const k = `${b.owner}|${b.mint}`; move.set(k, (move.get(k) || 0) + sign * held(b));
    }
  }
  const base = move.get(`${venue}|${mint}`) || 0, quote = move.get(`${venue}|${quoteMint}`) || 0;
  // A trade moves the coin one way and its pair the other. Anything else is a launch, a migration or liquidity.
  if (!base || !quote || Math.sign(base) === Math.sign(quote)) return null;
  let wallet = null, most = 0;
  for (const [k, d] of move) {
    const [owner, m] = k.split('|');
    if (m === mint && owner !== venue && Math.sign(d) === -Math.sign(base) && Math.abs(d) > most) { most = Math.abs(d); wallet = owner; }
  }
  return wallet && { mint, wallet, side: base < 0 ? 'buy' : 'sell', base: Math.abs(base), quote: Math.abs(quote), at: tx.blockTime * 1000 };
}

// Realised profit and loss per wallet for sales in [from, to). Average cost. Wins on one
// coin cancel losses on another. A coin's creator never counts on their own coin.
// rate(mint) is how much $PUMP one of that coin's pair token is worth, so results are all in $PUMP.
export function results(trades, from, to, creatorOf, rate = () => 1) {
  const bags = new Map(), net = new Map();
  for (const t of [...trades].sort((a, b) => a.at - b.at)) {
    if (t.at >= to) break;
    const k = `${t.wallet}|${t.mint}`, h = bags.get(k) || { base: 0, cost: 0 };
    if (t.side === 'buy') { h.base += t.base; h.cost += t.quote; bags.set(k, h); continue; }
    // Coins that arrived from somewhere else have no known cost, so they can't show a loss.
    const known = Math.min(t.base, h.base);
    if (!(known > 0)) continue;
    const cost = h.cost * (known / h.base), got = t.quote * (known / t.base);
    h.base -= known; h.cost -= cost; bags.set(k, h);
    if (t.at >= from && t.wallet !== creatorOf(t.mint)) net.set(t.wallet, (net.get(t.wallet) || 0) + (got - cost) * rate(t.mint));
  }
  return net;
}

// Split a pot between everyone who ended the week down. Nobody gets back more than they lost.
// Amounts are in $PUMP except pot.sol and payout.sol. solInPump is how much $PUMP one SOL buys.
export function share(net, pot, solInPump, min = 0) {
  let list = [...net].filter(([, v]) => v < 0).map(([wallet, v]) => ({ wallet, loss: -v }));
  const worth = pot.pump + pot.sol * solInPump;
  if (!list.length || !(worth > 0)) return { payouts: [], lost: 0, back: 0 };
  // Tiny payouts cost more to send than they're worth. Drop them, then share again.
  for (;;) {
    const lost = list.reduce((n, x) => n + x.loss, 0), back = Math.min(1, worth / lost);
    const keep = list.filter((x) => x.loss * back >= min);
    if (keep.length === list.length || !keep.length) {
      const f = (back * lost) / worth; // how much of the pot is used
      const payouts = keep.map((x) => ({ wallet: x.wallet, loss: x.loss, pump: Math.floor(((x.loss / lost) * pot.pump * f) * 1e6) / 1e6, sol: Math.floor(((x.loss / lost) * pot.sol * f) * 1e9) / 1e9 })).sort((a, b) => b.loss - a.loss);
      return { payouts, lost: keep.length ? lost : 0, back: keep.length ? back : 0 };
    }
    list = keep;
  }
}
