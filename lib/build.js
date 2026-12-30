// Build mode. A creator picks it at launch, it's part of the metadata the launch transaction signs, and
// it can't be changed later. Their half of the fees stays theirs after graduation, and they get a page to
// show what they're building. Everything on that page is a message signed by the launch wallet.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as reg from './registry.js';
import * as launch from './launch.js';
import * as src from './sources.js';
import { cached } from './http.js';
import * as games from './games.js';
import * as apps from './apps.js';

const bad = (m, status = 400) => Object.assign(new Error(m), { status });
export const STATES = ['planned', 'building', 'shipped'];
const STEPS = 12, PER_DAY = 10, PROOF = 'slopless.txt';
export const on = (mint) => Boolean(launch.isLive(mint) && launch.get(mint).build);

/* ---------- input ---------- */
const line = (v) => String(v ?? '').replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ').trim();
const text = (v) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/(?!\n)[\p{Cc}\p{Cf}\u2028\u2029]/gu, '').replace(/\n{3,}/g, '\n\n').trim();
const cap = (v, max, what) => { if (v.length > max) throw bad(`Keep ${what} under ${max} characters.`); return v; };
function url(v, what) {
  const s = line(v); if (!s) return '';
  let u; try { u = new URL(/^[a-z][a-z\d+.-]*:/i.test(s) ? s : `https://${s}`); } catch { throw bad(`The ${what} link isn’t valid.`); }
  if (u.protocol !== 'https:' || u.username || u.password || !u.hostname.includes('.') || u.href.length > 300) throw bad(`The ${what} link must start with https:// and be under 300 characters.`);
  return u.href;
}
export function repoOf(v) {
  const s = line(v); if (!s) return '';
  const m = /^(?:https:\/\/)?(?:www\.)?(?:github\.com\/)?([a-z\d](?:[a-z\d-]{0,38}))\/([\w.-]{1,100}?)(?:\.git)?\/?$/i.exec(s);
  if (!m || /^\.+$/.test(m[2])) throw bad('Add the repo as owner/name or a github.com link.');
  return `${m[1]}/${m[2]}`;
}
const project = (b) => ({
  summary: cap(line(b.summary), 280, 'the summary'), app: url(b.app, 'product'), repo: repoOf(b.repo),
  roadmap: (Array.isArray(b.roadmap) ? b.roadmap : []).slice(0, STEPS + 1).map((r) => ({ title: cap(line(r?.title), 100, 'each step'), state: STATES.includes(r?.state) ? r.state : 'planned' })).filter((r) => r.title),
});
const update = (b) => ({ title: cap(line(b.title), 100, 'the title'), body: cap(text(b.body), 1000, 'the update'), link: url(b.link, 'update') });

/* ---------- GitHub ---------- */
// Anyone can paste a famous repo. Only someone who can write to it can put the coin's address in a file there.
const github = (u, json) => fetch(u, { headers: { 'user-agent': 'slopless', ...(json ? { accept: 'application/vnd.github+json', ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) } : {}) }, signal: AbortSignal.timeout(8000) });
async function proven(repo, mint) {
  const r = await github(`https://raw.githubusercontent.com/${repo}/HEAD/${PROOF}`);
  if (r.status === 404) return false;
  if (!r.ok) throw new Error(`GitHub returned ${r.status}`);
  return (await r.text()).slice(0, 2000).split(/\s+/).includes(mint);
}
const commits = (repo, mint) => cached(`repo:${repo}:${mint}`, 20 * 60_000, async () => {
  if (!await proven(repo, mint)) return null;
  const r = await github(`https://api.github.com/repos/${repo}/commits?per_page=10`, true);
  if (!r.ok) throw new Error(`GitHub returned ${r.status}`);
  return (await r.json()).map((c) => ({ id: String(c.sha).slice(0, 7), text: line(String(c.commit?.message || '').split('\n')[0]).slice(0, 140), by: line(c.author?.login || c.commit?.author?.name).slice(0, 40), at: Date.parse(c.commit?.committer?.date) || null, url: `https://github.com/${repo}/commit/${String(c.sha).replace(/[^\da-f]/gi, '')}` }));
}, { maxStale: 24 * 3600e3 });

