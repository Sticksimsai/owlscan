import { cached, fetchJson } from './http.js';

const env = process.env;
const JUP = 'https://api.jup.ag'; // works without a key at half the speed
const jupHeaders = env.JUPITER_API_KEY ? { 'x-api-key': env.JUPITER_API_KEY } : {};
const RPCS = [env.SOLANA_RPC_URL, 'https://api.mainnet-beta.solana.com', 'https://solana-rpc.publicnode.com'].filter(Boolean);

export const SOL = 'So11111111111111111111111111111111111111112';
const SYSTEM = '11111111111111111111111111111111';
const TOKEN_PROGRAMS = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'];

/* ---------- Jupiter: prices, holders, audit, organic volume ---------- */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Once it says we're asking too often, stop asking until it's ready again. `tries` is for things that can't use a backup.
let coolUntil = 0;
async function jupiter(source, path, { body, tries = 1 } = {}) {
  for (let n = 1; ; n++) {
    try {
      if (Date.now() < coolUntil) throw Object.assign(new Error(`${source} is cooling down`), { upstream: 429 });
      return await fetchJson(source, `${JUP}/${path}`, { headers: jupHeaders, body });
    } catch (e) {
      if (e.upstream !== 429) throw e;
      if (e.reset !== undefined) coolUntil = Math.min(Math.max(e.reset || 0, Date.now() + 2000), Date.now() + 20_000);
      if (n >= tries || env.NODE_ENV === 'test') { if (env.NODE_ENV === 'test') coolUntil = 0; throw e; }
      await wait(Math.max(500, coolUntil - Date.now()));
    }
  }
}
const jup = (path) => jupiter('market', `tokens/v2/${path}`);
export async function jupMints(mints) {
  const out = [];
  for (let i = 0; i < mints.length; i += 100) out.push(...await jup(`search?query=${mints.slice(i, i + 100).join(',')}`));
  return out;
}

// SOL and PUMP in dollars. Launches, refunds and the treasury all need these, so there are three places to get them.
const PUMP = 'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn', both = `${SOL},${PUMP}`;
const PRICES = [
  async () => { const l = await jupMints([SOL, PUMP]); return (m) => l.find((t) => t.id === m)?.usdPrice; },
  async () => { const p = (await gecko(`token_price/${both}`, 'simple/networks/solana')).data.attributes.token_prices; return (m) => p[m]; },
  async () => { const l = await fetchJson('prices', `https://api.dexscreener.com/tokens/v1/solana/${both}`); return (m) => l.filter((x) => x.baseToken?.address === m).sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))[0]?.priceUsd; },
];
let last = null; // for places that can't wait
export const lastUsd = () => last;
export const usdPrices = () => cached('usd', 20_000, async () => {
  for (const from of PRICES) {
    try { const of = await from(), sol = Number(of(SOL)), pump = Number(of(PUMP)); if (sol > 0 && pump > 0) return (last = { sol, pump }); } catch { /* try the next */ }
  }
  throw new Error('No price source answered');
});

// Dollar prices for any tokens. Each source fills in what the ones before it didn't have.
// Jupiter prices one displayed token, after any stock multiplier (`each`). The others price one raw token.
export async function tokenUsd(mints) {
  const out = {}, need = () => mints.filter((m) => !out[m]), put = (m, usd, each) => { if (Number(usd) > 0) out[m] = { usd: Number(usd), each }; };
  const from = [
    async (l) => { for (const t of await jupMints(l)) put(t.id, t.usdPrice, true); },
    async (l) => { const p = (await gecko(`token_price/${l.join(',')}`, 'simple/networks/solana')).data.attributes.token_prices; for (const m of l) put(m, p[m], false); },
    async (l) => { const x = await fetchJson('prices', `https://api.dexscreener.com/tokens/v1/solana/${l.join(',')}`); for (const m of l) put(m, x.filter((y) => y.baseToken?.address === m).sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))[0]?.priceUsd, false); },
  ];
  for (const ask of from) { const l = need(); if (!l.length) break; try { await ask(l); } catch { /* try the next */ } }
  return out;
}

// A swap, as a transaction for the wallet to sign.
export const swapFromSol = (owner, mint, lamports) => swap(owner, SOL, mint, lamports);
export async function swap(owner, from, to, amount) {
  const quote = await jupiter('swap', `swap/v1/quote?inputMint=${from}&outputMint=${to}&amount=${amount}&slippageBps=100`, { tries: 3 });
  const { swapTransaction } = await jupiter('swap', 'swap/v1/swap', { tries: 3, body: { quoteResponse: quote, userPublicKey: owner, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true, prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 1_000_000, priorityLevel: 'high' } } } });
  if (!swapTransaction) throw new Error('No swap returned');
  return { tx: swapTransaction, least: Number(quote.otherAmountThreshold) };
}

