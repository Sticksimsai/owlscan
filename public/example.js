// Made-up coins that show what the site looks like before the first launch, and on /example.
// Everything here is invented and every place that shows it says so. Nothing is sent to the server.
const DAY = 86400, SUPPLY = 1e9;
const COINS = [
  // key, name, ticker, age in days, market cap at the start, now, wildness, seed, holders, dev %, top holders %
  ['pve', 'Players vs Environment', 'PVE', 6, 9000, 412000, 0.022, 77, 1843, 2, 16.4],
  ['cap', 'Backwards Cap', 'CAP', 2, 8600, 86000, 0.026, 12, 612, 1, 19.8],
  ['good', 'Good Boy', 'GOOD', 9, 9100, 1240000, 0.018, 41, 4207, 0.5, 13.1],
  ['static', 'Static', 'STATIC', 1.4, 8900, 38500, 0.03, 9, 288, 3, 27.2],
  ['hood', 'Hood Up', 'HOOD', 4, 9000, 152000, 0.022, 23, 934, 1.5, 18.6],
  ['night', 'Night Shift', 'NIGHT', 0.6, 8800, 21400, 0.034, 5, 141, 2, 24.5],
  ['sunday', 'Sunday League', 'SUNDAY', 3, 8900, 64000, 0.024, 31, 476, 0, 17.9],
  ['rust', 'Rust Bucket', 'RUST', 7, 9000, 238000, 0.02, 52, 1326, 1, 15.2],
];
const random = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const now = Math.floor(Date.now() / 1000), built = new Map();

// One path of 5-minute candles per coin. Every number on the page is worked out from it, so they all agree.
function build([key, name, symbol, days, from, to, wild, seed, holders, dev, top]) {
  const r = random(seed), n = Math.round(days * 288), end = Math.floor(now / 300) * 300, walk = [0];
  let v = 0;
  for (let i = 1; i <= n; i++) { v = v * 0.86 + (r() + r() - 1) * wild; walk.push(walk[i - 1] + v + (r() < 0.006 ? (r() - 0.35) * wild * 9 : 0)); }
  // Tie both ends down, with an early run and a slower climb after it.
  const at = (i) => { const k = i / n, lift = 1 - (1 - k) ** 2.2; return Math.exp(Math.log(from) + Math.log(to / from) * lift + walk[i] - walk[n] * k) / SUPPLY; };
  const five = Array.from({ length: n }, (_, i) => {
    const open = at(i), close = at(i + 1), wick = () => 1 + r() * wild * 0.7, move = Math.abs(close / open - 1);
    return { time: end - (n - 1 - i) * 300, open, close, high: Math.max(open, close) * wick(), low: Math.min(open, close) / wick(), volume: Math.round(Math.sqrt(open * SUPPLY) * (0.35 + r() * 1.3 + move * 55)) };
  });
  const one = five.slice(-60).flatMap((c) => {
    let p = c.open;
    return Array.from({ length: 5 }, (_, j) => { const close = j === 4 ? c.close : c.open + (c.close - c.open) * ((j + 1) / 5) + (r() - 0.5) * (c.high - c.low) * 0.5, open = p; p = close; return { time: c.time + j * 60, open, close, high: Math.max(open, close) * (1 + r() * wild * 0.2), low: Math.min(open, close) / (1 + r() * wild * 0.2), volume: c.volume / 5 }; });
  }).filter((c) => c.time <= now);
  one.at(-1).close = five.at(-1).close; one.at(-1).high = Math.max(one.at(-1).high, one.at(-1).close); one.at(-1).low = Math.min(one.at(-1).low, one.at(-1).close);
  const price = five.at(-1).close, mcap = price * SUPPLY;
  const win = (count) => {
    const part = five.slice(-count), volume = part.reduce((a, c) => a + c.volume, 0), change = (price / part[0].open - 1) * 100;
    const share = Math.min(0.62, Math.max(0.4, 0.5 + change / 900)), size = 34 + Math.sqrt(mcap) / 9, trades = Math.max(2, Math.round(volume / size));
    return { change, volume, buyVolume: volume * share, sellVolume: volume * (1 - share), buys: Math.round(trades * share), sells: Math.round(trades * (1 - share)), traders: Math.round(Math.min(holders * 0.8, trades * 0.45)), netBuyers: Math.round(trades * (share - 0.48) * 0.5), holderChange: null, organic: volume * 0.71 };
  };
  const step = Math.max(1, Math.floor(Math.min(n, 288) / 48)), day = five.slice(-288);
  const t = {
    example: key, mint: `example-${key}`, name, symbol, icon: `/eg/${key}.png`, banner: key === 'pve' ? '/eg/banner.png' : null, decimals: 6, price, mcap, fdv: mcap, liquidity: Math.sqrt(mcap) * 95,
    holders, supply: SUPPLY, circulating: SUPPLY, program: 'Token-2022', launchpad: null, curve: null, graduatedAt: null, createdAt: (now - days * DAY) * 1000, pool: 'example', dev: 'Creator', verified: false, links: {}, quote: 'PUMP', dex: mcap > 69000 ? 'pumpswap' : 'pump-fun',
    audit: { top, devHolds: dev, devMints: 1, devGrads: mcap > 69000 ? 1 : 0 }, stats: { m5: win(1), h1: win(12), h6: win(72), h24: win(288) }, flags: 0,
    trail: day.filter((_, i) => i % step === 0 || i === day.length - 1).map((c, i, a) => [i === a.length - 1 ? 0 : (now - c.time) / 60, c.close]),
    checks: [{ level: 'ok', label: 'Supply is fixed', detail: 'Mint authority is revoked' }, { level: 'ok', label: 'Wallets can’t be frozen', detail: 'Freeze authority is revoked' }, { level: top > 25 ? 'warn' : 'ok', label: `Top holders own ${top.toFixed(1)}%`, detail: 'Share held by the largest wallets' }, { level: 'ok', label: `Dev holds ${dev.toFixed(2)}%`, detail: 'Creator wallet balance' }, { level: 'ok', label: 'First token from this dev', detail: '71% organic volume' }],
  };
  return { t, five, one, r: random(seed + 1), base: price, n: { m5: 1, h1: 12, h6: 72, h24: 288 } };
}
const load = (key) => { if (!built.has(key)) { const c = COINS.find((x) => x[0] === key); if (!c) return null; built.set(key, build(c)); } return built.get(key); };