/* ---------- storage ---------- */
const projects = new Map(), updates = new Map(), apps_ = new Map(); // mint -> record, mint -> records newest first
const file = () => path.join(reg.DIR, 'build.jsonl');
function take(r) {
  if (r.kind === 'project') projects.set(r.mint, r);
  if (r.kind === 'update') updates.set(r.mint, [r, ...(updates.get(r.mint) || [])]);
  if (r.kind === 'app') apps_.set(r.mint, [r, ...(apps_.get(r.mint) || [])].slice(0, apps.KEEP));
  if (r.kind === 'remove') updates.set(r.mint, (updates.get(r.mint) || []).filter((u) => u.nonce !== r.data.id));
}
if (reg.canWrite() && fs.existsSync(file())) for (const l of fs.readFileSync(file(), 'utf8').split('\n')) if (l) try { take(JSON.parse(l)); } catch { /* torn last line */ }

/* ---------- sign and submit ---------- */
const FACE = {
  project: (d) => ['Update a project on Slopless', [`Summary: ${d.summary || '-'}`, `Product: ${d.app || '-'}`, `GitHub: ${d.repo || '-'}`, ...d.roadmap.map((r) => `${r.state}: ${r.title}`)]],
  update: (d) => ['Post a build update on Slopless', [`Title: ${d.title}`, `Link: ${d.link || '-'}`, `Text: ${d.body || '-'}`]],
  app: (d) => (d.hash ? ['Publish an app on Slopless', [`Name: ${d.title}`, `SHA-256 of the app: ${d.hash}`]] : ['Take an app down from Slopless', []]),
  remove: (d) => ['Remove a build update from Slopless', [`Update: ${d.id}`]],
};
const message = (r) => { const [head, rows] = FACE[r.kind](r.data); return [head, '', `Token: ${r.mint}`, `Wallet: ${r.wallet}`, `Issued: ${r.issuedAt}`, `Nonce: ${r.nonce}`, '', 'Signing is free. It is not a transaction and cannot move funds.', '', ...rows].join('\n'); };
const pending = new Map();
export async function prepare(b) {
  if (!reg.canWrite()) throw bad('This opens soon. Storage is still being set up.', 503);
  const mint = String(b.mint || ''), rec = launch.isLive(mint) && !reg.isHidden(mint) && launch.get(mint);
  if (!rec) throw bad('This coin wasn’t launched on Slopless.', 404);
  if (!rec.build) throw bad('This coin isn’t in Build mode. It can only be chosen at launch.');
  if (b.wallet !== rec.wallet) throw bad(`Only the wallet that launched this coin can do this (${rec.wallet.slice(0, 4)}…${rec.wallet.slice(-4)}).`, 403);
  if (!Object.hasOwn(FACE, b.kind)) throw bad('That request wasn’t valid.');
  let data, html = null;
  if (b.kind === 'app') {
    if (b.html == null) data = { hash: '', title: '' };
    else {
      html = apps.check(b.html); data = { title: cap(line(b.title), 60, 'the app’s name'), hash: apps.hashOf(html) }; if (!data.title) throw bad('Give the app a name.');
      if ((apps_.get(mint) || [])[0]?.data.hash === data.hash) throw bad('That version is already live.');
      // Held in memory until the wallet signs, one per coin, so nobody can fill the disk.
      for (const [n, p] of pending) if (p.html && (p.r.mint === mint || p.until < Date.now())) pending.delete(n);
      if ([...pending.values()].filter((p) => p.html).length >= 40) throw bad('Lots of apps are being published right now. Try again in a minute.', 503);
    }
  } else if (b.kind === 'project') {
    data = project(b);
    if (data.roadmap.length > STEPS) throw bad(`Keep the roadmap to ${STEPS} steps.`);
    if (data.repo && data.repo !== projects.get(mint)?.data.repo) {
      const ok = await proven(data.repo, mint).catch(() => { throw bad('GitHub isn’t responding. Try again in a minute.', 502); });
      if (!ok) throw bad(`We couldn’t find ${PROOF} with this coin’s address in ${data.repo}. Add it to a public repo first. GitHub can take five minutes to show it.`);
    }
  } else if (b.kind === 'update') {
    data = update(b); if (!data.title) throw bad('Give the update a title.');
    if ((updates.get(mint) || []).filter((u) => Date.parse(u.issuedAt) > Date.now() - 24 * 3600e3).length >= PER_DAY) throw bad(`You can post ${PER_DAY} updates a day. Try again tomorrow.`);
  } else {
    data = { id: String(b.id || '') }; if (!(updates.get(mint) || []).some((u) => u.nonce === data.id)) throw bad('That update isn’t there any more.', 404);
  }
  for (const [n, p] of pending) if (p.until < Date.now()) pending.delete(n);
  if (pending.size > 2000) throw bad('Too many people are signing right now. Try again in a minute.', 503);
  const r = { kind: b.kind, mint, wallet: rec.wallet, data, issuedAt: new Date().toISOString(), nonce: crypto.randomBytes(12).toString('hex') };
  pending.set(r.nonce, { r, html, message: message(r), until: Date.now() + 10 * 60_000 });
  return { nonce: r.nonce, message: message(r) };
}
export function submit({ nonce, signature }) {
  const p = pending.get(String(nonce)); if (!p || p.until < Date.now()) throw bad('This request expired. Start again.');
  if (!reg.verify(p.r.wallet, p.message, String(signature))) throw bad('The signature doesn’t match this wallet.');
  pending.delete(p.r.nonce);
  const rec = { ...p.r, signature: String(signature) };
  if (p.html) apps.save(p.html);
  const before = (apps_.get(rec.mint) || []).map((x) => x.data.hash);
  fs.appendFileSync(file(), `${JSON.stringify(rec)}\n`); take(rec);
  if (rec.kind === 'app') { const used = new Set([...apps_.values()].flat().map((x) => x.data.hash)); for (const h of before) if (h) apps.drop(h, used); }
  return { ok: true };
}