/* ---------- GeckoTerminal: candles, trades ---------- */
const gecko = (path, base = 'networks/solana') => fetchJson('charts', `https://api.geckoterminal.com/api/v2/${base}/${path}`);
export const pools = (mint) => cached(`gt:p:${mint}`, 90_000, async () => {
  const j = await gecko(`tokens/${mint}/pools?page=1`);
  return (j.data || []).map(({ attributes: a, relationships: r }) => {
    const isBase = r?.base_token?.data?.id === `solana_${mint}`;
    const [base, quote] = String(a.name || '').split(' / ');
    return {
      address: a.address, dex: r?.dex?.data?.id || 'unknown', base, quote: quote?.replace(/ [\d.]+%$/, ''), isBase,
      price: +(isBase ? a.base_token_price_usd : a.quote_token_price_usd) || null, liquidity: +a.reserve_in_usd || null, volume: +a.volume_usd?.h24 || 0,
      txns: (a.transactions?.h24?.buys || 0) + (a.transactions?.h24?.sells || 0), createdAt: Date.parse(a.pool_created_at) || null,
    };
  }).sort((x, y) => (y.liquidity || 0) - (x.liquidity || 0));
});
export const FRAMES = { '1m': ['minute', 1], '5m': ['minute', 5], '15m': ['minute', 15], '1h': ['hour', 1], '4h': ['hour', 4], '1d': ['day', 1] };
export const candles = (pool, mint, frame) => cached(`gt:c:${pool}:${mint}:${frame}`, frame === '1m' ? 20_000 : 60_000, async () => {
  const [unit, agg] = FRAMES[frame];
  const j = await gecko(`pools/${pool}/ohlcv/${unit}?aggregate=${agg}&limit=300&currency=usd&token=${mint}`);
  return (j.data?.attributes?.ohlcv_list || [])
    .map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }))
    .sort((a, b) => a.time - b.time).filter((c, i, a) => !i || c.time > a[i - 1].time);
});
export const trades = (pool, mint) => cached(`gt:t:${pool}:${mint}`, 30_000, async () => {
  const j = await gecko(`pools/${pool}/trades?token=${mint}`);
  return (j.data || []).map(({ attributes: a }) => {
    const buy = a.to_token_address === mint;
    return {
      time: Date.parse(a.block_timestamp), side: buy ? 'buy' : 'sell', wallet: a.tx_from_address, tx: a.tx_hash,
      amount: +(buy ? a.to_token_amount : a.from_token_amount), usd: +a.volume_in_usd,
      price: +(buy ? a.price_to_in_usd : a.price_from_in_usd),
    };
  });
});

/* ---------- Solana RPC: holders, wallets, transactions ---------- */
export async function rpc(method, params) {
  let last;
  for (const url of RPCS) {
    try {
      const j = await fetchJson('chain', url, { body: { jsonrpc: '2.0', id: 1, method, params } });
      if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code });
      return j.result;
    } catch (e) {
      // A clear no (it would fail, bad signature, bad request) is the answer. Asking someone else would only bury it.
      if ([-32002, -32003, -32602].includes(e.code)) throw e;
      last = e;
    }
  }
  throw last;
}

// Tries only the owner's own Solana link, since the public backups would hide a bad one.
// Mainnet's first block tells it apart from devnet. Never returns the link or its error text.
export const ownRpc = () => cached('ownrpc', 60_000, checkRpc);
async function checkRpc() {
  if (!env.SOLANA_RPC_URL) return 'missing';
  try {
    const j = await fetchJson('chain', env.SOLANA_RPC_URL, { body: { jsonrpc: '2.0', id: 1, method: 'getGenesisHash', params: [] } });
    return j.result === '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d' ? 'ok' : j.result ? 'not mainnet' : 'rejected';
  } catch (e) { return e.upstream ? `rejected (${e.upstream})` : 'no answer'; }
}

// Owner programs and authorities worth naming. Anything else that is not a
// plain wallet is shown as "Program account" rather than guessed at.
const KNOWN = {
  '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P': ['Pump.fun curve', 'pool'],
  'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA': ['PumpSwap pool', 'pool'],
  '5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1': ['Raydium AMM', 'pool'],
  'GpMZbSM2GgvTKHJirzeGfMFoaZ8UR2X7F4v8vHTvxFbL': ['Raydium CPMM', 'pool'],
  'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK': ['Raydium CLMM pool', 'pool'],
  'WLHv2UAZm6z4KyaaELi5pjdbJh6RESMva1Rnn8pJVVh': ['Raydium LaunchLab', 'pool'],
  'HLnpSz9h2S4hiLQ43rnSD9XkcUThA7B8hQMKmDaiTLcC': ['Meteora DAMM v2', 'pool'],
  'cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG': ['Meteora DAMM v2', 'pool'],
  'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo': ['Meteora DLMM pool', 'pool'],
  'dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN': ['Meteora curve', 'pool'],
  'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc': ['Orca pool', 'pool'],
  'strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m': ['Streamflow lock', 'lock'],
  'LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn': ['Jupiter Lock', 'lock'],
};

