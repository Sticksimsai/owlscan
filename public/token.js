import { connect, post, why } from './connect.js';
import { $, $$, api, esc, msg, skeleton, icon, usd, price, pct, ago, count, compact, star, flags, copyBtn, wallet, txLink, ext, short, when, table } from './ui.js';
import { xLink } from './xlink.js';

const FRAMES = ['1m', '5m', '15m', '1h', '4h', '1d'];
const MARK = { ok: ['✓', 'up'], warn: ['!', 'warn'], bad: ['✕', 'down'] };
const DEX = { 'pump-fun': 'Pump.fun', pumpswap: 'PumpSwap', raydium: 'Raydium', 'raydium-clmm': 'Raydium CLMM', 'raydium-cpmm': 'Raydium CPMM', 'raydium-launchlab': 'LaunchLab', meteora: 'Meteora DLMM', 'meteora-damm-v2': 'Meteora DAMM v2', 'meteora-dbc': 'Meteora curve', orca: 'Orca' };

export async function token(el, ctx) {
  const mint = ctx.arg;
  el.innerHTML = skeleton(10);
  let d = await api(`/api/token/${mint}`);
  if (!ctx.live()) return;
  let t = d.token;
  document.title = `${t.symbol} | PumpScreener`;
  const age = t.createdAt ? Date.now() - t.createdAt : 1e12;
  const st = { frame: age < 2 * 3600e3 ? '1m' : age < 2 * 86400e3 ? '5m' : age < 14 * 86400e3 ? '1h' : '4h', tab: 'holders', win: 'h24', type: 'area', unit: 'mcap' };
  try { Object.assign(st, JSON.parse(localStorage.getItem('pumpscreener:chart'))); } catch { /* defaults */ }
  const seg = (label, attr, list, on) => `<div class="seg" role="group" aria-label="${label}">${list.map(([k, l]) => `<button data-${attr}="${k}" aria-pressed="${k === on}">${l}</button>`).join('')}</div>`;
  el.innerHTML = `<div id="top"></div><div class="strip" id="strip"></div><div class="cols"><div>
    <section class="box"><header class="tools">${seg('Candle size', 'frame', FRAMES.map((f) => [f, f]), st.frame)}${seg('Chart type', 'type', [['area', 'Area'], ['line', 'Line'], ['candles', 'Candles']], st.type)}${seg('Show', 'unit', [['mcap', 'Market cap'], ['price', 'Price']], st.unit)}</header><div id="chart"><div class="ohlc" id="ohlc" aria-hidden="true"></div><div id="plot"></div><div class="mark" aria-hidden="true"><img src="/logo.svg" alt="" width="13" height="18">PumpScreener</div></div></section>
    <section class="box"><header><div class="tabs" role="tablist">${[['holders', 'Holders'], ['trades', 'Trades'], ['pools', 'Pools']].map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${k === st.tab}">${l}</button>`).join('')}</div></header><div id="tab"></div></section></div>
    <aside><a class="btn go" href="https://jup.ag/swap/SOL-${esc(mint)}" target="_blank" rel="noopener" title="Opens jup.ag">Trade ${esc(t.symbol)}</a><section class="box"><header><h2>Activity</h2><div class="seg" role="group" aria-label="Time window">${[['m5', '5m'], ['h1', '1h'], ['h6', '6h'], ['h24', '24h']].map(([k, l]) => `<button data-win="${k}" aria-pressed="${k === st.win}">${l}</button>`).join('')}</div></header><div id="flow"></div><dl id="act"></dl></section>
    <section class="box"><header><h2>Safety checks</h2><span id="verdict"></span></header><ul class="checks" id="checks"></ul></section>
    <section class="box"><header><h2>Token details</h2></header><dl id="info"></dl></section></aside></div>`;

  const dl = (rows) => rows.filter((r) => r && r[1] != null && r[1] !== '').map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  function paint() {
    // A profile signed by the dev wins over scraped links.
    const pr = d.profile, l = pr ? { ...t.links, ...Object.fromEntries(['website', 'twitter', 'telegram', 'discord'].filter((k) => pr[k]).map((k) => [k, pr[k]])) } : t.links;
    $('#top').innerHTML = `${pr?.banner ? `<div class="cover has wide"><img src="${esc(pr.banner)}" alt="" referrerpolicy="no-referrer"></div>` : ''}<div class="prof ${pr?.banner ? 'over' : ''}">${icon(pr?.logo ? { ...t, icon: pr.logo } : t, 'big')}<div class="id"><h1>${esc(t.name)}<small>$${esc(t.symbol)}</small></h1><div class="row">${copyBtn(t.mint)} ${flags(t)} ${d.split?.locked && d.split.treasury ? '<a class="tag ok" href="/docs#fees" title="Read from the chain">50/50 fees locked</a>' : ''} ${d.devPct ? `<span class="tag" title="Bought by the creator in the launch transaction">Dev bought ${esc(String(d.devPct))}% at launch</span>` : ''} ${t.launchpad ? `<span class="tag">${esc(t.launchpad)}</span>` : ''} ${ext(l.website, 'Website')} ${ext(l.twitter, xLink(l.twitter)?.label || 'X')} ${ext(l.telegram, 'Telegram')} ${ext(l.discord, 'Discord')}</div></div>
      <div class="price"><b>${t.price == null ? 'New' : price(t.price)}</b><span>${t.stats.h24.change == null ? '' : `${pct(t.stats.h24.change)} <span class="dim">24h</span>`} ${star(t.mint)}</span></div></div>
      <div class="about">${pr?.description ? `<p>${esc(pr.description)}</p>` : ''}<span class="dim">Your coin?</span> <a class="lnk" href="/claim/${esc(mint)}">Edit its page</a> <button class="lnk" data-claim>Pay out fees</button> <span id="claimed" role="status"></span></div>`;
    if (note) $('#claimed').innerHTML = note;
    $('#strip').innerHTML = [['Market cap', usd(t.mcap)], ['Liquidity', usd(t.liquidity)], ['24h volume', usd(t.stats.h24.volume)], ['Holders', count(t.holders)], ['24h traders', count(t.stats.h24.traders)], ['Top holders', t.audit.top == null ? '–' : `${t.audit.top.toFixed(1)}%`], ['Dev holds', t.audit.devHolds == null ? '–' : `${t.audit.devHolds.toFixed(1)}%`], ['Age', ago(t.createdAt)]].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
    const s = t.stats[st.win];
    const both = s.buyVolume + s.sellVolume;
    $('#flow').innerHTML = both ? `<div class="flow"><div><span class="up">${usd(s.buyVolume)} bought</span><span class="down">${usd(s.sellVolume)} sold</span></div><i style="--b:${(s.buyVolume / both) * 100}%"></i></div>` : '';
    $('#act').innerHTML = dl([['Price change', pct(s.change)], ['Volume', usd(s.volume)], ['Buys', count(s.buys)], ['Sells', count(s.sells)], ['Traders', count(s.traders)], ['Net buyers', count(s.netBuyers)], ['Holder change', s.holderChange == null ? null : pct(s.holderChange)], ['Organic volume', s.volume ? `${usd(s.organic)}` : null]]);
    const bad = t.checks.filter((c) => c.level === 'bad').length, warn = t.checks.filter((c) => c.level === 'warn').length;
    $('#verdict').innerHTML = `<span class="tag ${bad ? 'bad' : warn ? 'warn' : 'ok'}">${bad ? `${bad} failed` : warn ? `${warn} to look at` : 'All passed'}</span>`;
    const order = { bad: 0, warn: 1, ok: 2 };
    $('#checks').innerHTML = [...t.checks].sort((a, b) => order[a.level] - order[b.level]).map((c) => `<li><i class="${MARK[c.level][1]}" aria-label="${c.level}">${MARK[c.level][0]}</i><b>${esc(c.label)}</b><small>${esc(c.detail)}</small></li>`).join('') || '<li><small>No audit data for this token yet.</small></li>';
    const creator = t.dev;
    $('#info').innerHTML = dl([['Market cap', usd(t.mcap)], ['Fully diluted', usd(t.fdv)], ['Liquidity', usd(t.liquidity)], ['Holders', count(t.holders)], ['Total supply', compact(t.supply)], ['Circulating', compact(t.circulating)],
      ['Created', when(t.createdAt)], ['Dev wallet', creator ? wallet(creator) : null],
      ['Dev’s launches', t.audit.devMints != null ? `${count(t.audit.devMints)}, ${count(t.audit.devGrads || 0)} graduated` : null], ['Main pool', t.dex ? `${esc(DEX[t.dex] || t.dex)}${t.quote ? `, ${esc(t.quote)} pair` : ''}` : null],
      ['Curve progress', t.curve != null ? `${t.curve.toFixed(1)}%` : null], ['Program', t.program], ['Decimals', t.decimals], ['Mint', copyBtn(t.mint)]]);
  }
  paint();

  /* chart */
  const UP = '#4ade80', DOWN = '#f87171';
  let chart, main, vols, lc, cid = 0, raw = [], shown = [];
  const scale = () => (st.unit === 'mcap' && t.price && t.mcap ? t.mcap / t.price : 1);
  const label = (n) => (st.unit === 'mcap' && t.mcap ? `$${compact(n)}` : price(n));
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
      chart.subscribeCrosshairMove((p) => legend(p.time ? shown.find((c) => c.time === p.time) : shown.at(-1)));
      ctx.onLeave(() => chart.remove());
    }
    plot(fit);
    if (fit) chart.timeScale().fitContent();
  }

  let claiming = false, note = '';
  const tell = (h) => { note = h; if (ctx.live()) $('#claimed').innerHTML = h; };
  async function payFees() {
    claiming = true;
    try {
      tell('<span class="dim">Connect a wallet</span>'); const w = await connect();
      tell('<span class="dim">Checking for fees</span>'); const p = await post('/api/treasury/claim', { wallet: w.address, mint });
      tell('<span class="dim">Approve it in your wallet</span>'); const r = await post('/api/treasury/submit', { id: p.id, tx: await w.signTx(p.tx) });
      tell(r.status === 'paid' ? `<span class="up">Paid out.</span> ${txLink(r.tx)}` : '<span class="warn">Still confirming. Check your wallet in a minute.</span>');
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
      return strip + table([['#', 'l'], ['Holder', 'l'], ['Share'], ['Amount'], ['Value', 'opt']], h.rows.map((r) => `<tr><td class="l dim">${r.rank}</td><td class="l">${wallet(r.owner, r.label)} ${r.label ? `<span class="dim">${short(r.owner)}</span>` : ''} ${r.owner === h.dev ? '<span class="tag warn">Dev</span>' : r.kind === 'lock' ? '<span class="tag ok">Locked</span>' : ''}</td><td>${r.pct == null ? '–' : r.pct.toFixed(2) + '%'}</td><td>${compact(r.amount)}</td><td class="opt">${h.price ? usd(h.price * r.amount) : '–'}</td></tr>`))
        + `<p class="note" style="border:0">Largest ${h.rows.length} of ${count(h.total)} holders, read directly from chain.</p>`;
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
  el.onclick = (e) => {
    if (!ctx.live()) return;
    const f = e.target.closest('[data-frame]'), w = e.target.closest('[data-win]'), b = e.target.closest('[data-tab]'), y = e.target.closest('[data-type]'), u = e.target.closest('[data-unit]');
    const press = (sel, on) => $$(sel).forEach((x) => x.setAttribute('aria-pressed', x === on));
    if (y || u) { if (y) { st.type = y.dataset.type; press('[data-type]', y); } else { st.unit = u.dataset.unit; press('[data-unit]', u); } try { localStorage.setItem('pumpscreener:chart', JSON.stringify({ type: st.type, unit: st.unit })); } catch { /* private mode */ } if (chart) plot(true); }
    if (f) { st.frame = f.dataset.frame; $$('[data-frame]').forEach((x) => x.setAttribute('aria-pressed', x === f)); draw(true); }
    if (w) { st.win = w.dataset.win; $$('[data-win]').forEach((x) => x.setAttribute('aria-pressed', x === w)); paint(); }
    if (b) { st.tab = b.dataset.tab; $$('[data-tab]').forEach((x) => x.setAttribute('aria-selected', x === b)); tab(true); }
    if (e.target.closest('[data-again]')) tab(true);
    if (e.target.closest('[data-claim]') && !claiming) payFees();
  };
  await Promise.all([draw(true), tab(true)]);
  ctx.every(15_000, async () => { try { d = await api(`/api/token/${mint}`); if (ctx.live()) { const first = !t.pool; t = d.token; paint(); if (first && t.pool) draw(true); } } catch { /* keep last good */ } });
  ctx.every(30_000, () => { draw(); tab(); });
}
