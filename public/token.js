import { connect, post, why } from './connect.js';
import { $, $$, api as server, esc, msg, skeleton, icon, usd, price, pct, ago, count, compact, star, flags, copyBtn, wallet, txLink, short, socials, glyph, when, table } from './ui.js';
import { LINKS } from './links.js';
import { exampleApi, exampleTick } from './example.js';

const FRAMES = ['1m', '5m', '15m', '1h', '4h', '1d'];
const MARK = { ok: ['✓', 'up'], warn: ['!', 'warn'], bad: ['✕', 'down'] };
const DEX = { 'pump-fun': 'Pump.fun', pumpswap: 'PumpSwap', raydium: 'Raydium', 'raydium-clmm': 'Raydium CLMM', 'raydium-cpmm': 'Raydium CPMM', 'raydium-launchlab': 'LaunchLab', meteora: 'Meteora DLMM', 'meteora-damm-v2': 'Meteora DAMM v2', 'meteora-dbc': 'Meteora curve', orca: 'Orca' };

// The same page with a made-up coin on it. See example.js.
export function example(el, ctx) {
  const get = exampleApi(ctx.arg || 'pve');
  if (!get) throw Object.assign(new Error('There’s no example with that name.'), { status: 404 });
  return token(el, { ...ctx, get });
}

