import { $, api, esc, msg, skeleton, icon, short, toast } from './ui.js';

const post = async (url, body) => {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await res.json().catch(() => null);
  if (!res.ok) throw new Error(j?.error || 'Something went wrong. Try again.');
  return j;
};
const provider = () => [window.phantom?.solana, window.solflare, window.backpack, window.solana].find((p) => p?.signMessage && p?.connect);
async function connect() {
  const p = provider();
  if (!p) throw new Error('No Solana wallet found. Install Phantom, Solflare or Backpack, or open this page in your wallet’s browser.');
  const r = await p.connect();
  const address = String(p.publicKey || r?.publicKey || '');
  if (!address) throw new Error('Your wallet didn’t share an address.');
  return { address, async sign(text) { const s = await p.signMessage(new TextEncoder().encode(text), 'utf8'); const b = s.signature || s; return btoa(String.fromCharCode(...b)); } };
}
const why = (e) => (e?.code === 4001 || /reject|declin|cancel/i.test(e?.message || '') ? 'You cancelled in your wallet. Nothing was saved.' : e.message);

const INPUTS = [['logo', 'Logo image link', 'https://'], ['banner', 'Banner image link', 'https://'], ['website', 'Website', 'https://'], ['twitter', 'X', 'https://x.com/'], ['telegram', 'Telegram', 'https://t.me/'], ['discord', 'Discord', 'https://discord.gg/']];
export async function claim(el, ctx) {
  const mint = ctx.arg;
  el.innerHTML = skeleton(8);
  const { token: t, profile: p, claims } = await api(`/api/token/${mint}`);
  if (!ctx.live()) return;
  if (!t.dev) { el.innerHTML = msg('We can’t tell who launched this yet', 'New coins can take a few minutes. Try again shortly.', true); return; }
  el.innerHTML = `<div class="prof">${icon(t, 'big')}<div><h1>${esc(t.symbol)}<small>Token profile</small></h1><p class="dim">Free. Sign with ${short(t.dev)}, the wallet that launched it.</p></div></div>
  ${claims ? '' : '<p class="warn" style="margin-bottom:16px">Submissions open soon. Storage is still being set up.</p>'}
  <form class="form" id="f"><label>Description<textarea name="description" maxlength="280" placeholder="What is this coin about?">${esc(p?.description)}</textarea></label>
  ${INPUTS.map(([k, l, ph]) => `<label>${l}<input name="${k}" type="url" maxlength="300" placeholder="${ph}" value="${esc(p?.[k])}"></label>`).join('')}
  <div><button class="btn main" ${claims ? '' : 'disabled'}>Sign and publish</button></div><p class="say" id="say" role="status"></p>
  <p class="dim">Signing is free and can’t move funds. What you publish is public, and any app can show it.</p></form>`;
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#f button'), say = $('#say'); btn.disabled = true; say.className = 'say dim'; say.textContent = 'Check your wallet';
    try {
      const w = await connect();
      const { nonce, message } = await post('/v1/profiles/prepare', { mint, wallet: w.address, profile: Object.fromEntries(new FormData(e.target)) });
      await post('/v1/profiles/submit', { nonce, signature: await w.sign(message) });
      if (ctx.live()) { say.className = 'say up'; say.innerHTML = `Published. <a class="lnk" href="/token/${esc(mint)}">See the profile</a>`; }
    } catch (err) { say.className = 'say down'; say.textContent = why(err); }
    btn.disabled = false;
  };
}

export async function developers(el, ctx) {
  const o = esc(location.origin);
  const s = await api('/api/status').catch(() => ({}));
  if (!ctx.live()) return;
  el.innerHTML = `<div class="doc"><div class="head"><div><h1>Free token profiles for every app</h1></div></div>
  <p class="lead">Devs publish their coin’s logo, banner and links by signing with the wallet that launched it. Any terminal, bot or wallet can read them for free. The code and the data are open.</p>
  <h2>Get a profile</h2><p>No key needed. Responses allow calls from any website.</p><pre>curl ${o}/v1/tokens/MINT</pre>
  <pre>{
  "mint": "MINT",
  "onchain": { "supply": "1000000000000000", "decimals": 6, "mintAuthority": null, "freezeAuthority": null, "program": "token-2022" },
  "profile": { "description": "…", "logo": "https://…", "banner": "https://…", "website": "https://…", "twitter": "https://x.com/…",
               "telegram": null, "discord": null, "verifiedBy": "DEV_WALLET", "updatedAt": "2026-12-26T12:00:00.000Z" }
}</pre><p><code>profile</code> is <code>null</code> until the dev publishes one.</p>
  <h2>Endpoints</h2><div class="scroll"><table><thead><tr><th class="l">Request</th><th class="l">Returns</th></tr></thead><tbody>
  ${[['GET /v1/tokens/:mint', 'One token: chain facts and profile'], ['GET /v1/tokens?mints=A,B', 'Profiles for up to 100 mints'], ['GET /v1/profiles?since=TIME&limit=100', 'Profiles changed since a time, oldest first. Pass next back as since for the following page'], ['GET /v1/profiles/export', 'Every profile with its signed message and signature, one JSON object per line']].map(([a, b]) => `<tr><td class="l"><code>${esc(a)}</code></td><td class="l">${b}</td></tr>`).join('')}</tbody></table></div>
  <h2>Limits and keys</h2><p>60 requests a minute without a key, 600 with one. Keys are free. Send yours as an <code>x-api-key</code> header.</p>
  <div id="key"><button class="btn main" id="mk" ${s.claims ? '' : 'disabled'}>Create a key with your wallet</button><p class="say" id="say" role="status" style="margin-top:8px">${s.claims ? '' : '<span class="warn">Keys open soon. Storage is still being set up.</span>'}</p></div>
  <h2>Check it yourself</h2><p>Each line in the export holds the exact fields the dev signed, their wallet and an Ed25519 signature. You can prove a profile came from that wallet without trusting this site.</p>
  <h2>Run your own copy</h2><p>Set <code>MIRROR_URL</code> to <code>${o}</code> and your copy pulls every profile each 10 minutes and checks each signature before saving it.</p>
  <p><a class="btn" style="display:inline-block;line-height:34px" href="https://github.com/Sticksimsai/owlscan" target="_blank" rel="noopener">View the code on GitHub</a></p></div>`;
  $('#mk').onclick = async (e) => {
    const say = $('#say'); e.target.disabled = true; say.className = 'say dim'; say.textContent = 'Check your wallet';
    try {
      const w = await connect();
      const { nonce, message } = await post('/v1/keys/prepare', { wallet: w.address });
      const { key } = await post('/v1/keys/submit', { nonce, signature: await w.sign(message) });
      if (!ctx.live()) return;
      $('#key').innerHTML = `<div class="keybox"><code>${esc(key)}</code><button class="btn" id="cp">Copy</button></div><p class="dim">Save it now, it won’t be shown again. Creating another key replaces this one.</p>`;
      $('#cp').onclick = () => navigator.clipboard.writeText(key).then(() => toast('Key copied'), () => toast('Couldn’t copy'));
    } catch (err) { say.className = 'say down'; say.textContent = why(err); e.target.disabled = false; }
  };
}