const accounts = async (keys) => (await rpc('getMultipleAccounts', [keys, { encoding: 'jsonParsed' }])).value;

export const holders = (mint, supply) => cached(`rpc:h:${mint}`, 45_000, async () => {
  const top = (await rpc('getTokenLargestAccounts', [mint])).value.filter((a) => a.uiAmount > 0);
  if (!top.length) return [];
  const owners = (await accounts(top.map((a) => a.address))).map((a) => a?.data?.parsed?.info?.owner);
  const known = [...new Set(owners.filter(Boolean))];
  const info = await accounts(known);
  const programOf = Object.fromEntries(known.map((k, i) => [k, info[i]?.owner || SYSTEM]));
  return top.map((a, i) => {
    const owner = owners[i];
    const tag = KNOWN[owner] || KNOWN[programOf[owner]] || (programOf[owner] && programOf[owner] !== SYSTEM ? ['Program account', 'program'] : null);
    return { rank: i + 1, owner, account: a.address, amount: a.uiAmount, pct: supply ? (a.uiAmount / supply) * 100 : null, label: tag?.[0] || null, kind: tag?.[1] || 'wallet' };
  });
});

export const accountKind = (address) => cached(`rpc:k:${address}`, 10 * 60_000, async () => {
  const a = (await rpc('getAccountInfo', [address, { encoding: 'jsonParsed' }])).value;
  if (a && TOKEN_PROGRAMS.includes(a.owner)) return a.data?.parsed?.type === 'mint' ? { kind: 'token' } : { kind: 'token-account', owner: a.data?.parsed?.info?.owner };
  return { kind: a?.executable ? 'program' : 'wallet' };
});

export const mintInfo = (mint) => cached(`rpc:m:${mint}`, 60_000, async () => {
  const a = (await rpc('getAccountInfo', [mint, { encoding: 'jsonParsed' }])).value;
  if (!TOKEN_PROGRAMS.includes(a?.owner) || a.data?.parsed?.type !== 'mint') return null;
  const i = a.data.parsed.info;
  return { supply: i.supply, decimals: i.decimals, mintAuthority: i.mintAuthority || null, freezeAuthority: i.freezeAuthority || null, program: a.owner === TOKEN_PROGRAMS[0] ? 'spl-token' : 'token-2022' };
});

export const walletHoldings = (address) => cached(`rpc:w:${address}`, 30_000, async () => {
  const [bal, ...sets] = await Promise.all([
    rpc('getBalance', [address]),
    ...TOKEN_PROGRAMS.map((programId) => rpc('getTokenAccountsByOwner', [address, { programId }, { encoding: 'jsonParsed' }])),
  ]);
  const byMint = new Map();
  for (const { account } of sets.flatMap((s) => s.value)) {
    const { mint, tokenAmount } = account.data.parsed.info;
    if (tokenAmount.uiAmount > 0) byMint.set(mint, (byMint.get(mint) || 0) + tokenAmount.uiAmount);
  }
  return { sol: bal.value / 1e9, tokens: [...byMint].map(([mint, amount]) => ({ mint, amount })), accounts: sets.reduce((n, s) => n + s.value.length, 0) };
});

export const signatures = (address, before) => cached(`rpc:s:${address}:${before || ''}`, 20_000, async () =>
  (await rpc('getSignaturesForAddress', [address, { limit: 25, ...(before ? { before } : {}) }]))
    .map((s) => ({ tx: s.signature, time: s.blockTime ? s.blockTime * 1000 : null, ok: !s.err, slot: s.slot })));

export const transaction = (sig) => cached(`rpc:tx:${sig}`, 60 * 60_000, async () => {
  const t = await rpc('getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 }]);
  if (!t) return null;
  const keys = t.transaction.message.accountKeys;
  const changes = [];
  keys.forEach((k, i) => {
    const d = (t.meta.postBalances[i] - t.meta.preBalances[i]) / 1e9;
    if (Math.abs(d) > 0.000001) changes.push({ owner: k.pubkey, mint: SOL, delta: d });
  });
  const tok = new Map();
  for (const [list, sign] of [[t.meta.preTokenBalances, -1], [t.meta.postTokenBalances, 1]]) {
    for (const b of list || []) {
      const id = `${b.owner}|${b.mint}`;
      tok.set(id, (tok.get(id) || 0) + sign * Number(b.uiTokenAmount.uiAmountString || 0));
    }
  }
  for (const [id, delta] of tok) if (Math.abs(delta) > 1e-9) { const [owner, mint] = id.split('|'); changes.push({ owner, mint, delta }); }
  return {
    tx: sig, time: t.blockTime ? t.blockTime * 1000 : null, slot: t.slot, ok: !t.meta.err, fee: t.meta.fee / 1e9,
    signers: keys.filter((k) => k.signer).map((k) => k.pubkey),
    programs: [...new Set(t.transaction.message.instructions.map((x) => x.programId))].map((id) => ({ id, label: KNOWN[id]?.[0] || null })),
    changes,
  };
});
