// Every coin launched here gets an address ending in "sLop". Solana addresses can't contain a
// lowercase l, so that's as close to "slop" as one can get.
// About 1 in 11 million addresses ends that way. The search runs in small slices so the site stays
// quick, and a few are kept ready. They live in memory only and are never written down.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { ed25519 } from '@noble/curves/ed25519';

const require = createRequire(import.meta.url);
export const ENDING = 'sLop';
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const L = 2n ** 252n + 27742317777372353535851937790883648493n, SPAN = 512, STOCK = 12;
const mod = (n) => ((n % L) + L) % L;
const num = (b) => BigInt(`0x${Buffer.from(b).reverse().toString('hex') || 0}`);
const le = (n) => Buffer.from(n.toString(16).padStart(64, '0'), 'hex').reverse();
const random = () => mod(num(crypto.randomBytes(64)));
const hash = (...p) => mod(num(crypto.createHash('sha512').update(Buffer.concat(p)).digest()));

let zig, from = 0n, steps = 0n;
function begin() {
  if (!zig) {
    zig = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(new URL('./slop.wasm', import.meta.url)))).exports;
    zig.table([...ENDING].reduce((n, c) => n * 58 + B58.indexOf(c), 0));
  }
  from = random(); steps = 0n;
  const p = ed25519.Point.BASE.multiply(from).toAffine();
  const mem = new Uint8Array(zig.memory.buffer, zig.at(), 64); mem.set(le(p.x), 0); mem.set(le(p.y), 32);
  zig.start();
}
const wrap = (a) => {
  const pub = Buffer.from(ed25519.Point.BASE.multiply(a).toBytes());
  return { address: require('bs58').encode(pub), pub, sign: (msg) => signWith(a, pub, msg) };
};
// One slice of work. Returns a finished key, or null.
function look(ms) {
  if (!zig || !from) begin();
  for (const end = performance.now() + ms; performance.now() < end;) {
    const hit = zig.step(), at = steps++;
    if (!hit) continue;
    const i = (hit - 1) >> 1, sign = (hit - 1) & 1, off = BigInt((i >> 1) + 1) * (i & 1 ? -1n : 1n);
    const a = mod(from + at * BigInt(2 * SPAN + 1) + off);
    from = 0n; // a fresh random start each time, so no two keys are related
    let key = wrap(a); if (key.pub[31] >> 7 !== sign) key = wrap(L - a);
    if (key.address.endsWith(ENDING)) return key;
    console.error('vanity: a find didn’t check out'); return null;
  }
  return null;
}
// A normal ed25519 signature, made from the key itself because there's no seed behind it.
function signWith(a, pub, msg) {
  const m = Buffer.from(msg), r = random(), R = Buffer.from(ed25519.Point.BASE.multiply(r).toBytes());
  const sig = Buffer.concat([R, le(mod(r + hash(R, pub, m) * a))]);
  if (!ed25519.verify(sig, m, pub)) throw new Error('vanity signature failed its own check');
  return sig;
}

const ready = [], waiting = []; let timer = null;
function run() {
  timer = null;
  if (!waiting.length && ready.length >= STOCK) return;
  const rush = waiting.length > 0, key = look(rush ? 12 : 4);
  if (key) waiting.length ? waiting.shift()(key) : ready.push(key);
  timer = setTimeout(run, rush ? 3 : 36); timer.unref?.();
}
export const stock = () => { if (!timer) run(); };
export const _test = { look };
export const count = () => ready.length;
// A key for one launch. It's gone from the stock whether or not that launch is signed.
export function take() {
  if (process.env.NODE_ENV === 'test') return Promise.resolve(wrap(random())); // tests launch a lot of coins
  const key = ready.shift();
  const got = key ? Promise.resolve(key) : new Promise((ok) => waiting.push(ok));
  stock(); return got;
}
