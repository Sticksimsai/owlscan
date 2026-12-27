import { $, $$, api, esc, msg, skeleton, icon, usd, price, pct, ago, count, compact, copyBtn, wallet, short, when, table } from './ui.js';

export async function walletPage(el, ctx) {
  const a = ctx.arg;
  el.innerHTML = skeleton(10);
  const w = await api(`/api/wallet/${a}`);
  if (!ctx.live()) return;
  document.title = `${short(a)} | PumpScreener`;
  const tabs = [['holdings', 'Holdings'], ['transactions', 'Transactions'], ...(w.launches.length ? [['launches', 'Launches']] : [])];
  const st = { tab: 'holdings' }; let txs = [];
  const dl = [['SOL balance', `${compact(w.sol)} SOL`], ['SOL value', usd(w.solValue)], ['Token value', usd(w.total == null ? null : w.total - (w.solValue || 0))], ['Tokens held', count(w.tokenCount)], ['Token accounts', count(w.accounts)], ['Type', { program: 'Program', 'token-account': 'Token account' }[w.kind] || 'Wallet']];
  const parts = [['SOL', w.solValue || 0], ...w.tokens.slice(0, 4).filter((t) => t.value > w.total * 0.001).map((t) => [t.symbol || short(t.mint), t.value])];
  const other = w.total - parts.reduce((n, p) => n + p[1], 0); if (other > w.total * 0.001) parts.push(['Other', other]);
  const C = ['#4ade80', '#338ced', '#d28e05', '#c56dd8', '#f87171', '#55554f'];
  el.innerHTML = `<div class="prof"><div><h1>Wallet<small>${short(a)}</small></h1><div class="row">${copyBtn(a)}</div></div><div class="price"><b>${usd(w.total)}</b><span class="dim">Total value</span></div></div>
  <div class="cols"><section class="box"><header><div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${k === st.tab}">${l}</button>`).join('')}</div></header><div id="tab"></div></section>
  <aside><section class="box"><header><h2>Overview</h2></header>${w.total > 0 ? `<div class="dist">${parts.map(([, v], i) => `<i style="width:${(v / w.total) * 100}%;background:${C[i]}"></i>`).join('')}</div><div class="key">${parts.map(([n, v], i) => `<span><i style="background:${C[i]}"></i>${esc(n)} <b>${((v / w.total) * 100).toFixed(1)}%</b></span>`).join('')}</div>` : ''}<dl>${dl.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></section></aside></div>`;
  const tok = (t) => `<${t.here ? `a href="/token/${esc(t.mint)}"` : 'div'} class="tok">${icon(t)}<div><b>${esc(t.symbol || short(t.mint))}</b> ${t.isDev ? '<span class="tag warn" title="Created by this wallet">Dev</span>' : ''}<small>${esc(t.name || 'Unknown token')}</small></div></${t.here ? 'a' : 'div'}>`;
  const views = {
    async holdings() {
      const sol = `<tr><td class="l"><div class="tok"><span class="ic">S</span><div><b>SOL</b><small>Native balance</small></div></div></td><td>${compact(w.sol)}</td><td class="opt">${price(w.solPrice)}</td><td class="opt"></td><td>${usd(w.solValue)}</td></tr>`;
      return table([['Token', 'l'], ['Amount'], ['Price', 'opt'], ['24h', 'opt'], ['Value']], [sol, ...w.tokens.map((t) => `<tr ${t.here ? `data-href="/token/${esc(t.mint)}"` : ''}><td class="l">${tok(t)}</td><td>${compact(t.amount)}</td><td class="opt">${price(t.price)}</td><td class="opt">${pct(t.change)}</td><td>${t.value == null ? '<span class="dim">No market</span>' : usd(t.value)}</td></tr>`)])
        + (w.unpriced ? `<p class="note" style="border:0">${count(w.unpriced)} token${w.unpriced > 1 ? 's have' : ' has'} too little liquidity to value, so ${w.unpriced > 1 ? 'they aren’t' : 'it isn’t'} in the total.</p>` : '');
    },
    async transactions() {
      if (!txs.length) txs = await api(`/api/wallet/${a}/transactions`);
      if (!txs.length) return msg('No transactions found');
      return table([['Time', 'l'], ['Signature', 'l'], ['Slot', 'opt'], ['Result']], txs.map((r) => `<tr data-href="/tx/${esc(r.tx)}"><td class="l">${when(r.time)}</td><td class="l"><a class="lnk" href="/tx/${esc(r.tx)}">${esc(r.tx.slice(0, 20))}…</a></td><td class="opt">${count(r.slot)}</td><td>${r.ok ? '<span class="up">Success</span>' : '<span class="down">Failed</span>'}</td></tr>`))
        + (txs.length % 25 ? '' : '<div class="pager"><button class="btn" data-older>Load older</button></div>');
    },
    async launches() {
      return table([['Token', 'l'], ['Market cap'], ['Holders'], ['Age']], w.launches.map((t) => ({ ...t, here: true })).map((t) => `<tr data-href="/token/${esc(t.mint)}"><td class="l">${tok(t)}</td><td>${usd(t.mcap)}</td><td>${count(t.holders)}</td><td>${ago(t.createdAt)}</td></tr>`))
        + `<p class="note" style="border:0">Coins this wallet launched on PumpScreener${w.launches[0].audit.devMints > w.launches.length ? `, out of ${count(w.launches[0].audit.devMints)} in total` : ''}.</p>`;
    },
  };
  let id = 0;
  async function show() {
    const n = ++id; $('#tab').innerHTML = skeleton(6);
    let h; try { h = await views[st.tab](); } catch (e) { h = `<div class="msg"><b>Couldn’t load this</b>${esc(e.message)}<br><button class="btn" data-again>Try again</button></div>`; }
    if (ctx.live() && n === id) $('#tab').innerHTML = h;
  }
  el.onclick = async (e) => {
    if (!ctx.live()) return;
    const b = e.target.closest('[data-tab]');
    if (b) { st.tab = b.dataset.tab; $$('[data-tab]').forEach((x) => x.setAttribute('aria-selected', x === b)); show(); }
    if (e.target.closest('[data-again]')) show();
    if (e.target.closest('[data-older]')) { e.target.disabled = true; try { const more = await api(`/api/wallet/${a}/transactions?before=${txs.at(-1).tx}`); txs = [...txs, ...more]; const n = ++id, h = await views.transactions(); if (ctx.live() && n === id) $('#tab').innerHTML = h; } catch { e.target.disabled = false; } }
  };
  await show();
}

export async function txPage(el, ctx) {
  el.innerHTML = skeleton(8);
  const t = await api(`/api/tx/${ctx.arg}`);
  if (!ctx.live()) return;
  const who = [...new Set(t.changes.map((c) => c.owner))].sort((x, y) => t.signers.includes(y) - t.signers.includes(x));
  el.innerHTML = `<div class="prof"><div><h1>Transaction<small>${esc(t.tx.slice(0, 8))}…${esc(t.tx.slice(-6))}</small></h1><div class="row"><span class="tag ${t.ok ? 'ok' : 'bad'}">${t.ok ? 'Success' : 'Failed'}</span>${copyBtn(t.tx)}</div></div></div>
  <div class="cols"><section class="box"><header><h2>Balance changes</h2></header>${t.changes.length ? table([['Account', 'l'], ['Token', 'l'], ['Change'], ['Value now', 'opt']], who.flatMap((o) => t.changes.filter((c) => c.owner === o).map((c, i) => `<tr><td class="l">${i ? '' : `${wallet(o)} ${t.signers.includes(o) ? '<span class="tag">Signer</span>' : ''}`}</td><td class="l">${c.here ? `<a class="lnk" href="/token/${esc(c.mint)}">${esc(c.symbol || short(c.mint))}</a>` : `<span>${esc(c.symbol || short(c.mint))}</span>`}</td><td class="${c.delta > 0 ? 'up' : 'down'}">${c.delta > 0 ? '+' : ''}${compact(c.delta)}</td><td class="opt">${c.price ? usd(Math.abs(c.delta) * c.price) : '–'}</td></tr>`))) : msg('No balances changed')}</section>
  <aside><section class="box"><header><h2>Details</h2></header><dl>${[['Time', t.time ? esc(new Date(t.time).toLocaleString()) : '–'], ['Slot', t.slot.toLocaleString('en-US')], ['Fee', `${compact(t.fee)} SOL`], ['Signed by', t.signers.map((s) => wallet(s)).join('<br>')], ['Programs', t.programs.map((p) => wallet(p.id, p.label)).join('<br>')]].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></section></aside></div>`;
}