/* ---------- read ---------- */
export const app = (mint) => {
  const own = !reg.isHidden(mint) && launch.get(mint), g = own && games.game(own.game); if (g && !(apps_.get(mint) || [])[0]) return { title: g.title, at: own.at, game: own.game };
  const r = on(mint) && !reg.isHidden(mint) && (apps_.get(mint) || [])[0];
  return r && r.data.hash ? { title: r.data.title, at: Date.parse(r.issuedAt), hash: r.data.hash } : null;
};
export const appPage = (mint) => { const a = app(mint); if (a?.game) return games.game(a.game).html; const html = a && apps.read(a.hash); return html ? apps.wrap(html) : null; };
export const allApps = () => [...apps_.keys()].map((mint) => ({ mint, ...app(mint) })).filter((a) => a.hash).sort((a, b) => b.at - a.at).slice(0, 60);
export async function view(mint) {
  if (!on(mint)) { const live = app(mint); return { on: false, ...(live ? { live } : {}) }; }
  const p = projects.get(mint)?.data || null;
  let log = null, repo = p?.repo || null;
  // null means the proof file is gone, so the repo isn't shown as theirs any more. An error keeps the link and leaves the commits out.
  if (repo) try { log = await commits(repo, mint); if (!log) repo = null; } catch (e) { console.error('github', repo, e.message); }
  return {
    on: true, wallet: launch.get(mint).wallet, summary: p?.summary || null, app: p?.app || null, live: app(mint), repo, wanted: p?.repo || null, roadmap: p?.roadmap || [], commits: log || [],
    updates: (updates.get(mint) || []).slice(0, 50).map((u) => ({ id: u.nonce, at: Date.parse(u.issuedAt), ...u.data })),
  };
}
// For a builder's own app: does this wallet hold the coin?
export const holding = (mint, wallet) => cached(`holds:${mint}:${wallet}`, 15_000, async () => {
  const acc = await src.rpc('getTokenAccountsByOwner', [wallet, { mint }, { encoding: 'jsonParsed' }]);
  return acc.value.reduce((n, a) => n + (Number(a.account.data.parsed.info.tokenAmount.amount) || 0), 0) / 1e6; // every coin here has 6 decimals
}, { maxStale: 0 });
