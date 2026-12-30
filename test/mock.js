import crypto from 'node:crypto';
// Offline stand-in for the upstream APIs, using their real response shapes.
// Used only by `npm test` and `npm run dev:mock`. Never loaded in production.
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const rnd = (s) => { let x = s * 7919 + 17; return () => (x = (x * 48271) % 2147483647) / 2147483647; };
const id = (s, n = 44) => { const r = rnd(s + 1); return Array.from({ length: n }, () => B58[Math.floor(r() * 58)]).join(''); };
const stat = (r, v) => ({ priceChange: (r() - 0.42) * 60, holderChange: r() * 4, liquidityChange: r(), buyVolume: v * (0.4 + r() * 0.3), sellVolume: v * 0.45, buyOrganicVolume: v * r() * 0.2, sellOrganicVolume: v * 0.05, numBuys: Math.round(v / 90), numSells: Math.round(v / 110), numTraders: Math.round(v / 200), numNetBuyers: Math.round(v / 900) });
const PADS = ['pump.fun', 'stonkfun', 'letsbonk.fun', 'met-dbc', null];
export const make = (i, over = {}) => {
  const r = rnd(i + 3), v = 10 ** (3 + r() * 4), m = 10 ** (4 + r() * 4.5);
  return { id: id(i), name: `Test token ${i}`, symbol: `TEST${i}`, decimals: 6, dev: id(i + 9000), circSupply: 1e9, totalSupply: 1e9, tokenProgram: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', launchpad: PADS[i % 5] || undefined, holderCount: Math.round(m / 300), fdv: m, mcap: m, usdPrice: m / 1e9, liquidity: m * (0.02 + r() * 0.15), stats5m: stat(r, v / 90), stats1h: stat(r, v / 12), stats6h: stat(r, v / 3), stats24h: stat(r, v), firstPool: { id: id(i + 500), createdAt: new Date(Date.now() - r() * 3e8).toISOString() }, audit: { mintAuthorityDisabled: i % 11 !== 0, freezeAuthorityDisabled: true, topHoldersPercentage: 8 + r() * 30, devBalancePercentage: r() * 4, devMints: 1 + Math.floor(r() * 12), devMigrations: 1 }, organicScore: r() * 100, tags: [], isVerified: i % 9 === 0, createdAt: new Date().toISOString(), ...over };
};
export const LIST = Array.from({ length: 120 }, (_, i) => make(i));
const FRESH = Array.from({ length: 24 }, (_, i) => make(i + 200, { launchpad: PADS[i % 4], bondingCurve: (i * 17) % 100, mcap: 3000 + i * 1900, firstPool: { id: id(i + 700), createdAt: new Date(Date.now() - i * 41e3).toISOString() }, audit: { mintAuthorityDisabled: true, freezeAuthorityDisabled: true, devMints: i === 2 ? 900 : i, devMigrations: 0 } }));
const GRAD = Array.from({ length: 12 }, (_, i) => make(i + 300, { launchpad: 'pump.fun', graduatedPool: id(i + 800), graduatedAt: new Date(Date.now() - i * 33e5).toISOString() }));
const XSS = make(999, { name: '<img src=x onerror=alert(1)>', symbol: '<b>XSS', website: 'javascript:alert(1)' });
const SOLT = make(1000, { id: 'So11111111111111111111111111111111111111112', symbol: 'SOL', name: 'Wrapped SOL', usdPrice: 59.7, isVerified: true, liquidity: 5e8 });
const PUMPT = make(1001, { id: 'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn', symbol: 'PUMP', name: 'Pump', usdPrice: 0.002, isVerified: true, liquidity: 5e8 });
export const NVDA = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';
const ALL = [...LIST, ...FRESH, ...GRAD, XSS, SOLT, PUMPT, make(1002, { id: NVDA, symbol: 'NVDAx', name: 'NVIDIA xStock', usdPrice: 200, decimals: 8, isVerified: true })];
export const SIGNER = crypto.generateKeyPairSync('ed25519');
const enc58 = (b) => { let n = BigInt(`0x${b.toString('hex')}`), o = ''; while (n) { o = B58[Number(n % 58n)] + o; n /= 58n; } for (const x of b) { if (x) break; o = `1${o}`; } return o; };
export const DEV = enc58(SIGNER.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32));
LIST[1].dev = DEV;
export const TREASURER = crypto.generateKeyPairSync('ed25519');
export const WALLET = enc58(TREASURER.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)), MINT = LIST[1].id, SIGN = id(77, 88);
const LOCK = id(4001), POOL = id(4002);
export const down = new Set();
// Just enough chain to launch on: accounts by address, and a record of what was sent.
export const chain = { stock: {}, swapOut: null, swapLoss: 0, swapTx: () => '', treasury: null, sol: 42.7, pump: 1e6, history: new Map(), accounts: new Map(), sent: [], simError: null, status: { confirmationStatus: 'confirmed', err: null } };

