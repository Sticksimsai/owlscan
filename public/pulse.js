import { $, $$, api, esc, msg, skeleton, icon, usd, pct, ago, count, star, flags } from './ui.js';

const LANES = [['fresh', 'New', 'Newest first'], ['heating', 'Heating up', 'Net buying in the last 5m'], ['graduated', 'Graduated', 'Left the curve in 24h']];
const coin = (t, isNew) => `<a class="coin ${isNew ? 'new' : ''}" href="/token/${esc(t.mint)}">${icon(t)}
  <div class="nm"><b>${esc(t.symbol)}</b> <span class="dim">${esc(t.name)}</span></div><div class="r"><b>${usd(t.mcap)}</b> ${star(t.mint)}</div>
  <div class="facts"><span>${ago(t.createdAt)}</span>${t.holders == null ? '' : `<span>${count(t.holders)} holder${t.holders === 1 ? '' : 's'}</span>`}<span>${usd(t.stats.m5.volume)} vol</span>${t.audit.devMints > 1 ? `<span class="${t.audit.devMints > 20 ? 'warn' : ''}">dev made ${count(t.audit.devMints)}</span>` : ''} ${flags(t)}</div>
  <div class="r">${pct(t.stats.m5.change)}</div>${t.curve != null ? `<div class="curve" title="${t.curve.toFixed(0)}% to graduation"><i style="width:${Math.min(100, t.curve)}%"></i></div>` : ''}</a>`;

export async function pulse(el, ctx) {
  const st = { launchpad: '', flagged: '' };
  let paused = false; const seen = {};
  el.innerHTML = `<div class="head"><div><h1>Pulse</h1><p>Launches as they happen. Hover a lane to hold it still.</p></div></div>
  <div class="bar"><div class="seg lanepick" role="group" aria-label="Lane">${LANES.map(([k, l], i) => `<button data-lane="${k}" aria-pressed="${!i}">${l}</button>`).join('')}</div>
  <select id="pad" aria-label="Launchpad"><option value="">All launchpads</option></select><button class="btn" id="pause">Pause</button><label class="check"><input type="checkbox" id="flagged">Show flagged</label></div>
  <div class="lanes">${LANES.map(([k, l, s], i) => `<section class="lane ${i ? '' : 'on'}" id="l-${k}"><header><h2>${l}</h2><span>${s}</span></header><div class="list">${skeleton(7)}</div></section>`).join('')}</div>`;
  async function load(force) {
    if (paused && !force) return;
    try {
      const d = await api(`/api/pulse?${new URLSearchParams(st)}`);
      if (!ctx.live()) return;
      for (const [k] of LANES) {
        const list = $(`#l-${k} .list`);
        if (!force && list.matches(':hover') && seen[k]) continue;
        const y = list.scrollTop, was = seen[k];
        list.innerHTML = d[k].length ? d[k].map((t) => coin(t, was && !was.has(t.mint))).join('') : msg('Quiet right now', k === 'graduated' ? 'Nothing tracked has graduated in the last day.' : 'New activity will show up here.');
        list.scrollTop = y; seen[k] = new Set(d[k].map((t) => t.mint));
      }
      const pad = $('#pad');
      if (!pad.matches(':focus')) pad.innerHTML = `<option value="">All launchpads</option>${d.launchpads.map((p) => `<option ${p === st.launchpad ? 'selected' : ''}>${esc(p)}</option>`).join('')}`;
    } catch (e) { if (ctx.live()) for (const [k] of LANES) if (!seen[k]) $(`#l-${k} .list`).innerHTML = msg('Couldn’t load launches', e.message, true); }
  }
  $('#pause').onclick = (e) => { paused = !paused; e.target.textContent = paused ? 'Resume' : 'Pause'; if (!paused) load(true); };
  $('#pad').onchange = (e) => { st.launchpad = e.target.value; e.target.blur(); load(true); };
  $('#flagged').onchange = (e) => { st.flagged = e.target.checked ? '1' : ''; load(true); };
  el.onclick = (e) => { const b = e.target.closest('[data-lane]'); if (!b) return; $$('[data-lane]').forEach((x) => x.setAttribute('aria-pressed', x === b)); $$('.lane').forEach((l) => l.classList.toggle('on', l.id === `l-${b.dataset.lane}`)); };
  await load(true); ctx.every(5000, () => load());
}
