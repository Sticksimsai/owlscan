// Small fetch layer: timeouts, in-flight de-duplication, TTL cache, and
// last-good fallback so one flaky upstream never blanks a page.
const cache = new Map();
const inflight = new Map();
export const health = {};

function note(source, ok, err) {
  const h = (health[source] ||= { ok: 0, fail: 0, lastOk: null, lastFail: null, lastError: null });
  if (ok) { h.ok++; h.lastOk = Date.now(); }
  else { h.fail++; h.lastFail = Date.now(); h.lastError = String(err?.message || err).slice(0, 140); }
}

export async function fetchJson(source, url, { headers, body, timeout = 9000 } = {}) {
  try {
    const res = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeout),
    });
    if (!res.ok) throw Object.assign(new Error(`${source} returned ${res.status}`), { upstream: res.status, reset: Number(res.headers.get('x-ratelimit-reset')) * 1000 || null }); // never `status`: that would be shown to visitors
    const json = await res.json();
    note(source, true);
    return json;
  } catch (e) {
    note(source, false, e);
    throw e;
  }
}

export async function cached(key, ttl, load, { maxStale = 10 * 60_000 } = {}) {
  const hit = cache.get(key);
  const now = Date.now();
  if (hit && now - hit.at < ttl) return hit.value;
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    try {
      const value = await load();
      cache.delete(key);
      cache.set(key, { value, at: Date.now() });
      if (cache.size > 3000) cache.delete(cache.keys().next().value);
      return value;
    } catch (e) {
      if (hit && now - hit.at < maxStale) return hit.value;
      throw e;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

// Render sits behind Cloudflare, which puts the visitor's own address in this header. Without it,
// people sharing a Cloudflare server would also share one rate limit.
export const ipOf = (req) => (process.env.RENDER && req.get('cf-connecting-ip')) || req.ip;
