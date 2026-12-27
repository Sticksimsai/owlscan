// The open token registry. Every profile is a message signed by the wallet that
// launched the coin, kept in an append-only log. Anyone can download the log and
// check the signatures themselves, so the data doesn't depend on trusting us.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { rpc } from './sources.js';

const { env } = process;
// On Render the disk is mounted at /data. Without a disk, a deploy would wipe
// submissions, so writing stays off rather than losing people's work.
export const DIR = env.DATA_DIR || (fs.existsSync('/data') ? '/data' : env.RENDER ? null : path.resolve('data'));
export const canWrite = () => Boolean(DIR);

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function decode58(s) {
  let n = 0n;
  for (const c of s) { const i = B58.indexOf(c); if (i < 0) return null; n = n * 58n + BigInt(i); }
  const hex = n.toString(16);
  const body = n ? Buffer.from(hex.length % 2 ? `0${hex}` : hex, 'hex') : Buffer.alloc(0);
  return Buffer.concat([Buffer.alloc(s.match(/^1*/)[0].length), body]);
}
export function verify(wallet, message, signature) {
  try {
    const raw = decode58(wallet), sig = Buffer.from(signature, 'base64');
    if (raw?.length !== 32 || sig.length !== 64) return false;
    const key = crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), raw]), format: 'der', type: 'spki' });
    return crypto.verify(null, Buffer.from(message), key, sig);
  } catch { return false; }
}

const HOSTS = { twitter: ['x.com', 'twitter.com'], telegram: ['t.me'], discord: ['discord.gg', 'discord.com'] };
export const FIELDS = ['description', 'logo', 'banner', 'website', 'twitter', 'telegram', 'discord'];
export function clean(input) {
  const out = {};
  for (const f of FIELDS) {
    const v = String(input?.[f] ?? '').replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ').trim();
    if (!v) continue;
    if (f === 'description') { if (v.length > 280) throw new Error('Keep the description under 280 characters.'); out[f] = v; continue; }
    // Accept what people actually type: @name, or a link without https://
    const short = /^@?(\w{1,32})$/.exec(v)?.[1];
    const full = short && f === 'twitter' ? `https://x.com/${short}` : short && f === 'telegram' ? `https://t.me/${short}` : /^[a-z][a-z\d+.-]*:/i.test(v) ? v : `https://${v}`;
    let u; try { u = new URL(full); } catch { throw new Error(`The ${f} link isn’t a valid URL.`); }
    if (u.protocol !== 'https:' || u.username || u.href.length > 300) throw new Error(`The ${f} link must start with https:// and be under 300 characters.`);
    if (HOSTS[f] && !HOSTS[f].includes(u.hostname.replace(/^www\./, ''))) throw new Error(`The ${f} link must be on ${HOSTS[f].join(' or ')}.`);
    out[f] = u.href;
  }
  return out;
}

export const profileMessage = (r) => [
  'Update a PumpScreener token profile', '', `Site: ${r.site}`, `Token: ${r.mint}`, `Wallet: ${r.wallet}`,
  ...FIELDS.map((f) => `${f}: ${r.profile[f] || '-'}`), `Issued: ${r.issuedAt}`, `Nonce: ${r.nonce}`, '',
  'Signing is free. It is not a transaction and cannot move funds.',
].join('\n');
const keyMessage = (r) => ['Create a PumpScreener API key', '', `Site: ${r.site}`, `Wallet: ${r.wallet}`, `Issued: ${r.issuedAt}`, `Nonce: ${r.nonce}`, '', 'This replaces any key you already have. Signing is free. It is not a transaction and cannot move funds.'].join('\n');

/* ---------- storage ---------- */
const profiles = new Map(); // mint -> record
const hidden = new Set();
const keys = new Map();     // sha256(key) -> wallet
const byWallet = new Map(); // wallet -> sha256(key)
const file = (n) => path.join(DIR, n);
const append = (n, rec) => fs.appendFileSync(file(n), `${JSON.stringify(rec)}\n`);
const clip = (r) => ({ kind: 'launch', mint: r.mint, wallet: r.wallet, name: r.name, symbol: r.symbol, uri: r.uri, tx: r.tx, profile: r.profile, issuedAt: new Date(r.at || r.issuedAt).toISOString() });
const newer = (r) => !(profiles.get(r.mint)?.issuedAt >= r.issuedAt);
const setKey = (wallet, hash) => { keys.delete(byWallet.get(wallet)); keys.set(hash, wallet); byWallet.set(wallet, hash); };
if (DIR) {
  fs.mkdirSync(DIR, { recursive: true });
  const read = (n, fn) => { if (fs.existsSync(file(n))) for (const l of fs.readFileSync(file(n), 'utf8').split('\n')) if (l) try { fn(JSON.parse(l)); } catch { /* a torn last line is skipped */ } };
  read('profiles.jsonl', (r) => { if (newer(r)) profiles.set(r.mint, r); });
  read('hidden.jsonl', (r) => (r.hidden ? hidden.add(r.mint) : hidden.delete(r.mint)));
  read('keys.jsonl', (r) => setKey(r.wallet, r.hash));
}

