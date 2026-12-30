// Studio: describe an app, watch a model build it, then publish it to a coin. The AI runs on the
// builder's own OpenRouter account. Their key stays in this browser and goes straight to OpenRouter,
// so it never reaches our server. Drafts stay in this browser too until they're published.
import { $, $$, api, esc, ago, icon, usd } from './ui.js';
import { connect, post, why } from './connect.js';
import { host, box } from './appframe.js';

const OR = 'https://openrouter.ai/api/v1', K = { key: 'slopless:or-key', model: 'slopless:or-model', work: 'slopless:studio' };
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); return true; } catch { return false; } };
const FENCE = '```';
const RULES = `You build small, polished web apps for the creator of a coin on Slopless. Each app is one HTML file with its CSS and JavaScript inside it.

Where it runs: a sandboxed iframe. There is no network, so no fetch, no remote images, fonts or APIs. localStorage, cookies, forms that submit, alert, popups, downloads and links to other sites don't work. Libraries may be loaded only from https://cdnjs.cloudflare.com. Draw graphics with CSS, SVG or canvas.

A global called slopless is already there. Don't define or import it. Every call returns a promise.
- slopless.coin() gives { address, symbol, name, price, marketCap, holders, change24h } for the app's coin. Prices are in US dollars and any value can be null.
- slopless.holder(min) asks the visitor to connect a wallet and gives { holds, amount, wallet }. Call it only from a click. It rejects if they say no.
- slopless.save(key, value) and slopless.load(key) keep a small JSON value for this visitor. load gives null if there is nothing.
- slopless.share(text) offers the visitor a post on X with a link to the app added. Plain words only, no links or tags. Call it from a click.

Make it good: it has to work on a phone and with a keyboard, handle loading and errors, and look designed, not like a template. Write real text, never lorem ipsum. Never invent partners, statistics, audits or reviews. Never promise profit or price rises. Never ask for passwords, recovery phrases or private keys.

How to answer: one or two short sentences about what you did, then the code.
- For a new app or a rewrite, give the whole file in one ${FENCE}html block.
- For a change to an existing file, give only edits, each like this, with SEARCH text copied exactly from the file and found in it once:
<<<<<<< SEARCH
old lines
=======
new lines
>>>>>>> REPLACE`;
const IDEAS = ['A game where slop coins fall and you bin them before they land', 'A page only holders can open, with a live price at the top', 'A soundboard for our coin, with a big button for each meme', 'A roadmap people can tap through, with an animated progress bar'];

