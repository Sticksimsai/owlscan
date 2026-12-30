import { $, $$, api, esc, msg, skeleton, icon, usd, pct, ago, count, star, flags, watched, area, link } from './ui.js';
import { movers, SPAN } from './movers.js';

const WIN = { m5: '5m', h1: '1h', h6: '6h', h24: '24h' };
const SORTS = { age: ['New', 'Newest first', 'Oldest first'], mcap: ['Market cap'], holders: ['Holders'], volume: ['Volume'], change: ['24h change'] };
const SHOW = { '': 'All', build: 'Build mode', graduated: 'Graduated' };
const LOOK = { grid: 'Grid', list: 'List' };
const COLS = [['spark', 'Last 24h', 0, 'opt'], ['mcap', 'Market cap', 1, ''], ['change', '24h', 1, ''], ['holders', 'Holders', 1, 'opt2'], ['volume', 'Volume', 1, 'opt2'], ['liquidity', 'Liquidity', 1, 'opt'], ['age', 'Age', 1, 'opt2']];

const who = (t) => `${icon(t)}<span class="nm2"><b>${esc(t.symbol)}</b> ${flags(t)}${t.build ? ' <span class="tag ok">Build</span>' : ''}<small>${esc(t.name)}</small></span>`;
const rows = (list, w) => list.map((t) => {
  const s = t.stats[w], b = s.buyVolume + s.sellVolume;
  return `<tr data-href="${esc(link(t))}"><td class="l" style="width:1%">${star(t.mint)}</td>
  <td class="l"><a class="tok" href="${esc(link(t))}">${icon(t)}<div><b>${esc(t.symbol)}</b> ${flags(t)}<small>${esc(t.name)}</small></div></a></td>
  <td class="opt"><span class="mini">${area(t.trail)}</span></td><td><b class="cap" data-cap="${esc(t.mint)}">${usd(t.mcap)}</b></td><td data-pct="${esc(t.mint)}">${pct(s.change)}</td><td class="opt2">${count(t.holders)}</td>
  <td class="opt2">${usd(s.volume)}${b ? `<span class="split" title="${Math.round((s.buyVolume / b) * 100)}% buys"><i style="width:${(s.buyVolume / b) * 100}%"></i></span>` : ''}</td>
  <td class="opt">${usd(t.liquidity)}</td><td class="opt2">${ago(t.createdAt)}</td></tr>`;
}).join('');
const heads = (st, sortable = true) => `<tr><th></th><th class="l">Coin</th>${COLS.map(([k, l, s, c]) => `<th class="${c}" ${sortable && st.sort === k ? `aria-sort="${st.dir === 'asc' ? 'ascending' : 'descending'}"` : ''}>${s && sortable ? `<button data-sort="${k}">${l}</button>` : l}</th>`).join('')}</tr>`;
const chip = (n) => (n == null ? '' : `<span class="chip ${n > 0 ? 'up' : n < 0 ? 'down' : ''}">${pct(n)}</span>`);
const facts = (t, w) => `<span class="facts"><span><i>Holders</i>${count(t.holders)}</span><span><i>${WIN[w]} volume</i>${usd(t.stats[w].volume)}</span><span><i>Age</i>${ago(t.createdAt)}</span></span>`;
const cap = (t) => (t.mcap == null ? 'New' : usd(t.mcap));
const card = (t, w) => `<a class="card" href="${esc(link(t))}"><span class="who">${who(t)}<span data-chg="${esc(t.mint)}">${chip(t.stats[w].change)}</span></span><span class="mid"><span><i>Market cap</i><b data-cap="${esc(t.mint)}">${cap(t)}</b></span><span class="plot">${area(t.trail)}</span></span>${facts(t, w)}</a>`;