/* ---------- sign and submit ---------- */
const pending = new Map();
function hold(rec, kind, message) {
  for (const [n, p] of pending) if (p.until < Date.now()) pending.delete(n);
  if (pending.size > 5000) throw new Error('Too many people are signing right now. Try again in a minute.');
  pending.set(rec.nonce, { rec, kind, message, until: Date.now() + 10 * 60_000 });
  return { nonce: rec.nonce, message };
}
const stamp = () => ({ issuedAt: new Date().toISOString(), nonce: crypto.randomBytes(12).toString('hex') });
export function prepareProfile({ site, mint, wallet, profile }) {
  const rec = { site, mint, wallet, profile: clean(profile), ...stamp() };
  return hold(rec, 'profile', profileMessage(rec));
}
export function prepareKey({ site, wallet }) { const rec = { site, wallet, ...stamp() }; return hold(rec, 'key', keyMessage(rec)); }
export function submit(kind, nonce, signature) {
  const p = pending.get(String(nonce));
  if (!p || p.kind !== kind || p.until < Date.now()) throw new Error('This request expired. Start again.');
  if (!verify(p.rec.wallet, p.message, String(signature))) throw new Error('The signature doesn’t match this wallet.');
  pending.delete(nonce);
  if (kind === 'key') {
    const key = `ps_${crypto.randomBytes(24).toString('base64url')}`;
    const hash = crypto.createHash('sha256').update(key).digest('hex');
    append('keys.jsonl', { wallet: p.rec.wallet, hash, createdAt: p.rec.issuedAt });
    setKey(p.rec.wallet, hash);
    return { key };
  }
  const rec = { ...p.rec, signature };
  append('profiles.jsonl', rec);
  if (newer(rec)) profiles.set(rec.mint, rec);
  return view(rec);
}
export const keyOwner = (key) => (key ? keys.get(crypto.createHash('sha256').update(String(key)).digest('hex')) : null);
export function hide(mint, on) { append('hidden.jsonl', { mint, hidden: on, at: new Date().toISOString() }); on ? hidden.add(mint) : hidden.delete(mint); }

// A profile that came with a $100 launch. The launch transaction is its signature.
export function addLaunch(r) { const rec = clip(r); if (!newer(rec)) return; append('profiles.jsonl', rec); profiles.set(rec.mint, rec); }

/* ---------- read ---------- */
export const isHidden = (mint) => hidden.has(mint);
export const mentions = (f) => [...profiles.values()].some((r) => FIELDS.some((k) => r.profile[k]?.includes(f)));
const view = (r) => ({ mint: r.mint, ...Object.fromEntries(FIELDS.map((f) => [f, r.profile[f] || null])), verifiedBy: r.wallet, launchTx: r.tx || null, updatedAt: r.issuedAt });
export const profile = (mint) => (profiles.has(mint) && !hidden.has(mint) ? view(profiles.get(mint)) : null);
const visible = () => [...profiles.values()].filter((r) => !hidden.has(r.mint)).sort((a, b) => (a.issuedAt < b.issuedAt ? -1 : 1));
export const list = (since, limit) => visible().filter((r) => !since || r.issuedAt > since).slice(0, limit).map(view);
export const exportLog = () => visible().map((r) => JSON.stringify(r)).join('\n');
export const total = () => visible().length;

/* ---------- mirrors ---------- */
// A launch profile is proven by the chain: the transaction was signed by the wallet,
// created this mint, and carries a link whose hash matches the profile.
export async function verifyLaunch(r) {
  try {
    const p = r.profile;
    const json = JSON.stringify({ name: r.name, symbol: r.symbol, description: p.description || '', image: p.logo, banner: p.banner || '', website: p.website || '', twitter: p.twitter || '', telegram: p.telegram || '', discord: p.discord || '', showName: true });
    const hash = crypto.createHash('sha256').update(json).digest('hex').slice(0, 32);
    if (!r.uri.endsWith(`/m/${hash}`)) return false;
    const t = await rpc('getTransaction', [r.tx, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]);
    if (!t || t.meta.err) return false;
    const signed = new Set(t.transaction.message.accountKeys.filter((k) => k.signer).map((k) => k.pubkey));
    return signed.has(r.wallet) && signed.has(r.mint) && t.transaction.message.instructions.some((i) => i.programId === '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P' && i.data && decode58(i.data)?.includes(r.uri));
  } catch { return false; }
}
export async function importLaunches(text) {
  let added = 0;
  for (const line of text.split('\n')) {
    let r; try { r = JSON.parse(line); if (r.kind !== 'launch') continue; r.profile = clean(r.profile); } catch { continue; }
    if (!newer(r) || !await verifyLaunch(r)) continue;
    const rec = clip(r); if (DIR) append('profiles.jsonl', rec);
    profiles.set(r.mint, rec); added++;
  }
  return added;
}
// A mirror pulls another instance's log and re-checks every signature itself.
export function importLog(text) {
  let added = 0;
  for (const line of text.split('\n')) {
    let r; try { r = JSON.parse(line); if (r.kind === 'launch') continue; r.profile = clean(r.profile); } catch { continue; }
    if (!newer(r) || Date.parse(r.issuedAt) > Date.now() + 60_000 || !verify(r.wallet, profileMessage(r), r.signature)) continue;
    if (DIR) append('profiles.jsonl', r);
    profiles.set(r.mint, r); added++;
  }
  return added;
}
export function startMirror(url) {
  const pull = async () => {
    try { const res = await fetch(`${url.replace(/\/$/, '')}/v1/profiles/export`, { signal: AbortSignal.timeout(20_000) }); if (res.ok) { const text = await res.text(); await importLaunches(text); importLog(text); } }
    catch (e) { console.error('mirror sync failed:', e.message); }
  };
  pull(); setInterval(pull, 10 * 60_000).unref();
}
