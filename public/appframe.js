// The page around an app. The app itself runs in a locked box (lib/apps.js) and can only ask the
// questions answered here. It never sees the wallet, only yes or no and a balance.
import { $, api, esc, icon, usd, pct, msg, short } from './ui.js';
import { connect, why } from './connect.js';

const facts = (t) => ({ address: t.mint, symbol: t.symbol, name: t.name, price: t.price, marketCap: t.mcap, holders: t.holders, change24h: t.stats?.h24.change ?? null });
const SAMPLE = { address: 'sample', symbol: 'YOURCOIN', name: 'Your coin', price: 0.0000042, marketCap: 4200, holders: 128, change24h: 12.5 };
export const clean = (t) => String(t ?? '').replace(/https?:\S*|\S+\.[a-z]{2,}\S*|[@#$]\S+/gi, '').replace(/\s+/g, ' ').trim().slice(0, 200);
// Answers an app's questions until `stop` is called. With no coin yet, it gives sample answers so a draft still works.
export function host(frame, { mint, play, onError, onReady, onShare }) {
  let who = null, asking = null;
  const key = (k) => `slopless:app:${play || mint || 'draft'}:${String(k).slice(0, 60)}`;
  const does = {
    coin: async () => (mint ? facts((await api(`/api/token/${mint}`)).token) : play ? null : SAMPLE),
    async holder(min) {
      const need = Number(min) >= 0 ? Number(min) : 0;
      if (play && !mint) throw new Error('This opens once the coin is live.');
      if (!mint) return { holds: true, amount: Math.max(need, 1000), wallet: 'samp…le', sample: true };
      who ||= await (asking ||= connect().finally(() => { asking = null; }));
      const h = await api(`/v1/holders/${mint}/${who.address}?min=${need}`);
      return { holds: h.holds, amount: h.amount, wallet: short(who.address) };
    },
    // The app only suggests the words. The visitor sees them on X and decides, and links can't be slipped in.
    share: async (text) => {
      const t = clean(text); if (!t) throw new Error('There’s nothing to share.');
      if (!onShare) throw new Error('Sharing works once the app is published.');
      onShare(t); return true;
    },
    async save(a) { const v = JSON.stringify(a?.[1] ?? null); if (v.length > 20_000) throw new Error('That’s too big to save.'); localStorage.setItem(key(a?.[0]), v); return true; },
    async load(k) { try { return JSON.parse(localStorage.getItem(key(k))); } catch { return null; } },
  };
  const hear = async (e) => {
    if (e.source !== frame.contentWindow || !e.data || typeof e.data.slopless !== 'string') return;
    const { slopless: k, i, a } = e.data, say = (m) => frame.contentWindow?.postMessage({ slopless: 1, i, ...m }, '*');
    if (k === 'ready') return onReady?.();
    if (k === 'error') return onError?.(String(a).slice(0, 400));
    if (!Object.hasOwn(does, k)) return;
    try { say({ value: await does[k](a) }); } catch (err) { say({ error: k === 'holder' ? why(err, '') : err.message }); }
  };
  addEventListener('message', hear);
  return () => removeEventListener('message', hear);
}
export const box = (src, title) => { const f = document.createElement('iframe'); f.setAttribute('sandbox', 'allow-scripts allow-pointer-lock'); f.title = title; f.src = src; return f; };

// A button outside the box, so it's the visitor who opens X and not the app.
const sharing = (el) => (t) => { const s = $('.shareit', el); s.hidden = false; s.innerHTML = `<span>${esc(t)}</span><a class="btn light" target="_blank" rel="noopener" href="https://x.com/intent/post?${esc(new URLSearchParams({ text: t, url: location.origin + location.pathname }))}">Post on X</a>`; };

// Games of our own, playable before they have a coin.
const GAMES = { trashy: ['Trashy', 'Bin the slop. Let the good coins land.'] };
export async function playPage(el, ctx) {
  const g = Object.hasOwn(GAMES, ctx.arg) && GAMES[ctx.arg]; if (!g) { el.innerHTML = msg('No game here', 'Check the address.'); return; }
  document.body.classList.add('wide'); ctx.onLeave(() => document.body.classList.remove('wide')); document.title = `${g[0]} | Slopless`;
  el.innerHTML = `<div class="appwrap"><header><img class="ic sm" src="/${esc(ctx.arg)}.png" alt=""><b>${g[0]}</b><span class="dim">${g[1]}</span><a class="btn" style="margin-left:auto" href="/studio">Make your own</a></header><div class="stage"></div><p class="shareit" hidden></p></div>`;
  const live = await api(`/api/play/${ctx.arg}`).catch(() => null); if (!ctx.live()) return;
  if (live?.mint) { const a = $('header .btn', el); a.href = `/token/${live.mint}`; a.textContent = `$${live.symbol}`; }
  const f = box(`/box/play/${ctx.arg}`, g[0]); ctx.onLeave(host(f, { mint: live?.mint, play: ctx.arg, onShare: sharing(el) })); f.onload = () => f.focus({ preventScroll: true }); $('.stage', el).append(f);
}

export async function appPage(el, ctx) {
  const mint = ctx.arg, [{ token: t }, b] = await Promise.all([api(`/api/token/${mint}`), api(`/api/build/${mint}`)]);
  if (!ctx.live()) return;
  if (!b.live) { el.innerHTML = msg('No app here', `${t.symbol} hasn’t published an app, or it was taken down.`); return; }
  document.body.classList.add('wide'); ctx.onLeave(() => document.body.classList.remove('wide'));
  document.title = `${b.live.title} | ${t.symbol} | Slopless`;
  el.innerHTML = `<div class="appwrap"><header>${icon(t, 'sm')}<b>${esc(b.live.title)}</b><span class="dim">${b.live.game ? 'the game behind' : 'by the creator of'} <a class="lnk" href="/token/${esc(mint)}">${esc(t.symbol)}</a></span><span class="cap3">${usd(t.mcap)} ${pct(t.stats.h24.change)}</span><a class="btn" href="/token/${esc(mint)}">Coin page</a></header><div class="stage"></div><p class="shareit" hidden></p><p class="dim small">${b.live.game ? 'Made by Slopless. It can’t see your wallet unless you connect it.' : 'Made by the coin’s creator, not Slopless, and we haven’t checked it. It can’t see your wallet or send what you type anywhere. Never type a recovery phrase.'}</p></div>`;
  const f = box(`/box/${mint}`, b.live.title); ctx.onLeave(host(f, { mint: t.soon ? null : mint, play: b.live.game, onShare: sharing(el) })); $('.stage', el).append(f);
}

// The app on the coin's own page. It loads when someone presses Play, so the page stays quick and still scrolls on a phone.
export function playBox(el, { mint, app, soon, poster, ctx }) {
  el.innerHTML = `<header><h2>${esc(app.title)}</h2><a class="btn wide" href="/app/${esc(mint)}">Full page</a></header><div class="stage poster" ${poster ? `style="--pic:url('${encodeURI(poster).replace(/'/g, '%27')}')"` : ''}><button class="btn go">${app.game ? 'Play' : 'Open'} ${esc(app.title)}</button></div><p class="shareit" hidden></p>`;
  let stop = null, live = !soon; ctx.onLeave(() => stop?.());
  const open = (focus) => { stop?.(); const st = $('.stage', el), f = box(`/box/${mint}`, app.title); st.className = 'stage'; st.removeAttribute('style'); st.innerHTML = ''; stop = host(f, { mint: live ? mint : null, play: app.game, onShare: sharing(el) }); if (focus) f.onload = () => f.focus({ preventScroll: true }); st.append(f); };
  $('.btn.go', el).onclick = () => open(true);
  // Our own games open by themselves on a computer. On a touch screen they wait for a tap, or they'd catch the scroll.
  if (app.game && matchMedia('(hover:hover) and (pointer:fine)').matches) open(false);
  return { live: () => { live = true; } };
}
