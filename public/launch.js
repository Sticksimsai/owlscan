import { $, api, esc } from './ui.js';
import { connect, post, why } from './connect.js';
import { xLink } from './xlink.js';

const KEEP = 'pumpscreener:draft';
const TEXT = ['name', 'symbol', 'description', 'twitter'];
const ART = { logo: { w: 512, h: 512, label: 'Profile picture', hint: 'Square' }, banner: { w: 1500, h: 500, label: 'Banner', hint: '3:1, wide' } };
const px = (w, h, d) => `<svg width="${w * 2}" height="${h * 2}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true"><path d="${d}" fill-rule="evenodd"/></svg>`;
const PLUS = px(7, 7, 'M3 0h1v3h3v1H4v3H3V4H0V3h3z'), TICK = px(7, 6, 'M6 0h1v2H6v1H5v1H4v1H3v1H2V5H1V4H0V3h1v1h1v1h1V4h1V3h1V2h1z'), LOCK = px(6, 7, 'M1 0h4v3h1v4H0V3h1zM2 1v2h2V1z');
const X = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.2 2.3h3.4l-7.4 8.4 8.7 11.5h-6.8l-5.3-7-6.1 7H1.300l7.900-9L.9 2.300h7l4.800 6.300zm-1.200 17.900h1.900L6.900 4.200h-2z"/></svg>';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sol = (n) => (n == null ? '–' : `${n.toFixed(n < 1 ? 4 : 3)} SOL`);

// Crop to shape and shrink in the browser, so any photo works. GIFs stay as they are to keep moving.
async function fit(file, { w, h }) {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error('Use a PNG, JPG, GIF or WebP image.');
  if (file.type === 'image/gif') { if (file.size > 2e6) throw new Error('GIFs must be under 2 MB.'); return file; }
  const img = await createImageBitmap(file).catch(() => { throw new Error('That image couldn’t be opened. Try another.'); });
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const s = Math.max(w / img.width, h / img.height);
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
  x.drawImage(img, (w - img.width * s) / 2, (h - img.height * s) / 2, img.width * s, img.height * s);
  const out = (type, q) => new Promise((r) => { c.toBlob(r, type, q); });
  const png = file.type === 'image/png' ? await out('image/png') : null;
  if (png && png.size < 1.5e6) return png;
  return await out('image/webp', 0.9) || out('image/jpeg', 0.9);
}

