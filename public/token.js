import { $, $$, api, esc, msg, skeleton, icon, usd, price, pct, ago, count, compact, star, flags, copyBtn, wallet, txLink, ext, short, when, table } from './ui.js';

const FRAMES = ['1m', '5m', '15m', '1h', '4h', '1d'];
const MARK = { ok: ['✓', 'up'], warn: ['!', 'warn'], bad: ['✕', 'down'] };
const DEX = { pumpfun: 'Pump.fun', pumpswap: 'PumpSwap', raydium: 'Raydium', meteora: 'Meteora', orca: 'Orca', launchlab: 'LaunchLab' };

export async function token(el, ctx) {
  const mint = ctx.arg;
  el.innerHTML = skeleton(10);
  let d = await api(`/api/token/${mint}`);
  if (!ctx.live()) return;
  let t = d.token;
  document.title = `${t.symbol} | Owlscan`;
  const age = t.createdAt ? Date.now() - t.createdAt : 1e12;
  const st = { frame: age < 2 * 3600e3 ? '1m' : age < 2 * 86400e3 ? '5m' : age < 14 * 86400e3 ? '1h' : '4h', tab: 'holders', win: 'h24', page: 1 };
  el.innerHTML = `<div class="prof" id="prof"></div><div class="cols"><div>
    <section class="box"><header><h2>Price</h2><div class="seg" role="group" aria-label="Candle size">${FRAMES.map((f) => `<button data-frame="${f}" aria-pressed="${f === st.frame}">${f}</button>`).join('')}</div></header><div id="chart"></div></section>
    <section class="box"><header><div class="tabs" role="tablist">${[['holders', 'Holders'], ['trades', 'Trades'], ...(d.solscan ? [['transfers', 'Transfers']] : []), ['pools', 'Pools']].map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${k === st.tab}">${l}</button>`).join('')}</div></header><div id="tab"></div></section></div>
    <aside><section class="box"><header><h2>Activity</h2><div class="seg" role="group" aria-label="Time window">${[['m5', '5m'], ['h1', '1h'], ['h6', '6h'], ['h24', '24h']].map(([k, l]) => `<button data-win="${k}" aria-pressed="${k === st.win}">${l}</button>`).join('')}</div></header><dl id="act"></dl></section>
    <section class="box"><header><h2>Safety checks</h2><span id="verdict"></span></header><ul class="checks" id="checks"></ul></section>
    <section class="box"><header><h2>Token details</h2></header><dl id="info"></dl></section></aside></div>`;

  const dl = (rows) => rows.filter((r) => r && r[1] != null && r[1] !== '').map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  function paint() {
    const l = t.links;
    $('#prof').innerHTML = `${icon(t, 'big')}<div><h1>${esc(t.symbol)}<small>${esc(t.name)}</small></h1><div class="row">${copyBtn(t.mint)} ${flags(t)} ${t.launchpad ? `<span class="tag">${esc(t.launchpad)}</span>` : ''} ${ext(l.website, 'Website')} ${ext(l.twitter, 'X')} ${ext(l.telegram, 'Telegram')} ${ext(l.discord, 'Discord')} ${ext(`https://solscan.io/token/${t.mint}`, 'Solscan')}</div></div>
      <div class="price"><b>${price(t.price)}</b>${pct(t.stats.h24.change)} <span class="dim">24h</span> ${star(t.mint)} <a class="btn main" style="display:inline-block;line-height:34px;margin-left:8px" href="https://jup.ag/swap/SOL-${esc(t.mint)}" target="_blank" rel="noopener">Trade on Jupiter</a></div>`;
    const s = t.stats[st.win];
    $('#act').innerHTML = dl([['Price change', pct(s.change)], ['Volume', usd(s.volume)], ['Bought', `<span class="up">${usd(s.buyVolume)}</span> in ${count(s.buys)}`], ['Sold', `<span class="down">${usd(s.sellVolume)}</span> in ${count(s.sells)}`], ['Traders', count(s.traders)], ['Net buyers', count(s.netBuyers)], ['Holder change', s.holderChange == null ? null : pct(s.holderChange)], ['Organic volume', s.volume ? `${usd(s.organic)}` : null]]);
    const bad = t.checks.filter((c) => c.level === 'bad').length, warn = t.checks.filter((c) => c.level === 'warn').length;
    $('#verdict').innerHTML = `<span class="tag ${bad ? 'bad' : warn ? 'warn' : 'ok'}">${bad ? `${bad} failed` : warn ? `${warn} to look at` : 'All passed'}</span>`;
    const order = { bad: 0, warn: 1, ok: 2 };
    $('#checks').innerHTML = [...t.checks].sort((a, b) => order[a.level] - order[b.level]).map((c) => `<li><i class="${MARK[c.level][1]}" aria-label="${c.level}">${MARK[c.level][0]}</i><b>${esc(c.label)}</b><small>${esc(c.detail)}</small></li>`).join('') || '<li><small>No audit data for this token yet.</small></li>';
    const creator = d.onchain?.creator || t.dev;
    $('#info').innerHTML = dl([['Market cap', usd(t.mcap)], ['Fully diluted', usd(t.fdv)], ['Liquidity', usd(t.liquidity)], ['Holders', count(t.holders)], ['Total supply', compact(t.supply)], ['Circulating', compact(t.circulating)],
      ['Created', when(d.onchain?.createdAt || t.createdAt)], ['Mint transaction', d.onchain?.mintTx ? txLink(d.onchain.mintTx) : null], ['Dev wallet', creator ? wallet(creator) : null],
      ['Dev’s launches', t.audit.devMints != null ? `${count(t.audit.devMints)}, ${count(t.audit.devGrads || 0)} graduated` : null], ['Main pool', t.dex ? `${esc(DEX[t.dex] || t.dex)}${t.quote ? `, ${esc(t.quote)} pair` : ''}` : null],
      ['Curve progress', t.curve != null ? `${t.curve.toFixed(1)}%` : null], ['Program', t.program], ['Decimals', t.decimals], ['Mint', copyBtn(t.mint)]]);
  }
  paint();

  /* chart */
  let chart, bars, vols, lc, cid = 0;
  async function draw(fit) {
    const id = ++cid;
    if (!t.pool) { $('#chart').innerHTML = msg('No chart yet', 'This token has no trading pool.'); return; }
    let data;
    try { data = await api(`/api/token/${mint}/candles?pool=${t.pool}&frame=${st.frame}`); }
    catch (e) { if (ctx.live() && !chart) $('#chart').innerHTML = msg('Chart unavailable', e.message); return; }
    if (!ctx.live() || id !== cid) return;
    if (!data.length) { if (!chart) $('#chart').innerHTML = msg('No candles yet', 'Trades appear here a minute or two after launch.'); return; }
    lc ||= await import('/vendor/charts.js');
    if (!ctx.live()) return;
    if (!chart) {
      $('#chart').innerHTML = '';
      chart = lc.createChart($('#chart'), { autoSize: true, layout: { background: { color: '#0c1210' }, textColor: '#93a89d', fontFamily: 'Hanken, sans-serif' }, grid: { vertLines: { visible: false }, horzLines: { color: '#17221d' } }, rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false, timeVisible: true }, crosshair: { mode: 0 } });
      bars = chart.addSeries(lc.CandlestickSeries, { upColor: '#38e07b', downColor: '#ff7468', borderVisible: false, wickUpColor: '#38e07b', wickDownColor: '#ff7468', priceFormat: { type: 'custom', minMove: 1e-12, formatter: (p) => price(p) } });
      vols = chart.addSeries(lc.HistogramSeries, { priceScaleId: 'v', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
      chart.priceScale('v').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      ctx.onLeave(() => chart.remove());
    }
    bars.setData(data); vols.setData(data.map((c) => ({ time: c.time, value: c.volume, color: c.close >= c.open ? '#38e07b40' : '#ff746840' })));
    if (fit) chart.timeScale().fitContent();
  }

  /* tabs */
  let tid = 0;
  const views = {
    async holders() {
      const h = await api(`/api/token/${mint}/holders?page=${st.page}`);
      const C = { pool: '#4b8fd6', lock: '#b08af0', dev: '#f2b84b' };
      const rest = h.top10 == null ? 0 : Math.max(0, 100 - h.top10 - h.pools - h.locked);
      const strip = h.top10 == null ? '' : `<div class="dist">${[[h.pools, C.pool], [h.locked, C.lock], [h.top10, '#38e07b'], [rest, 'transparent']].map(([v, c]) => `<i style="width:${v}%;background:${c}"></i>`).join('')}</div><div class="key"><span><i style="background:#38e07b"></i>Top 10 wallets <b>${h.top10.toFixed(1)}%</b></span><span><i style="background:${C.pool}"></i>In pools <b>${h.pools.toFixed(1)}%</b></span>${h.locked ? `<span><i style="background:${C.lock}"></i>Locked <b>${h.locked.toFixed(1)}%</b></span>` : ''}<span><i style="background:var(--raise)"></i>Everyone else <b>${rest.toFixed(1)}%</b></span></div>`;
      return strip + table([['#', 'l'], ['Holder', 'l'], ['Share'], ['Amount'], ['Value', 'opt']], h.rows.map((r) => `<tr><td class="l dim">${r.rank}</td><td class="l">${wallet(r.owner, r.label)} ${r.label ? `<span class="dim">${short(r.owner)}</span>` : ''} ${r.owner === h.dev ? '<span class="tag warn">Dev</span>' : r.kind === 'lock' ? '<span class="tag ok">Locked</span>' : ''}</td><td>${r.pct == null ? '–' : r.pct.toFixed(2) + '%'}</td><td>${compact(r.amount)}</td><td class="opt">${h.price ? usd(h.price * r.amount) : '–'}</td></tr>`))
        + pager(h) + (h.more || st.page > 1 ? '' : `<p class="note" style="border:0">Largest ${h.rows.length} of ${count(h.total)} holders, read directly from chain.</p>`);
    },
    async trades() {
      if (!t.pool) return msg('No trades yet', 'This token has no trading pool.');
      const list = await api(`/api/token/${mint}/trades?pool=${t.pool}`);
      if (!list.length) return msg('No recent trades', 'Trades in the main pool show up here.');
      return table([['Time', 'l'], ['Side', 'l'], ['Value'], ['Amount', 'opt'], ['Price'], ['Wallet', 'opt'], ['Tx']], list.slice(0, 100).map((r) => `<tr><td class="l">${when(r.time)}</td><td class="l ${r.side === 'buy' ? 'up' : 'down'}">${r.side === 'buy' ? 'Buy' : 'Sell'}</td><td>${usd(r.usd)}</td><td class="opt">${compact(r.amount)}</td><td>${price(r.price)}</td><td class="opt">${wallet(r.wallet)} ${r.wallet === t.dev ? '<span class="tag warn">Dev</span>' : ''}</td><td>${txLink(r.tx)}</td></tr>`));
    },
    async transfers() {
      const h = await api(`/api/token/${mint}/transfers?page=${st.page}`);
      if (!h.rows.length) return msg('No transfers found');
      return table([['Time', 'l'], ['Type', 'l'], ['From', 'l'], ['To', 'l'], ['Amount'], ['Tx']], h.rows.map((r) => `<tr><td class="l">${when(r.time)}</td><td class="l">${esc(r.type)}</td><td class="l">${wallet(r.from)}</td><td class="l">${wallet(r.to)}</td><td>${compact(r.amount)}</td><td>${txLink(r.tx)}</td></tr>`)) + pager(h);
    },
    async pools() {
      if (!d.pools.length) return msg('No pools found', 'Nobody has opened a market for this token yet.');
      return table([['Pool', 'l'], ['Price'], ['Liquidity'], ['24h volume'], ['24h trades', 'opt'], ['Age', 'opt'], ['Address', 'opt']], d.pools.map((p) => `<tr><td class="l"><b>${esc(DEX[p.dex] || p.dex)}</b> <span class="dim">${esc(p.base)}/${esc(p.quote)}</span></td><td>${price(p.price)}</td><td>${usd(p.liquidity)}</td><td>${usd(p.volume)}</td><td class="opt">${count(p.txns)}</td><td class="opt">${ago(p.createdAt)}</td><td class="opt">${copyBtn(p.address)}</td></tr>`));
    },
  };
  const pager = (h) => (h.more || st.page > 1 ? `<div class="pager"><button class="btn" data-page="-1" ${st.page < 2 ? 'disabled' : ''}>Previous</button><button class="btn" data-page="1" ${h.more ? '' : 'disabled'}>Next</button></div>` : '');
  async function tab(fresh) {
    const id = ++tid;
    if (fresh) $('#tab').innerHTML = skeleton(6);
    let html;
    try { html = await views[st.tab](); } catch (e) { if (!fresh) return; html = `<div class="msg"><b>${esc(st.tab === 'holders' ? 'Holder list unavailable' : 'Couldn’t load this')}</b>${esc(e.message)}<br><button class="btn" data-again>Try again</button></div>`; }
    if (ctx.live() && id === tid) $('#tab').innerHTML = html;
  }
  el.onclick = (e) => {
    if (!ctx.live()) return;
    const f = e.target.closest('[data-frame]'), w = e.target.closest('[data-win]'), b = e.target.closest('[data-tab]'), p = e.target.closest('[data-page]');
    if (f) { st.frame = f.dataset.frame; $$('[data-frame]').forEach((x) => x.setAttribute('aria-pressed', x === f)); draw(true); }
    if (w) { st.win = w.dataset.win; $$('[data-win]').forEach((x) => x.setAttribute('aria-pressed', x === w)); paint(); }
    if (b) { st.tab = b.dataset.tab; st.page = 1; $$('[data-tab]').forEach((x) => x.setAttribute('aria-selected', x === b)); tab(true); }
    if (p) { st.page += +p.dataset.page; tab(true); }
    if (e.target.closest('[data-again]')) tab(true);
  };
  await Promise.all([draw(true), tab(true)]);
  ctx.every(15_000, async () => { try { d = await api(`/api/token/${mint}`); if (ctx.live()) { t = d.token; paint(); } } catch { /* keep last good */ } });
  ctx.every(30_000, () => { draw(); if (st.page === 1) tab(); });
}
