// Keeps a rolling set of live tokens in memory. Polls only while people are
// using the site, so an idle instance costs nothing upstream.
import * as src from './sources.js';
import { normalize, mergePairs } from './token.js';

const tokens = new Map(); // mint -> token
const extra = new Map();  // mint -> pair info, survives refreshes
let lastSeen = 0, started = null, updatedAt = 0;
const FEEDS = [['toptraded', '24h'], ['toptraded', '1h'], ['toptrending', '1h'], ['toptrending', '5m'], ['toptrending', '24h'], ['toporganicscore', '24h']];
let feed = 0;

export function put(raw) {
  const t = normalize(raw);
  const old = tokens.get(t.mint);
  const x = extra.get(t.mint);
  if (x) { t.quote = x.quote; t.dex = x.dex; t.pool = x.pool; t.banner = x.banner; for (const k in x.links) t.links[k] ||= x.links[k]; }
  t.seenAt = old?.seenAt || Date.now();
  t.at = Date.now();
  tokens.delete(t.mint); tokens.set(t.mint, t);
  return t;
}
export function enrich(t, pairs) {
  mergePairs(t, pairs);
  extra.set(t.mint, { quote: t.quote, dex: t.dex, pool: t.pool, banner: t.banner, links: { ...t.links } });
  if (extra.size > 5000) extra.delete(extra.keys().next().value);
  return t;
}
export const get = (mint) => tokens.get(mint);
export const byDev = (dev) => [...tokens.values()].filter((t) => t.dev === dev);

const load = async (p) => { (await p).forEach(put); updatedAt = Date.now(); };
const quiet = (p) => p.catch(() => {});

async function refreshLaunches() {
  const mints = [...tokens.values()].filter((t) => t.launchpad && Date.now() - (t.createdAt || 0) < 24 * 3600e3)
    .sort((a, b) => b.stats.m5.volume - a.stats.m5.volume || b.seenAt - a.seenAt).slice(0, 100).map((t) => t.mint);
  if (mints.length) await load(src.jupMints(mints));
}
async function enrichTop() {
  const need = [...tokens.values()].filter((t) => !extra.has(t.mint) && (t.mcap || 0) > 10_000)
    .sort((a, b) => b.stats.h24.volume - a.stats.h24.volume).slice(0, 30);
  if (!need.length) return;
  const pairs = await src.dexTokens(need.map((t) => t.mint));
  need.forEach((t) => enrich(tokens.get(t.mint) || t, pairs));
}
function prune() {
  const cutoff = Date.now() - 30 * 60_000;
  for (const [m, t] of tokens) if (t.at < cutoff) tokens.delete(m);
  if (tokens.size > 2500) for (const m of [...tokens.keys()].slice(0, tokens.size - 2500)) tokens.delete(m);
}

export function touch() {
  const cold = Date.now() - lastSeen > 3 * 60_000;
  lastSeen = Date.now();
  if (!started || (cold && Date.now() - updatedAt > 60_000)) {
    const [a, b, ...rest] = FEEDS;
    const get = ([c, i]) => load(src.jupCategory(c, i));
    const first = [get(a), load(src.jupRecent()), get(b)];
    const later = rest.map(get);
    Promise.allSettled([...first, ...later]).then(() => quiet(enrichTop()));
    // Answer as soon as one feed is in. The page fills out as the rest arrive.
    started = Promise.any(first).catch(() => { started = null; });
  }
  return started;
}
export function startLoops() {
  const every = (ms, fn) => setInterval(() => { if (Date.now() - lastSeen < 3 * 60_000) quiet(fn()); }, ms).unref();
  every(12_000, () => { const [c, i] = FEEDS[feed++ % FEEDS.length]; return load(src.jupCategory(c, i)); });
  every(7_000, () => load(src.jupRecent()));
  every(20_000, refreshLaunches);
  every(10_000, enrichTop);
  setInterval(prune, 60_000).unref();
}

