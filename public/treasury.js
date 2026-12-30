import { $, api, esc, msg, skeleton, usd, count, compact, units, ago, short, wallet, txLink, table, toast } from './ui.js';
import { connect, post, why } from './connect.js';

const amount = (p) => [p.pump ? `${compact(p.pump)} PUMP` : '', p.sol ? `${p.sol.toFixed(p.sol < 1 ? 4 : 2)} SOL` : ''].filter(Boolean).join(' + ') || '0';
const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const left = (t) => { const s = Math.max(0, (t - Date.now()) / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600); return d ? `${d}d ${h}h` : `${h}h ${Math.floor((s % 3600) / 60)}m`; };
const STATE = { paid: ['ok', 'Paid'], sent: ['warn', 'Confirming'], due: ['', 'Being sent'], failed: ['', 'Being sent'] };
const worth = (p, pr) => p.pump * pr.pump + p.sol * pr.sol;

// Money in on the left, the treasury, refunds and pools out on the right.
export const flow = () => `<div class="flowmap" role="img" aria-label="The $100 from every launch and half of the 1% fee on every trade go to the treasury for weekly refunds. The other half of the fee goes to the coin’s creator until it graduates, then into the coin’s own pool, or stays with the creator in Build mode.">
  <div class="fm-in"><div><b>$100</b><span>from every launch</span></div><div><b>1%</b><span>of every trade</span></div></div>
  <svg viewBox="0 0 120 160" preserveAspectRatio="none" aria-hidden="true"><path class="wire" d="M0 40C60 40 60 80 120 80M0 120C60 120 60 80 120 80"/><path class="pulse" d="M0 40C60 40 60 80 120 80M0 120C60 120 60 80 120 80"/></svg>
  <div class="fm-mid"><svg width="44" height="52" viewBox="0 0 44 52" aria-hidden="true"><path d="M11 24v-8a11 11 0 0 1 22 0v8" style="fill:none;stroke:#f4f4f2;stroke-width:6;stroke-dasharray:none;animation:none"/><rect x="2" y="22" width="40" height="28" rx="7" fill="#4ade80"/><rect x="19" y="31" width="6" height="11" rx="3" fill="#062312"/></svg><b>Split at launch</b></div>
  <svg viewBox="0 0 120 160" preserveAspectRatio="none" aria-hidden="true"><path class="wire" d="M0 80C60 80 60 27 120 27M0 80H120M0 80C60 80 60 133 120 133"/><path class="pulse" d="M0 80C60 80 60 27 120 27M0 80H120M0 80C60 80 60 133 120 133"/></svg>
  <div class="fm-out"><div><b>Weekly refunds</b><span>the $100 and 0.5%, via the treasury</span></div><div><b>The creator</b><span>0.5% until it graduates, or for good in Build mode</span></div><div><b>The coin’s own pool</b><span>0.5% after it graduates, unless it’s in Build mode</span></div></div></div>`;

