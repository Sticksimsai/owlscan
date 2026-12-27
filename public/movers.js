// Top movers: a row that keeps moving, with a price line on each coin that follows the live price.
import { esc, icon, usd, pct, ago, count, link } from './ui.js';

export const SPAN = { m5: 300, h1: 3600, h6: 21600, h24: 86400 };
const NAME = { m5: '5m', h1: '1h', h6: '6h', h24: '24h' }, EASE = 700, SPEED = 34;
const still = matchMedia('(prefers-reduced-motion: reduce)');

const facts = (t, w) => `<span><i>Holders</i>${count(t.holders)}</span><span><i>${NAME[w]} volume</i>${usd(t.stats[w].volume)}</span><span><i>Age</i>${ago(t.createdAt)}</span>`;
const tile = (t, w, copy) => `<a class="mover" href="${esc(link(t))}" data-mint="${esc(t.mint)}" draggable="false" ${copy ? 'aria-hidden="true" tabindex="-1"' : ''}><span class="who">${icon(t).replace(' loading="lazy"', '')}<span class="nm2"><b>${esc(t.symbol)}</b><small>${esc(t.name)}</small></span>${t.example ? '<span class="tag warn">Example</span>' : ''}</span><span class="now"><b data-cap></b><span data-chg></span></span><canvas class="plot" aria-hidden="true"></canvas><span class="facts" data-facts></span></a>`;

