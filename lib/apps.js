// Apps made in Studio (or anywhere else) and published to a Build mode coin.
// They're written by strangers, so they run in a locked box: no network, no forms, no storage, no
// parent page and no way to send a visitor somewhere else. The only thing an app can talk to is the
// page around it, which answers a short list of questions (public/appframe.js).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as reg from './registry.js';

const bad = (m, status = 400) => Object.assign(new Error(m), { status });
export const MAX = 600_000, KEEP = 5;
const CDN = 'https://cdnjs.cloudflare.com';
export const BOX = `sandbox allow-scripts allow-pointer-lock; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' ${CDN}; style-src 'unsafe-inline' ${CDN}; font-src data: ${CDN}; img-src data: blob:; media-src data: blob:; worker-src blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'; frame-ancestors 'self'; webrtc 'block'`;

const dir = () => { const d = path.join(reg.DIR, 'apps'); fs.mkdirSync(d, { recursive: true }); return d; };
const file = (hash) => (/^[0-9a-f]{64}$/.test(hash || '') ? path.join(dir(), `${hash}.html`) : null);
export const hashOf = (html) => crypto.createHash('sha256').update(html).digest('hex');
export function check(html) {
  if (typeof html !== 'string' || !/<\w/.test(html)) throw bad('That isn’t an HTML page.');
  if (Buffer.byteLength(html) > MAX) throw bad('Keep the app under 600 KB.');
  // Nothing typed into an app can leave it, but nobody should ever be asked for these.
  if (/(seed|recovery|secret|mnemonic)[\s_-]*(phrase|words)|private[\s_-]*key/i.test(html)) throw bad('Apps can’t mention recovery phrases or private keys. Take that out and publish again.');
  return html;
}
export function save(html) { const h = hashOf(html), f = file(h); if (!fs.existsSync(f)) fs.writeFileSync(f, html); return h; }
export const read = (hash) => { const f = file(hash); return f && fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null; };
export function drop(hash, used) { const f = file(hash); if (f && !used.has(hash)) fs.rmSync(f, { force: true }); }

// Apps get a small helper called `slopless`. Each call is a message to the page around the app.
const HELPER = `<script>(()=>{let n=0;const w={};const ask=(k,a)=>new Promise((y,x)=>{const i=++n;w[i]=[y,x];parent.postMessage({slopless:k,i,a},'*')});addEventListener('message',e=>{if(e.source!==parent||!e.data||!e.data.slopless)return;const p=w[e.data.i];if(!p)return;delete w[e.data.i];e.data.error?p[1](new Error(e.data.error)):p[0](e.data.value)});window.slopless=Object.freeze({coin:()=>ask('coin'),holder:m=>ask('holder',m),save:(k,v)=>ask('save',[k,v]),load:k=>ask('load',k),share:t=>ask('share',t)});const bad=m=>parent.postMessage({slopless:'error',a:String(m).slice(0,400)},'*');addEventListener('error',e=>bad(e.message+(e.lineno?' (line '+e.lineno+')':'')));addEventListener('unhandledrejection',e=>bad(e.reason&&e.reason.message||e.reason))})()</script>`;
export const wrap = (html) => (/<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + HELPER) : /<html[^>]*>/i.test(html) ? html.replace(/<html[^>]*>/i, (m) => `${m}<head>${HELPER}</head>`) : `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${HELPER}${html}`);
// Studio's preview is an empty page with the same rules. The draft is handed to it as a message, so it never touches the server.
// Nothing here may become a global, or an app that uses the same name would crash.
export const PREVIEW = `<!doctype html><meta charset="utf-8"><script>(()=>{const H=${JSON.stringify(HELPER).replace(/</g, '\\u003c')};addEventListener('message',e=>{if(e.source!==parent||!e.data||typeof e.data.html!=='string')return;let h=e.data.html;h=/<head[^>]*>/i.test(h)?h.replace(/<head[^>]*>/i,m=>m+H):'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+H+h;document.open();document.write(h);document.close()},{once:true});parent.postMessage({slopless:'ready'},'*')})()</script>`;
