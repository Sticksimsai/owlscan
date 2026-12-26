import { $, $$, api, esc, msg, skeleton, icon, usd, price, pct, ago, count, star, flags, watched } from './ui.js';

const WIN = { m5: '5m', h1: '1h', h6: '6h', h24: '24h' };
const COLS = [['price', 'Price', 0, 'opt2'], ['change', 'Change', 1, ''], ['mcap', 'Market cap', 1, ''], ['volume', 'Volume', 1, ''], ['liquidity', 'Liquidity', 1, 'opt'], ['holders', 'Holders', 1, 'opt'], ['traders', 'Traders', 1, 'opt'], ['age', 'Age', 1, 'opt']];
const RANGES = [['mcap', 'Market cap ($)', 1], ['vol', 'Volume ($)', 1], ['liq', 'Liquidity ($)', 1], ['holders', 'Holders, at least', 0], ['age', 'Age in hours, at most', 0]];
const DEF = { window: 'h24', sort: 'volume', dir: 'desc', scope: 'launch', mcapMin: '10000', liqMin: '3000' };

export const rows = (list, w) => list.map((t) => {
  const s = t.stats[w], b = s.buyVolume + s.sellVolume;
  return `<tr data-href="/token/${esc(t.mint)}"><td class="l" style="width:1%">${star(t.mint)}</td>
  <td class="l"><a class="tok" href="/token/${esc(t.mint)}">${icon(t)}<div><b>${esc(t.symbol)}</b> ${flags(t)}<small>${esc(t.name)}${t.launchpad ? ` · ${esc(t.launchpad)}` : ''}</small></div></a></td>
  <td class="opt2">${price(t.price)}</td><td>${pct(s.change)}</td><td>${usd(t.mcap)}</td>
  <td>${usd(s.volume)}${b ? `<span class="split" title="${Math.round((s.buyVolume / b) * 100)}% buys"><i style="width:${(s.buyVolume / b) * 100}%"></i></span>` : ''}</td>
  <td class="opt">${usd(t.liquidity)}</td><td class="opt">${count(t.holders)}</td><td class="opt">${count(s.traders)}</td><td class="opt">${ago(t.createdAt)}</td></tr>`;
}).join('');
const heads = (st, sortable = true) => `<tr><th></th><th class="l">Token</th>${COLS.map(([k, l, s, c]) => `<th class="${c}" ${sortable && st.sort === k ? `aria-sort="${st.dir === 'asc' ? 'ascending' : 'descending'}"` : ''}>${s && sortable ? `<button data-sort="${k}">${l}</button>` : l}</th>`).join('')}</tr>`;