const rpc = ({ method, params }) => {
  const v = (value) => ({ value });
  switch (method) {
    case 'getTokenLargestAccounts': return v(Array.from({ length: 20 }, (_, i) => ({ address: id(3000 + i), uiAmount: 2e8 / (i + 1.4) })));
    case 'getLatestBlockhash': return v({ blockhash: id(8123, 43), lastValidBlockHeight: 1 });
    case 'getSlot': return 1000;
    case 'simulateTransaction': return v({ err: chain.simError, logs: [], unitsConsumed: 210000, accounts: [{ lamports: 42.7e9 - 1.7e9 }] });
    case 'sendTransaction': chain.sent.push(params[0]); return 'ok';
    case 'getSignatureStatuses': return v([chain.status]);
    case 'getMultipleAccounts': if (params[1].encoding === 'base64') return { context: { slot: 2000 }, value: params[0].map((k) => (chain.accounts.has(k) ? { rentEpoch: 0, ...chain.accounts.get(k) } : null)) };
      return v(params[0].map((k) => {
      for (let i = 0; i < 20; i++) if (k === id(3000 + i)) return { owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', data: { parsed: { info: { owner: i === 0 ? POOL : i === 3 ? LOCK : i === 5 ? LIST[1].dev : id(3500 + i) } } } };
      return { owner: k === POOL ? 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA' : k === LOCK ? 'LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn' : '11111111111111111111111111111111' };
    }));
    case 'getAccountInfo': if (params[1]?.encoding === 'base64' && chain.accounts.has(params[0])) { const x = chain.accounts.get(params[0]); return { context: { slot: 2000 }, value: { rentEpoch: 0, ...x } }; }
      if (ALL.some((t) => t.id === params[0])) return v({ owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', data: { parsed: { type: 'mint', info: { supply: '1000000000000000', decimals: 6, mintAuthority: null, freezeAuthority: null } } } });
      return v({ owner: '11111111111111111111111111111111', executable: false, data: ['', 'base64'] });
    case 'getBalance': return v(params[0] === chain.treasury ? chain.sol * 1e9 : 42.7e9);
    case 'getTokenAccountsByOwner': if (params[1].mint && params[1].mint !== 'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn') { const n = chain.stock[params[1].mint]; return v(n ? [{ account: { data: { parsed: { info: { tokenAmount: { amount: String(n) } } } } } }] : []); } if (params[1].mint) return v([{ account: { data: { parsed: { info: { tokenAmount: { uiAmount: chain.pump } } } } } }]);
      return v(params[1].programId.startsWith('Tokenz') ? LIST.slice(0, 14).map((t, i) => ({ account: { data: { parsed: { info: { mint: t.id, tokenAmount: { uiAmount: 400 * (i + 1) / t.usdPrice / 10 } } } } } })) : [{ account: { data: { parsed: { info: { mint: id(5555), tokenAmount: { uiAmount: 1e6 } } } } } }]);
    case 'getSignaturesForAddress': if (params[1].commitment) return (chain.history.get(params[0]) || []).map((x) => ({ signature: x.sig, err: null })).reverse().filter((x, i, a) => !params[1].until || i < a.findIndex((y) => y.signature === params[1].until) || !a.some((y) => y.signature === params[1].until));
      return Array.from({ length: 25 }, (_, i) => ({ signature: i ? id(600 + i, 88) : SIGN, blockTime: Math.floor(Date.now() / 1000) - i * 300, err: i % 8 === 7 ? {} : null, slot: 486164721 - i * 700 }));
    case 'getTransaction': if (params[1].maxSupportedTransactionVersion !== 1) throw new Error('Transaction version (1) is not supported by the requesting client.');
      for (const list of chain.history.values()) { const x = list.find((y) => y.sig === params[0]); if (x) return x.tx; }
      return { slot: 486164721, blockTime: 1798281000, meta: { err: null, fee: 25000, preBalances: [5e9, 1e9], postBalances: [4e9, 2e9], preTokenBalances: [], postTokenBalances: [{ owner: WALLET, mint: MINT, uiTokenAmount: { uiAmountString: '125000' } }] }, transaction: { message: { accountKeys: [{ pubkey: WALLET, signer: true }, { pubkey: POOL }], instructions: [{ programId: 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA' }] } } };
  }
};
globalThis.fetch = (real => async (url, opt) => {
  const u = new URL(url);
  if (u.hostname === '127.0.0.1' || u.hostname === 'localhost') return real(url, opt);
  if ([...down].some((d) => u.hostname.includes(d))) return new Response('{}', { status: 429 });
  let out;
  if (u.hostname.endsWith('jup.ag')) {
    if (u.pathname.endsWith('/quote') && chain.swapOut) return new Response(JSON.stringify({ otherAmountThreshold: String(chain.swapOut) }));
    if (u.pathname.endsWith('/quote')) { const got = Math.floor(Number(u.searchParams.get('amount')) / 1e9 * (59.7 / 0.002) * 1e6 * (1 - chain.swapLoss)); out = { otherAmountThreshold: String(Math.floor(got * 0.99)), outAmount: String(got) }; return new Response(JSON.stringify(out)); }
    if (u.pathname.endsWith('/swap')) return new Response(JSON.stringify({ swapTransaction: chain.swapTx(JSON.parse(opt.body).userPublicKey) }));
    if (u.pathname.endsWith('/search')) { const q = u.searchParams.get('query'), s = q.split(','); out = ALL.filter((t) => s.includes(t.id) || t.symbol.toLowerCase().includes(q.toLowerCase())); }
    else if (u.pathname.endsWith('/recent')) out = [...FRESH, XSS]; else out = [...LIST, ...GRAD];
  } else if (u.hostname === 'api.geckoterminal.com') {
    if (u.pathname.includes('/simple/')) return new Response(JSON.stringify({ data: { attributes: { token_prices: { So11111111111111111111111111111111111111112: '61', pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn: '0.003', [NVDA]: '202' } } } }));
    if (/tokens\/\w+\/pools/.test(u.pathname)) { const t = ALL.find((x) => u.pathname.includes(x.id)); out = { data: t ? [{ attributes: { address: t.firstPool.id, name: `${t.symbol} / SOL 0.25%`, base_token_price_usd: String(t.usdPrice), quote_token_price_usd: '59.7', reserve_in_usd: String(t.liquidity), volume_usd: { h24: '90210' }, transactions: { h24: { buys: 40, sells: 30 } }, pool_created_at: new Date(Date.now() - 9e7).toISOString() }, relationships: { dex: { data: { id: 'pumpswap' } }, base_token: { data: { id: `solana_${t.id}` } } } }] : [] }; }
    else if (u.pathname.includes('ohlcv')) { const r = rnd(5); let p = 0.00004; const step = 3600; out = { data: { attributes: { ohlcv_list: Array.from({ length: 220 }, (_, i) => { const o = p; p *= 1 + (r() - 0.48) * 0.12; return [1798281000 - (220 - i) * step, o, Math.max(o, p) * 1.02, Math.min(o, p) * 0.98, p, r() * 9000]; }).reverse() } } }; }
    else out = { data: Array.from({ length: 30 }, (_, i) => ({ attributes: { block_timestamp: new Date(Date.now() - i * 22e3).toISOString(), tx_hash: id(600 + i, 88), tx_from_address: i === 4 ? LIST[1].dev : id(3600 + i), from_token_address: i % 3 ? 'So11111111111111111111111111111111111111112' : MINT, to_token_address: i % 3 ? MINT : 'So1', from_token_amount: '2.5', to_token_amount: '90210', price_from_in_usd: '0.00004', price_to_in_usd: '0.00004', volume_in_usd: String(20 + i * 13) } })) };
  }
  else if (u.hostname === 'api.dexscreener.com') out = [['So11111111111111111111111111111111111111112', '62', 9], ['pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn', '9', 1], ['pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn', '0.004', 5]].map(([address, priceUsd, usd]) => ({ baseToken: { address }, priceUsd, liquidity: { usd } }));
  else out = { jsonrpc: '2.0', id: '1', result: rpc(JSON.parse(opt.body)) };
  return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
})(globalThis.fetch);
