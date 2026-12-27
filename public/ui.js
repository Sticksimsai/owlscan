export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => MAP[c]);
export async function api(url) {
  const res = await fetch(url);
  const j = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(j?.error || 'Something went wrong loading this.'), { status: res.status });
  return j;
}
const none = '<span class="dim">–</span>';
export const compact = (n) => {
  if (n == null) return '–';
  const a = Math.abs(n);
  for (const [v, s] of [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']]) if (a >= v) return (n / v).toFixed(a / v < 10 ? 2 : a / v < 100 ? 1 : 0) + s;
  return a >= 100 || Number.isInteger(n) ? Math.round(n).toString() : a >= 1 ? n.toFixed(2) : a === 0 ? '0' : n.toPrecision(3).replace(/\.?0+$/, '');
};
export const usd = (n) => (n == null ? none : (n < 0 ? '-$' : '$') + compact(Math.abs(n)));
export const count = (n) => (n == null ? none : n < 1e5 ? Math.round(n).toLocaleString('en-US') : compact(n));
const SUB = '₀₁₂₃₄₅₆₇₈₉';
export const price = (n) => {
  if (n == null) return none;
  if (n >= 1) return '$' + n.toLocaleString('en-US', { maximumFractionDigits: n >= 1000 ? 0 : 2, minimumFractionDigits: n >= 1000 ? 0 : 2 });
  if (n <= 0) return '$0';
  const z = Math.max(0, -Math.floor(Math.log10(n)) - 1);
  const d = Math.round(n * 10 ** (z + 4)).toString().replace(/0+$/, '');
  return z >= 4 ? `$0.0${[...String(z)].map((c) => SUB[c]).join('')}${d}` : '$' + n.toFixed(z + 4).replace(/0+$/, '');
};
export const pct = (n) => (n == null ? none : `<span class="${n > 0 ? 'up' : n < 0 ? 'down' : 'dim'}">${n > 0 ? '+' : ''}${Math.abs(n) >= 1000 ? compact(n) : n.toFixed(Math.abs(n) >= 100 ? 0 : 2)}%</span>`);
export const ago = (t) => {
  if (!t) return none;
  const s = Math.max(0, (Date.now() - t) / 1000);
  return s < 60 ? `${Math.floor(s)}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : s < 86400 * 365 ? `${Math.floor(s / 86400)}d` : `${(s / 86400 / 365).toFixed(1)}y`;
};
export const short = (a) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : '–');
export const when = (t) => (t ? `<span title="${esc(new Date(t).toLocaleString())}">${ago(t)} ago</span>` : none);
export const icon = (t, cls = '') => {
  const ch = esc([...(t.symbol || '?')][0]?.toUpperCase());
  return t.icon ? `<img class="ic ${cls}" src="${esc(t.icon)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-ch="${ch}">` : `<span class="ic ${cls}">${ch}</span>`;
};
// Broken token images fall back to the ticker's first letter.
document.addEventListener('error', (e) => {
  const el = e.target;
  if (el.tagName !== 'IMG' || !el.classList.contains('ic')) return;
  const s = document.createElement('span'); s.className = el.className; s.textContent = el.dataset.ch; el.replaceWith(s);
}, true);
export const copyBtn = (a) => `<button class="addr" data-copy="${esc(a)}" title="Copy ${esc(a)}">${short(a)}</button>`;
export const wallet = (a, label) => (a ? `<a class="lnk" href="/wallet/${esc(a)}" title="${esc(a)}">${esc(label || short(a))}</a>` : '–');
export const txLink = (s) => `<a class="lnk" href="/tx/${esc(s)}">${esc(s.slice(0, 6))}…</a>`;
export const ext = (u, label) => (u ? `<a class="lnk" href="${esc(u)}" target="_blank" rel="noopener nofollow">${label}</a>` : '');
export const msg = (title, body = '', retry = false) => `<div class="msg"><b>${esc(title)}</b>${esc(body)}${retry ? '<br><button class="btn" data-retry>Try again</button>' : ''}</div>`;
export const skeleton = (n = 8) => `<div style="padding:16px;display:grid;gap:20px">${'<div class="sk"></div>'.repeat(n)}</div>`;
export const flags = (t) => (t.flags ? `<span class="tag bad" title="${esc(t.checks.filter((c) => c.level === 'bad').map((c) => c.label).join('\n'))}">${t.flags} flag${t.flags > 1 ? 's' : ''}</span>` : t.verified ? '<span class="tag ok">Verified</span>' : '');
// Price now and 5m, 1h, 6h and 24h ago, worked back from the change over each window.
export const spark = (t) => {
  if (!t.price) return '';
  const pts = [['h24', 24], ['h6', 6], ['h1', 1], ['m5', 1 / 12]].filter(([w]) => t.stats[w].change != null && t.stats[w].change > -100).map(([w, h]) => [h, 1 / (1 + t.stats[w].change / 100)]);
  if (pts.length < 2) return '';
  pts.push([0, 1]);
  const ys = pts.map((p) => p[1]), lo = Math.min(...ys), hi = Math.max(...ys), far = Math.sqrt(pts[0][0]);
  const d = pts.map(([h, y]) => `${(2 + 84 * (1 - Math.sqrt(h) / far)).toFixed(1)},${(26 - 22 * ((y - lo) / (hi - lo || 1))).toFixed(1)}`).join(' ');
  return `<svg class="spark ${ys[0] <= 1 ? 'up' : 'down'}" width="88" height="30" viewBox="0 0 88 30" role="img" aria-label="Trend over 24 hours"><polyline points="${d}" fill="none" stroke="currentColor" stroke-width="1.600" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
};
let timer;
export function toast(text) { const el = $('#toast'); el.textContent = text; el.classList.add('on'); clearTimeout(timer); timer = setTimeout(() => el.classList.remove('on'), 1600); }

const KEY = 'pumpscreener:watch';
let watch; try { watch = new Set(JSON.parse(localStorage.getItem(KEY)) || []); } catch { watch = new Set(); }
export const watched = () => [...watch];
export const star = (m) => `<button class="star" data-star="${esc(m)}" aria-pressed="${watch.has(m)}" aria-label="Watch this token">${watch.has(m) ? '★' : '☆'}</button>`;
export function toggleWatch(m) {
  watch.has(m) ? watch.delete(m) : watch.add(m);
  try { localStorage.setItem(KEY, JSON.stringify([...watch])); } catch { /* private mode */ }
  $$(`[data-star="${CSS.escape(m)}"]`).forEach((b) => { b.setAttribute('aria-pressed', watch.has(m)); b.textContent = watch.has(m) ? '★' : '☆'; });
  toast(watch.has(m) ? 'Added to watchlist' : 'Removed from watchlist');
}
export const table = (heads, rows) => `<div class="scroll"><table><thead><tr>${heads.map(([h, c = '']) => `<th class="${c}">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