export async function treasury(el, ctx) {
  el.innerHTML = `<div class="head"><div><h1>Treasury</h1><p>A reserve for people who lose on coins launched here.</p></div></div><div id="t">${skeleton(8)}</div>`;
  let last, shown;
  async function load() {
    let d; try { d = await api('/api/treasury'); } catch (e) { if (ctx.live() && !last) $('#t').innerHTML = msg('Couldn’t load the treasury', e.message, true); return; }
    if (!ctx.live()) return;
    const typed = $('#who')?.value, focus = document.activeElement?.id === 'who', found = $('#found')?.innerHTML;
    last = d;
    const same = JSON.stringify(d); if (same === shown) return; shown = same; // nothing moved, so leave the page alone
    const open = [...document.querySelectorAll('#t details')].map((x) => x.open);
    if (!d.open) { $('#t').innerHTML = `${flow()}<div class="first"><h2>The treasury opens with the first launch.</h2><p>Every launch puts in $100, and half of each coin’s 1% fee stays here for refunds.</p><a class="btn light" href="/docs#refunds">Read the refund rules</a></div>`; return; }
    const w = d.week, pot = w.pot.pump * d.prices.pump + w.pot.sol * d.prices.sol, lp = d.liquidity;
    $('#t').innerHTML = `<div class="vault"><div><span>Holding now</span><b>${usd(d.usd)}</b><small>${[`${compact(d.holdings.pump)} PUMP`, ...(d.stocks || []).map((s) => units(s.amount, s.symbol)), `${d.holdings.sol.toFixed(2)} SOL`].join(', ').replace(/, ([^,]*)$/, ' and $1')} in ${wallet(d.wallet)}</small></div>
      <div><span>This week’s pot</span><b>${usd(pot)}</b><small>Closes in ${left(w.to)}, Monday 00:00 UTC</small></div></div>${flow()}
    <div class="strip"><div><span>Coins launched</span><b>${count(d.launches)}</b></div><div><span>In from launches</span><b>${usd(d.fromLaunches)}</b></div><div><span>Refunded so far</span><b>${usd(d.refunded)}</b></div><div><span>Paid to creators</span><b>${usd(lp.creators.paid * d.prices.pump)}</b></div><div><span>Added to pools</span><b>${usd(lp.added * d.prices.pump)}</b></div><div><span>Down this week</span><b>${count(w.down)} wallet${w.down === 1 ? '' : 's'}</b></div><div><span>Covering</span><b>${w.lost ? `${Math.round(w.back * 100)}%` : '–'}</b></div></div>
    <div class="cols"><div><section class="box"><header><h2>If the week closed now</h2>${w.upToDate ? '' : '<span class="tag warn">Catching up on trades</span>'}</header>${w.payouts.length ? table([['Wallet', 'l'], ['Lost'], ['Would get back']], w.payouts.map((p) => `<tr><td class="l">${wallet(p.wallet)}</td><td class="down">${usd(p.loss * d.prices.pump)}</td><td>${usd(worth(p, d.prices))} <span class="dim">${amount(p)}</span></td></tr>`)) + '<p class="note" style="border:0">An estimate. It moves with every trade and with the prices of SOL, PUMP and the stock tokens.</p>' : w.down ? table([['Wallet', 'l'], ['Lost'], ['Would get back']], w.losers.map((p) => `<tr><td class="l">${wallet(p.wallet)}</td><td class="down">${usd(p.loss * d.prices.pump)}</td><td class="dim">Under $1</td></tr>`)) + '<p class="note" style="border:0">The treasury is too small right now to refund anyone at least $1, so nothing would be sent.</p>' : msg('Nobody is down this week', 'Sales at a loss show up here within seconds.')}</section>
    ${lp.coins.length ? `<section class="box"><header><h2>Where each coin’s fees went</h2></header>${table([['Coin', 'l'], ['Paid to creator'], ['Ready for creator'], ['Added to pool'], ['Waiting for pool']], lp.coins.map((c) => `<tr><td class="l"><a class="lnk" href="/token/${esc(c.mint)}">${esc(c.symbol)}</a></td><td>${units(c.creator.paid, c.pair)}</td><td>${units(c.creator.due, c.pair)}</td><td>${units(c.added, c.pair)} ${c.adds[0] ? txLink(c.adds[0].tx) : ''}</td><td>${units(c.waiting, c.pair)}</td></tr>`))}<p class="note" style="border:0">Each in the token its coin is paired with, and only the half that isn’t for refunds. It’s held in its own wallet, never in the treasury.</p></section>` : ''}
    <section class="box"><header><h2>Past weeks</h2></header>${d.rounds.length ? d.rounds.map((r) => `<details class="round"><summary><b>${day(r.from)} to ${day(r.to - 1)}</b><span>${r.people ? `${count(r.people)} refunded ${Math.round(r.back * 100)}% of their loss` : r.down ? `${count(r.down)} down, refunds all under $1` : 'No losses to refund'}</span></summary>${r.payouts.length ? table([['Wallet', 'l'], ['Lost'], ['Refund'], ['Status']], r.payouts.map((p) => `<tr><td class="l">${wallet(p.wallet)}</td><td>${usd(p.loss * r.prices.pump)}</td><td>${amount(p)}</td><td>${p.tx ? txLink(p.tx) : `<span class="tag ${STATE[p.status][0]}">${STATE[p.status][1]}</span>`}</td></tr>`)) : ''}</details>`).join('') : msg('The first week is still running', 'Each closed week and every refund sent will be listed here.')}</section></div>
    <aside><section class="box pay"><h2>Check a wallet</h2><form id="look"><input id="who" placeholder="Wallet address" aria-label="Wallet address" autocomplete="off" spellcheck="false"><button class="btn main">Check</button></form><div id="found" role="status"></div></section>
    <section class="box pay rules"><h2>The rules</h2><ul><li>Weeks run Monday to Monday, UTC.</li><li>Up to half the treasury is shared out. The rest stays in reserve.</li><li>Creators’ and pools’ money is kept in a separate wallet.</li><li>Shares follow the size of your loss, after wins are taken off.</li><li>You never get back more than you lost.</li><li>Refunds aren’t guaranteed. If losses are bigger than the pot, you get part of it.</li></ul><a class="lnk" href="/docs#refunds">Full rules</a></section></aside></div>`;
    document.querySelectorAll('#t details').forEach((x, i, all) => { x.open = Boolean(open[i - (all.length - open.length)]); });
    if (typed) { $('#who').value = typed; $('#found').innerHTML = found; if (focus) $('#who').focus(); }
    $('#look').onsubmit = look;
  }
  async function look(e) {
    e.preventDefault();
    const a = $('#who').value.trim(), out = $('#found'); if (!a) return;
    out.innerHTML = '<p class="dim">Checking</p>';
    try {
      const c = await api(`/api/treasury/check/${encodeURIComponent(a)}`);
      const now = c.net == null ? 'No sales this week.' : c.net >= 0 ? `Up ${usd(c.net * c.prices.pump)} this week, so nothing to refund.` : c.due ? `Down <b class="down">${usd(-c.net * c.prices.pump)}</b> this week. Would get back about <b class="up">${usd(worth(c.due, c.prices))}</b>.` : `Down ${usd(-c.net * c.prices.pump)} this week. The refund would be under $1, so it isn’t sent.`;
      out.innerHTML = `<p>${now}</p>${c.past.map((p) => `<p class="dim">Week of ${day(Date.parse(p.id))}: ${amount(p)} ${p.tx ? txLink(p.tx) : STATE[p.status][1].toLowerCase()}</p>`).join('')}`;
    } catch (err) { out.innerHTML = `<p class="down">${esc(err.message)}</p>`; }
  }
  await load(); ctx.every(2_000, load);
}

