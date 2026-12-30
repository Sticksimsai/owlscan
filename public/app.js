import { $, $$, api, esc, msg, icon, usd, short, toast, toggleWatch } from './ui.js';
import { coins, watchlist } from './screener.js';
import { token } from './token.js';
import { walletPage, txPage } from './wallet.js';
import { claim } from './open.js';
import { treasury, payouts } from './treasury.js';
import { docs } from './docs.js';
import { launch } from './launch.js';
import { buildPage } from './build.js';
import { pulse } from './pulse.js';
import { studio } from './studio.js';
import { appPage, playPage } from './appframe.js';

const main = $('#main');
let stop = null, seq = 0, path = location.pathname;
const ROUTES = [
  [/^\/$/, coins, 'Coins'], [/^\/pulse$/, pulse, 'Pulse'], [/^\/launch$/, launch, 'Launch a coin'], [/^\/watchlist$/, watchlist, 'Watchlist'],
  [/^\/token\/(\w+)$/, token, 'Token'], [/^\/(?:wallet|account)\/(\w+)$/, walletPage, 'Wallet'], [/^\/tx\/(\w+)$/, txPage, 'Transaction'],
  [/^\/claim\/(\w+)$/, claim, 'Edit profile'], [/^\/studio$/, studio, 'Studio'], [/^\/app\/(\w+)$/, appPage, 'App'], [/^\/play\/(\w+)$/, playPage, 'Play'], [/^\/build\/(\w+)$/, buildPage, 'Build'], [/^\/treasury$/, treasury, 'Treasury'], [/^\/payouts$/, payouts, 'Treasury payments'], [/^\/docs$/, docs, 'Docs'],
];
async function render() {
  path = location.pathname;
  stop?.(); stop = null;
  const id = ++seq;
  const hit = ROUTES.map(([re, fn, name]) => [location.pathname.match(re), fn, name]).find(([m]) => m);
  $$('header nav a').forEach((a) => (a.pathname === location.pathname ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  if (!hit) { main.innerHTML = msg('Page not found', 'Check the address, or search for a coin above.'); return; }
  document.title = `${hit[2]} | Slopless`;
  const live = () => id === seq;
  const timers = [];
  // Pages refresh on a timer, but only while the tab is visible.
  const every = (ms, fn) => timers.push(setInterval(() => { if (!document.hidden && live()) fn(); }, ms));
  const done = [];
  stop = () => { timers.forEach(clearInterval); done.forEach((f) => f()); };
  try { await hit[1](main, { arg: hit[0][1], live, every, onLeave: (f) => done.push(f) }); }
  catch (e) { if (live()) main.innerHTML = msg(e.status === 404 ? 'Nothing here' : 'Couldn’t load this page', e.message, e.status !== 404); }
}
export function go(url) { history.pushState(null, '', url); closeResults(); scrollTo(0, 0); render(); }
addEventListener('popstate', () => { if (location.pathname !== path || !location.hash) render(); });

document.addEventListener('click', (e) => {
  const el = e.target;
  const s = el.closest('[data-star]'); if (s) { e.preventDefault(); toggleWatch(s.dataset.star); return; }
  const c = el.closest('[data-copy]'); if (c) { e.preventDefault(); navigator.clipboard?.writeText(c.dataset.copy).then(() => toast('Address copied'), () => toast('Couldn’t copy')); return; }
  if (el.closest('[data-retry]')) return render();
  const a = el.closest('a');
  if (a) {
    if (a.origin === location.origin && !a.target && !e.metaKey && !e.ctrlKey && !e.shiftKey && !(a.hash && a.pathname === location.pathname)) { e.preventDefault(); go(a.pathname + a.search + a.hash); }
    return;
  }
  if (el.closest('button,input,select,label')) return;
  const tr = el.closest('tr[data-href]'); if (tr && !String(getSelection())) go(tr.dataset.href);
  if (!el.closest('.search')) closeResults();
});

/* search */
const q = $('#q'), box = $('#results');
let deb, cur = -1, sq = 0;
function closeResults() { box.hidden = true; cur = -1; }
async function lookup(submit) {
  const v = q.value.trim(), id = ++sq;
  if (!v) return closeResults();
  try {
    const r = await api(`/api/search?q=${encodeURIComponent(v)}`);
    if (id !== sq) return;
    if (r.go) { q.value = ''; return go(r.go); }
    if (submit && r.results[0]) { q.value = ''; q.blur(); return go(`/token/${r.results[0].mint}`); }
    box.innerHTML = r.results.length ? r.results.map((t) => `<a href="/token/${esc(t.mint)}">${icon(t, 'sm')}<b>${esc(t.symbol)}</b><span class="dim">${esc(t.name.slice(0, 24))} ${short(t.mint)}</span><span>${usd(t.mcap)}</span></a>`).join('') : `<p>${esc(r.note || `No coins launched here match “${v.slice(0, 40)}”.`)}</p>`;
  } catch (e) { if (id !== sq) return; box.innerHTML = `<p>${esc(e.message)}</p>`; }
  box.hidden = false; cur = -1;
}
q.addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(lookup, 260); });
q.addEventListener('keydown', (e) => {
  const items = $$('a', box);
  if (e.key === 'Escape') { closeResults(); q.blur(); }
  if (box.hidden || !items.length || !/^Arrow(Up|Down)$/.test(e.key)) return;
  e.preventDefault(); cur = (cur + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
  items.forEach((a, i) => a.classList.toggle('on', i === cur));
});
$('#search').addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(deb); const on = $('a.on', box); if (on) { q.value = ''; go(on.pathname); } else lookup(true); });
addEventListener('keydown', (e) => { if (e.key === '/' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); q.focus(); } });

render();
