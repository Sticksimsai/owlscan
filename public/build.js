// Build mode: the tab everyone sees on a coin's page, and the page its creator runs it from.
import { $, $$, api, esc, ago, when, icon, usd, units, msg, skeleton, short, ext, wallet } from './ui.js';
import { connect, post, why } from './connect.js';

const STATE = { planned: ['', 'Planned'], building: ['warn', 'Building'], shipped: ['ok', 'Shipped'] };
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const post1 = (u, own) => `<article class="upd"><header><b>${esc(u.title)}</b><span class="dim">${when(u.at)}</span></header>${u.body ? `<p>${esc(u.body)}</p>` : ''}<div class="row">${u.link ? ext(u.link, esc(host(u.link))) : ''}${own ? `<button class="lnk" data-gone="${esc(u.id)}">Remove</button>` : ''}</div></article>`;

export async function buildTab(mint) {
  const b = await api(`/api/build/${mint}`), last = Math.max(0, b.live?.at || 0, b.updates[0]?.at || 0, b.commits[0]?.at || 0);
  return `<div class="bt">${b.live ? `<div class="applink"><div><b>${esc(b.live.title)}</b><span class="dim small">Updated ${ago(b.live.at)} ago</span></div><a class="btn go" href="/app/${esc(mint)}">Open the app</a></div>` : ''}<div class="bhead"><p>${esc(b.summary || 'The creator hasn’t described the project yet.')}</p><div class="row">${last ? `<span class="tag ${Date.now() - last < 7 * 864e5 ? 'ok' : ''}">Active ${ago(last)} ago</span>` : '<span class="tag">Nothing posted yet</span>'} ${b.app ? ext(b.app, `Product: ${esc(host(b.app))}`) : ''} ${b.repo ? `${ext(`https://github.com/${b.repo}`, `GitHub: ${esc(b.repo)}`)}` : ''}</div></div>
  ${b.roadmap.length ? `<section><h3>Roadmap</h3><ul class="road">${b.roadmap.map((r) => `<li><span>${esc(r.title)}</span><span class="tag ${STATE[r.state][0]}">${STATE[r.state][1]}</span></li>`).join('')}</ul></section>` : ''}
  <section><h3>Updates</h3>${b.updates.length ? b.updates.map((u) => post1(u)).join('') : '<p class="dim">No updates yet.</p>'}</section>
  ${b.commits.length ? `<section><h3>Latest code</h3><ul class="road">${b.commits.map((c) => `<li><span>${esc(c.text)} <small class="dim">${esc(c.by)}</small></span>${ext(c.url, ago(c.at))}</li>`).join('')}</ul></section>` : ''}
  <p class="dim small">Written by the creator and signed with the wallet that launched the coin. We don’t check what they say or the sites they link to. Never type your recovery phrase into any site.</p></div>`;
}

