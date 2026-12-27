import { $, $$, api, esc, msg, skeleton, icon, usd, price, pct, ago, count, star, flags, watched, area, link } from './ui.js';
import { exampleCoins, exampleApi } from './example.js';

const WIN = { m5: '5m', h1: '1h', h6: '6h', h24: '24h' };
const VIEWS = { age: 'New', volume: 'Trending', mcap: 'Top', graduated: 'Graduated' };
const LOOK = { grid: 'Grid', list: 'List' };
const COLS = [['spark', 'Last 24h', 0, 'opt'], ['mcap', 'Market cap', 1, ''], ['change', 'Change', 1, ''], ['holders', 'Holders', 1, 'opt2'], ['volume', 'Volume', 1, 'opt2'], ['liquidity', 'Liquidity', 1, 'opt'], ['age', 'Age', 1, 'opt2']];

const who = (t) => `${icon(t)}<span class="nm2"><b>${esc(t.symbol)}</b> ${flags(t)}<small>${esc(t.name)}</small></span>`;
const rows = (list, w) => list.map((t) => {
  const s = t.stats[w], b = s.buyVolume + s.sellVolume;
  return `<tr data-href="${esc(link(t))}"><td class="l" style="width:1%">${t.example ? '' : star(t.mint)}</td>
  <td class="l"><a class="tok" href="${esc(link(t))}">${icon(t)}<div><b>${esc(t.symbol)}</b> ${flags(t)}<small>${esc(t.name)}</small></div></a></td>
  <td class="opt"><span class="mini">${area(t.trail)}</span></td><td><b class="cap">${usd(t.mcap)}</b></td><td>${pct(s.change)}</td><td class="opt2">${count(t.holders)}</td>
  <td class="opt2">${usd(s.volume)}${b ? `<span class="split" title="${Math.round((s.buyVolume / b) * 100)}% buys"><i style="width:${(s.buyVolume / b) * 100}%"></i></span>` : ''}</td>
  <td class="opt">${usd(t.liquidity)}</td><td class="opt2">${ago(t.createdAt)}</td></tr>`;
}).join('');
const heads = (st, sortable = true) => `<tr><th></th><th class="l">Coin</th>${COLS.map(([k, l, s, c]) => `<th class="${c}" ${sortable && st.sort === k ? `aria-sort="${st.dir === 'asc' ? 'ascending' : 'descending'}"` : ''}>${s && sortable ? `<button data-sort="${k}">${l}</button>` : l}</th>`).join('')}</tr>`;
const chip = (n) => (n == null ? '' : `<span class="chip ${n > 0 ? 'up' : n < 0 ? 'down' : ''}">${pct(n)}</span>`);
const facts = (t, w) => `<span class="facts"><span><i>Holders</i>${count(t.holders)}</span><span><i>${WIN[w]} volume</i>${usd(t.stats[w].volume)}</span><span><i>Age</i>${ago(t.createdAt)}</span></span>`;
const cap = (t) => (t.mcap == null ? 'New' : usd(t.mcap));
const tile = (t, w, i) => `<a class="mover" href="${esc(link(t))}"><span class="who">${who(t)}${t.example ? '<span class="tag warn">Example</span>' : `<span class="rank">${i + 1}</span>`}</span><span class="now"><b>${cap(t)}</b>${chip(t.stats[w].change)}</span><span class="plot" data-plot="${esc(t.mint)}">${area(t.trail)}</span>${facts(t, w)}</a>`;
const card = (t, w) => `<a class="card" href="${esc(link(t))}"><span class="who">${who(t)}${chip(t.stats[w].change)}</span><span class="mid"><span><i>Market cap</i><b>${cap(t)}</b></span><span class="plot">${area(t.trail)}</span></span>${facts(t, w)}</a>`;