const SORT = { age: (t) => t.createdAt, mcap: (t) => t.mcap, liquidity: (t) => t.liquidity, holders: (t) => t.holders, volume: (t, w) => t.stats[w].volume, change: (t, w) => t.stats[w].change };
export function exampleCoins({ window: w = 'h24', sort = 'age', dir = 'desc', show = '', movers: m = w }) {
  const all = COINS.map((c) => load(c[0]).t), key = SORT[sort] || SORT.age, k = dir === 'asc' ? 1 : -1;
  return { rows: all.filter((t) => show !== 'graduated' || t.audit.devGrads).sort((a, b) => (key(a, w) - key(b, w)) * k), movers: [...all].sort((a, b) => b.stats[m].change - a.stats[m].change) };
}

// Nudges the made-up prices, so the example pages move the way real ones do. They never drift far from where they started.
export function exampleTick(only) {
  for (const [key, c] of built) {
    if ((only && key !== only) || (!only && c.r() > 0.6)) continue;
    const { t, five, one } = c, price = t.price * (1 + (c.r() - 0.5) * 0.016 + (c.base / t.price - 1) * 0.12);
    t.price = price; t.mcap = t.fdv = price * SUPPLY;
    for (const x of [five.at(-1), one.at(-1)]) { x.close = price; x.high = Math.max(x.high, price); x.low = Math.min(x.low, price); }
    for (const w in c.n) t.stats[w].change = (price / five.at(-Math.min(c.n[w], five.length)).open - 1) * 100;
  }
}

const SIZE = { '1m': 0, '5m': 1, '15m': 3, '1h': 12, '4h': 48, '1d': 288 };
function candles(c, frame) {
  if (frame === '1m') return c.one;
  const n = SIZE[frame] || 1, out = [];
  for (const x of c.five) {
    const time = Math.floor(x.time / (n * 300)) * n * 300, last = out.at(-1);
    if (last?.time === time) { last.high = Math.max(last.high, x.high); last.low = Math.min(last.low, x.low); last.close = x.close; last.volume += x.volume; } else out.push({ ...x, time });
  }
  return out.slice(-400);
}
// Answers the same questions the server would, for one example coin.
export function exampleApi(key) {
  const c = load(key);
  if (!c) return null;
  const { t } = c, inPool = 21.3;
  return async (url) => {
    const [, what] = /\/api\/token\/[\w-]+(?:\/(\w+))?/.exec(url) || [];
    if (what === 'candles') return candles(c, new URLSearchParams(url.split('?')[1]).get('frame'));
    if (what === 'holders') {
      const dev = t.audit.devHolds, others = [3.1, 2.4, 2, 1.7, 1.5, 1.3, 1.1, 0.9, 0.8], scale = (t.audit.top - dev) / others.reduce((a, b) => a + b);
      const wallets = [...others.map((p) => ({ pct: p * scale })), ...(dev ? [{ owner: 'Creator', pct: dev }] : [])].sort((a, b) => b.pct - a.pct);
      const rows = [{ owner: 'Pool', label: 'Pool', kind: 'pool', pct: inPool }, ...wallets.map((r, i) => ({ owner: r.owner || `Wallet ${i + 1}`, kind: 'wallet', pct: r.pct }))].map((r, i) => ({ ...r, rank: i + 1, amount: (r.pct / 100) * SUPPLY }));
      return { total: t.holders, top10: t.audit.top, pools: inPool, locked: 0, dev: 'Creator', price: t.price, rows };
    }
    if (what === 'trades') {
      const r = random(COINS.findIndex((x) => x[0] === key) + 90);
      let time = Date.now() - 9000;
      return Array.from({ length: 30 }, () => { time -= 4000 + r() * 70000; const buy = r() < 0.56, m = Math.max(0, c.one.length - 1 - Math.floor((Date.now() - time) / 60000)), price = c.one[m].close, usd = 8 + r() ** 3 * 900; return { time, side: buy ? 'buy' : 'sell', usd, amount: usd / price, price, wallet: `Wallet ${1 + Math.floor(r() * 80)}`, tx: null }; });
    }
    return { token: t, pools: [{ dex: t.dex, base: t.symbol, quote: 'PUMP', price: t.price, liquidity: t.liquidity, volume: t.stats.h24.volume, txns: t.stats.h24.buys + t.stats.h24.sells, createdAt: t.createdAt, address: null }], devPct: t.audit.devHolds, split: { locked: true, treasury: 5000, payout: 5000 }, claims: false,
      profile: { ...(key === 'pve' ? { twitter: 'https://x.com/PumpScreenerApp' } : {}), logo: t.icon, banner: t.banner, description: key === 'pve' ? 'Players vs environment. Everyone against the slop, nobody against each other.' : 'An example coin. Yours gets a page just like this one.' } };
  };
}
