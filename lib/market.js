// Live numbers for coins launched here, and nothing else. Polls only while people
// are using the site, so an idle instance costs nothing upstream.
import * as src from './sources.js';
import * as launch from './launch.js';
import * as registry from './registry.js';
import { normalize, mergePools } from './token.js';
import * as tape from './tape.js';
import * as treasury from './treasury.js';
import * as pairs from './pairs.js';

const stats = new Map(); // mint -> last normalized market data
const pools = new Map(); // mint -> main pool, survives refreshes
const asked = new Map(); // mint -> when we last asked the feed about it
const trails = new Map(); // mint -> [time, price] every few minutes, for the small charts
let lastSeen = 0, updatedAt = 0, busy = null;

const put = (raw) => { const t = normalize(raw); t.at = Date.now(); stats.set(t.mint, t); note(t); return t; };
const DAY = 24 * 3600e3;
function note(t) {
  if (!(t.price > 0)) return;
  const list = trails.get(t.mint) || [];
  if (list.length && t.at - list.at(-1)[0] < 5 * 60_000) return;
  list.push([t.at, t.price]);
  while (list[0][0] < t.at - DAY) list.shift();
  trails.set(t.mint, list);
}
// The last day as [minutes ago, price]. Before we started watching, it's worked back from the change over each window.
export function trail(t, seen = trails.get(t.mint) || [], now = Date.now()) {
  if (!(t.price > 0)) return [];
  const own = seen.filter(([at]) => at >= now - DAY).map(([at, p]) => [(now - at) / 60_000, p]), oldest = own[0]?.[0] ?? 0;
  // A coin younger than a window only goes back to its launch.
  const age = t.createdAt ? Math.max(1, (now - t.createdAt) / 60_000) : Infinity, all = [['h24', 1440], ['h6', 360], ['h1', 60], ['m5', 5]];
  const before = all.filter(([, m], i) => !i || m < age).map(([w, m]) => [w, Math.min(m, age)]).filter(([w, m]) => m > oldest && t.stats[w].change != null && t.stats[w].change > -100).map(([w, m]) => [m, t.price / (1 + t.stats[w].change / 100)]);
  const step = Math.ceil(own.length / 60) || 1;
  return [...before, ...own.filter((_, i) => i % step === 0), [0, t.price]];
}
export const listed = (mint) => (launch.isLive(mint) || launch.isSoon(mint)) && !registry.isHidden(mint);

// One coin: what the dev launched, plus live numbers once a feed has them.
// If the feed has nothing recent, the coin's own trades fill in.
const STALE = 3 * 60_000, own = new Map();
function chain(rec) {
  const list = treasury.tape(rec.mint), { id } = launch.pairOf(rec.mint), usd = id === 'PUMP' ? src.lastUsd()?.pump : pairs.lastRate(id); if (!list.length || !(usd > 0)) return null;
  const hit = own.get(rec.mint); if (hit && hit.n === list.length && Date.now() - hit.at < 10_000) return hit.t;
  const t = normalize({ ...launch.asToken(rec), ...tape.stats(list, usd), firstPool: { id: treasury.curveOf(rec.mint) } });
  own.set(rec.mint, { n: list.length, at: Date.now(), t }); return t;
}
// For its first day a coin's price comes from its own trades, which are seconds old. After that the
// feeds do better, because they know what its pair was worth at the time of each trade.
export const young = (mint) => Date.now() - (launch.get(mint)?.at || 0) < DAY;
export function coin(rec) {
  const seen = stats.get(rec.mint), c = !young(rec.mint) && seen?.price > 0 && Date.now() - seen.at < STALE ? null : chain(rec);
  const t = { ...(c && seen ? { ...seen, pool: seen.pool || c.pool, price: c.price, mcap: c.mcap, fdv: c.fdv, stats: c.stats } : c || seen || normalize(launch.asToken(rec))) };
  const p = registry.profile(rec.mint);
  Object.assign(t, { name: rec.name, symbol: rec.symbol, icon: p?.logo || rec.profile.logo, banner: p?.banner || null, dev: rec.wallet || t.dev, createdAt: rec.at, soon: rec.status === 'soon', house: Boolean(rec.house), counts: !rec.house || Boolean(rec.split), official: Boolean(rec.official), build: Boolean(rec.build), pair: rec.quote === 'SOL' ? 'SOL' : launch.pairOf(rec.mint).symbol, tracked: stats.has(rec.mint) }, pools.get(rec.mint));
  const c2 = treasury.curve(rec.mint);
  t.curve = c2?.progress ?? t.curve; t.graduated = Boolean(t.graduatedAt || c2?.graduated); if (t.graduated) t.curve = 100;
  t.trail = trail(t);
  return t;
}
export const get = (mint) => (listed(mint) ? coin(launch.get(mint)) : null);
export function enrich(mint, list) {
  const t = mergePools({}, list);
  if (t.pool) pools.set(mint, t);
}
export async function refresh(mints) {
  if (!mints.length) return;
  for (const m of mints) asked.set(m, Date.now());
  (await src.jupMints(mints)).filter((r) => mints.includes(r.id)).forEach(put);
  updatedAt = Date.now();
}
// The loop keeps coins fresh while anyone is here. This only covers the first look, however many people are looking.
export async function fresh(mint) { lastSeen = Date.now(); if (!(asked.get(mint) > Date.now() - 15_000)) await refresh([mint]); }

