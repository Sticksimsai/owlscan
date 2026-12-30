// Pulse: every coin launched here in three live columns. New, nearly graduated, graduated.
import { $, $$, api, esc, msg, icon, usd, pct, ago, count, star, flags, socials, link } from './ui.js';

const COLS = [['fresh', 'New', 'Newest first'], ['stretch', 'Final stretch', 'Closest to graduating first'], ['graduated', 'Graduated', 'Trading on PumpSwap']];
const WIN = { m5: '5m', h1: '1h', h24: '24h' }, KEY = 'slopless:pulse', BLOCKS = 20;
const NONE = {
  fresh: ['Nothing new right now', 'The next launch shows up here within seconds.'],
  stretch: ['Nobody’s this close yet', 'Coins move here once half their curve is sold.'],
  graduated: ['Nothing has graduated yet', 'Coins move here when their curve sells out.'],
};
const set = (el, html) => { if (el && el._h !== html) { el._h = html; el.innerHTML = html; } };

export async function pulse(el, ctx) {
  const st = { win: 'h24', pair: '', build: false, col: '' };
  try { Object.assign(st, JSON.parse(localStorage.getItem(KEY))); } catch { /* defaults */ }
  if (!WIN[st.win]) st.win = 'h24';
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* private mode */ } };
  let data = null, find = '';
  el.innerHTML = `<div class="pulse"><div class="phead"><h1>Pulse <span class="livetag">Live</span></h1><div class="picks">
    <input class="pfind" type="search" placeholder="Filter by name or ticker" aria-label="Filter by name or ticker" autocomplete="off" spellcheck="false">
    <div class="seg" id="ppair" role="group" aria-label="Paired with"></div>
    <div class="seg" role="group" aria-label="Time window">${Object.entries(WIN).map(([k, l]) => `<button data-win="${k}" aria-pressed="${k === st.win}">${l}</button>`).join('')}</div>
    <button class="btn" data-build aria-pressed="${st.build}">Build mode</button></div></div>
    <div class="seg ptabs" role="group" aria-label="Stage">${COLS.map(([k, l]) => `<button data-col="${k}">${l} <i data-n="${k}"></i></button>`).join('')}</div>
    <div class="pcols">${COLS.map(([k, l, hint]) => `<section class="pcol" data-of="${k}" aria-label="${l}"><header><h2>${l}</h2><span class="dim small">${hint}</span><i data-n="${k}"></i></header><div class="plist"><div class="pempty">${'<div class="sk"></div>'.repeat(4)}</div></div></section>`).join('')}</div></div>`;

  // Each card is built once and then only its numbers change, so nothing jumps under the pointer.
  const cards = new Map();
  function make(t) {
    const d = document.createElement('article'); d.className = 'pcard'; d.dataset.mint = t.mint;
    d.innerHTML = `<div class="ppic">${icon(t)}</div><div class="pmain"><div class="pname"><a href="${esc(link(t))}">${esc(t.symbol)}</a><span>${t.name === t.symbol ? '' : esc(t.name)}</span><button class="pcopy" data-copy="${esc(t.mint)}" aria-label="Copy the contract address" title="Copy ${esc(t.mint)}"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="5.5" y="5.500" width="8" height="8" rx="2"/><path d="M10.500 3.500v-1h-8v8h1"/></svg></button>${star(t.mint)}</div>
      <div class="pmeta"><b data-k="age"></b><span data-k="tags"></span><span class="psoc">${socials(t.links)}</span></div><div class="pfacts" data-k="facts"></div></div>
      <div class="pside"><div><span>MC</span><b data-k="mcap"></b></div><div><span>Vol</span><b data-k="vol"></b></div><div data-k="tx"></div><a class="pbuy" href="https://jup.ag/swap/SOL-${esc(t.mint)}" target="_blank" rel="noopener" title="Opens jup.ag" aria-label="Buy ${esc(t.symbol)} on jup.ag">Buy</a></div>
      <div class="pcurve" data-k="curve"></div>`;
    const c = { el: d, k: Object.fromEntries($$('[data-k]', d).map((e) => [e.dataset.k, e])), trade: t.last?.key };
    cards.set(t.mint, c); return c;
  }
  const tag = (text, title, cls = '') => `<span class="tag ${cls}" title="${esc(title)}">${text}</span>`;
  function fill(c, t, col) {
    const s = t.stats[st.win], n = s.buys + s.sells, k = c.k;
    set(k.age, ago(col === 'graduated' && t.graduatedAt ? t.graduatedAt : t.createdAt));
    set(k.tags, `${t.official ? tag('Main coin', 'The Slopless coin', 'ok') : ''}${t.build ? tag('Build', 'The creator keeps their half of the fees and is building something', 'ok') : ''}${t.pair !== 'PUMP' ? tag(esc(t.pair), `Paired with ${t.pair}`) : ''}${t.flags ? tag(`${t.flags} flag${t.flags > 1 ? 's' : ''}`, 'See the safety checks on its page', 'bad') : ''}`);
    set(k.facts, [[count(t.holders), 'Holders', 'holders'], t.top != null && [`${t.top.toFixed(0)}%`, 'Share held by the largest wallets', 'top'], t.devHolds != null && [`${t.devHolds.toFixed(1)}%`, 'Held by the creator', 'dev'], t.devMints > 1 && [count(t.devMints), 'Coins this creator has launched on Pump.fun', 'launches']].filter(Boolean).map(([v, title, l]) => `<span title="${title}"><b>${v}</b> ${l}</span>`).join(''));
    set(k.mcap, `${t.mcap == null ? 'New' : usd(t.mcap)} <small>${s.change == null || !n ? '' : pct(s.change)}</small>`);
    set(k.vol, usd(s.volume));
    set(k.tx, `<span>TX</span><b title="${count(s.buys)} buys, ${count(s.sells)} sells">${count(n)}</b>${n ? `<span class="split"><i style="width:${(s.buys / n) * 100}%"></i></span>` : ''}`);
    const on = t.curve == null ? 0 : Math.max(t.curve > 0.5 ? 1 : 0, Math.floor((t.curve / 100) * BLOCKS)), lt = t.last;
    set(k.curve, `${col === 'graduated' ? '' : `<span class="blocks" title="How much of its Pump.fun curve is sold. It graduates at 100%" aria-hidden="true">${Array.from({ length: BLOCKS }, (_, i) => `<i class="${i < on ? 'on' : ''}"></i>`).join('')}</span><b>${t.curve == null ? '–' : `${t.curve < 10 ? t.curve.toFixed(1) : Math.floor(t.curve)}%`}<span class="psold"> of curve</span></b>`}<span class="plast">${lt ? `<em class="${lt.side === 'buy' ? 'up' : 'down'}">${lt.side === 'buy' ? 'Bought' : 'Sold'}${lt.usd == null ? '' : ` ${usd(lt.usd)}`}</em> ${ago(lt.at)} ago` : 'No trades yet'}</span>`);
    if (lt && lt.key !== c.trade) { c.trade = lt.key; c.el.classList.remove('pbought', 'psold2'); void c.el.offsetWidth; c.el.classList.add(lt.side === 'buy' ? 'pbought' : 'psold2'); }
  }
  const wanted = (t) => (!st.pair || t.pair === st.pair) && (!st.build || t.build) && (!find || `${t.symbol} ${t.name} ${t.mint}`.toLowerCase().includes(find));
  let seen = null;
  function draw() {
    const all = COLS.flatMap(([k]) => data.cols[k]), pairs = [...new Set(all.map((t) => t.pair))].sort((a, b) => (b === 'PUMP') - (a === 'PUMP') || a.localeCompare(b));
    if (st.pair && !pairs.includes(st.pair)) st.pair = '';
    const pp = $('#ppair'); pp.hidden = pairs.length < 2; set(pp, ['', ...pairs].map((p) => `<button data-pair="${esc(p)}" aria-pressed="${p === st.pair}">${esc(p) || 'All pairs'}</button>`).join(''));
    // On a phone, open on the first stage that has something in it.
    if (!data.cols[st.col]) st.col = COLS.find(([k]) => data.cols[k].length)?.[0] || 'fresh';
    const shown = new Set(), filtering = st.pair || st.build || find;
    for (const [k] of COLS) {
      const list = data.cols[k].filter(wanted), box = $(`[data-of="${k}"] .plist`); $$(`[data-n="${k}"]`).forEach((n) => set(n, String(list.length)));
      let at = 0;
      for (const t of list) {
        const isNew = !cards.has(t.mint), c = cards.get(t.mint) || make(t); shown.add(t.mint); fill(c, t, k);
        if (box.children[at] !== c.el) { box.insertBefore(c.el, box.children[at] || null); if (seen && (isNew ? !seen.has(t.mint) : c.col && c.col !== k)) c.el.classList.add('pnew'); }
        c.col = k; at++;
      }
      while (box.children[at]) box.children[at].remove();
      if (!list.length) box.innerHTML = `<div class="pempty">${filtering && data.cols[k].length ? msg('No matches', 'Try a different filter.') : msg(...NONE[k])}</div>`;
    }
    seen = new Set(all.map((t) => t.mint));
    for (const m of cards.keys()) if (!seen.has(m)) cards.delete(m);
    $$('[data-col]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.col === st.col)); $('.pcols').dataset.on = st.col;
  }
  let asking = false;
  async function load() {
    if (asking) return; asking = true;
    try { const d = await api('/api/pulse'); if (!ctx.live()) return; data = d; draw(); $('.livetag').classList.remove('late'); }
    catch (e) { if (!ctx.live()) return; if (!data) el.innerHTML = msg('Couldn’t load Pulse', e.message, true); else $('.livetag').classList.add('late'); }
    finally { asking = false; }
  }
  $('.pfind').oninput = (e) => { find = e.target.value.trim().replace(/^\$/, '').toLowerCase(); if (data) draw(); };
  el.onclick = (e) => {
    if (!ctx.live()) return;
    const b = e.target.closest('[data-win],[data-pair],[data-build],[data-col]'); if (!b || !data) return;
    const { win, pair, build, col } = b.dataset;
    if (win) { st.win = win; $$('[data-win]').forEach((x) => x.setAttribute('aria-pressed', x === b)); }
    if (pair != null) st.pair = pair;
    if (build != null) { st.build = !st.build; b.setAttribute('aria-pressed', st.build); }
    if (col) st.col = col;
    save(); draw();
  };
  await load(); ctx.every(2_000, load);
}