export async function screener(el, ctx) {
  // Filters live in the URL so a view can be bookmarked or shared.
  const p = new URLSearchParams(location.search);
  const st = p.size ? { window: 'h24', sort: 'volume', dir: 'desc', ...Object.fromEntries(p) } : { ...DEF };
  if (!WIN[st.window]) st.window = 'h24';
  el.innerHTML = `<div class="head"><div><h1>Solana tokens, live</h1><p id="count">Loading markets</p></div><div class="sum" id="sum"></div></div>
  <div class="bar"><div class="seg" role="group" aria-label="Time window">${Object.entries(WIN).map(([k, l]) => `<button data-win="${k}" aria-pressed="${st.window === k}">${l}</button>`).join('')}</div>
  <select id="scope" aria-label="Token type"><option value="launch">Launchpad coins</option><option value="" ${st.scope === 'launch' ? '' : 'selected'}>All tokens</option></select><select id="pad" aria-label="Launchpad"><option value="">All launchpads</option></select><select id="quote" aria-label="Paired with"><option value="">Any pair</option></select>
  <button class="btn" id="more" aria-expanded="false">Filters</button><label class="check"><input type="checkbox" id="flagged" ${st.flagged === '1' ? 'checked' : ''}><span id="flabel">Show flagged</span></label></div>
  <form class="filters" id="filters" hidden>${RANGES.map(([k, l, two]) => `<fieldset><legend>${l}</legend>${two ? `<input name="${k}Min" inputmode="decimal" placeholder="Min" aria-label="${l} minimum" value="${esc(st[k + 'Min'])}"><input name="${k}Max" inputmode="decimal" placeholder="Max" aria-label="${l} maximum" value="${esc(st[k + 'Max'])}">` : `<input name="${k}${k === 'age' ? 'Max' : 'Min'}" inputmode="decimal" placeholder="Any" aria-label="${l}" value="${esc(st[k + (k === 'age' ? 'Max' : 'Min')])}">`}</fieldset>`).join('')}
  <div style="display:flex;gap:8px;align-items:end"><button class="btn main">Apply filters</button><button class="btn" type="button" id="reset">Reset</button></div></form>
  <div class="scroll"><table><thead id="th"></thead><tbody id="tb"><tr><td colspan="10" style="padding:0">${skeleton(9)}</td></tr></tbody></table></div>`;
  const fill = (sel, list, all, val) => {
    const names = list.map((x) => x.name); if (val && !names.includes(val)) list = [...list, { name: val, n: 0 }];
    sel.innerHTML = `<option value="">${all}</option>` + list.map((x) => `<option value="${esc(x.name)}" ${x.name === val ? 'selected' : ''}>${esc(x.name)} (${x.n})</option>`).join('');
  };
  let n = 0;
  async function load(user) {
    const id = ++n;
    const q = new URLSearchParams(Object.entries(st).filter(([, v]) => v !== '' && v != null));
    if (user) history.replaceState(null, '', `/?${q}`);
    try {
      const d = await api(`/api/screener?${q}`);
      if (!ctx.live() || id !== n) return;
      $('#th').innerHTML = heads(st);
      $('#tb').innerHTML = d.rows.length ? rows(d.rows, st.window) : `<tr><td colspan="10">${d.tracked ? msg('No tokens match these filters', 'Widen a range or show flagged tokens.') : msg('Markets are still loading', 'The price feed hasn’t answered yet.', true)}</td></tr>`;
      $('#count').textContent = `${d.total.toLocaleString('en-US')} of ${d.tracked.toLocaleString('en-US')} active markets${d.total > 200 ? ', top 200 shown' : ''}`;
      $('#flabel').textContent = d.hidden ? `Show ${d.hidden} flagged` : 'Show flagged';
      $('#sum').innerHTML = [[usd(d.totals.volume), `${WIN[st.window]} volume`], [usd(d.totals.liquidity), 'Liquidity'], [`${d.total ? Math.round((d.totals.up / d.total) * 100) : 0}%`, 'Trading up']].map(([a, b]) => `<div><b>${a}</b><span>${b}</span></div>`).join('');
      if (!$('#pad').matches(':focus')) fill($('#pad'), d.launchpads, 'All launchpads', st.launchpad);
      if (!$('#quote').matches(':focus')) fill($('#quote'), d.quotes, 'Any pair', st.quote);
    } catch (e) { if (ctx.live() && !$('#tb tr[data-href]')) $('#tb').innerHTML = `<tr><td colspan="10">${msg('Couldn’t load markets', e.message, true)}</td></tr>`; }
  }
  el.onclick = (e) => {
    if (!ctx.live()) return;
    const w = e.target.closest('[data-win]'), s = e.target.closest('[data-sort]');
    if (w) { st.window = w.dataset.win; $$('[data-win]').forEach((b) => b.setAttribute('aria-pressed', b === w)); load(true); }
    if (s) { const k = s.dataset.sort; st.dir = st.sort === k && st.dir === 'desc' ? 'asc' : 'desc'; st.sort = k; load(true); }
  };
  $('#more').onclick = () => { const f = $('#filters'); f.hidden = !f.hidden; $('#more').setAttribute('aria-expanded', !f.hidden); };
  $('#scope').onchange = (e) => { st.scope = e.target.value; st.launchpad = ''; load(true); };
  $('#pad').onchange = (e) => { st.launchpad = e.target.value; e.target.blur(); load(true); };
  $('#quote').onchange = (e) => { st.quote = e.target.value; e.target.blur(); load(true); };
  $('#flagged').onchange = (e) => { st.flagged = e.target.checked ? '1' : ''; load(true); };
  $('#filters').onsubmit = (e) => { e.preventDefault(); for (const [k, v] of new FormData(e.target)) st[k] = v.replace(/[$,\s]/g, '').replace(/^([\d.]+)([kmb])$/i, (_, a, b) => a * { k: 1e3, m: 1e6, b: 1e9 }[b.toLowerCase()]); load(true); };
  $('#reset').onclick = () => { for (const k in st) delete st[k]; Object.assign(st, DEF); $$('#filters input').forEach((i) => { i.value = DEF[i.name] || ''; }); $('#flagged').checked = false; $('#scope').value = 'launch'; $$('[data-win]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.win === 'h24')); load(true); };
  await load(); ctx.every(10_000, load);
}

export async function watchlist(el, ctx) {
  el.innerHTML = `<div class="head"><div><h1>Watchlist</h1><p>Saved in this browser</p></div></div><div id="w">${skeleton(4)}</div>`;
  async function load() {
    const m = watched();
    if (!m.length) { $('#w').innerHTML = msg('Nothing saved yet', 'Tap the star beside any token to keep it here.'); return; }
    try {
      const list = await api(`/api/tokens?mints=${m.join(',')}`);
      if (ctx.live()) $('#w').innerHTML = `<div class="scroll"><table><thead>${heads({}, false)}</thead><tbody>${rows(list, 'h24')}</tbody></table></div>`;
    } catch (e) { if (ctx.live() && !$('#w table')) $('#w').innerHTML = msg('Couldn’t load your watchlist', e.message, true); }
  }
  await load(); ctx.every(15_000, load);
}
