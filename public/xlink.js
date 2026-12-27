// Reads whatever people paste into the X box: a handle, a profile link, a post link or a community link.
// Used by both the browser and the server, so the preview always matches what gets saved.
const NOT_PEOPLE = new Set(['home', 'explore', 'search', 'i', 'intent', 'share', 'hashtag', 'settings', 'messages', 'notifications', 'compose', 'login', 'signup', 'tos', 'privacy']);

export function xLink(input) {
  const v = String(input ?? '').trim();
  const profile = (h) => ({ kind: 'profile', url: `https://x.com/${h}`, label: `@${h}` });
  const handle = /^@?(\w{1,15})$/.exec(v)?.[1];
  if (handle) return profile(handle);
  const path = /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/([^?#\s]+)(?:[?#]\S*)?$/i.exec(v)?.[1];
  if (!path) return null;
  let m;
  if ((m = /^i\/communities\/(\d{1,20})(?:\/|$)/i.exec(path))) return { kind: 'community', url: `https://x.com/i/communities/${m[1]}`, label: 'X community' };
  if ((m = /^i\/(?:web\/)?status\/(\d{1,20})(?:\/|$)/i.exec(path))) return { kind: 'post', url: `https://x.com/i/status/${m[1]}`, label: 'X post' };
  m = /^@?(\w{1,15})(?:\/(.*))?$/.exec(path);
  if (!m || NOT_PEOPLE.has(m[1].toLowerCase())) return null;
  if (/^status(es)?(\/|$)/i.test(m[2] || '')) {
    const id = /^status(?:es)?\/(\d{1,20})(?:\/|$)/i.exec(m[2])?.[1];
    return id ? { kind: 'post', url: `https://x.com/${m[1]}/status/${id}`, label: `Post by @${m[1]}` } : null;
  }
  return profile(m[1]);
}
