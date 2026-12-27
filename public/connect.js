// Finds every wallet that supports the Wallet Standard (Phantom, Solflare, Backpack
// and others) without shipping a wallet library.
import { esc } from './ui.js';

const found = new Map();
const NEED = ['standard:connect', 'solana:signTransaction', 'solana:signMessage'];
const register = (...list) => { for (const w of list) if (NEED.every((f) => w.features?.[f]) && w.chains?.some((c) => c === 'solana:mainnet')) found.set(w.name, w); return () => {}; };
addEventListener('wallet-standard:register-wallet', (e) => e.detail?.({ register }));
dispatchEvent(new CustomEvent('wallet-standard:app-ready', { detail: { register } }));

const b64 = (b) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const LAST = 'pumpscreener:wallet';

function choose(list) {
  if (list.length === 1) return list[0];
  let last; try { last = localStorage.getItem(LAST); } catch { /* private mode */ }
  const order = [...list].sort((a, b) => (b.name === last) - (a.name === last));
  return new Promise((ok, no) => {
    const d = document.createElement('dialog');
    d.className = 'pick';
    d.innerHTML = `<h2>Choose a wallet</h2>${order.map((w, i) => `<button data-i="${i}">${/^data:image\//.test(w.icon) ? `<img src="${esc(w.icon)}" alt="" width="32" height="32">` : ''}${esc(w.name)}</button>`).join('')}<button data-x>Cancel</button>`;
    let picked;
    d.onclick = (e) => { const b = e.target.closest('button'); if (b) { picked = order[b.dataset.i]; d.close(); } else if (e.target === d) d.close(); };
    d.onclose = () => { d.remove(); picked ? ok(picked) : no(Object.assign(new Error('cancelled'), { code: 4001 })); };
    document.body.append(d); d.showModal();
  });
}

export async function connect() {
  if (!found.size) throw new Error('No Solana wallet found. Install Phantom, Solflare or Backpack, or open this page in your wallet’s browser.');
  const w = await choose([...found.values()]);
  const { accounts } = await w.features['standard:connect'].connect();
  const account = accounts?.find((a) => a.chains?.includes('solana:mainnet')) || accounts?.[0];
  if (!account) throw new Error('Your wallet didn’t share an address.');
  try { localStorage.setItem(LAST, w.name); } catch { /* private mode */ }
  return {
    address: account.address, name: w.name,
    async sign(text) { const [r] = await w.features['solana:signMessage'].signMessage({ account, message: new TextEncoder().encode(text) }); return b64(r.signature); },
    async signTx(tx) { const [r] = await w.features['solana:signTransaction'].signTransaction({ account, chain: 'solana:mainnet', transaction: unb64(tx) }); return b64(r.signedTransaction); },
  };
}
export const why = (e, none = 'Nothing was saved.') => (e?.code === 4001 || /reject|declin|cancel|denied/i.test(e?.message || '') ? `You cancelled in your wallet. ${none}` : e?.message || 'Something went wrong. Try again.');
export async function post(url, body) {
  const res = await fetch(url, { method: 'POST', headers: body instanceof Blob ? {} : { 'content-type': 'application/json' }, body: body instanceof Blob ? body : JSON.stringify(body) });
  const j = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(j?.error || 'Something went wrong. Try again.'), { status: res.status });
  return j;
}
