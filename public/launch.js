import { $, $$, api, esc, msg, usd } from './ui.js';
import { connect, post, why } from './connect.js';

const KEEP = 'pumpscreener:draft';
const TEXT = ['name', 'symbol', 'description', 'website', 'twitter', 'telegram', 'discord', 'buy'];
const ART = { logo: { w: 512, h: 512, label: 'Profile picture', hint: 'Square' }, banner: { w: 1500, h: 500, label: 'Banner', hint: '3:1, wide' } };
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
  const v = (k) => esc(draft[k] || '');
  const input = (k, label, ph, extra = '') => `<label>${label}<input name="${k}" value="${v(k)}" placeholder="${ph}" ${extra}></label>`;
  const drop = (k) => `<div class="drop ${k}" data-drop="${k}"><input type="file" id="f-${k}" accept="image/png,image/jpeg,image/webp,image/gif" aria-label="${ART[k].label}"><label for="f-${k}"><b>${ART[k].label}</b><span>${ART[k].hint}${k === 'banner' ? ', optional' : ''}</span></label></div>`;
  el.innerHTML = `<div class="head"><div><h1>Launch a coin</h1><p>Goes live on Pump.fun with its picture, banner and links already on its page.</p></div></div>
  <div class="cols launch"><form class="box form" id="f" novalidate>
    <fieldset><legend>Look</legend><div class="art">${drop('logo')}${drop('banner')}</div></fieldset>
    <fieldset><legend>Coin</legend><div class="two">${input('name', 'Name', 'Paper Lantern', 'maxlength="32" required')}${input('symbol', 'Ticker', 'LAMP', 'maxlength="11" required autocapitalize="characters"')}</div>
      <label>Description<textarea name="description" maxlength="280" placeholder="What is this coin about?">${v('description')}</textarea></label></fieldset>
    <fieldset><legend>Links</legend><div class="two">${input('twitter', 'X', '@handle', 'maxlength="200"')}${input('telegram', 'Telegram', '@group or t.me link', 'maxlength="200"')}${input('website', 'Website', 'Its PumpScreener page if left empty', 'maxlength="300"')}${input('discord', 'Discord', 'discord.gg/…', 'maxlength="200"')}</div></fieldset>
    <fieldset><legend>First buy</legend><div class="buy"><div class="seg" role="group" aria-label="First buy amount">${['', '0.5', '1', '2'].map((n) => `<button type="button" data-buy="${n}">${n ? `${n} SOL` : 'None'}</button>`).join('')}</div><label class="inline"><input name="buy" inputmode="decimal" value="${v('buy')}" placeholder="Custom" aria-label="Custom first buy in SOL"><span>SOL</span></label></div>
      <p class="dim small">Bought in the same transaction that creates the coin, so nobody gets in before you.</p></fieldset>
  </form>
  <aside><section class="box preview" aria-label="Preview"><div class="cover" id="p-banner"></div><div class="who"><span class="ic big" id="p-logo">?</span><div><b id="p-name">Your coin</b><span class="dim" id="p-symbol">$TICKER</span></div></div><p id="p-desc" class="dim"></p><div class="row" id="p-links"></div></section>
  <section class="box pay"><dl id="cost"></dl><button class="btn go" id="go" disabled>Launch</button><p class="say" id="say" role="status"></p><p class="dim small">The fee and the launch are one transaction. If the launch fails, the $${cost.usd} isn’t taken. You stay the creator and keep the creator fees.</p></section></aside></div>`;
  const f = $('#f'), go = $('#go'), say = $('#say');
  const data = () => Object.fromEntries(TEXT.map((k) => [k, f.elements[k].value.trim()]));
  const tell = (cls, html) => { say.className = `say ${cls}`; say.innerHTML = html; };

  function paint() {
    const d = data();
    $('#p-name').textContent = d.name || 'Your coin';
    $('#p-symbol').textContent = `$${(d.symbol.replace(/^\$/, '') || 'TICKER').toUpperCase()}`;
    $('#p-desc').textContent = d.description;
    $('#p-links').innerHTML = [['website', 'Website'], ['twitter', 'X'], ['telegram', 'Telegram'], ['discord', 'Discord']].filter(([k]) => d[k] || k === 'website').map(([, l]) => `<span class="tag">${l}</span>`).join('');
    for (const [k, id] of [['logo', '#p-logo'], ['banner', '#p-banner']]) {
      $(id).style.backgroundImage = art[k] ? `url(${art[k].url})` : ''; $(id).classList.toggle('has', !!art[k]);
      const box = $(`[data-drop=${k}]`); box.style.backgroundImage = art[k] ? `url(${art[k].url})` : ''; box.classList.toggle('has', !!art[k]);
    }
    const buy = Number(d.buy) || 0;
    $$('[data-buy]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.buy === d.buy));
    $('#cost').innerHTML = [['Launch and profile', `$${cost.usd} <span class="dim">${sol(cost.sol)}</span>`], ...(buy ? [['First buy', `${usd(cost.solPrice ? buy * cost.solPrice : null)} <span class="dim">${sol(buy)}</span>`]] : []), ['Network costs', '<span class="dim">Shown in your wallet</span>']].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');
    go.textContent = busy ? 'Working' : cost.open ? `Launch for $${cost.usd}` : 'Launches open soon';
    go.disabled = busy || !cost.open;
  }
  const keep = () => { try { localStorage.setItem(KEEP, JSON.stringify(data())); } catch { /* private mode */ } };
  async function take(k, file) {
    if (!file) return;
    try {
      const blob = await fit(file, ART[k]);
      if (art[k]) URL.revokeObjectURL(art[k].url);
      art[k] = { blob, url: URL.createObjectURL(blob), id: null };
      tell('', '');
    } catch (e) { tell('down', esc(e.message)); }
    if (ctx.live()) paint();
  }
  f.oninput = () => { paint(); keep(); };
  f.onsubmit = (e) => { e.preventDefault(); start(); };
  for (const k of ['logo', 'banner']) {
    $(`#f-${k}`).onchange = (e) => { take(k, e.target.files[0]); e.target.value = ''; };
    const z = $(`[data-drop=${k}]`);
    z.ondragover = (e) => { e.preventDefault(); z.classList.add('over'); };
    z.ondragleave = () => z.classList.remove('over');
    z.ondrop = (e) => { e.preventDefault(); z.classList.remove('over'); take(k, e.dataTransfer.files[0]); };
  }
  el.onclick = (e) => { const b = e.target.closest('[data-buy]'); if (b && ctx.live()) { f.elements.buy.value = b.dataset.buy; paint(); keep(); } };
  go.onclick = start;
  const guard = (e) => { if (busy) e.preventDefault(); };
  addEventListener('beforeunload', guard); ctx.onLeave(() => { removeEventListener('beforeunload', guard); for (const a of Object.values(art)) if (a) URL.revokeObjectURL(a.url); });

  async function start() {
    if (busy || !cost.open) return;
    const d = data();
    const miss = !art.logo ? ['Add a profile picture.', '#f-logo'] : !d.name ? ['Give the coin a name.', '[name=name]'] : !d.symbol ? ['Give the coin a ticker.', '[name=symbol]'] : null;
    if (miss) { tell('down', miss[0]); $(miss[1]).focus(); return; }
    busy = true; paint();
    try {
      tell('dim', 'Connect your wallet');
      const w = await connect();
      tell('dim', 'Uploading images');
      for (const a of Object.values(art)) if (a && !a.id) a.id = (await post('/api/launch/image', a.blob)).id;
      const body = { ...d, wallet: w.address, logo: art.logo.id, banner: art.banner?.id || '' };
      tell('dim', 'Checking the launch on Solana');
      let p = await post('/api/launch/prepare', body);
      if (p.setup) {
        tell('dim', 'One-time setup for first buys on PumpScreener. It costs under 0.01 SOL, separate from the launch, and nobody has to do it again. Approve it in your wallet');
        await post('/api/launch/submit', { id: p.setup.id, tx: await w.signTx(p.setup.tx) });
        tell('dim', 'Setting up'); body.table = p.setup.table; p = null;
        for (let i = 0; i < 25 && !p; i++) { await wait(1500); try { p = await post('/api/launch/prepare', body); } catch (e) { if (e.status !== 425) throw e; } }
        if (!p?.tx) throw new Error('Setup is taking longer than usual. Try again in a minute. The launch fee wasn’t charged.');
      }
      tell('dim', `Approve it in your wallet${p.totalSol == null ? '' : `. Total: about ${sol(p.totalSol)}`}`);
      const tx = await w.signTx(p.tx);
      tell('dim', 'Launching. Keep this page open');
      const r = await post('/api/launch/submit', { id: p.id, tx });
      let status = r.status;
      for (let i = 0; i < 60 && status === 'sent'; i++) { await wait(5000); status = (await api(`/api/launch/${r.mint}`).catch(() => r)).status; }
      if (status === 'failed') throw new Error('Solana didn’t accept the launch, so the launch fee wasn’t taken. Try again.');
      if (status !== 'live') throw new Error('Solana is slow right now. Your launch may still go through. Check your wallet before trying again.');
      try { localStorage.removeItem(KEEP); } catch { /* private mode */ }
      busy = false;
      if (ctx.live()) done(r.mint, d);
      return;
    } catch (e) { if (ctx.live()) tell('down', esc(why(e, 'Nothing was charged.'))); }
    busy = false; if (ctx.live()) paint();
  }
  function done(mint, d) {
    const text = `$${d.symbol.replace(/^\$/, '').toUpperCase()} is live`;
    el.innerHTML = `<div class="done"><img src="${esc(art.logo.url)}" alt="" width="96" height="96"><h1>${esc(text)}</h1><p class="dim">Its page is up with your picture, banner and links.</p><div class="row"><a class="btn light" href="/token/${esc(mint)}">Open its page</a><a class="btn" href="https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(`${location.origin}/token/${mint}`)}" target="_blank" rel="noopener">Share on X</a><button class="btn" data-copy="${esc(mint)}">Copy address</button></div></div>`;
    scrollTo(0, 0);
  }
  const price = async () => { try { cost = await api('/api/launch'); } catch { /* keep last */ } if (ctx.live() && !busy && $('#cost')) paint(); };
  paint(); await price(); ctx.every(30_000, price);
}