export async function token(el, ctx) {
  const api = ctx.get || server, eg = Boolean(ctx.get), mint = ctx.arg || 'pve';
  el.innerHTML = skeleton(10);
  let d = await api(`/api/token/${mint}`);
  if (!ctx.live()) return;
  let t = d.token, claiming = false, note = '';
  document.title = `${t.symbol}${t.mcap ? ` $${compact(t.mcap)}` : ''} | PumpScreener`;
  const age = t.createdAt ? Date.now() - t.createdAt : 1e12;
  const st = { frame: age < 2 * 3600e3 ? '1m' : age < 2 * 86400e3 ? '5m' : age < 14 * 86400e3 ? '1h' : '4h', tab: 'holders', win: 'h24', type: 'candles', unit: 'mcap' };
  try { Object.assign(st, JSON.parse(localStorage.getItem('pumpscreener:chart2'))); } catch { /* defaults */ }
  const seg = (label, attr, list, on) => `<div class="seg" role="group" aria-label="${label}">${list.map(([k, l]) => `<button data-${attr}="${k}" aria-pressed="${k === on}">${l}</button>`).join('')}</div>`;
  el.innerHTML = `${eg ? '<div class="egbar"><span class="tag warn">Example</span><p><b>This coin is made up.</b> Every number here is invented, to show what your coin’s page looks like.</p><a class="btn" href="/launch">Launch yours</a></div>' : ''}<section class="box face" id="top"></section><div class="cols"><div>
    <section class="box term"><div class="cells" id="strip"></div>
      <header class="tools"><span class="ft" id="ft"></span>${seg('Candle size', 'frame', FRAMES.map((f) => [f, f]), st.frame)}${seg('Chart type', 'type', [['candles', 'Candles'], ['area', 'Area'], ['line', 'Line']], st.type)}${seg('Show', 'unit', [['mcap', 'Market cap'], ['price', 'Price']], st.unit)}<button class="btn wide" data-full aria-pressed="false">Full screen</button></header>
      <div id="chart"><div class="ohlc" id="ohlc" aria-hidden="true"></div><div id="plot"></div><div class="mark" aria-hidden="true"><img src="/logo.svg" alt="" width="13" height="18">PumpScreener</div></div></section>
    <section class="box"><header><div class="tabs" role="tablist">${[['holders', 'Holders'], ['trades', 'Trades'], ['pools', 'Pools']].map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${k === st.tab}">${l}</button>`).join('')}</div></header><div id="tab"></div></section></div>
    <aside><section class="box about" id="about"></section><section class="box owed" id="owed" hidden></section>
    ${eg ? '<a class="btn go" href="/launch">Launch your own</a>' : `<a class="btn go trade" href="https://jup.ag/swap/SOL-${esc(mint)}" target="_blank" rel="noopener" title="Opens jup.ag">Trade ${esc(t.symbol)}</a>`}
    <section class="box"><div class="wins" id="wins" role="group" aria-label="Time window"></div><div id="flow"></div><dl id="act"></dl></section>
    <section class="box"><header><h2>Safety checks</h2><span id="verdict"></span></header><ul class="checks" id="checks"></ul></section>
    <section class="box"><header><h2>Token details</h2></header><dl id="info"></dl></section></aside></div>`;

  const dl = (rows) => rows.filter((r) => r && r[1] != null && r[1] !== '').map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  // Only touches the page when something changed, so links stay clickable while prices move.
  const put = (sel, html) => { const e = $(sel); if (e && e._h !== html) { e._h = html; e.innerHTML = html; } };
  function paint() {
    const pr = d.profile, day = t.stats.h24.change, cap = t.mcap == null ? 'New' : usd(t.mcap), chip = day == null ? '' : `<span class="chip ${day > 0 ? 'up' : day < 0 ? 'down' : ''}">${pct(day)}</span>`, tag = eg ? '<span class="tag warn">Example</span>' : '';
    // What the creator signed wins over anything a data feed found.
    const icons = socials(pr || t.links) + (eg ? ['telegram', 'tiktok', 'instagram'].map((k) => `<span class="soc" title="${LINKS[k].name}, if the creator adds it">${glyph(k)}</span>`).join('') : ''), pic = pr?.logo ? { ...t, icon: pr.logo } : t;
    if (!$('#cap')) $('#top').innerHTML = `<div class="cover ${pr?.banner ? '' : 'plain'}">${pr?.banner ? `<img src="${esc(pr.banner)}" alt="" referrerpolicy="no-referrer">` : ''}</div><div class="idbar">${icon(pic, 'big')}<div class="id"><h1>${esc(t.symbol)} ${eg ? tag : star(t.mint)}</h1><span class="dim">${esc(t.name)}</span></div><div class="socs" id="socs"></div><div class="price"><span class="dim">Market cap</span><div><b id="cap"></b><span id="chg"></span></div></div></div>`;
    put('#socs', icons); put('#cap', cap); put('#chg', chip); put('#ft', `${icon(pic, 'sm')}<b>${esc(t.symbol)}</b>${tag}<b>${cap}</b>${chip}`);
    document.title = `${t.symbol}${t.mcap ? ` $${compact(t.mcap)}` : ''} | PumpScreener`;
    put('#strip', [['Holders', count(t.holders)], ['24h volume', usd(t.stats.h24.volume)], ['Liquidity', usd(t.liquidity)], ['Price', price(t.price)], ['Top holders', t.audit.top == null ? '–' : `${t.audit.top.toFixed(1)}%`], ['Dev holds', t.audit.devHolds == null ? '–' : `${t.audit.devHolds.toFixed(1)}%`], ['Age', ago(t.createdAt)]].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join(''));
    put('#about', `<div class="in2"><h2>${esc(t.name)}</h2>${pr?.description ? `<p>${esc(pr.description)}</p>` : ''}
      <div class="row">${eg ? '' : copyBtn(t.mint)} ${flags(t)} ${d.split?.locked && d.split.treasury === 5000 && d.split.payout === 5000 ? '<a class="tag ok" href="/docs#fees" title="Read from the chain. Half is for refunds, half is for the creator, then the pool">50/50 fees locked</a>' : ''} ${d.devPct ? `<span class="tag" title="Bought by the creator in the launch transaction">Dev bought ${esc(String(d.devPct))}% at launch</span>` : ''} ${t.launchpad ? `<span class="tag">${esc(t.launchpad)}</span>` : ''} ${d.liquidity?.started ? `<a class="tag ok" href="/docs#pool" title="Bought and added from this coin’s own fees, then locked for good">${d.liquidity.added ? `${compact(d.liquidity.added)} PUMP added to its pool` : 'Half its fees go to its pool'}</a>` : ''} ${d.liquidity?.creator.paid ? `<a class="tag" href="/docs#claim">${compact(d.liquidity.creator.paid)} PUMP paid to creator</a>` : ''}</div>
      ${eg ? '' : `<div class="row small"><span class="dim">Your coin?</span> <a class="lnk" href="/claim/${esc(mint)}">Edit its page</a></div>`}</div>`);
    // What the creator can take right now. Everyone sees it, but only the launch wallet can receive it.
    const o = eg ? { pump: 12_400, usd: 39.7, paid: 81_000, min: 1 } : d.owed, box = $('#owed');
    if (box) box.hidden = !o;
    if (o) put('#owed', `<div class="in2"><div class="owe"><span>Creator fees to receive</span><b>${compact(o.pump)} PUMP</b><small>${usd(o.usd)}${o.paid ? `, ${compact(o.paid)} PUMP received so far` : ''}</small></div><button class="btn main" data-claim ${eg || o.confirming || o.pump < o.min ? 'disabled' : ''}>${o.confirming ? 'Confirming' : 'Receive fees'}</button><p class="small">For the wallet that launched this coin. ${d.liquidity?.started ? 'It graduated, so new fees go into its pool instead.' : 'Once it graduates, new fees go into its pool instead.'}</p><p class="small" id="claimed" role="status"></p></div>`);
    if (note && !eg && $('#claimed')) $('#claimed').innerHTML = note;
    put('#wins', [['m5', '5m'], ['h1', '1h'], ['h6', '6h'], ['h24', '24h']].map(([k, w]) => `<button data-win="${k}" aria-pressed="${k === st.win}"><span>${w}</span>${pct(t.stats[k].change)}</button>`).join(''));
    const s = t.stats[st.win];
    const both = s.buyVolume + s.sellVolume;
    put('#flow', both ? `<div class="flow"><div><span class="up">${usd(s.buyVolume)} bought</span><span class="down">${usd(s.sellVolume)} sold</span></div><i style="--b:${(s.buyVolume / both) * 100}%"></i></div>` : '');
    put('#act', dl([['Volume', usd(s.volume)], ['Buys', count(s.buys)], ['Sells', count(s.sells)], ['Traders', count(s.traders)], ['Net buyers', count(s.netBuyers)], ['Holder change', s.holderChange == null ? null : pct(s.holderChange)], ['Organic volume', s.volume ? `${usd(s.organic)}` : null]]));
    const bad = t.checks.filter((c) => c.level === 'bad').length, warn = t.checks.filter((c) => c.level === 'warn').length;
    put('#verdict', `<span class="tag ${bad ? 'bad' : warn ? 'warn' : 'ok'}">${bad ? `${bad} failed` : warn ? `${warn} to look at` : 'All passed'}</span>`);
    const order = { bad: 0, warn: 1, ok: 2 };
    put('#checks', [...t.checks].sort((a, b) => order[a.level] - order[b.level]).map((c) => `<li><i class="${MARK[c.level][1]}" aria-label="${c.level}">${MARK[c.level][0]}</i><b>${esc(c.label)}</b><small>${esc(c.detail)}</small></li>`).join('') || '<li><small>No audit data for this token yet.</small></li>');
    const creator = t.dev;
    put('#info', dl([['Fully diluted', usd(t.fdv)], ['Total supply', compact(t.supply)], ['Circulating', compact(t.circulating)],
      ['Created', when(t.createdAt)], ['Dev wallet', creator ? wallet(creator) : null],
      ['Dev’s launches', t.audit.devMints != null ? `${count(t.audit.devMints)}, ${count(t.audit.devGrads || 0)} graduated` : null], ['Main pool', t.dex ? `${esc(DEX[t.dex] || t.dex)}${t.quote ? `, ${esc(t.quote)} pair` : ''}` : null],
      ['Curve progress', t.curve != null ? `${t.curve.toFixed(1)}%` : null], ['Program', t.program], ['Decimals', t.decimals], ['Mint', copyBtn(t.mint)]]));
  }
  paint();

  /* chart */
  const UP = '#4ade80', DOWN = '#f87171';
  let chart, main, vols, lc, cid = 0, raw = [], shown = [];
  const scale = () => (st.unit === 'mcap' && t.price && t.mcap ? t.mcap / t.price : 1);
  const label = (n) => (n < 0 ? '' : st.unit === 'mcap' && t.mcap ? `$${compact(n)}` : price(n));
  const empty = (a, b) => { $('#plot').innerHTML = msg(a, b); $('#ohlc').textContent = ''; };
  function legend(c) {
    if (!c) return;
    const ch = ((c.close - c.open) / c.open) * 100;
    $('#ohlc').innerHTML = [['O', c.open], ['H', c.high], ['L', c.low], ['C', c.close]].map(([k, v]) => `<span>${k} <b>${label(v)}</b></span>`).join('') + `<span>${pct(ch)}</span><span>Vol <b>${usd(c.volume)}</b></span>`;
  }
  function series() {
    // Rebuilt when the type or unit changes, so colours and axis labels always match the data.
    if (main) chart.removeSeries(main);
    const up = shown.at(-1).close >= shown[0].close, line = up ? UP : DOWN;
    const o = { priceFormat: { type: 'custom', minMove: 1e-12, formatter: label }, priceLineColor: '#6b6b66' };
    main = st.type === 'candles' ? chart.addSeries(lc.CandlestickSeries, { ...o, upColor: UP, downColor: DOWN, borderVisible: false, wickUpColor: UP, wickDownColor: DOWN })
      : st.type === 'line' ? chart.addSeries(lc.LineSeries, { ...o, color: line, lineWidth: 2 })
        : chart.addSeries(lc.AreaSeries, { ...o, lineColor: line, lineWidth: 2, topColor: `${line}44`, bottomColor: `${line}00` });
    main.priceScale().applyOptions({ scaleMargins: { top: 0.14, bottom: 0.22 } });
  }
  function plot(rebuild) {
    const k = scale();
    shown = raw.map((c) => ({ ...c, open: c.open * k, high: c.high * k, low: c.low * k, close: c.close * k }));
    if (rebuild || !main) series();
    main.setData(st.type === 'candles' ? shown : shown.map((c) => ({ time: c.time, value: c.close })));
    vols.setData(shown.map((c) => ({ time: c.time, value: c.volume, color: c.close >= c.open ? `${UP}38` : `${DOWN}38` })));
    legend(shown.at(-1));
  }
  // Between candle refreshes, the last candle follows the live price.
  const SECS = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 };
  function pulse() {
    if (!main || !shown.length || !(t.price > 0)) return;
    const k = scale(), step = SECS[st.frame], now = Math.floor(Date.now() / 1000 / step) * step, v = t.price * k, prev = shown.at(-1);
    if (Math.abs(t.price / raw.at(-1).close - 1) > 0.5) return; // the two feeds disagree, so leave the candles alone
    let c = prev;
    if (!eg && now > prev.time && now - prev.time <= step * 3) { c = { time: now, open: prev.close, high: prev.close, low: prev.close, close: prev.close, volume: 0 }; shown.push(c); raw.push({ time: now, open: c.open / k, high: c.open / k, low: c.open / k, close: c.open / k, volume: 0 }); }
    c.close = v; c.high = Math.max(c.high, v); c.low = Math.min(c.low, v);
    main.update(st.type === 'candles' ? c : { time: c.time, value: v });
    if (!hover) legend(c);
  }
  let hover = false;
  async function draw(fit) {
    const id = ++cid;
    if (!t.pool) { if (!chart) empty('Just launched', 'The chart starts with the first trades, usually within a couple of minutes.'); return; }
    let data;
    try { data = await api(`/api/token/${mint}/candles?pool=${t.pool}&frame=${st.frame}`); }
    catch (e) { if (ctx.live() && !chart) empty('Chart unavailable', e.message); return; }
    if (!ctx.live() || id !== cid) return;
    if (!data.length) { if (!chart) empty('No candles yet', 'Trades appear here a minute or two after launch.'); return; }
    lc ||= await import('/vendor/charts.js');
    if (!ctx.live() || id !== cid) return;
    raw = data;
    if (!chart) {
      $('#plot').innerHTML = '';
      const faint = { color: '#ffffff0a' }, cross = { color: '#ffffff40', labelBackgroundColor: '#2a2a2e', style: 3 };
      chart = lc.createChart($('#plot'), { autoSize: true, layout: { background: { color: 'transparent' }, textColor: '#8a8a85', fontFamily: 'Inter, sans-serif', fontSize: 11, attributionLogo: false }, grid: { vertLines: faint, horzLines: faint }, rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false, timeVisible: true, rightOffset: 4 }, crosshair: { mode: 0, vertLine: cross, horzLine: cross } });
      vols = chart.addSeries(lc.HistogramSeries, { priceScaleId: 'v', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
      chart.priceScale('v').applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
      chart.subscribeCrosshairMove((p) => { hover = Boolean(p.time); legend(p.time ? shown.find((c) => c.time === p.time) : shown.at(-1)); });
      ctx.onLeave(() => chart.remove());
    }
    plot(fit); pulse();
    if (fit) frameUp();
  }
  const frameUp = () => { const n = shown.length, room = innerWidth < 820 ? 70 : 150; if (n > room) chart.timeScale().setVisibleLogicalRange({ from: n - room, to: n + 4 }); else chart.timeScale().fitContent(); };


  const tell = (h) => { note = h; if (ctx.live() && $('#claimed')) $('#claimed').innerHTML = h; };
  async function payFees() {
    claiming = true;
    try {
      tell('Connect the wallet that launched this coin'); const w = await connect();
      for (let waits = 0; ;) {
        tell('Checking what you’re owed'); const p = await post('/api/treasury/receive', { wallet: w.address, mint });
        if (p.done) { if (waits && waits++ < 12) { tell('Fees collected. Waiting for Solana to settle'); await new Promise((r) => setTimeout(r, 5000)); continue; } tell('Nothing to receive yet.'); break; }
        tell(p.collect ? 'Step 1 of 2: approve collecting the fees' : `Confirm in your wallet to receive <b>${compact(p.pump)} PUMP</b>`);
        const r = await post('/api/treasury/submit', { id: p.id, tx: await w.signTx(p.tx) });
        if (r.status !== 'paid') { tell('<span class="warn">Still confirming. Check your wallet in a minute.</span>'); break; }
        if (p.collect) { waits = 1; continue; }
        if (d.owed) d.owed = { ...d.owed, pump: 0, usd: 0, paid: d.owed.paid + p.pump };
        paint(); tell(`<span class="up">${compact(p.pump)} PUMP sent to your wallet.</span> ${txLink(r.tx)}`); break;
      }
    } catch (e) { tell(`<span class="down">${esc(why(e, 'Nothing was sent.'))}</span>`); }
    claiming = false;
  }

  /* tabs */
  let tid = 0;
  const views = {
    async holders() {
      const h = await api(`/api/token/${mint}/holders`);
      const C = { pool: '#338ced', lock: '#c56dd8' };
      const rest = h.top10 == null ? 0 : Math.max(0, 100 - h.top10 - h.pools - h.locked);
      const strip = h.top10 == null ? '' : `<div class="dist">${[[h.pools, C.pool], [h.locked, C.lock], [h.top10, '#4ade80'], [rest, 'transparent']].map(([v, c]) => `<i style="width:${v}%;background:${c}"></i>`).join('')}</div><div class="key"><span><i style="background:#4ade80"></i>Top 10 wallets <b>${h.top10.toFixed(1)}%</b></span><span><i style="background:${C.pool}"></i>In pools <b>${h.pools.toFixed(1)}%</b></span>${h.locked ? `<span><i style="background:${C.lock}"></i>Locked <b>${h.locked.toFixed(1)}%</b></span>` : ''}<span><i style="background:var(--card-2)"></i>Everyone else <b>${rest.toFixed(1)}%</b></span></div>`;
      return strip + table([['#', 'l'], ['Holder', 'l'], ['Share'], ['Amount'], ['Value', 'opt']], h.rows.map((r) => `<tr><td class="l dim">${r.rank}</td><td class="l">${wallet(r.owner, r.label)} ${r.label && !eg ? `<span class="dim">${short(r.owner)}</span>` : ''} ${r.owner === h.dev ? '<span class="tag warn">Dev</span>' : r.kind === 'lock' ? '<span class="tag ok">Locked</span>' : ''}</td><td>${r.pct == null ? '–' : r.pct.toFixed(2) + '%'}</td><td>${compact(r.amount)}</td><td class="opt">${h.price ? usd(h.price * r.amount) : '–'}</td></tr>`))
        + `<p class="note" style="border:0">Largest ${h.rows.length} of ${count(h.total)} holders, ${eg ? 'all made up' : 'read directly from chain'}.</p>`;
    },
    async trades() {
      if (!t.pool) return msg('No trades yet', 'The first trades show up here.');
      const list = await api(`/api/token/${mint}/trades?pool=${t.pool}`);
      if (!list.length) return msg('No recent trades', 'Trades in the main pool show up here.');
      return table([['Time', 'l'], ['Side', 'l'], ['Value'], ['Amount', 'opt'], ['Price'], ['Wallet', 'opt'], ['Tx']], list.slice(0, 100).map((r) => `<tr><td class="l">${when(r.time)}</td><td class="l ${r.side === 'buy' ? 'up' : 'down'}">${r.side === 'buy' ? 'Buy' : 'Sell'}</td><td>${usd(r.usd)}</td><td class="opt">${compact(r.amount)}</td><td>${price(r.price)}</td><td class="opt">${wallet(r.wallet)} ${r.wallet === t.dev ? '<span class="tag warn">Dev</span>' : ''}</td><td>${txLink(r.tx)}</td></tr>`));
    },
    async pools() {
      if (!d.pools.length) return msg('No pools found', 'The coin’s pool shows up here once it starts trading.');
      return table([['Pool', 'l'], ['Price'], ['Liquidity'], ['24h volume'], ['24h trades', 'opt'], ['Age', 'opt'], ['Address', 'opt']], d.pools.map((p) => `<tr><td class="l"><b>${esc(DEX[p.dex] || p.dex)}</b> <span class="dim">${esc(p.base)}/${esc(p.quote)}</span></td><td>${price(p.price)}</td><td>${usd(p.liquidity)}</td><td>${usd(p.volume)}</td><td class="opt">${count(p.txns)}</td><td class="opt">${ago(p.createdAt)}</td><td class="opt">${copyBtn(p.address)}</td></tr>`));
    },
  };
  async function tab(fresh) {
    const id = ++tid;
    if (fresh) $('#tab').innerHTML = skeleton(6);
    let html;
    try { html = await views[st.tab](); } catch (e) { if (!fresh) return; html = `<div class="msg"><b>${esc(st.tab === 'holders' ? 'Holder list unavailable' : 'Couldn’t load this')}</b>${esc(e.message)}<br><button class="btn" data-again>Try again</button></div>`; }
    if (ctx.live() && id === tid) $('#tab').innerHTML = html;
  }
  // Fills the window with the chart. Escape goes back.
  const full = (on) => { $('.term').classList.toggle('full', on); document.body.classList.toggle('still', on); const b = $('[data-full]'); b.setAttribute('aria-pressed', on); b.textContent = on ? 'Exit full screen' : 'Full screen'; if (chart) setTimeout(() => { if (ctx.live()) frameUp(); }, 80); };
  const esckey = (e) => { if (e.key === 'Escape' && $('.term.full')) full(false); };
  addEventListener('keydown', esckey); ctx.onLeave(() => { removeEventListener('keydown', esckey); document.body.classList.remove('still'); });
  el.onclick = (e) => {
    if (!ctx.live()) return;
    const f = e.target.closest('[data-frame]'), w = e.target.closest('[data-win]'), b = e.target.closest('[data-tab]'), y = e.target.closest('[data-type]'), u = e.target.closest('[data-unit]');
    const press = (sel, on) => $$(sel).forEach((x) => x.setAttribute('aria-pressed', x === on));
    if (y || u) { if (y) { st.type = y.dataset.type; press('[data-type]', y); } else { st.unit = u.dataset.unit; press('[data-unit]', u); } try { localStorage.setItem('pumpscreener:chart2', JSON.stringify({ type: st.type, unit: st.unit })); } catch { /* private mode */ } if (chart) plot(true); }
    if (f) { st.frame = f.dataset.frame; $$('[data-frame]').forEach((x) => x.setAttribute('aria-pressed', x === f)); draw(true); }
    if (w) { st.win = w.dataset.win; paint(); $(`[data-win=${st.win}]`).focus({ preventScroll: true }); }
    if (b) { st.tab = b.dataset.tab; $$('[data-tab]').forEach((x) => x.setAttribute('aria-selected', x === b)); tab(true); }
    if (e.target.closest('[data-full]')) full(!$('.term').classList.contains('full'));
    if (e.target.closest('[data-again]')) tab(true);
    if (e.target.closest('[data-claim]') && !claiming) payFees();
  };
  await Promise.all([draw(true), tab(true)]);
  if (eg) { ctx.every(1300, () => { exampleTick(mint); paint(); pulse(); }); return; }
  ctx.every(6_000, async () => { try { d = await api(`/api/token/${mint}`); if (ctx.live()) { const first = !t.pool; t = d.token; paint(); pulse(); if (first && t.pool) draw(true); } } catch { /* keep last good */ } });
  ctx.every(30_000, () => { draw(); tab(); });
}