// Newest and busiest coins refresh every round. The long tail takes turns.
let turn = 0;
function due() {
  const all = launch.live().map((r) => r.mint);
  if (all.length <= 200) return all;
  const hot = new Set([...all.slice(0, 60), ...[...all].sort((a, b) => (stats.get(b)?.stats.h1.volume || 0) - (stats.get(a)?.stats.h1.volume || 0)).slice(0, 60)]);
  const rest = all.filter((m) => !hot.has(m)), n = 80, at = (turn++ * n) % rest.length;
  return [...hot, ...rest.slice(at, at + n)];
}
const round = () => (busy ||= Promise.all([refresh(due()), launch.live().length ? src.usdPrices() : null, treasury.rates().catch(() => {})]).catch(() => {}).finally(() => { busy = null; }));
export async function touch() {
  lastSeen = Date.now();
  if (Date.now() - updatedAt > 60_000) await round();
}
export const startLoops = () => setInterval(() => { if (Date.now() - lastSeen < 3 * 60_000) round(); }, 6_000).unref();

const WINDOWS = ['m5', 'h1', 'h6', 'h24'];
const SORTS = {
  age: (t) => t.createdAt, mcap: (t) => t.mcap, liquidity: (t) => t.liquidity, holders: (t) => t.holders,
  volume: (t, w) => t.stats[w].volume, change: (t, w) => t.stats[w].change, traders: (t, w) => t.stats[w].traders,
};
export function list(q) {
  const w = WINDOWS.includes(q.window) ? q.window : 'h24';
  const mw = WINDOWS.includes(q.movers) ? q.movers : w; // Top movers can use its own time window
  const key = SORTS[Object.hasOwn(SORTS, q.sort) ? q.sort : 'age'], dir = q.dir === 'asc' ? 1 : -1;
  const all = launch.live().filter((r) => !registry.isHidden(r.mint)).map(coin);
  const here = all.filter((t) => !t.official); // our own coin has its own strip above the list
  const rows = q.show === 'graduated' ? here.filter((t) => t.graduated) : q.show === 'build' ? here.filter((t) => t.build) : here;
  rows.sort((a, b) => { const x = key(a, w), y = key(b, w); return x == null ? 1 : y == null ? -1 : (x - y) * dir; });
  const sum = (f) => all.reduce((n, t) => n + (f(t) || 0), 0);
  return {
    updatedAt, window: w, total: rows.length,
    official: all.find((t) => t.official) || null,
    totals: { coins: all.length, launched: all.filter((t) => !t.official && !t.house).length, volume: sum((t) => t.stats.h24.volume), mcap: sum((t) => t.mcap), graduated: all.filter((t) => t.graduated).length },
    movers: here.filter((t) => t.stats[mw].change != null && t.stats[mw].volume > 0).sort((a, b) => b.stats[mw].change - a.stats[mw].change).slice(0, 10),
    rows: rows.slice(0, 200),
  };
}
// Every coin in the three stages of its life, slim enough to ask for every two seconds.
export const STRETCH = 50; // percent of the curve
let beat = { at: 0 };
function last(mint) {
  const list = treasury.tape(mint).slice(-60); if (!list.length) return null;
  const x = list.reduce((a, b) => (b.at >= a.at ? b : a)), { id } = launch.pairOf(mint), rate = id === 'PUMP' ? src.lastUsd()?.pump : pairs.lastRate(id);
  return { key: x.key, side: x.side, at: x.at, usd: rate > 0 ? x.quote * rate : null };
}
export function pulse() {
  if (Date.now() - beat.at < 1000) return beat.view;
  const cols = { fresh: [], stretch: [], graduated: [] };
  for (const r of launch.live()) {
    if (registry.isHidden(r.mint)) continue;
    const t = coin(r), s = (w) => ({ change: t.stats[w].change, volume: t.stats[w].volume, buys: t.stats[w].buys, sells: t.stats[w].sells });
    cols[t.graduated ? 'graduated' : t.curve >= STRETCH ? 'stretch' : 'fresh'].push({
      mint: t.mint, name: t.name, symbol: t.symbol, icon: t.icon, pair: t.pair, official: t.official, build: t.build, createdAt: t.createdAt, graduatedAt: t.graduatedAt, curve: t.curve, flags: t.flags,
      mcap: t.mcap, holders: t.holders, top: t.audit.top, devHolds: t.audit.devHolds, devMints: t.audit.devMints, links: registry.profile(r.mint) || r.profile, stats: { m5: s('m5'), h1: s('h1'), h24: s('h24') }, last: last(r.mint),
    });
  }
  cols.fresh.sort((a, b) => b.createdAt - a.createdAt); cols.stretch.sort((a, b) => b.curve - a.curve);
  cols.graduated.sort((a, b) => (b.graduatedAt || b.createdAt) - (a.graduatedAt || a.createdAt));
  const view = { at: Date.now(), stretch: STRETCH, total: Object.values(cols).reduce((n, c) => n + c.length, 0), cols: Object.fromEntries(Object.entries(cols).map(([k, c]) => [k, c.slice(0, 60)])) };
  beat = { at: Date.now(), view }; return view;
}
export function search(q) {
  const s = q.replace(/^\$/, '').toLowerCase();
  return launch.live().filter((r) => !registry.isHidden(r.mint) && (r.symbol.toLowerCase().includes(s) || r.name.toLowerCase().includes(s))).slice(0, 8).map(coin);
}
export const byDev = (wallet) => launch.live().filter((r) => r.wallet === wallet && !registry.isHidden(r.mint)).map(coin);
export const status = () => ({ tokens: launch.live().length, updatedAt });