export async function coins(el, ctx) {
  // The view lives in the URL so it can be bookmarked or shared.
  const st = { movers: 'h1', sort: 'age', dir: 'desc', show: '', ...Object.fromEntries(new URLSearchParams(location.search)) };
  delete st.window; if (!WIN[st.movers]) st.movers = 'h1'; if (!SORTS[st.sort] && st.sort !== 'liquidity') st.sort = 'age';
  const W = 'h24';
  let look = 'grid'; try { if (localStorage.getItem('pumpscreener:look') === 'list') look = 'list'; } catch { /* private mode */ }
  const seg = (label, attr, list, on) => `<div class="seg" role="group" aria-label="${label}">${Object.entries(list).map(([k, l]) => `<button data-${attr}="${k}" aria-pressed="${k === on}">${l}</button>`).join('')}</div>`;
  const way = (k, dir) => SORTS[k][dir === 'desc' ? 1 : 2] || (dir === 'desc' ? 'high to low' : 'low to high');
  const sorts = () => Object.entries(SORTS).map(([k, [l]]) => { const on = st.sort === k, w = way(k, on ? st.dir : 'desc'); return `<button data-sort="${k}" aria-pressed="${on}" title="${on ? `Showing ${w}. Press to flip` : w}">${on ? (SORTS[k][1] ? w : `${l}: ${w}`) : l}${on ? `<i aria-hidden="true">${st.dir === 'desc' ? '↓' : '↑'}</i>` : ''}</button>`; }).join('');
  el.innerHTML = `<section class="hero"><div class="pitch"><h1>Slop stops here.</h1><p>Launching a coin costs $100. That keeps throwaway coins out, and the money goes into a treasury for people who lose.</p><div class="row"><a class="btn go" href="/launch">Launch a coin</a><a class="btn" href="/studio">Build with AI</a><a class="btn" href="/docs">How it works</a></div></div>
  <div class="film"><video id="film" src="/film.mp4" poster="/film.jpg" muted loop playsinline preload="metadata" aria-label="A pixel computer fills up with free slop coins and crashes. Slopless installs, bins them all and adds a $100 launch fee."></video><button id="play" class="play" aria-label="Pause the video"></button></div>
  <div class="stats" id="sum">${['Treasury', 'Coins launched', '24h volume', 'Paid back'].map((k) => `<div><span>${k}</span><b>–</b></div>`).join('')}</div></section>
  <section class="maincoin" id="main-coin" hidden></section>
  <section id="here"><div class="sec"><h2>Top movers <span class="livetag">Live</span></h2><div class="picks">${seg('Time window', 'win', WIN, st.movers)}<button class="btn roller" data-roll aria-pressed="true">Pause</button></div></div><div class="movers" id="movers"><div class="sk"></div></div></section>
  <section><div class="sec"><h2>All coins</h2><div class="picks" id="tools"><div class="seg" id="sorts" role="group" aria-label="Sort by">${sorts()}</div>${seg('Show', 'show', SHOW, st.show)}${seg('Layout', 'look', LOOK, look)}</div></div><div id="list">${skeleton(5)}</div></section>`;
  let n = 0, coinsNow = null, money = null, beat = 0;
  function stats() {
    const t = coinsNow?.official, box = $('#main-coin'); box.hidden = !t;
    if (t) { const h = `<a class="mc" href="${esc(link(t))}">${icon(t)}<span><b>$${esc(t.symbol)}</b><small>Our main coin</small></span></a><span class="mcap"><i>Market cap</i><b>${cap(t)}</b>${chip(t.stats.h24.change)}</span><button class="ca" data-copy="${esc(t.mint)}" title="Copy the contract address"><i>CA</i><code>${esc(t.mint)}</code><u>Copy</u></button>`; if (box._h !== h) { box._h = h; box.innerHTML = h; } }
    const v = [money?.open ? usd(money.usd) : '–', coinsNow ? count(coinsNow.totals.launched) : '–', coinsNow ? usd(coinsNow.totals.volume) : '–', money?.open ? usd(money.refunded) : '–'];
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
      const same = !user && coinsNow && $('#list [data-cap]') && Boolean(coinsNow.totals.launched) === Boolean(d.totals.launched) && ++beat % 10;
      coinsNow = d; stats();
      same ? tick() : draw();
    } catch (e) { if (ctx.live() && !coinsNow) { $('#here').hidden = true; $('#list').innerHTML = msg('Couldn’t load coins', e.message, true); } }
  }
  // Candles for the line on each mover, as [seconds, price].
  const FRAME = { m5: '1m', h1: '1m', h6: '5m', h24: '15m' };
  const past = async (t, w) => { const url = `/api/token/${t.mint}/candles?pool=${t.pool}&frame=${FRAME[w]}`, from = Date.now() / 1000 - SPAN[w] - 60; return (await api(url)).filter((c) => c.time >= from).map((c) => [c.time, c.close]); };
  const row = movers($('#movers'), past); ctx.onLeave(() => row.stop());
  let order = '';
  function draw() {
    const d = coinsNow, none = !d.totals.launched; $('#tools').hidden = none;
    $('#here').hidden = !d.movers?.length;
    row.set(d.movers || [], st.movers); $('[data-roll]').hidden = !row.rolls();
    const html = !d.rows.length ? `<div class="box">${none ? '<div class="msg"><b>No coins yet</b>The first launch shows up here.<br><a class="btn go" href="/launch">Launch the first coin</a></div>' : st.show === 'build' ? msg('Nobody is in Build mode yet', 'Creators can choose it when they launch.') : st.show ? msg('Nothing has graduated yet', 'Coins move here once they fill their Pump.fun curve.') : msg('Nothing to show', '')}</div>`
      : look === 'grid' ? `<div class="grid">${d.rows.map((t) => card(t, W)).join('')}</div>` : `<div class="scroll"><table><thead>${heads(st)}</thead><tbody>${rows(d.rows, W)}</tbody></table></div>`;
    $('#list').innerHTML = html; order = d.rows.map((t) => t.mint).join();
  }
  // Moves the numbers without rebuilding the cards.
  function tick() {
    const d = coinsNow; row.set(d.movers || [], st.movers);
    if (d.rows.map((t) => t.mint).join() !== order) return draw();
    for (const t of d.rows) {
      const m = CSS.escape(t.mint), c = $(`#list [data-cap="${m}"]`), v = cap(t); if (!c) continue;
      if (c.innerHTML !== v) c.innerHTML = v;
      const g = $(`#list [data-chg="${m}"]`), p = $(`#list [data-pct="${m}"]`); if (g) g.innerHTML = chip(t.stats[W].change); if (p) p.innerHTML = pct(t.stats[W].change);
    }
  }
  const press = () => { $('#sorts').innerHTML = sorts(); for (const [k, v] of [['win', st.movers], ['show', st.show], ['look', look]]) $$(`[data-${k}]`).forEach((b) => b.setAttribute('aria-pressed', b.dataset[k] === v)); };
  el.onclick = (e) => {
    if (!ctx.live()) return;
    const b = e.target.closest('[data-win],[data-sort],[data-show],[data-look],[data-roll]'); if (!b) return;
    const { win, sort, show, look: l, roll } = b.dataset;
    if (roll != null) { const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', on); b.textContent = on ? 'Pause' : 'Play'; row.play(on); return; }
    if (l) { look = l; try { localStorage.setItem('pumpscreener:look', look); } catch { /* private mode */ } }
    if (win) st.movers = win;
    if (show != null) st.show = show;
    if (sort) { st.dir = st.sort === sort && st.dir === 'desc' ? 'asc' : 'desc'; st.sort = sort; }
    press(); if (sort) $(`#sorts [data-sort="${sort}"]`)?.focus({ preventScroll: true });
    if (coinsNow && l) draw();
    if (!l) load(true);
  };
  treasury(); ctx.every(30_000, treasury); await load(); ctx.every(6_000, () => load());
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
