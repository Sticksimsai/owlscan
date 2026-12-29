// Which address the site calls its own. Links inside a coin are saved for good when it launches, so a
// new domain is only used once it really answers with this site. Until then the old one carries on.
const { env } = process;
export const HOME = 'https://tryslopless.fun';
const before = () => (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
let live = false, misses = 0;
export const site = () => (live ? HOME : before());
export const moved = () => live;
export async function check() {
  let ok = false;
  try { const r = await fetch(`${HOME}/healthz`, { redirect: 'error', signal: AbortSignal.timeout(8000) }); ok = r.ok && (await r.json()).site === 'slopless'; } catch { /* not there yet */ }
  if (ok) misses = 0; else misses++;
  const now = ok || (live && misses < 5); // one slow answer shouldn't flip it back
  if (now !== live) { live = now; console.log(`site address is now ${site()}`); }
  return live;
}
export const startLoop = () => { check(); setInterval(check, 60_000).unref(); };
// Old addresses send people to the new one. Coins' pictures and details stay where they were saved.
export const forward = (host, url) => (live && host !== new URL(HOME).hostname && /^(www\.)?(pumpscreener\.app|tryslopless\.fun)$|\.onrender\.com$/.test(host) ? HOME + (url.startsWith('/') && !url.startsWith('//') ? url : '/') : null);