// Only useful to whoever holds the treasury wallet: approve each week's refunds and pool top-ups.
export async function payouts(el, ctx) {
  el.innerHTML = `<div class="head"><div><h1>Treasury payments</h1><p>Refunds and pool top-ups. Check each one, then approve it from the treasury wallet. The site can’t send refund money by itself.</p></div></div><div id="p">${skeleton(5)}</div>`;
  let w;
  async function draw() {
    const [d, fees] = await Promise.all([api('/api/treasury').catch(() => null), api('/api/treasury/uncollected').catch(() => [])]); if (!ctx.live()) return;
    const due = d?.open ? d.rounds.filter((r) => r.payouts.some((p) => p.status !== 'paid')) : [];
    const ready = d?.open ? d.liquidity.coins.filter((c) => c.waiting * c.usd >= d.liquidity.minUsd || c.adds[0]) : [];
    const collect = `<section class="box"><header><h2>Fees to collect</h2></header>${fees.length ? table([['Coin', 'l'], ['Waiting'], ['']], fees.map((c) => `<tr><td class="l"><a class="lnk" href="/token/${esc(c.mint)}">${esc(c.symbol)}</a></td><td>${units(c.pump, c.pair)} <span class="dim">${usd(c.usd)}</span></td><td><button class="btn" data-collect="${esc(c.mint)}">Collect</button></td></tr>`)) : msg('Nothing to collect', 'Trading fees show up here once a coin has at least $1 waiting.')}<p class="say" id="say-collect" role="status" style="padding:0 16px"></p><p class="note" style="border:0">Half goes to the treasury. The other half goes to the payout wallet, for the creator or the coin’s pool. Any wallet can do this.</p></section>`;
    const held = d?.stocks || [], stock = held.length ? `<section class="box"><header><h2>Stock tokens in the treasury</h2></header>${table([['Token', 'l'], ['Holding'], ['']], held.map((s) => `<tr><td class="l">${esc(s.symbol)}</td><td>${units(s.amount, s.symbol)} <span class="dim">${usd(s.usd)}</span></td><td><button class="btn main" data-swap="${esc(s.id)}">Swap to SOL</button></td></tr>`))}<p class="say" id="say-swap" role="status" style="padding:0 16px"></p><p class="note" style="border:0">Refunds are paid in SOL and PUMP. Swap these before the week closes on Monday 00:00 UTC, or they miss that week’s pot.</p></section>` : '';
    const pools = `<section class="box"><header><h2>Pool top-ups</h2></header>${ready.length ? table([['Coin', 'l'], ['Ready to add'], ['Added so far'], ['']], ready.map((c) => `<tr><td class="l"><a class="lnk" href="/token/${esc(c.mint)}">${esc(c.symbol)}</a></td><td>${units(c.waiting, c.pair)} <span class="dim">${usd(c.waiting * c.usd)}</span></td><td>${units(c.added, c.pair)}</td><td>${c.waiting * c.usd >= d.liquidity.minUsd ? `<button class="btn main" data-lp="${esc(c.mint)}">Add to pool</button>` : 'Done for now'}</td></tr>`)) : msg('No coins to top up', `Once a graduated coin has ${usd(d?.liquidity?.minUsd || 10)} of fees set aside, it shows up here.`)}<p class="say" id="say-lp" role="status" style="padding:0 16px"></p><p class="note" style="border:0">About half buys the coin and the rest goes in beside it. The pool tokens are burned in the same transaction, so this can’t be undone or taken back out.</p></section>`;
    $('#p').innerHTML = (due.length ? due.map((r) => `<section class="box"><header><h2>${day(r.from)} to ${day(r.to - 1)}</h2><button class="btn main" data-pay="${r.id}">Approve and send</button></header><p class="say" id="say-${r.id}" role="status" style="padding:0 16px"></p>${table([['Wallet', 'l'], ['Lost'], ['Refund'], ['Status']], r.payouts.map((p) => `<tr><td class="l">${wallet(p.wallet)}</td><td>${usd(p.loss * r.prices.pump)}</td><td>${amount(p)}</td><td><span class="tag ${STATE[p.status][0]}">${p.status === 'paid' ? 'Paid' : p.status === 'sent' ? 'Confirming' : 'Waiting for you'}</span></td></tr>`))}<p class="note" style="border:0">Before you approve, open the biggest wallets. Two wallets trading with each other can fake a loss.</p></section>`).join('') : `<section class="box"><header><h2>Refunds</h2></header>${msg('Nothing to send', 'Refunds show up here after each week closes.')}</section>`) + stock + collect + pools;
  }
  async function gather(b) {
    const say = $('#say-collect'); b.disabled = true; say.className = 'say dim';
    try {
      say.textContent = 'Connect a wallet to pay the network cost'; const by = w || await connect();
      const p = await post('/api/treasury/claim', { wallet: by.address, mint: b.dataset.collect });
      say.textContent = 'Approve it in your wallet';
      const r = await post('/api/treasury/submit', { id: p.id, tx: await by.signTx(p.tx) });
      if (r.status !== 'paid') { say.textContent = 'Solana is slow. Wait a minute, then reload this page.'; return; }
      say.textContent = 'Collected. The numbers here update within seconds.';
    } catch (err) { say.className = 'say down'; say.textContent = why(err, 'Nothing was collected.'); b.disabled = false; }
  }
  async function topUp(b) {
    const say = $('#say-lp'); b.disabled = true; say.className = 'say dim';
    try {
      say.textContent = 'Connect the treasury wallet'; w ||= await connect();
      say.textContent = 'Reading the pool';
      const p = await post('/api/treasury/liquidity', { wallet: w.address, mint: b.dataset.lp });
      if (p.done) return await draw();
      say.textContent = `Approve in your wallet. It spends up to ${units(p.pump, p.symbol)}${p.left > p.pump / 1000 ? `, and ${units(p.left, p.symbol)} is left for another go` : ''}`;
      const r = await post('/api/treasury/submit', { id: p.id, tx: await w.signTx(p.tx) });
      if (r.status !== 'paid') { say.textContent = 'Solana is slow. Wait a minute, then reload this page.'; return; }
      toast('Added to the pool'); await draw();
    } catch (err) { say.className = 'say down'; say.textContent = why(err, 'Nothing was added.'); b.disabled = false; w = null; }
  }
  async function sell(b) {
    const say = $('#say-swap'); b.disabled = true; say.className = 'say dim';
    try {
      say.textContent = 'Connect the treasury wallet'; w ||= await connect();
      say.textContent = 'Getting a price';
      const p = await post('/api/treasury/swap', { wallet: w.address, pair: b.dataset.swap });
      if (p.done) return await draw();
      say.textContent = `Approve in your wallet. It swaps ${units(p.amount, p.symbol)} for at least ${p.sol.toFixed(4)} SOL`;
      const r = await post('/api/treasury/submit', { id: p.id, tx: await w.signTx(p.tx) });
      if (r.status !== 'paid') { say.textContent = 'Solana is slow. Wait a minute, then reload this page.'; return; }
      toast('Swapped to SOL'); await draw();
    } catch (err) { say.className = 'say down'; say.textContent = why(err, 'Nothing was swapped.'); b.disabled = false; w = null; }
  }
  el.onclick = async (e) => {
    const x = e.target.closest('[data-swap]'); if (x && ctx.live()) return sell(x);
    const g = e.target.closest('[data-collect]'); if (g && ctx.live()) return gather(g);
    const l = e.target.closest('[data-lp]'); if (l && ctx.live()) return topUp(l);
    const b = e.target.closest('[data-pay]'); if (!b || !ctx.live()) return;
    const id = b.dataset.pay, say = $(`#say-${id}`); b.disabled = true; say.className = 'say dim';
    try {
      say.textContent = 'Connect the treasury wallet'; w ||= await connect();
      for (;;) {
        say.textContent = 'Preparing the next batch';
        const p = await post('/api/treasury/payout', { wallet: w.address, round: id });
        if (p.done) break;
        say.textContent = `Approve ${p.batch.length} refund${p.batch.length > 1 ? 's' : ''} in your wallet${p.left ? `, ${p.left} after this` : ''}`;
        const r = await post('/api/treasury/submit', { id: p.id, tx: await w.signTx(p.tx) });
        if (r.status !== 'paid') { say.textContent = 'Solana is slow. Wait a minute, then press the button again. Nobody gets paid twice.'; b.disabled = false; return; }
      }
      toast('All refunds sent'); await draw();
    } catch (err) { say.className = 'say down'; say.textContent = why(err, 'That batch wasn’t sent.'); b.disabled = false; w = null; }
  };
  await draw();
}
