// Prices, charts and trade lists worked out from a coin's own trades on the chain. Used when the
// market feeds haven't picked a coin up yet or aren't answering, so a coin's page always works.
// Trades are in the coin's pair token. `usd` is what one of those is worth now.
const by = (list) => [...list].sort((a, b) => a.at - b.at);
const each = (t) => t.quote / t.base;

// Shaped like the market feed.
export function stats(trades, usd, now = Date.now()) {
  const list = by(trades), end = list.at(-1); if (!end || !(usd > 0)) return null;
  const price = each(end) * usd, win = (ms) => {
    const inside = list.filter((t) => t.at >= now - ms), prior = list.findLast((t) => t.at < now - ms) || list[0], side = (s) => inside.filter((t) => t.side === s), worth = (l) => l.reduce((n, t) => n + t.quote, 0) * usd, people = (l) => new Set(l.map((t) => t.wallet)).size, b = side('buy'), s = side('sell');
    return { priceChange: (each(end) / each(prior) - 1) * 100, buyVolume: worth(b), sellVolume: worth(s), numBuys: b.length, numSells: s.length, numTraders: people(inside), numNetBuyers: people(b) - people(s) };
  };
  return { usdPrice: price, mcap: price * 1e9, fdv: price * 1e9, stats5m: win(3e5), stats1h: win(36e5), stats6h: win(216e5), stats24h: win(864e5) };
}
export function candles(trades, usd, step, max = 300) {
  const out = []; if (!(usd > 0)) return out;
  for (const t of by(trades)) {
    const time = Math.floor(t.at / 1000 / step) * step, p = each(t) * usd, v = t.quote * usd; let c = out.at(-1);
    if (!c || c.time !== time) { const open = c?.close ?? p; c = { time, open, high: open, low: open, close: open, volume: 0 }; out.push(c); }
    c.high = Math.max(c.high, p); c.low = Math.min(c.low, p); c.close = p; c.volume += v;
  }
  return out.slice(-max);
}
export const recent = (trades, usd, max = 100) => by(trades).reverse().slice(0, max).map((t) => ({ time: t.at, side: t.side, wallet: t.wallet, tx: t.key?.split('|')[0] || null, amount: t.base, usd: t.quote * usd, price: each(t) * usd }));
