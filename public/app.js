import { $, $$, api, esc, msg, icon, usd, short, toast, toggleWatch } from './ui.js';
import { coins, watchlist } from './screener.js';
import { token } from './token.js';
import { walletPage, txPage } from './wallet.js';
import { claim, developers } from './open.js';
import { launch } from './launch.js';

const main = $('#main');
let stop = null, seq = 0;
const ROUTES = [
  [/^\/$/, coins, 'Coins'], [/^\/launch$/, launch, 'Launch a coin'], [/^\/watchlist$/, watchlist, 'Watchlist'],
  [/^\/token\/(\w+)$/, token, 'Token'], [/^\/(?:wallet|account)\/(\w+)$/, walletPage, 'Wallet'], [/^\/tx\/(\w+)$/, txPage, 'Transaction'],
  [/^\/claim\/(\w+)$/, claim, 'Edit profile'], [/^\/developers$/, developers, 'Developers'],
];
async function render() {
  stop?.(); stop = null;
  const id = ++seq;
  const hit = ROUTES.map(([re, fn, name]) => [location.pathname.match(re), fn, name]).find(([m]) => m);
  $$('header nav a').forEach((a) => (a.pathname === location.pathname ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  if (!hit) { main.innerHTML = msg('Page not found', 'Check the address, or search for a coin above.'); return; }
  document.title = `${hit[2]} | PumpScreener`;
  const live = () => id === seq;
  const timers = [];
  // Pages refresh on a timer, but only while the tab is visible.
  const every = (ms, fn) => timers.push(setInterval(() => { if (!document.hidden && live()) fn(); }, ms));
  const done = [];
  stop = () => { timers.forEach(clearInterval); done.forEach((f) => f()); };
  try { await hit[1](main, { arg: hit[0][1], live, every, onLeave: (f) => done.push(f) }); }
  catch (e) { if (live()) main.innerHTML = msg(e.status === 404 ? 'Nothing here' : 'Couldn’t load this page', e.message, e.status !== 404); }
}
export function go(url) { history.pushState(null, '', url); closeResults(); render(); scrollTo(0, 0); }
addEventListener('popstate', render);

document.addEventListener('click', (e) => {
  const el = e.target;
  const s = el.closest('[data-star]'); if (s) { e.preventDefault(); toggleWatch(s.dataset.star); return; }
  const c = el.closest('[data-copy]'); if (c) { e.preventDefault(); navigator.clipboard?.writeText(c.dataset.copy).then(() => toast('Address copied'), () => toast('Couldn’t copy')); return; }
  if (el.closest('[data-retry]')) return render();
  const a = el.closest('a');
  if (a) {
    if (a.origin === location.origin && !a.target && !e.metaKey && !e.ctrlKey && !e.shiftKey && !a.hash) { e.preventDefault(); go(a.pathname + a.search); }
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

async function status() {
  try {
    const s = await api('/api/status');
    const slow = Object.values(s.sources).includes('slow');
    $('#sources').innerHTML = `${slow ? '<span class="warn">Some data is delayed</span>' : '<span class="up">All data live</span>'}, ${s.tokens.toLocaleString('en-US')} coin${s.tokens === 1 ? '' : 's'} launched`;
  } catch { $('#sources').textContent = 'Can’t reach the server'; }
}
render(); setTimeout(status, 2500); setInterval(() => { if (!document.hidden) status(); }, 30_000);
