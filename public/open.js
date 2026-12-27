import { $, api, esc, msg, skeleton, icon, short } from './ui.js';
import { LINKS, SOCIAL } from './links.js';
import { connect, post, why } from './connect.js';

const INPUTS = [['logo', 'Picture link', 'https://'], ['banner', 'Banner link', 'https://'], ...SOCIAL.map((k) => [k, LINKS[k].name, LINKS[k].hint])];
export async function claim(el, ctx) {
  const mint = ctx.arg;
  el.innerHTML = skeleton(8);
  const { token: t, profile: p, claims } = await api(`/api/token/${mint}`);
  if (!ctx.live()) return;
  el.innerHTML = `<div class="head edit">${icon(t, 'big')}<div><h1>Edit ${esc(t.symbol)}</h1><p class="dim">Free. Sign with ${short(t.dev)}, the wallet that launched it.</p></div></div>
  ${claims ? '' : '<p class="warn" style="margin-bottom:16px">Submissions open soon. Storage is still being set up.</p>'}
  <form class="box form solo" id="f"><label>Description<textarea name="description" maxlength="280" placeholder="What is this coin about?">${esc(p?.description)}</textarea></label>
  ${INPUTS.map(([k, l, ph]) => `<label>${l}<input name="${k}" maxlength="300" placeholder="${ph}" value="${esc(p?.[k])}"></label>`).join('')}
  <div><button class="btn main" ${claims ? '' : 'disabled'}>Sign and publish</button></div><p class="say" id="say" role="status"></p>
  <p class="dim">Signing is free and can’t move funds. The website stays locked to its page here.</p></form>`;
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