const WINDOWS = ['m5', 'h1', 'h6', 'h24'];
const SORTS = {
  mcap: (t) => t.mcap, liquidity: (t) => t.liquidity, holders: (t) => t.holders, age: (t) => t.createdAt,
  volume: (t, w) => t.stats[w].volume, change: (t, w) => t.stats[w].change, traders: (t, w) => t.stats[w].traders,
};
const num = (v) => (v === undefined || v === '' || !Number.isFinite(+v) ? null : +v);

export function screen(q) {
  const w = WINDOWS.includes(q.window) ? q.window : 'h24';
  const sort = SORTS[q.sort] ? q.sort : 'volume', dir = q.dir === 'asc' ? 1 : -1;
  const r = { mcap: [num(q.mcapMin), num(q.mcapMax)], vol: [num(q.volMin), num(q.volMax)], liq: [num(q.liqMin), num(q.liqMax)], holders: [num(q.holdersMin), null] };
  const inR = ([lo, hi], v) => (lo == null || (v ?? -1) >= lo) && (hi == null || (v ?? Infinity) <= hi);
  const age = num(q.ageMax);
  const text = String(q.q || '').trim().toLowerCase().slice(0, 60);
  const all = [...tokens.values()].filter((t) => t.price != null && t.mcap != null && (q.scope !== 'launch' || t.launchpad));
  const rows = all.filter((t) =>
    inR(r.mcap, t.mcap) && inR(r.vol, t.stats[w].volume) && inR(r.liq, t.liquidity) && inR(r.holders, t.holders)
    && (age == null || (t.createdAt && Date.now() - t.createdAt <= age * 3600e3))
    && (!q.launchpad || t.launchpad === q.launchpad) && (!q.quote || t.quote === q.quote)
    && (q.flagged === '1' || t.flags === 0)
    && (!text || t.name.toLowerCase().includes(text) || t.symbol.toLowerCase().includes(text) || t.mint.toLowerCase() === text));
  const key = SORTS[sort];
  rows.sort((a, b) => { const x = key(a, w), y = key(b, w); return x == null ? 1 : y == null ? -1 : (x - y) * dir; });
  const sum = (f) => rows.reduce((n, t) => n + (f(t) || 0), 0);
  const count = (f) => Object.entries(all.reduce((o, t) => { const k = f(t); if (k) o[k] = (o[k] || 0) + 1; return o; }, {})).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n }));
  return {
    updatedAt, window: w, total: rows.length, tracked: all.length, hidden: q.flagged === '1' ? 0 : all.filter((t) => t.flags).length,
    totals: { mcap: sum((t) => t.mcap), volume: sum((t) => t.stats[w].volume), liquidity: sum((t) => t.liquidity), up: rows.filter((t) => t.stats[w].change > 0).length },
    launchpads: count((t) => t.launchpad), quotes: count((t) => t.quote).slice(0, 12), rows: rows.slice(0, 200),
  };
}

export function pulse(q) {
  const day = Date.now() - 24 * 3600e3;
  const all = [...tokens.values()].filter((t) => t.launchpad && (!q.launchpad || t.launchpad === q.launchpad) && (q.flagged === '1' || t.flags === 0));
  const fresh = all.filter((t) => t.createdAt > day);
  const heat = (t) => t.stats.m5.volume * (1 + Math.max(0, t.stats.m5.netBuyers) / 20);
  const grad = (t) => t.graduatedAt || (t.curve == null && t.dex && !/^(pumpfun|launchlab|meteoradbc|moonshot)$/.test(t.dex) ? t.createdAt : null);
  return {
    updatedAt,
    launchpads: [...new Set([...tokens.values()].map((t) => t.launchpad).filter(Boolean))].sort(),
    fresh: fresh.filter((t) => !grad(t)).sort((a, b) => b.createdAt - a.createdAt).slice(0, 40),
    heating: fresh.filter((t) => !grad(t) && t.stats.m5.volume > 500 && t.stats.m5.netBuyers > 0).sort((a, b) => heat(b) - heat(a)).slice(0, 40),
    graduated: all.filter((t) => grad(t) > day).sort((a, b) => grad(b) - grad(a)).slice(0, 40),
  };
}
export const stats = () => ({ tokens: tokens.size, updatedAt });