export async function coins(el, ctx) {
  // The view lives in the URL so it can be bookmarked or shared.
  const st = { window: 'h24', sort: 'age', dir: 'desc', show: '', ...Object.fromEntries(new URLSearchParams(location.search)) };
  if (!WIN[st.window]) st.window = 'h24';
  let look = 'grid'; try { if (localStorage.getItem('pumpscreener:look') === 'list') look = 'list'; } catch { /* private mode */ }
  const view = () => (st.show === 'graduated' ? 'graduated' : st.sort);
  const seg = (label, attr, list, on) => `<div class="seg" role="group" aria-label="${label}">${Object.entries(list).map(([k, l]) => `<button data-${attr}="${k}" aria-pressed="${k === on}">${l}</button>`).join('')}</div>`;
  el.innerHTML = `<section class="hero"><div class="pitch"><h1>Slop stops here.</h1><p>Launching a coin costs $100. That keeps throwaway coins out, and the money goes into a treasury for people who lose.</p><div class="row"><a class="btn go" href="/launch">Launch a coin</a><a class="btn" href="/docs">How it works</a></div></div>
  <div class="film"><video id="film" src="/film.mp4" poster="/film.jpg" muted loop playsinline preload="metadata" aria-label="PumpScreener in 30 seconds: launching costs $100, which stops slop. Fees are split 50/50, and the treasury pays part back to people who lose."></video><button id="play" class="play" aria-label="Pause the video"></button></div>
  <div class="stats" id="sum">${['Treasury', 'Coins launched', '24h volume', 'Paid back'].map((k) => `<div><span>${k}</span><b>–</b></div>`).join('')}</div></section>
  <div id="eg"></div>
  <section id="here"><div class="sec"><h2>Top movers</h2>${seg('Time window', 'win', WIN, st.window)}</div><div class="movers" id="movers">${'<div class="mover"><div class="sk"></div></div>'.repeat(3)}</div></section>
  <section><div class="sec"><h2>All coins</h2><div class="picks">${seg('View', 'view', VIEWS, view())}${seg('Layout', 'look', LOOK, look)}</div></div><div id="list">${skeleton(5)}</div></section>`;
  let n = 0, coinsNow = null, money = null;
  function stats() {
    const v = [money?.open ? usd(money.usd) : '–', coinsNow ? count(coinsNow.totals.coins) : '–', coinsNow ? usd(coinsNow.totals.volume) : '–', money?.open ? usd(money.refunded) : '–'];
    $$('#sum b').forEach((b, i) => { b.innerHTML = v[i]; });
  }
  const treasury = async () => { money = await api('/api/treasury').catch(() => money); if (ctx.live()) stats(); };
  // Plays only while it's on screen, and never by itself for people who prefer less motion.
  const film = $('#film'), play = $('#play');
  let wanted = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const face = () => { play.dataset.on = film.paused ? '' : '1'; play.setAttribute('aria-label', film.paused ? 'Play the video' : 'Pause the video'); };
  film.onplay = film.onpause = face; face();
  play.onclick = () => { wanted = film.paused; wanted ? film.play().catch(() => {}) : film.pause(); };
  const eye = new IntersectionObserver(([e]) => { e.isIntersecting && wanted ? film.play().catch(() => {}) : film.pause(); }, { threshold: 0.15 });
  eye.observe(film); ctx.onLeave(() => eye.disconnect());
  async function load(user) {
    const id = ++n;
    const q = new URLSearchParams(Object.entries(st).filter(([, v]) => v));
    if (user) history.replaceState(null, '', `/?${q}`);
    try {
      const d = await api(`/api/coins?${q}`);
      if (!ctx.live() || id !== n) return;
      coinsNow = d; stats();
      draw();
    } catch (e) { if (ctx.live() && !coinsNow) { $('#here').hidden = true; $('#list').innerHTML = msg('Couldn’t load coins', e.message, true); } }
  }
  function draw() {
    // Until the first launch there's nothing to list, so show what it will look like and say so.
    const eg = !coinsNow.totals.coins, d = eg ? exampleCoins(st) : coinsNow;
    $('#eg').innerHTML = eg ? `<div class="egbar"><span class="tag warn">Example</span><p><b>No coins have launched yet.</b> The ones below are made up, to show how yours will look.</p><a class="btn" href="/example">See a coin’s page</a></div>` : '';
    $('#here').hidden = !d.movers?.length;
    $('#movers').innerHTML = (d.movers || []).map((t, i) => tile(t, st.window, i)).join('');
    sharpen(d.movers || []);
    $('#list').innerHTML = !d.rows.length ? `<div class="box">${msg('Nothing has graduated yet', 'Coins move here once they fill their Pump.fun curve.')}</div>`
      : look === 'grid' ? `<div class="grid">${d.rows.map((t) => card(t, st.window)).join('')}</div>` : `<div class="scroll"><table><thead>${heads(st)}</thead><tbody>${rows(d.rows, st.window)}</tbody></table></div>`;
  }
  // The three big tiles get real candles for the chosen window. Until those arrive they show the rough line.
  const fine = new Map(), FRAME = { m5: ['1m', 5], h1: ['1m', 60], h6: ['5m', 360], h24: ['15m', 1440] };
  function sharpen(list) {
    const w = st.window, [frame, mins] = FRAME[w];
    for (const t of list) {
      const key = `${t.mint}:${w}`, had = fine.get(key), put = () => { const box = $(`[data-plot="${CSS.escape(t.mint)}"]`); if (box && st.window === w && fine.get(key)?.pts.length > 1) box.innerHTML = area(fine.get(key).pts, `Price over ${WIN[w]}`); };
      if (had) put();
      if (!t.pool || Date.now() - (had?.at || 0) < 120_000) continue;
      fine.set(key, { at: Date.now(), pts: had?.pts || [] });
      const url = `/api/token/${t.mint}/candles?pool=${t.pool}&frame=${frame}`;
      (t.example ? exampleApi(t.example)(url) : api(url)).then((c) => {
        const end = Date.now() / 1000;
        fine.set(key, { at: Date.now(), pts: c.filter((x) => end - x.time <= (mins + 2) * 60).map((x, i, l) => [i === l.length - 1 ? 0 : Math.max(0, (end - x.time) / 60), x.close]) });
        if (ctx.live()) put();
      }).catch(() => {});
    }
  }
  const press = () => { $$('[data-view]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.view === view())); $$('[data-win]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.win === st.window)); $$('[data-look]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.look === look)); };
  el.onclick = (e) => {
    if (!ctx.live()) return;
    const w = e.target.closest('[data-win]'), s = e.target.closest('[data-sort]'), v = e.target.closest('[data-view]'), l = e.target.closest('[data-look]');
    if (l) { look = l.dataset.look; try { localStorage.setItem('pumpscreener:look', look); } catch { /* private mode */ } press(); if (coinsNow) draw(); return; }
    if (w) st.window = w.dataset.win;
    else if (v) { const g = v.dataset.view === 'graduated'; st.show = g ? 'graduated' : ''; st.sort = g ? 'age' : v.dataset.view; st.dir = 'desc'; }
    else if (s) { const k = s.dataset.sort; st.dir = st.sort === k && st.dir === 'desc' ? 'asc' : 'desc'; st.sort = k; }
    else return;
    press(); load(true);
  };
  treasury(); ctx.every(30_000, treasury); await load(); ctx.every(10_000, () => load());
}

export async function watchlist(el, ctx) {
  el.innerHTML = `<div class="head"><div><h1>Watchlist</h1><p>Saved in this browser</p></div></div><div id="w">${skeleton(4)}</div>`;
  async function load() {
    const m = watched();
    const none = () => { $('#w').innerHTML = msg('Nothing saved yet', 'Tap the star beside any coin to keep it here.'); };
    if (!m.length) return none();
    try {
      const list = await api(`/api/tokens?mints=${m.join(',')}`);
      if (!ctx.live()) return;
      if (list.length) $('#w').innerHTML = `<div class="scroll"><table><thead>${heads({}, false)}</thead><tbody>${rows(list, 'h24')}</tbody></table></div>`; else none();
    } catch (e) { if (ctx.live() && !$('#w table')) $('#w').innerHTML = msg('Couldn’t load your watchlist', e.message, true); }
  }
  await load(); ctx.every(15_000, load);
}
