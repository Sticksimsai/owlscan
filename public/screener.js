import { $, $$, api, esc, msg, skeleton, icon, usd, price, pct, ago, count, star, flags, watched, spark } from './ui.js';

const WIN = { m5: '5m', h1: '1h', h6: '6h', h24: '24h' };
const VIEWS = { age: 'New', volume: 'Trending', mcap: 'Top', graduated: 'Graduated' };
const COLS = [['price', 'Price', 0, 'opt2'], ['spark', 'Trend', 0, 'opt'], ['change', 'Change', 1, ''], ['mcap', 'Market cap', 1, ''], ['volume', 'Volume', 1, 'opt2'], ['liquidity', 'Liquidity', 1, 'opt'], ['holders', 'Holders', 1, 'opt'], ['age', 'Age', 1, '']];

const rows = (list, w) => list.map((t) => {
  const s = t.stats[w], b = s.buyVolume + s.sellVolume;
  return `<tr data-href="/token/${esc(t.mint)}"><td class="l" style="width:1%">${star(t.mint)}</td>
  <td class="l"><a class="tok" href="/token/${esc(t.mint)}">${icon(t)}<div><b>${esc(t.symbol)}</b> ${flags(t)}<small>${esc(t.name)}</small></div></a></td>
  <td class="opt2">${price(t.price)}</td><td class="opt">${spark(t)}</td><td>${pct(s.change)}</td><td>${usd(t.mcap)}</td>
  <td class="opt2">${usd(s.volume)}${b ? `<span class="split" title="${Math.round((s.buyVolume / b) * 100)}% buys"><i style="width:${(s.buyVolume / b) * 100}%"></i></span>` : ''}</td>
  <td class="opt">${usd(t.liquidity)}</td><td class="opt">${count(t.holders)}</td><td>${ago(t.createdAt)}</td></tr>`;
}).join('');
const heads = (st, sortable = true) => `<tr><th></th><th class="l">Coin</th>${COLS.map(([k, l, s, c]) => `<th class="${c}" ${sortable && st.sort === k ? `aria-sort="${st.dir === 'asc' ? 'ascending' : 'descending'}"` : ''}>${s && sortable ? `<button data-sort="${k}">${l}</button>` : l}</th>`).join('')}</tr>`;
const card = (t) => `<a class="card" href="/token/${esc(t.mint)}"><div class="cover">${t.banner ? `<img src="${esc(t.banner)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</div><div class="who">${icon(t)}<div><b>${esc(t.symbol)}</b><small>${esc(t.name)}</small></div></div><div class="facts"><span>${t.mcap == null ? 'Just launched' : usd(t.mcap)}</span>${t.stats.h24.change == null ? '' : pct(t.stats.h24.change)}<span class="dim">${ago(t.createdAt)}</span></div></a>`;

export async function coins(el, ctx) {
  // The view lives in the URL so it can be bookmarked or shared.
  const st = { window: 'h24', sort: 'age', dir: 'desc', show: '', ...Object.fromEntries(new URLSearchParams(location.search)) };
  if (!WIN[st.window]) st.window = 'h24';
  const view = () => (st.show === 'graduated' ? 'graduated' : st.sort);
  const seg = (label, attr, list, on) => `<div class="seg" role="group" aria-label="${label}">${Object.entries(list).map(([k, l]) => `<button data-${attr}="${k}" aria-pressed="${k === on}">${l}</button>`).join('')}</div>`;
  el.innerHTML = `<div class="head"><div><h1>Coins launched on PumpScreener</h1><p>Launching costs $100. It keeps the slop out and pays back people who lose.</p></div></div>
  <div class="sum" id="sum"></div><section id="here"></section>
  <div id="list"><div class="bar">${seg('View', 'view', VIEWS, view())}${seg('Time window', 'win', WIN, st.window)}</div>
  <div class="scroll"><table><thead id="th"></thead><tbody id="tb"><tr><td colspan="10" style="padding:0">${skeleton(7)}</td></tr></tbody></table></div></div>`;
  let n = 0;
  async function load(user) {
    const id = ++n;
    const q = new URLSearchParams(Object.entries(st).filter(([, v]) => v));
    if (user) history.replaceState(null, '', `/?${q}`);
    try {
      const d = await api(`/api/coins?${q}`);
      if (!ctx.live() || id !== n) return;
      if (!d.totals.coins) {
        $('#sum').hidden = true; $('#here').innerHTML = '';
        $('#list').innerHTML = `<div class="first"><h2>No coins yet. Yours can be the first.</h2><p>It costs $100, which goes to people who lose. Your picture, banner and X are on its page the moment it goes live.</p><a class="btn light" href="/launch">Launch a coin</a></div>`;
        return;
      }
      if (!$('#th')) return; // the first coin just arrived; the next visit draws the table
      $('#th').innerHTML = heads(st);
      $('#tb').innerHTML = d.rows.length ? rows(d.rows, st.window) : `<tr><td colspan="10">${msg('Nothing has graduated yet', 'Coins move here once they fill their Pump.fun curve.')}</td></tr>`;
      $('#sum').innerHTML = [['Coins launched', count(d.totals.coins)], [`${WIN[st.window]} volume`, usd(d.totals.volume)], ['Combined market cap', usd(d.totals.mcap)], ['Graduated', count(d.totals.graduated)]].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
    } catch (e) { if (ctx.live() && $('#tb') && !$('#tb tr[data-href]')) $('#tb').innerHTML = `<tr><td colspan="10">${msg('Couldn’t load coins', e.message, true)}</td></tr>`; }
  }
  async function newest() {
    const d = await api('/api/coins?sort=age').catch(() => null);
    if (ctx.live() && d?.rows.length) $('#here').innerHTML = `<h2>Just launched</h2><div class="rail">${d.rows.slice(0, 8).map(card).join('')}</div>`;
  }
  const press = () => { $$('[data-view]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.view === view())); $$('[data-win]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.win === st.window)); };
  el.onclick = (e) => {
    if (!ctx.live()) return;
    const w = e.target.closest('[data-win]'), s = e.target.closest('[data-sort]'), v = e.target.closest('[data-view]');
    if (w) st.window = w.dataset.win;
    else if (v) { const g = v.dataset.view === 'graduated'; st.show = g ? 'graduated' : ''; st.sort = g ? 'age' : v.dataset.view; st.dir = 'desc'; }
    else if (s) { const k = s.dataset.sort; st.dir = st.sort === k && st.dir === 'desc' ? 'asc' : 'desc'; st.sort = k; }
    else return;
    press(); load(true);
  };
  newest(); await load(); ctx.every(10_000, () => load()); ctx.every(20_000, newest);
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