const step = (r = { title: '', state: 'building' }) => `<div class="stp"><input aria-label="Step" maxlength="100" placeholder="What you’ll build" value="${esc(r.title)}"><select aria-label="Status">${Object.entries(STATE).map(([k, [, l]]) => `<option value="${k}" ${k === r.state ? 'selected' : ''}>${l}</option>`).join('')}</select><button type="button" class="cut1" data-cut aria-label="Remove step">✕</button></div>`;
export async function buildPage(el, ctx) {
  const mint = ctx.arg; el.innerHTML = skeleton(8);
  const [{ token: t, owed, liquidity }, first] = await Promise.all([api(`/api/token/${mint}`), api(`/api/build/${mint}`)]);
  if (!ctx.live()) return;
  if (!first.on) { el.innerHTML = msg('This coin isn’t in Build mode', 'It’s chosen when a coin launches and can’t be switched on later.'); return; }
  let b = first, w = null;
  const code = `const r = await fetch(\n  '${location.origin}/v1/holders/${mint}/' + wallet + '?min=1000'\n);\nconst { holds, amount, share } = await r.json();`;
  el.innerHTML = `<div class="head edit">${icon(t, 'big')}<div><h1>Build ${esc(t.symbol)}</h1><p class="dim">For ${wallet(b.wallet)}, the wallet that launched it. Signing is free and can’t move funds.</p></div></div>
  <div class="cols"><div>
    <section class="box"><div class="in2"><h2>Your app</h2><p class="small">${b.live ? `<b>${esc(b.live.title)}</b> is live at <a class="lnk" href="/app/${esc(mint)}">its own page</a>. Publish again from Studio to update it.` : 'Build an app with AI in Studio, or open one you made elsewhere, and publish it to this coin.'}</p><div class="row"><a class="btn main" href="/studio">Open Studio</a>${b.live ? '<button class="btn" data-down>Take it down</button>' : ''}</div><p class="say" id="say-app" role="status"></p></div></section>
    <form class="box form" id="upd"><fieldset><legend>Post an update</legend><label>Title<input name="title" maxlength="100" placeholder="What did you ship?"></label><label>Details<textarea name="body" maxlength="1000" placeholder="Optional"></textarea></label><label>Link<input name="link" maxlength="300" placeholder="https://"></label></fieldset><div><button class="btn main">Sign and post</button></div><p class="say" role="status"></p></form>
    <form class="box form" id="prj"><fieldset><legend>Your project</legend><label>What you’re building<textarea name="summary" maxlength="280" placeholder="One or two sentences">${esc(b.summary)}</textarea></label><label>Product link<input name="app" maxlength="300" placeholder="https://" value="${esc(b.app)}"></label><label>GitHub repo<input name="repo" maxlength="200" placeholder="owner/name" value="${esc(b.wanted)}"></label>
      <p class="dim small">To prove a repo is yours, add a file called <b>slopless.txt</b> to it with your coin’s address inside: <button type="button" class="addr" data-copy="${esc(mint)}">${short(mint)}</button> The repo has to be public.${b.wanted && !b.repo ? ' <span class="warn">We can’t find that file any more, so the repo is hidden from your page.</span>' : ''}</p></fieldset>
      <fieldset><legend>Roadmap</legend><div id="steps">${(b.roadmap.length ? b.roadmap : [undefined]).map((r) => step(r)).join('')}</div><div><button type="button" class="add" data-more>Add a step</button></div></fieldset><div><button class="btn main">Sign and save</button></div><p class="say" role="status"></p></form>
    <section class="box"><header><h2>Posted updates</h2></header><div class="bt" id="posted"></div></section></div>
  <aside><section class="box"><div class="in2"><h2>Your fees</h2><div class="owe" style="margin-top:10px"><span>Ready to receive</span><b>${owed ? units(owed.pump, owed.symbol) : '–'}</b><small>${owed ? usd(owed.usd) : ''}${liquidity?.creator.paid ? `, ${units(liquidity.creator.paid, owed?.symbol)} received so far` : ''}</small></div><p class="small">In Build mode this half stays yours after the coin graduates too.</p><a class="btn main full" href="/token/${esc(mint)}">Receive on the coin’s page</a></div></section>
    <section class="box"><div class="in2"><h2>Holder check</h2><p class="small">Give people who hold ${esc(t.symbol)} something extra in your app. Ask this address whether a wallet holds enough. No key needed.</p><pre class="snip">${esc(code)}</pre><p class="small">Have people sign a message with their wallet first, so nobody can use someone else’s address.</p><button class="btn full" data-snip>Copy the code</button></div></section></aside></div>`;
  const posted = () => { $('#posted').innerHTML = b.updates.length ? b.updates.map((u) => post1(u, true)).join('') + '<p class="say" id="say-gone" role="status"></p>' : '<p class="dim">Nothing yet. Your first update shows up here and on the coin’s page.</p>'; };
  posted();
  async function send(say, btn, body, done) {
    btn.disabled = true; const tell = (c, s) => { say.className = `say ${c}`; say.textContent = s; };
    try {
      tell('dim', 'Connect the wallet that launched this coin'); w ||= await connect();
      tell('dim', 'Checking'); const p = await post('/api/build/prepare', { ...body, mint, wallet: w.address });
      tell('dim', 'Sign in your wallet'); await post('/api/build/submit', { nonce: p.nonce, signature: await w.sign(p.message) });
      b = await api(`/api/build/${mint}`); if (!ctx.live()) return;
      tell('up', done); posted(); return true;
    } catch (e) { w = null; if (ctx.live()) tell('down', why(e)); } finally { btn.disabled = false; }
  }
  $('#upd').onsubmit = async (e) => { e.preventDefault(); const f = e.target; if (await send($('.say', f), $('.btn.main', f), { kind: 'update', ...Object.fromEntries(new FormData(f)) }, 'Posted to your coin’s page.')) f.reset(); };
  $('#prj').onsubmit = (e) => { e.preventDefault(); const f = e.target; send($('.say', f), $('.btn.main', f), { kind: 'project', ...Object.fromEntries(new FormData(f)), roadmap: $$('.stp').map((s) => ({ title: $('input', s).value, state: $('select', s).value })) }, 'Saved to your coin’s page.'); };
  el.onclick = (e) => {
    if (!ctx.live()) return;
    const cut = e.target.closest('[data-cut]'), gone = e.target.closest('[data-gone]'), snip = e.target.closest('[data-snip]');
    if (e.target.closest('[data-more]') && $$('.stp').length < 12) { $('#steps').insertAdjacentHTML('beforeend', step({ title: '', state: 'planned' })); $$('.stp input').at(-1).focus(); }
    if (cut) cut.closest('.stp').remove();
    if (gone) send($('#say-gone'), gone, { kind: 'remove', id: gone.dataset.gone }, 'Removed.');
    const down = e.target.closest('[data-down]'); if (down && confirm('Take your app down? People won’t be able to open it.')) send($('#say-app'), down, { kind: 'app' }, 'Taken down.').then((ok) => { if (ok) down.remove(); });
    if (snip) navigator.clipboard?.writeText(code).then(() => { snip.textContent = 'Copied'; }, () => { snip.textContent = 'Couldn’t copy'; });
  };
}