/* ---------- reading what a model wrote ---------- */
export function apply(now, text) {
  const edits = [...text.matchAll(/<{5,}\s*SEARCH[^\n]*\n([\s\S]*?)\n?={5,}[^\n]*\n([\s\S]*?)\n?>{5,}\s*REPLACE/g)];
  const talk = text.replace(/```[a-z]*\s*(?=<{5,}\s*SEARCH)/g, '').replace(/<{5,}\s*SEARCH[\s\S]*?(>{5,}\s*REPLACE|$)/g, '').replace(/```[\s\S]*?(```|$)/g, '').replace(/<!doctype[\s\S]*?(<\/html>|$)/i, '').trim();
  if (edits.length) {
    let html = now;
    for (const [, from, to] of edits) {
      let at = html.indexOf(from), len = from.length;
      if (at < 0) { // same lines, different spacing
        const want = from.split('\n').map((l) => l.trim()).filter(Boolean), lines = html.split('\n');
        if (want.length) for (let i = 0; i < lines.length && at < 0; i++) { let j = i, k = 0; while (j < lines.length && k < want.length && (lines[j].trim() === want[k] ? ++k : !lines[j].trim())) j++; if (k === want.length && lines[i].trim()) { at = lines.slice(0, i).join('\n').length + (i ? 1 : 0); len = lines.slice(i, j).join('\n').length; } }
      }
      if (at < 0 || !from.trim()) return { talk, error: 'miss' };
      html = html.slice(0, at) + to + html.slice(at + len);
    }
    return { html, talk };
  }
  const full = text.match(/```(?:html)?\s*\n([\s\S]*?)```/)?.[1] || text.match(/<!doctype[\s\S]*<\/html>/i)?.[0];
  return full && /<\w/.test(full) ? { html: full.trim(), talk } : { talk, error: 'none' };
}
// The newest model from each family that's good at code. Worked out from OpenRouter's own list, so it never goes stale.
const FAMILIES = [/^anthropic\/claude-.*sonnet/, /^anthropic\/claude-.*opus/, /^openai\/gpt-[\d.]+(-codex|-sol)?$/, /^google\/gemini-[\d.]+-(pro|carbon|neon)/, /^moonshotai\/kimi/, /^qwen\/qwen.*(coder|max)/, /^deepseek\/deepseek/, /^z-ai\/glm/];
export function picks(list) {
  const ok = list.filter((m) => m.context_length >= 60_000 && (m.architecture?.output_modalities || ['text']).every((x) => x === 'text') && !/\((batch|tee)\)/i.test(m.name)), fresh = [...ok].sort((a, b) => b.created - a.created), side = /:|image|audio|mini|nano|lite|flash|air|distill|vision|search|guard|safeguard|latest/;
  const top = FAMILIES.map((re) => fresh.find((m) => re.test(m.id) && !side.test(m.id) && !/preview|exp|beta/.test(m.id)) || fresh.find((m) => re.test(m.id) && !side.test(m.id))).filter(Boolean);
  return { top, free: fresh.filter((m) => m.id.endsWith(':free')).sort((a, b) => known(b) - known(a)).slice(0, 6), all: [...ok].sort((a, b) => a.name.localeCompare(b.name)) };
}
// Free models come and go, and many are tiny. These families can usually write a whole page.
const known = (m) => Number(/glm|qwen|deepseek|kimi|gemma|gpt|llama|nemotron.*(ultra|super)/.test(m.id));
const per = (m) => { const f = (p) => { const n = Number(p) * 1e6; return n < 0 ? '?' : `$${n >= 10 ? n.toFixed(0) : n.toFixed(2).replace(/0$/, '').replace(/\.0$/, '')}`; }; return Number(m.pricing?.completion) === 0 ? 'free' : `${f(m.pricing?.prompt)} in, ${f(m.pricing?.completion)} out`; };

/* ---------- OpenRouter ---------- */
const b64url = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function signIn() {
  const v = b64url(crypto.getRandomValues(new Uint8Array(32))), state = b64url(crypto.getRandomValues(new Uint8Array(12)));
  sessionStorage.setItem('slopless:or', JSON.stringify({ v, state }));
  location.href = `https://openrouter.ai/auth?${new URLSearchParams({ callback_url: `${location.origin}/studio`, code_challenge: b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))), code_challenge_method: 'S256', state, key_label: 'Slopless Studio' })}`;
}
async function finishSignIn(code, state) {
  let s; try { s = JSON.parse(sessionStorage.getItem('slopless:or')); sessionStorage.removeItem('slopless:or'); } catch { /* none */ }
  if (!s || s.state !== state) throw new Error('That sign-in didn’t start here. Press Connect again.');
  const r = await fetch(`${OR}/auth/keys`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, code_verifier: s.v, code_challenge_method: 'S256' }) }), j = await r.json().catch(() => null);
  if (!r.ok || !j?.key) throw new Error('OpenRouter didn’t finish the sign-in. Press Connect again.');
  put(K.key, j.key);
}
const SAY = { 400: 'This model couldn’t take the request. Try another one.', 401: 'OpenRouter turned the key down. Connect again.', 402: 'Your OpenRouter balance is too low for this. Top it up, or pick a free model.', 403: 'OpenRouter blocked this request. Try wording it differently.', 404: 'That model isn’t available any more. Pick another.', 408: 'The model took too long. Try again.', 429: 'Too many requests for this model right now. Wait a minute or pick another.' };
async function ask({ key, model, messages, signal, onText }) {
  const r = await fetch(`${OR}/chat/completions`, { method: 'POST', signal, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'HTTP-Referer': location.origin, 'X-Title': 'Slopless Studio' }, body: JSON.stringify({ model, messages, stream: true, max_tokens: 24_000, usage: { include: true } }) });
  if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new Error(SAY[r.status] || (r.status >= 500 ? 'The model isn’t responding. Try again, or pick another.' : j?.error?.message || 'OpenRouter couldn’t do that.')), { status: r.status }); }
  const rd = r.body.getReader(), td = new TextDecoder(); let buf = '', text = '', cost = null, end = null;
  for (;;) {
    const { value, done } = await rd.read(); if (done) break;
    buf += td.decode(value, { stream: true }); const lines = buf.split('\n'); buf = lines.pop();
    for (const l of lines) {
      if (!l.startsWith('data:')) continue; const d = l.slice(5).trim(); if (d === '[DONE]') continue;
      let j; try { j = JSON.parse(d); } catch { continue; }
      if (j.error) throw new Error(SAY[j.error.code] || 'The model stopped part way. Try again.');
      const c = j.choices?.[0]; if (c?.delta?.content) { text += c.delta.content; onText(text); } if (c?.finish_reason) end = c.finish_reason; if (j.usage?.cost != null) cost = j.usage.cost;
    }
  }
  if (end === 'length') throw Object.assign(new Error('The app got too long for one answer. Ask for something smaller, or for one part at a time.'), { cost });
  return { text, cost };
}