export async function launch(el, ctx) {
  let draft = {}; try { draft = JSON.parse(localStorage.getItem(KEEP)) || {}; } catch { /* none */ }
  const art = { logo: null, banner: null };
  let cost = { open: false, usd: 100, sol: null }, busy = false;
  if (draft.symbol) draft.symbol = draft.symbol.replace(/^\$+/, '');
  const v = (k) => esc(draft[k] || '');
  const file = (k) => `<input type="file" id="f-${k}" accept="image/png,image/jpeg,image/webp,image/gif" aria-label="${ART[k].label}">`;
  el.innerHTML = `<div class="mint"><div class="head"><div><h1>Launch a coin</h1><p>Fill in your coin’s page, then launch it on Pump.fun for $100. <a class="lnk" href="/example">See an example</a></p></div></div>
  <div class="cols launch"><form class="box sheet" id="f" novalidate>
    <div class="drop banner" data-drop="banner">${file('banner')}<label for="f-banner"><span class="cta">${PLUS}<b>Add a banner</b></span><span class="spec">1500 × 500, optional</span><span class="swap">Change banner</span></label><button type="button" class="off" id="unbanner" hidden>Remove</button></div>
    <div class="idrow"><div class="drop logo" data-drop="logo">${file('logo')}<label for="f-logo"><span class="cta">${PLUS}<b>Picture</b></span><span class="swap">Change</span></label></div>
      <div class="names"><input class="nm" name="name" aria-label="Name" value="${v('name')}" placeholder="Coin name" maxlength="32" required autocomplete="off"><span class="tk"><span aria-hidden="true">$</span><input name="symbol" aria-label="Ticker" value="${v('symbol')}" placeholder="TICKER" maxlength="11" required autocomplete="off" autocapitalize="characters" spellcheck="false"></span></div></div>
    <div class="fields">
      <label class="fl"><span>Description <i id="count"></i></span><textarea name="description" maxlength="280" placeholder="What is this coin about?">${v('description')}</textarea></label>
      <label class="fl"><span>X</span><span class="in">${X}<input name="twitter" value="${v('twitter')}" placeholder="@handle or post link" maxlength="200" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-describedby="xsay"><em id="xsay" role="status"></em></span></label>
      <div class="fl"><span>Website</span><span class="in fixed">${LOCK}<span>${esc(location.host)}/token/…</span><em>Locked</em></span><p class="dim small">Always the coin’s page here, so nobody can point buyers somewhere else.</p></div>
    </div>
  </form>
  <aside><section class="box pay till"><div class="fee"><span class="dim">Launch fee</span><b>$${cost.usd}</b><span class="dim" id="sol"></span></div>
    <div class="cut"><p><span>Creator fee</span><b>1% of trades</b></p><div class="half" aria-hidden="true"><i></i><i></i></div><p class="small"><span><b>0.5%</b> to you, in PUMP</span><span><b>0.5%</b> to the treasury</span></p></div>
    <div class="dev" id="dev" hidden><label for="devpct"><span>Dev buy</span><output id="devout"></output></label><input type="range" id="devpct" min="0" max="3" step="0.1" value="0" aria-describedby="devsay"><p class="small dim" id="devsay"></p></div>
    <ul class="need" id="need"></ul>
    <button class="btn go" id="go" disabled>Launch</button><div class="run" id="run" aria-hidden="true" hidden>${'<i></i>'.repeat(4)}</div><p class="say" id="say" role="status"></p>
    <p class="dim small">All $${cost.usd} goes to the <a class="lnk" href="/treasury">treasury</a>, which shares money back with people who lose. If the launch fails, it isn’t taken. Network costs show in your wallet.</p></section></aside></div></div>`;
  const f = $('#f'), go = $('#go'), say = $('#say');
  const data = () => Object.fromEntries(TEXT.map((k) => [k, f.elements[k].value.trim()]));
  const dev = () => (cost.dev ? Number($('#devpct').value) : 0);
  const tell = (cls, html) => { say.className = `say ${cls}`; say.innerHTML = html; };

  // How far a running launch has got, 1 to 4
  const step = (n) => { const r = $('#run'); if (!r) return; r.hidden = !n; [...r.children].forEach((i, k) => { i.className = k + 1 < n ? 'on' : k + 1 === n ? 'now' : ''; }); };

  function paint() {
    const d = data(), x = d.twitter ? xLink(d.twitter) : null;
    $('#count').textContent = d.description ? `${d.description.length}/280` : '';
    $('#xsay').textContent = !d.twitter ? '' : x ? x.label : 'Not an X link'; $('#xsay').className = !d.twitter || x ? '' : 'down';
    for (const k of ['logo', 'banner']) { const box = $(`[data-drop=${k}]`); box.style.backgroundImage = art[k] ? `url(${art[k].url})` : ''; box.classList.toggle('has', !!art[k]); }
    $('#unbanner').hidden = !art.banner || busy;
    const pct = dev(), each = cost.dev?.sol?.[Math.round(pct * 10) - 1];
    $('#dev').hidden = !cost.dev; $('#devpct').disabled = busy; $('#devpct').style.setProperty('--at', `${(pct / 3) * 100}%`);
    $('#devout').innerHTML = pct ? `<b>${pct}%</b> about ${sol(each)}` : 'None'; $('#devpct').setAttribute('aria-valuetext', pct ? `${pct}% of supply, about ${sol(each)}` : 'None');
    $('#devsay').textContent = pct ? 'You get in first, in the same transaction as the launch. Your coin’s page will show it.' : 'Optional, up to 3% of supply.';
    $('#sol').textContent = cost.sol == null ? '' : `about ${sol(cost.sol)}`;
    $('#need').innerHTML = [['Picture', art.logo], ['Name', d.name], ['Ticker', d.symbol]].map(([t, ok]) => `<li class="${ok ? 'ok' : ''}">${ok ? TICK : '<i></i>'}${t}<span class="sr">${ok ? ' added' : ' missing'}</span></li>`).join('');
    go.textContent = busy ? 'Launching' : cost.open ? `Launch for $${cost.usd}${pct ? ` + ${sol(each)}` : ''}` : 'Launches open soon';
    go.disabled = busy || !cost.open;
  }
  const keep = () => { try { localStorage.setItem(KEEP, JSON.stringify(data())); } catch { /* private mode */ } };
  async function take(k, file) {
    if (!file || busy) return;
    try {
      const blob = await fit(file, ART[k]);
      if (art[k]) URL.revokeObjectURL(art[k].url);
      art[k] = { blob, url: URL.createObjectURL(blob), id: null };
      tell('', '');
    } catch (e) { tell('down', esc(e.message)); }
    if (ctx.live()) paint();
  }
  f.oninput = (e) => { if (e.target.name === 'symbol' && /[$\s]/.test(e.target.value)) e.target.value = e.target.value.replace(/[$\s]/g, ''); tell('', ''); paint(); keep(); };
  $('#devpct').oninput = () => { tell('', ''); paint(); };
  $('#unbanner').onclick = () => { if (busy || !art.banner) return; URL.revokeObjectURL(art.banner.url); art.banner = null; paint(); $('#f-banner').focus(); };
  f.onsubmit = (e) => { e.preventDefault(); start(); };
  for (const k of ['logo', 'banner']) {
    $(`#f-${k}`).onchange = (e) => { take(k, e.target.files[0]); e.target.value = ''; };
    const z = $(`[data-drop=${k}]`);
    z.ondragover = (e) => { e.preventDefault(); z.classList.add('over'); };
    z.ondragleave = () => z.classList.remove('over');
    z.ondrop = (e) => { e.preventDefault(); z.classList.remove('over'); take(k, e.dataTransfer.files[0]); };
  }
  go.onclick = start;
  const guard = (e) => { if (busy) e.preventDefault(); };
  addEventListener('beforeunload', guard); ctx.onLeave(() => { removeEventListener('beforeunload', guard); for (const a of Object.values(art)) if (a) URL.revokeObjectURL(a.url); });

  async function start() {
    if (busy || !cost.open) return;
    const d = data();
    const miss = !art.logo ? ['Add a profile picture.', '#f-logo'] : !d.name ? ['Give the coin a name.', '[name=name]'] : !d.symbol ? ['Give the coin a ticker.', '[name=symbol]'] : d.twitter && !xLink(d.twitter) ? ['For X, use a handle like @name or a link to a post.', '[name=twitter]'] : null;
    if (miss) { tell('down', miss[0]); $(miss[1]).focus(); return; }
    busy = true; paint();
    let swapped = false;
    try {
      step(1); tell('dim', 'Connect your wallet');
      const w = await connect();
      step(2); tell('dim', 'Uploading images');
      for (const a of Object.values(art)) if (a && !a.id) a.id = (await post('/api/launch/image', a.blob)).id;
      const body = { ...d, wallet: w.address, logo: art.logo.id, banner: art.banner?.id || '', dev: dev() };
      tell('dim', 'Checking the launch on Solana');
      let p = await post('/api/launch/prepare', body);
      if (p.setup) {
        tell('dim', 'This is the first launch on PumpScreener, so there’s a one-time setup. It costs under 0.01 SOL, separate from the launch, and nobody has to do it again. Approve it in your wallet');
        await post('/api/launch/submit', { id: p.setup.id, tx: await w.signTx(p.setup.tx) });
        tell('dim', 'Setting up'); body.table = p.setup.table; p = null;
        for (let i = 0; i < 25 && !p; i++) { await wait(1500); try { p = await post('/api/launch/prepare', body); } catch (e) { if (e.status !== 425) throw e; } }
        if (!p?.tx) throw new Error('Setup is taking longer than usual. Try again in a minute. The launch fee wasn’t charged.');
      }
      if (p.swap) {
        step(3); tell('dim', `Your dev buy is paid in PUMP. First, approve swapping about ${sol(p.swap.sol)} for it. The launch comes next, and any PUMP left over is yours`);
        await post('/api/launch/submit', { id: p.swap.id, tx: await w.signTx(p.swap.tx) });
        tell('dim', 'Swapping'); body.swapped = true; swapped = true; p = null;
        for (let i = 0; i < 25 && !p; i++) { await wait(1500); try { p = await post('/api/launch/prepare', body); } catch (e) { if (e.status !== 425) throw e; } }
        if (!p?.tx) throw new Error('The swap is taking longer than usual. Check your wallet, then try again.');
      }
      step(3); tell('dim', `Approve ${swapped ? 'the launch' : 'it'} in your wallet${p.totalSol == null ? '' : `. Total: about ${sol(p.totalSol)}`}${p.devPump ? ` and ${Math.ceil(p.devPump).toLocaleString('en')} PUMP` : ''}`);
      const tx = await w.signTx(p.tx);
      step(4); tell('dim', 'Launching. Keep this page open');
      const r = await post('/api/launch/submit', { id: p.id, tx });
      let status = r.status;
      for (let i = 0; i < 60 && status === 'sent'; i++) { await wait(5000); status = (await api(`/api/launch/${r.mint}`).catch(() => r)).status; }
      if (status === 'failed') throw new Error('Solana didn’t accept the launch, so the launch fee wasn’t taken. Try again.');
      if (status !== 'live') throw new Error('Solana is slow right now. Your launch may still go through. Check your wallet before trying again.');
      try { localStorage.removeItem(KEEP); } catch { /* private mode */ }
      busy = false;
      if (ctx.live()) done(r.mint, d);
      return;
    } catch (e) { if (ctx.live()) { step(0); tell('down', esc(swapped ? `${why(e, '')} The PUMP you swapped for is in your wallet, so the next try won’t need a swap.`.replace('Nothing was charged. ', '') : why(e, 'Nothing was charged.'))); } }
    busy = false; if (ctx.live()) paint();
  }
  function done(mint, d) {
    const text = `$${d.symbol.replace(/^\$/, '').toUpperCase()} is live`;
    el.innerHTML = `<div class="done"><img src="${esc(art.logo.url)}" alt="" width="96" height="96"><h1>${esc(text)}</h1><p class="dim">Its page is up with your picture, banner and links.</p><div class="row"><a class="btn light" href="/token/${esc(mint)}">Open its page</a><a class="btn" href="https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(`${location.origin}/token/${mint}`)}" target="_blank" rel="noopener">Share on X</a><button class="btn" data-copy="${esc(mint)}">Copy address</button></div></div>`;
    scrollTo(0, 0);
  }
  const price = async () => { try { cost = await api('/api/launch'); } catch { /* keep last */ } if (ctx.live() && !busy && $('#need')) paint(); };
  paint(); await price(); ctx.every(30_000, price);
}