// box is the row, history(coin, window) resolves to [[seconds, price]].
export function movers(box, history) {
  let w = 'h1', coins = new Map(), offset = 0, loop = 0, wanted = true, held = false, seen = true, raf = 0, last = 0, drag = null, key = '';
  const track = document.createElement('div'); track.className = 'track'; box.replaceChildren(track);
  const moving = () => loop > 0 && wanted && !held && !drag && !still.matches;

  function build(list) {
    track.innerHTML = list.map((t) => tile(t, w)).join('');
    const one = track.firstElementChild.getBoundingClientRect().width + 14, wide = one * list.length;
    // Too few coins to go round: leave them standing. Otherwise repeat until the row never runs out.
    const roll = !still.matches && list.length > 3 && wide > box.clientWidth * 0.7, copies = roll ? Math.ceil(box.clientWidth / wide) : 0;
    track.innerHTML += list.map((t) => tile(t, w, true)).join('').repeat(copies);
    loop = roll ? wide : 0; box.classList.toggle('roll', roll); if (!roll) offset = 0;
    for (const c of coins.values()) c.els = [...track.querySelectorAll(`[data-mint="${CSS.escape(c.t.mint)}"]`)].map((a) => ({ a, canvas: a.querySelector('canvas'), cap: a.querySelector('[data-cap]'), chg: a.querySelector('[data-chg]'), facts: a.querySelector('[data-facts]') }));
  }
  function set(list, win) {
    if (win !== w) { w = win; coins = new Map(); key = ''; }
    const now = Date.now() / 1000, next = new Map();
    for (const t of list) {
      const c = coins.get(t.mint) || { pts: (t.trail || []).map(([m, p]) => [now - m * 60, p]), from: t.price, to: t.price, at: 0, asked: 0 };
      if (t.price !== c.to) { c.from = shown(c); c.to = t.price; c.at = performance.now(); c.flash = t.price > c.from ? 'rise' : 'fall'; }
      if (!c.pts.length || t.price !== c.pts.at(-1)[1] || now - c.pts.at(-1)[0] > 20) c.pts.push([now, t.price]);
      while (c.pts.length > 900) c.pts.shift();
      c.t = t; next.set(t.mint, c);
      if (t.pool && Date.now() - c.asked > 180_000) {
        c.asked = Date.now();
        // Keep the live ticks we saw after the last candle closed.
        history(t, w).then((h) => { if (h.length > 1 && coins.get(t.mint) === c) { const end = h.at(-1)[0]; c.pts = [...h, ...c.pts.filter(([s]) => s > end && s > now - 1)]; paint(c); } }).catch(() => {});
      }
    }
    // Same coins as before: keep them where they are, so nothing jumps while someone is reading.
    const id = [...next.keys()].sort().join() + w, fresh = id !== key;
    coins = fresh ? next : new Map([...coins.keys()].map((m) => [m, next.get(m)]));
    if (fresh && list.length) { key = id; build(list); }
    for (const c of coins.values()) { words(c); paint(c); }
    wake();
  }
  const shown = (c) => { const k = Math.min(1, (performance.now() - c.at) / EASE); return c.from + (c.to - c.from) * (1 - (1 - k) ** 3); };
  function words(c) {
    const s = c.t.stats[w].change, cap = c.t.mcap == null ? 'New' : usd(c.t.mcap), chg = s == null ? '' : `<span class="chip ${s > 0 ? 'up' : s < 0 ? 'down' : ''}">${pct(s)}</span>`, f = facts(c.t, w);
    for (const e of c.els || []) {
      if (e.cap.innerHTML !== cap) { e.cap.innerHTML = cap; if (c.flash) { e.cap.className = ''; void e.cap.offsetWidth; e.cap.className = c.flash; } }
      if (e.h !== chg) { e.h = chg; e.chg.innerHTML = chg; } if (e.f !== f) { e.f = f; e.facts.innerHTML = f; }
    }
    c.flash = '';
  }
  function paint(c, time = performance.now()) {
    const area = box.getBoundingClientRect(), now = Date.now() / 1000, span = Math.min(SPAN[w], Math.max(60, now - (c.pts[0]?.[0] ?? now)));
    const pts = c.pts.filter(([s]) => s > now - span), price = shown(c); pts.push([now, price]);
    if (pts.length < 2) pts.unshift([now - span, price]);
    let lo = Infinity, hi = -Infinity; for (const [, p] of pts) { lo = Math.min(lo, p); hi = Math.max(hi, p); }
    const pad = (hi - lo) * 0.08 || price * 0.01 || 1; lo -= pad; hi += pad;
    const color = (c.t.stats[w].change ?? 0) < 0 ? '248,113,113' : '74,222,128';
    for (const { canvas, a } of c.els || []) {
      const r = a.getBoundingClientRect(); if (r.right < area.left || r.left > area.right) continue;
      const W = canvas.clientWidth, H = canvas.clientHeight, d = Math.min(2, devicePixelRatio || 1); if (!W) continue;
      if (canvas.width !== Math.round(W * d) || canvas.height !== Math.round(H * d)) { canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); }
      const g = canvas.getContext('2d'), X = (s) => (1 - (now - s) / span) * (W - 22), Y = (p) => 8 + (1 - (p - lo) / (hi - lo)) * (H - 20), x = X(now), y = Y(price);
      g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H); g.beginPath();
      pts.forEach(([s, p], i) => (i ? g.lineTo(X(s), Y(p)) : g.moveTo(X(s), Y(p))));
      g.strokeStyle = `rgb(${color})`; g.lineWidth = 2; g.lineJoin = 'round'; g.stroke();
      g.lineTo(x, H); g.lineTo(X(pts[0][0]), H); g.closePath();
      const f = g.createLinearGradient(0, 0, 0, H); f.addColorStop(0, `rgba(${color},.26)`); f.addColorStop(1, `rgba(${color},0)`); g.fillStyle = f; g.fill();
      g.setLineDash([2, 4]); g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.strokeStyle = `rgba(${color},.3)`; g.lineWidth = 1; g.stroke(); g.setLineDash([]);
      const k = still.matches ? 0 : (time % 1500) / 1500; if (k) { g.beginPath(); g.arc(x, y, 4 + k * 10, 0, 7); g.fillStyle = `rgba(${color},${0.4 * (1 - k)})`; g.fill(); }
      g.beginPath(); g.arc(x, y, 4, 0, 7); g.fillStyle = `rgb(${color})`; g.fill();
    }
  }
  let drawn = 0;
  function frame(time) {
    raf = 0; const gap = Math.min(64, time - last); last = time;
    if (moving()) offset += (SPEED * gap) / 1000;
    if (loop) { offset = ((offset % loop) + loop) % loop; track.style.transform = `translate3d(${-offset}px,0,0)`; }
    if (time - drawn > 32) { drawn = time; for (const c of coins.values()) paint(c, time); }
    wake();
  }
  const wake = () => { if (!raf && seen && !still.matches && box.isConnected) raf = requestAnimationFrame(frame); };

  const eye = new IntersectionObserver(([e]) => { seen = e.isIntersecting; last = performance.now(); wake(); }); eye.observe(box);
  const size = new ResizeObserver(() => { if (coins.size && Math.abs(box.clientWidth - (box._w || 0)) > 2) { box._w = box.clientWidth; build([...coins.values()].map((c) => c.t)); for (const c of coins.values()) { words(c); paint(c); } } }); size.observe(box);
  box.onpointerenter = (e) => { if (e.pointerType === 'mouse') held = true; }; box.onpointerleave = () => { held = false; };
  box.onfocusin = (e) => { held = e.target.matches(':focus-visible'); if (held && loop) offset = Math.max(0, e.target.offsetLeft - 16); }; box.onfocusout = () => { held = false; };
  // Swipe or drag to look back. A drag never counts as a click.
  box.onpointerdown = (e) => { if (loop && !e.button) drag = { x: e.clientX, from: offset, far: false }; };
  box.onpointermove = (e) => { if (!drag) return; const d = e.clientX - drag.x; if (!drag.far && Math.abs(d) > 6) { drag.far = true; try { box.setPointerCapture(e.pointerId); } catch { /* already gone */ } } if (drag.far) offset = drag.from - d; };
  let block = false;
  box.onpointerup = box.onpointercancel = () => { block = Boolean(drag?.far); drag = null; setTimeout(() => { block = false; }, 0); };
  box.addEventListener('click', (e) => { if (block) { e.preventDefault(); e.stopPropagation(); } }, true);
  box.ondragstart = (e) => e.preventDefault();
  return { set, play: (on) => { wanted = on; }, rolls: () => loop > 0, stop() { eye.disconnect(); size.disconnect(); cancelAnimationFrame(raf); raf = -1; } };
}
