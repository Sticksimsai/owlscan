import { $, $$, api, esc, glyph, units } from './ui.js';
import { connect, post, why } from './connect.js';
import { LINKS, SOCIAL, readLink, wrongLink } from './links.js';

const KEEP = 'pumpscreener:draft';
const TEXT = ['name', 'symbol', 'description', ...SOCIAL];
const ART = { logo: { w: 512, h: 512, label: 'Profile picture', hint: 'Square' }, banner: { w: 1500, h: 500, label: 'Banner', hint: '3:1, wide' } };
const px = (w, h, d) => `<svg width="${w * 2}" height="${h * 2}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true"><path d="${d}" fill-rule="evenodd"/></svg>`;
const PLUS = px(7, 7, 'M3 0h1v3h3v1H4v3H3V4H0V3h3z'), TICK = px(7, 6, 'M6 0h1v2H6v1H5v1H4v1H3v1H2V5H1V4H0V3h1v1h1v1h1V4h1V3h1V2h1z'), LOCK = px(6, 7, 'M1 0h4v3h1v4H0V3h1zM2 1v2h2V1z');
// Shown straight away. Which ones are open comes with the price.
const PAIRS = [['PUMP', 'PUMP', 'PUMP'], ['SPCX', 'SPCX', 'SpaceX'], ['NVDA', 'NVDAx', 'Nvidia'], ['SPY', 'SPYx', 'S&P 500'], ['QQQ', 'QQQx', 'Nasdaq-100']];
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
  let cost = { open: false, usd: 100, sol: null, loading: true }, busy = false;
  if (draft.symbol) draft.symbol = draft.symbol.replace(/^\$+/, '');
  if (!PAIRS.some(([id]) => id === draft.pair)) draft.pair = 'PUMP';
  if (draft.build !== '1') draft.build = '';
  const v = (k) => esc(draft[k] || '');
  const file = (k) => `<input type="file" id="f-${k}" accept="image/png,image/jpeg,image/webp,image/gif" aria-label="${ART[k].label}">`;
  const EXTRA = SOCIAL.filter((k) => k !== 'twitter');
  const linkBox = (k, off = false) => `<div class="fl" data-link="${k}" ${off ? 'hidden' : ''}><label for="l-${k}">${LINKS[k].name}</label><span class="in">${glyph(k)}<input id="l-${k}" name="${k}" value="${v(k)}" placeholder="${LINKS[k].hint}" maxlength="300" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-describedby="s-${k}"><em id="s-${k}" role="status"></em>${k === 'twitter' ? '' : `<button type="button" class="cut1" data-drop1="${k}" aria-label="Remove ${LINKS[k].name}">✕</button>`}</span></div>`;
  el.innerHTML = `<div class="mint"><div class="head"><div><h1>Launch a coin</h1><p>Fill in your coin’s page, then launch it on Pump.fun for $100.</p></div></div>
  <div class="cols launch"><form class="box sheet" id="f" novalidate>
    <div class="drop banner" data-drop="banner">${file('banner')}<label for="f-banner"><span class="cta">${PLUS}<b>Add a banner</b></span><span class="spec">1500 × 500, optional. Keep the main part in the middle</span><span class="swap">Change banner</span></label><button type="button" class="off" id="unbanner" hidden>Remove</button></div>
    <div class="idrow"><div class="drop logo" data-drop="logo">${file('logo')}<label for="f-logo"><span class="cta">${PLUS}<b>Picture</b></span><span class="swap">Change</span></label></div>
      <div class="names"><input class="nm" name="name" aria-label="Name" value="${v('name')}" placeholder="Coin name" maxlength="32" required autocomplete="off"><span class="tk"><span aria-hidden="true">$</span><input name="symbol" aria-label="Ticker" value="${v('symbol')}" placeholder="TICKER" maxlength="11" required autocomplete="off" autocapitalize="characters" spellcheck="false"></span></div></div>
    <div class="fields">
      <label class="fl"><span>Description <i id="count"></i></span><textarea name="description" maxlength="280" placeholder="What is this coin about?">${v('description')}</textarea></label>
      ${linkBox('twitter')}
      <fieldset class="fl pairs"><legend>Paired with</legend><div class="ppick">${PAIRS.map(([id, sym, name]) => `<label><input type="radio" name="pair" value="${id}" ${draft.pair === id ? 'checked' : ''}><span><img data-icon="${id}" alt="" width="36" height="36" referrerpolicy="no-referrer"><b>${esc(name)}</b>${sym === name ? '<i>Default</i>' : `<i>${sym}</i>`}</span></label>`).join('')}</div><p class="dim small" id="pairsay"></p></fieldset>
      <fieldset class="fl pairs"><legend>After it graduates</legend><div class="ppick two2">${[['', 'Grow the pool', 'Your half of the fee goes into the coin’s own pool, for good'], ['1', 'Build mode', 'You keep your half, and get tools to show what you’re building']].map(([k, l, s]) => `<label><input type="radio" name="build" value="${k}" ${draft.build === k ? 'checked' : ''}><span><b>${l}</b><i>${s}</i></span></label>`).join('')}</div><p class="dim small">Fixed at launch. Your coin’s page shows which one you picked. <a class="lnk" href="/docs#build">About Build mode</a></p></fieldset>
      <div class="fl"><span>Website</span><span class="in fixed">${LOCK}<span>${esc(location.host)}/token/…</span><em>Locked</em></span><p class="dim small">Always the coin’s page here, so nobody can point buyers somewhere else.</p></div>
      <div class="fl"><span>Contract address</span><span class="in fixed">${LOCK}<span>…<b class="up">sLop</b></span><em>Automatic</em></span><p class="dim small">Every coin launched here gets an address ending in sLop.</p></div>
      <div class="fl more"><span>More links, optional</span><div class="adds">${EXTRA.map((k) => `<button type="button" class="add" data-add="${k}" ${draft[k] ? 'hidden' : ''}>${glyph(k)}${LINKS[k].name}</button>`).join('')}</div></div>
      ${EXTRA.map((k) => linkBox(k, !draft[k])).join('')}
    </div>
  </form>
  <aside><section class="box pay till"><div class="fee"><span class="dim">Launch fee</span><b>$${cost.usd}</b><span class="dim" id="sol"></span></div>
    <div class="cut"><p><span>Trading fee</span><b>1% of trades</b></p><div class="half" aria-hidden="true"><i></i><i></i></div><p class="small"><span><b>0.5%</b> to you, in <span id="paysin">PUMP</span></span><span><b>0.5%</b> to refunds</span></p><p class="dim small" style="display:block"><span id="after" style="display:inline"></span> Your coin’s page shows what you’re owed, and one click sends it to you. <a class="lnk" href="/docs#claim">How it works</a></p></div>
    <div class="dev" id="dev" hidden><label for="devpct"><span>Dev buy</span><output id="devout"></output></label><input type="range" id="devpct" min="0" max="3" step="0.1" value="0" aria-describedby="devsay"><p class="small dim" id="devsay"></p></div>
    <ul class="need" id="need"></ul>
    <button class="btn go" id="go" disabled>Launch</button><div class="run" id="run" aria-hidden="true" hidden>${'<i></i>'.repeat(4)}</div><p class="say" id="say" role="status"></p>
    <p class="dim small">All $${cost.usd} goes to the <a class="lnk" href="/treasury">treasury</a>, which shares money back with people who lose. If the launch fails, it isn’t taken. Network costs show in your wallet.</p></section></aside></div></div>`;
  const f = $('#f'), go = $('#go'), say = $('#say');
  const data = () => Object.fromEntries(TEXT.map((k) => [k, f.elements[k].value.trim()]));
  // The token's own icon, or our drawing if it has none or it won't load.
  function icons() {
    for (const i of $$('[data-icon]')) { const own = `/pairs/${i.dataset.icon.toLowerCase()}.svg`, u = cost.pairs?.find((p) => p.id === i.dataset.icon)?.icon || own; if (i.dataset.src === u) continue; i.dataset.src = u; i.onerror = () => { i.onerror = null; i.src = own; }; i.src = u; }
  }
  const now = () => { const id = f.elements.pair.value, [, symbol, name] = PAIRS.find(([x]) => x === id), p = cost.pairs?.find((x) => x.id === id); return { id, symbol, name, open: p ? p.open : id === 'PUMP' || !cost.pairs?.length, dev: p ? p.dev : id === 'PUMP' ? cost.dev : null }; };
  const dev = () => (now().dev ? Number($('#devpct').value) : 0);
  const tell = (cls, html) => { say.className = `say ${cls}`; say.innerHTML = html; };

  // How far a running launch has got, 1 to 4
  const step = (n) => { const r = $('#run'); if (!r) return; r.hidden = !n; [...r.children].forEach((i, k) => { i.className = k + 1 < n ? 'on' : k + 1 === n ? 'now' : ''; }); };

  function paint() {
    const d = data();
    $('#count').textContent = d.description ? `${d.description.length}/280` : '';
for (const k of SOCIAL) { const l = d[k] ? readLink(k, d[k]) : null, e = $(`#s-${k}`); e.textContent = !d[k] ? '' : l ? l.label : `Not ${/^[XI]/.test(LINKS[k].name) ? 'an' : 'a'} ${LINKS[k].name} link`; e.className = !d[k] || l ? '' : 'down'; }
    $('.more').hidden = !$$('[data-add]').some((b) => !b.hidden);
    for (const k of ['logo', 'banner']) { const box = $(`[data-drop=${k}]`); box.style.backgroundImage = art[k] ? `url(${art[k].url})` : ''; box.classList.toggle('has', !!art[k]); }
    $('#unbanner').hidden = !art.banner || busy;
    const pair = now(), stock = pair.id !== 'PUMP';
    for (const i of f.elements.pair) { const p = cost.pairs?.find((x) => x.id === i.value); i.disabled = busy; i.closest('label').classList.toggle('shut', Boolean(p && !p.open)); }
    if (!cost.loading) icons();
    $('#pairsay').textContent = !pair.open && !cost.loading ? `Pump.fun isn’t taking ${pair.symbol} pairs right now. Pick another.` : stock ? `Your coin’s price moves with ${pair.name} as well as with its own trades. Your fees are paid in ${pair.symbol}, a token that tracks the shares. Some countries don’t allow it, including the US for xStocks.` : 'Pump.fun’s own token. Your fees are paid in PUMP.';
    $('#paysin').textContent = pair.symbol; for (const i of f.elements.build) i.disabled = busy;
    $('#after').textContent = f.elements.build.value ? 'In Build mode your half stays yours, before and after the coin graduates.' : 'You earn your half until the coin graduates. After that it goes into the coin’s own pool.';
    const pct = dev(), each = pair.dev?.sol?.[Math.round(pct * 10) - 1];
    $('#dev').hidden = !pair.dev; $('#devpct').disabled = busy; $('#devpct').style.setProperty('--at', `${(pct / 3) * 100}%`);
    $('#devout').innerHTML = pct ? `<b>${pct}%</b> about ${sol(each)}` : 'None'; $('#devpct').setAttribute('aria-valuetext', pct ? `${pct}% of supply, about ${sol(each)}` : 'None');
    $('#devsay').textContent = pct ? 'You get in first, in the same transaction as the launch. Your coin’s page will show it.' : 'Optional, up to 3% of supply.';
    $('#sol').textContent = cost.sol == null ? '' : `about ${sol(cost.sol)}`;
    $('#need').innerHTML = [['Picture', art.logo], ['Name', d.name], ['Ticker', d.symbol]].map(([t, ok]) => `<li class="${ok ? 'ok' : ''}">${ok ? TICK : '<i></i>'}${t}<span class="sr">${ok ? ' added' : ' missing'}</span></li>`).join('');
    go.textContent = busy ? 'Launching' : cost.open ? `Launch for $${cost.usd}${pct ? ` + ${sol(each)}` : ''}` : cost.loading ? 'Loading the price' : 'Launches open soon';
    if (!busy && cost.open && !pair.open) go.textContent = `${pair.symbol} pairs are closed`;
    go.disabled = busy || !cost.open || !pair.open;
  }
  const keep = () => { try { localStorage.setItem(KEEP, JSON.stringify({ ...data(), pair: f.elements.pair.value, build: f.elements.build.value })); } catch { /* private mode */ } };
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
  f.onclick = (e) => {
    const a = e.target.closest('[data-add]'), r = e.target.closest('[data-drop1]'); if ((!a && !r) || busy) return;
    const k = a?.dataset.add || r.dataset.drop1, box = $(`[data-link=${k}]`), btn = $(`[data-add=${k}]`);
    box.hidden = !a; btn.hidden = Boolean(a); if (r) f.elements[k].value = '';
    paint(); keep(); (a ? f.elements[k] : btn).focus();
  };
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
    if (busy || !cost.open || !now().open) return;
    const pair = now();
    const d = data();
    let miss = !art.logo ? ['Add a profile picture.', '#f-logo'] : !d.name ? ['Give the coin a name.', '[name=name]'] : !d.symbol ? ['Give the coin a ticker.', '[name=symbol]'] : null;
    const odd = SOCIAL.find((k) => d[k] && !readLink(k, d[k])); if (!miss && odd) miss = [wrongLink(odd), `[name=${odd}]`];
    if (miss) { tell('down', miss[0]); $(miss[1]).focus(); return; }
    busy = true; paint();
    let swapped = false;
    try {
      step(1); tell('dim', 'Connect your wallet');
      const w = await connect();
      step(2); tell('dim', 'Uploading images');
      for (const a of Object.values(art)) if (a && !a.id) a.id = (await post('/api/launch/image', a.blob)).id;
      const body = { ...d, wallet: w.address, logo: art.logo.id, banner: art.banner?.id || '', dev: dev(), pair: pair.id, build: f.elements.build.value === '1' }; const build = body.build;
      tell('dim', 'Checking the launch on Solana');
      let p = await post('/api/launch/prepare', body);
      if (p.setup) {
        tell('dim', `${pair.id === 'PUMP' ? 'This is the first launch on Slopless' : `This is the first ${pair.symbol} launch on Slopless`}, so there’s a one-time setup. It costs under 0.01 SOL, separate from the launch, and nobody has to do it again. Approve it in your wallet`);
        await post('/api/launch/submit', { id: p.setup.id, tx: await w.signTx(p.setup.tx) });
        tell('dim', 'Setting up'); body.table = p.setup.table; p = null;
        for (let i = 0; i < 25 && !p; i++) { await wait(1500); try { p = await post('/api/launch/prepare', body); } catch (e) { if (e.status !== 425) throw e; } }
        if (!p?.tx) throw new Error('Setup is taking longer than usual. Try again in a minute. The launch fee wasn’t charged.');
      }
      if (p.swap) {
        step(3); tell('dim', `Your dev buy is paid in ${pair.symbol}. First, approve swapping about ${sol(p.swap.sol)} for it. The launch comes next, and any ${pair.symbol} left over is yours`);
        await post('/api/launch/submit', { id: p.swap.id, tx: await w.signTx(p.swap.tx) });
        tell('dim', 'Swapping'); body.swapped = true; swapped = true; p = null;
        for (let i = 0; i < 25 && !p; i++) { await wait(1500); try { p = await post('/api/launch/prepare', body); } catch (e) { if (e.status !== 425) throw e; } }
        if (!p?.tx) throw new Error('The swap is taking longer than usual. Check your wallet, then try again.');
      }
      step(3); tell('dim', `Approve ${swapped ? 'the launch' : 'it'} in your wallet${p.totalSol == null ? '' : `. Total: about ${sol(p.totalSol)}`}${p.devPay ? ` and ${units(p.devPay, p.symbol)}` : ''}`);
      const tx = await w.signTx(p.tx);
      step(4); tell('dim', 'Launching. Keep this page open');
      const r = await post('/api/launch/submit', { id: p.id, tx });
      let status = r.status;
      for (let i = 0; i < 60 && status === 'sent'; i++) { await wait(5000); status = (await api(`/api/launch/${r.mint}`).catch(() => r)).status; }
      if (status === 'failed') throw new Error('Solana didn’t accept the launch, so the launch fee wasn’t taken. Try again.');
      if (status !== 'live') throw new Error('Solana is slow right now. Your launch may still go through. Check your wallet before trying again.');
      try { localStorage.removeItem(KEEP); } catch { /* private mode */ }
      busy = false;
      if (ctx.live()) done(r.mint, d, build);
      return;
    } catch (e) { if (ctx.live()) { step(0); tell('down', esc(swapped ? `${why(e, '')} The ${pair.symbol} you swapped for is in your wallet, so the next try won’t need a swap.`.replace('Nothing was charged. ', '') : why(e, 'Nothing was charged.'))); } }
    busy = false; if (ctx.live()) paint();
  }
  function done(mint, d, build) {
    const text = `$${d.symbol.replace(/^\$/, '').toUpperCase()} is live`;
    el.innerHTML = `<div class="done"><img src="${esc(art.logo.url)}" alt="" width="96" height="96"><h1>${esc(text)}</h1><p class="dim">Its page is up with your picture, banner and links.</p><div class="row"><a class="btn light" href="/token/${esc(mint)}">Open its page</a>${build ? `<a class="btn" href="/build/${esc(mint)}">Set up your project</a><a class="btn" href="/studio?coin=${esc(mint)}">Publish your app</a>` : ''}<a class="btn" href="https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(`${location.origin}/token/${mint}`)}" target="_blank" rel="noopener">Share on X</a><button class="btn" data-copy="${esc(mint)}">Copy address</button></div></div>`;
    scrollTo(0, 0);
  }
  const price = async () => { try { cost = await api('/api/launch'); } catch { /* keep last */ } if (ctx.live() && !busy && $('#need')) paint(); };
  paint(); await price(); ctx.every(30_000, price);
}
