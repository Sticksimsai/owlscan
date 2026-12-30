// What a coin can be paired with. PUMP is the default. The rest are tokenized stocks and funds that
// Pump.fun lists as pairs (pump.fun/docs/custom-pairs). Copies with the same tickers exist, so the
// addresses here are what counts, never the names.
import { createRequire } from 'node:module';
import * as src from './sources.js';
import { cached } from './http.js';

const require = createRequire(import.meta.url);
export const PAIRS = [
  { id: 'PUMP', symbol: 'PUMP', name: 'PUMP', mint: 'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn' },
  { id: 'SPCX', symbol: 'SPCX', name: 'SpaceX', mint: 'SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb', issuer: 'Backpack' },
  { id: 'NVDA', symbol: 'NVDAx', name: 'Nvidia', mint: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh', issuer: 'xStocks' },
  { id: 'SPY', symbol: 'SPYx', name: 'S&P 500', mint: 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W', issuer: 'xStocks' },
  { id: 'QQQ', symbol: 'QQQx', name: 'Nasdaq-100', mint: 'Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ', issuer: 'xStocks' },
];
const BY = new Map(PAIRS.map((p) => [p.id, p]));
export const known = (id) => BY.has(id);
export const pair = (id) => BY.get(id) || PAIRS[0];

// Stock tokens can carry a multiplier for dividends and splits: one token on the chain counts as slightly
// more than one share. We count raw tokens everywhere and apply it only to the price.
export function multiplier(data, now = Date.now()) {
  for (let i = 166; i + 4 <= data.length;) {
    const type = data.readUInt16LE(i), size = data.readUInt16LE(i + 2), at = i + 4;
    if (!type) break;
    if (type === 25 && at + 56 <= data.length) { const m = data.readDoubleLE(at + (now / 1000 >= Number(data.readBigInt64LE(at + 40)) ? 48 : 32)); return m > 0 && Number.isFinite(m) ? m : 1; }
    i = at + size;
  }
  return 1;
}
// The pair as the chain has it: which token program it uses and how many decimals.
export const ready = (id) => cached(`pair:${pair(id).id}`, 10 * 60_000, async () => {
  const p = pair(id), a = (await src.rpc('getMultipleAccounts', [[p.mint], { encoding: 'base64' }])).value[0];
  if (!a) throw new Error(`${p.symbol} isn’t on the chain`);
  const data = Buffer.from(a.data[0], 'base64'), decimals = p.id === 'PUMP' ? 6 : data[44];
  if (!(decimals > 0 && decimals <= 12) || (p.id !== 'PUMP' && data[45] !== 1)) throw new Error(`${p.symbol} isn’t a token`);
  return { ...p, decimals, multiplier: multiplier(data), program: new (require('@solana/web3.js').PublicKey)(a.owner) };
});

// Dollars for one raw token of each stock. Keeps the last good price for when nobody answers.
const last = new Map(); // id -> { usd, at }
const fetchAll = () => cached('stocks', 30_000, async () => {
  const list = PAIRS.slice(1), got = await src.tokenUsd(list.map((p) => p.mint));
  for (const p of list) if (got[p.mint] > 0) try { last.set(p.id, { usd: got[p.mint] * (await ready(p.id)).multiplier, at: Date.now() }); } catch { /* this one stays as it was */ }
  return true;
});
export async function rates(ids, maxAge = Infinity) {
  const want = [...new Set(ids)].filter((id) => id !== 'PUMP'), out = {};
  if (!want.length) return out;
  await fetchAll().catch(() => {});
  for (const id of want) { const x = last.get(id); if (!x || Date.now() - x.at > maxAge) throw new Error(`No price for ${pair(id).symbol}`); out[id] = x.usd; }
  return out;
}
// Each token's own icon, as its issuer publishes it. Pages show a drawing of ours if there isn't one.
export const icons = () => cached('pairicons', 6 * 3600e3, async () => {
  const list = await src.jupMints(PAIRS.map((p) => p.mint)), out = {};
  for (const p of PAIRS) { const u = list.find((t) => t.id === p.mint)?.icon; if (/^https:\/\//.test(u || '')) out[p.id] = u; }
  return out;
}, { maxStale: 7 * 24 * 3600e3 }).catch(() => ({}));
export const lastRate = (id) => last.get(id)?.usd ?? null;