/* ---------- the page ---------- */
const blank = () => ({ name: '', html: '', versions: [], chat: [] });
export async function studio(el, ctx) {
  const q = new URLSearchParams(location.search), code = q.get('code'), forCoin = q.get('coin');
  if (code || forCoin) history.replaceState(null, '', '/studio');
  let work = blank(); try { work = { ...work, ...JSON.parse(get(K.work)) }; } catch { /* none */ }
  let models = null, model = get(K.model), run = null, live = '', broken = '', view = 'app', stopHost = null, note = '';
  if (code) { el.innerHTML = '<div class="msg"><b>Connecting OpenRouter</b></div>'; try { await finishSignIn(code, q.get('state')); note = 'OpenRouter is connected.'; } catch (e) { note = e.message; } if (!ctx.live()) return; }
  document.body.classList.add('wide'); ctx.onLeave(() => { document.body.classList.remove('wide'); run?.abort(); stopHost?.(); });
  el.innerHTML = `<div class="studio"><section class="talk"><header><div><h1>Studio</h1><p class="dim small">Describe an app and AI builds it.</p></div><button class="btn" id="fresh">New</button></header><div class="log" id="log" aria-live="polite"></div>
    <form id="ask"><textarea id="say" rows="3" maxlength="4000" placeholder="Describe your app" aria-label="Describe your app or a change"></textarea><div class="tray"><select id="model" aria-label="AI model"><option value="">Loading models</option></select><button class="btn main" id="go">Build</button></div><p class="small dim" id="acct"></p></form></section>
  <section class="shop"><header><div class="seg" role="group" aria-label="View"><button data-view="app" aria-pressed="true">App</button><button data-view="code" aria-pressed="false">Code</button></div><div class="seg" role="group" aria-label="Size" id="size"><button data-size="full" aria-pressed="true">Desktop</button><button data-size="phone" aria-pressed="false">Phone</button></div><select id="ver" aria-label="Version" hidden></select><span class="gap"></span><label class="btn">Open a file<input type="file" id="open" accept=".html,text/html" class="sr"></label><button class="btn" id="save" disabled>Download</button><button class="btn go" id="pub" disabled>Publish</button></header><div class="stage" id="stage"></div></section></div>`;
  const say = $('#say'), log = $('#log'), stage = $('#stage');
  const keep = () => { while (!put(K.work, JSON.stringify(work)) && work.versions.length > 1) work.versions.shift(); };
  const bubble = (m) => `<div class="turn ${m.role}">${m.role === 'you' ? '' : '<i aria-hidden="true"></i>'}<div>${esc(m.text).replace(/\n/g, '<br>')}${m.cost != null ? `<small class="dim">${m.cost ? `$${m.cost < 0.01 ? m.cost.toFixed(4) : m.cost.toFixed(2)}` : 'Free'}</small>` : ''}</div></div>`;
  function paint() {
    const near = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    log.innerHTML = (work.chat.length || run ? '' : `<div class="hello"><p>Start with an idea, or try one of these.</p>${IDEAS.map((i) => `<button type="button" class="idea" data-idea>${esc(i)}</button>`).join('')}</div>`) + work.chat.map(bubble).join('')
      + (run ? `<div class="turn ai"><i class="on" aria-hidden="true"></i><div>${live ? `${esc(live.split(/```|<{5,}/)[0].trim().slice(0, 300)) || 'Writing the code'}<small class="dim">${live.split('\n').length} lines so far</small>` : 'Thinking'}</div></div>` : '')
      + (broken && !run ? `<div class="turn ai bad"><i aria-hidden="true"></i><div>The app hit an error: ${esc(broken)}<br><button type="button" class="btn" data-fix>Fix it</button></div></div>` : '') + (note ? `<p class="small dim note2">${esc(note)}</p>` : '');
    if (near || run) log.scrollTop = log.scrollHeight;
    const key = get(K.key); $('#go').textContent = run ? 'Stop' : !key ? 'Connect OpenRouter' : work.html ? 'Change it' : 'Build';
    say.placeholder = work.html ? 'What should change?' : 'Describe your app';
    $('#acct').innerHTML = key ? 'AI runs on your own OpenRouter balance. <button type="button" class="lnk" data-out>Disconnect</button>' : 'The AI runs on your own <a class="lnk" href="https://openrouter.ai" target="_blank" rel="noopener">OpenRouter</a> account, so you pay them directly. Your key stays in this browser. <button type="button" class="lnk" data-paste>I have a key</button>';
    for (const id of ['save', 'pub']) $(`#${id}`).disabled = !work.html || Boolean(run);
    const v = $('#ver'); v.hidden = work.versions.length < 2; v.innerHTML = work.versions.map((x, i) => `<option value="${i}" ${x.html === work.html ? 'selected' : ''}>Version ${i + 1}, ${ago(x.at)} ago</option>`).reverse().join('');
  }
  function show() {
    stopHost?.(); stopHost = null; broken = ''; stage.className = `stage ${view} ${$('[data-size=phone]').getAttribute('aria-pressed') === 'true' ? 'phone' : ''}`; $('#size').hidden = view === 'code';
    if (!work.html) { stage.innerHTML = `<div class="msg"><b>Your app shows up here</b>It runs as soon as it’s built. You can also open an .html file you made in another tool.</div>`; return; }
    if (view === 'code') { stage.innerHTML = `<textarea id="src" spellcheck="false" aria-label="Code">${esc(work.html)}</textarea>`; $('#src').onchange = (e) => { add(e.target.value, true); }; return; }
    stage.innerHTML = ''; const f = box('/box/preview', 'Preview of your app'), html = work.html; let sent = false;
    stopHost = host(f, { mint: null, onReady: () => { if (!sent) { sent = true; f.contentWindow.postMessage({ html }, '*'); } }, onError: (m) => { if (!broken) { broken = m; if (ctx.live()) paint(); } } }); stage.append(f);
  }
  const add = (html, quiet) => { work.html = html; work.versions.push({ html, at: Date.now() }); work.versions = work.versions.slice(-8); keep(); if (!quiet || view === 'app') show(); paint(); };
  async function build(text, again) {
    const key = get(K.key); if (!key) return signIn();
    if (!model) { note = 'Pick a model first.'; return paint(); }
    run = new AbortController(); live = ''; note = ''; broken = ''; if (!again) { work.chat.push({ role: 'you', text }); work.chat = work.chat.slice(-40); say.value = ''; keep(); } paint();
    const past = work.chat.filter((m) => m.role === 'you').slice(-7, -1).map((m) => `- ${m.text.slice(0, 300)}`).join('\n');
    const messages = [{ role: 'system', content: RULES }, { role: 'user', content: work.html ? `The current file:\n${FENCE}html\n${work.html}\n${FENCE}\n${past ? `\nWhat I asked for before:\n${past}\n` : ''}\nNow: ${text}${again ? '\n\nYour last edits didn’t match the file. Give the whole file this time.' : ''}` : text }];
    let next = null;
    try {
      let last = 0; const r = await ask({ key, model, messages, signal: run.signal, onText: (t) => { live = t; if (Date.now() - last > 200 && ctx.live()) { last = Date.now(); paint(); } } });
      const out = apply(work.html, r.text);
      if (out.html) { run = null; work.chat.push({ role: 'ai', text: out.talk || 'Done.', cost: r.cost }); add(out.html); return; }
      if (out.error === 'miss' && !again) next = () => build(text, true); else work.chat.push({ role: 'ai', text: out.talk || 'That came back without an app. Try again, or pick another model.', cost: r.cost });
    } catch (e) { if (e.status === 401) put(K.key, null); work.chat.push({ role: 'ai', text: e.name === 'AbortError' ? 'Stopped.' : e instanceof TypeError ? 'We couldn’t reach OpenRouter. Check your connection and try again.' : e.message, cost: e.cost ?? null }); }
    run = null; keep(); if (!ctx.live()) return; if (next) return next(); paint();
  }
  async function loadModels() {
    try { const r = await fetch(`${OR}/models`); models = picks((await r.json()).data); } catch { $('#model').innerHTML = '<option value="">Models didn’t load</option>'; return; }
    if (!ctx.live()) return; if (!models.all.some((m) => m.id === model)) model = models.top[0]?.id || models.all[0]?.id;
    const o = (m) => `<option value="${esc(m.id)}" ${m.id === model ? 'selected' : ''}>${esc(m.name.replace(/^[^:]+: /, '').replace(/ \(free\)$/i, ''))} (${per(m)})</option>`, g = (l, x) => (x.length ? `<optgroup label="${l}">${x.map(o).join('')}</optgroup>` : ''), top = new Set([...models.top, ...models.free].map((m) => m.id));
    $('#model').innerHTML = g('Good at building, price per million tokens', models.top) + g('Free, slower and with limits', models.free) + g('Everything else', models.all.filter((m) => !top.has(m.id)));
  }
  function dialog(html) { const d = document.createElement('dialog'); d.className = 'pick pubd'; d.innerHTML = html; d.onclose = () => d.remove(); d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-x]')) d.close(); }); document.body.append(d); d.showModal(); ctx.onLeave(() => d.remove()); return d; }
  function paste() {
    const d = dialog(`<h2>Use your own key</h2><p class="dim small">Make one at openrouter.ai/keys and set a spending limit on it. It’s saved in this browser only.</p><form><input class="fld" name="k" type="password" autocomplete="off" placeholder="sk-or-…" aria-label="OpenRouter key"><p class="say small" role="status"></p><button class="btn main full">Save key</button></form><button data-x>Cancel</button>`);
    $('form', d).onsubmit = async (e) => { e.preventDefault(); const k = e.target.k.value.trim(), s = $('.say', d); s.className = 'say small dim'; s.textContent = 'Checking'; try { const r = await fetch(`${OR}/key`, { headers: { authorization: `Bearer ${k}` } }); if (!r.ok) throw new Error('OpenRouter doesn’t recognise that key.'); put(K.key, k); note = 'OpenRouter is connected.'; d.close(); paint(); } catch (err) { s.className = 'say small down'; s.textContent = err instanceof TypeError ? 'We couldn’t reach OpenRouter. Try again.' : err.message; } };
  }
  function publish() {
    const d = dialog(`<h2>Publish your app</h2><p class="dim small">It goes live at its own link and on your coin’s page. The coin has to be in Build mode.</p><label class="small dim" for="an">App name</label><input class="fld" id="an" maxlength="60" value="${esc(work.name)}" placeholder="What’s it called?"><div id="pw"><button class="btn main full" data-own>Publish to a coin I launched</button><button class="btn full" data-new>Launch a coin for it</button></div><p class="say small" role="status"></p><button data-x>Cancel</button>`), s = $('.say', d), tell = (c, h) => { s.className = `say small ${c}`; s.innerHTML = h; };
    let w = null; $('#an', d).oninput = (e) => { work.name = e.target.value.trim(); keep(); };
    const send = async (mint) => {
      if (!work.name) { tell('down', 'Give the app a name.'); $('#an', d).focus(); return; }
      const bs = $$('#pw button', d); bs.forEach((b) => { b.disabled = true; });
      try { tell('dim', 'Checking the app'); const p = await post('/api/build/prepare', { kind: 'app', mint, wallet: w.address, title: work.name, html: work.html }); tell('dim', 'Sign in your wallet. It’s free'); await post('/api/build/submit', { nonce: p.nonce, signature: await w.sign(p.message) }); $('#pw', d).innerHTML = `<a class="btn go" href="/app/${esc(mint)}">Open it</a>`; tell('up', 'Your app is live.'); $('[data-x]', d).textContent = 'Close'; } catch (e) { tell('down', esc(why(e, 'Nothing was published.'))); bs.forEach((b) => { b.disabled = false; }); }
    };
    d.addEventListener('click', async (e) => {
      if (e.target.closest('[data-new]')) { let x = {}; try { x = JSON.parse(get('pumpscreener:draft')) || {}; } catch { /* none */ } put('pumpscreener:draft', JSON.stringify({ ...x, build: '1', name: x.name || work.name.slice(0, 32) })); d.close(); history.pushState(null, '', '/launch'); dispatchEvent(new PopStateEvent('popstate')); return; }
      const m = e.target.closest('[data-mint]'); if (m) return send(m.dataset.mint);
      if (!e.target.closest('[data-own]')) return;
      try { tell('dim', 'Connect the wallet that launched it'); w = await connect(); const list = await api(`/api/builds/${w.address}`); tell('', ''); if (!list.length) return tell('down', 'This wallet hasn’t launched a coin in Build mode. Switch wallets, or launch one.'); $('#pw', d).innerHTML = list.map((t) => `<button data-mint="${esc(t.mint)}">${icon(t, 'sm')}Publish to ${esc(t.symbol)}</button>`).join(''); } catch (err) { tell('down', esc(why(err, ''))); }
    });
    d.addEventListener('click', (e) => { if (e.target.closest('a[href^="/app/"]')) d.close(); });
  }
  $('#ask').onsubmit = (e) => { e.preventDefault(); if (run) return run.abort(); const t = say.value.trim(); if (!get(K.key)) { if (t) sessionStorage.setItem('slopless:say', t); return signIn(); } if (t) build(t); else say.focus(); };
  say.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!run) $('#ask').requestSubmit(); } };
  $('#model').onchange = (e) => { model = e.target.value; put(K.model, model); };
  $('#ver').onchange = (e) => { work.html = work.versions[e.target.value].html; keep(); show(); paint(); };
  $('#open').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; if (f.size > 600_000) { note = 'Keep the file under 600 KB.'; return paint(); } if (!work.name) work.name = f.name.replace(/\.html?$/i, '').slice(0, 60); work.chat.push({ role: 'ai', text: `Opened ${f.name}. Ask for changes, or publish it as it is.` }); add(await f.text()); };
  el.onclick = (e) => {
    if (!ctx.live()) return; const t = e.target, v = t.closest('[data-view]'), z = t.closest('[data-size]');
    if (v || z) { const b = v || z; b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b)); if (v) { view = v.dataset.view; show(); } else stage.classList.toggle('phone', z.dataset.size === 'phone'); }
    if (t.closest('[data-idea]')) { say.value = t.textContent; say.focus(); }
    if (t.closest('[data-fix]')) build(`Fix this error: ${broken}`);
    if (t.closest('[data-out]')) { put(K.key, null); note = 'Disconnected. To cancel the key as well, delete it at openrouter.ai/keys.'; paint(); }
    if (t.closest('[data-paste]')) paste();
    if (t.closest('#pub')) publish();
    if (t.closest('#save')) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([work.html], { type: 'text/html' })); a.download = `${(work.name || 'app').toLowerCase().replace(/[^\p{L}\d]+/gu, '-').replace(/^-|-$/g, '') || 'app'}.html`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); }
    if (t.closest('#fresh') && !run && (!work.html || confirm('Start a new app? This one is deleted from your browser unless you’ve published or downloaded it.'))) { work = blank(); note = ''; keep(); show(); paint(); say.focus(); }
  };
  try { const w = sessionStorage.getItem('slopless:say'); if (w) { say.value = w; sessionStorage.removeItem('slopless:say'); } } catch { /* private mode */ }
  show(); paint(); loadModels(); if (forCoin && work.html) publish();
}
