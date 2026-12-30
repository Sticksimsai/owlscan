// What a coin can be paired with. PUMP is the default. The rest are tokenized stocks and funds that
// Pump.fun lists as pairs (pump.fun/docs/custom-pairs). Copies with the same tickers exist, so the
// addresses here are what counts, never the names.
import { createRequire } from 'node:module';
import * as src from './sources.js';
import { cached } from './http.js';

const require = createRequire(import.meta.url);
// Each token's official icon, as Jupiter hosts it. If one won't load, pages show a drawing of ours.
const ICONS = 'https://static.datapi.jup.ag/token-icons/';
export const PAIRS = [
  { id: 'PUMP', symbol: 'PUMP', name: 'PUMP', mint: 'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn', icon: `${ICONS}e426066c7221bda4e28418128a96a2bf9075656abcc82c2955326acda605feec.webp` },
  { id: 'SPCX', symbol: 'SPCX', name: 'SpaceX', mint: 'SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb', issuer: 'Backpack', icon: `${ICONS}039b99d71bdc05b3771f9f6ad628367cf7a4bf1cde181a0a45684f3277bf56bb.webp` },
  { id: 'NVDA', symbol: 'NVDAx', name: 'Nvidia', mint: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh', issuer: 'xStocks', icon: `${ICONS}5550a81a36c9cce2af5d8b738bcf665c7b4da250a4652dd025107a5d6f0b9458.webp` },
  { id: 'SPY', symbol: 'SPYx', name: 'S&P 500', mint: 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W', issuer: 'xStocks', icon: `${ICONS}4d04cfdd8396f0c9274d49f135a458b7d4726cc098e3fc69bb3b4124eb24a2f2.webp` },
  { id: 'QQQ', symbol: 'QQQx', name: 'Nasdaq-100', mint: 'Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ', issuer: 'xStocks', icon: `${ICONS}187b77f0c508707d3842db094b5190868180bdd555ed84805abb477c1c76c341.webp` },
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
  for (const p of list) if (got[p.mint]) try { last.set(p.id, { usd: got[p.mint].usd * (got[p.mint].each ? (await ready(p.id)).multiplier : 1), at: Date.now() }); } catch { /* this one stays as it was */ }
  return true;
});
export async function rates(ids, maxAge = Infinity) {
  const want = [...new Set(ids)].filter((id) => id !== 'PUMP'), out = {};
  if (!want.length) return out;
  await fetchAll().catch(() => {});
  for (const id of want) { const x = last.get(id); if (!x || Date.now() - x.at > maxAge) throw new Error(`No price for ${pair(id).symbol}`); out[id] = x.usd; }
  return out;
}
export const lastRate = (id) => last.get(id)?.usd ?? null;
