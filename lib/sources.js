import { cached, fetchJson } from './http.js';

const env = process.env;
const JUP = env.JUPITER_API_KEY ? 'https://api.jup.ag' : 'https://lite-api.jup.ag';
const jupHeaders = env.JUPITER_API_KEY ? { 'x-api-key': env.JUPITER_API_KEY } : {};
const RPCS = [env.SOLANA_RPC_URL, 'https://api.mainnet-beta.solana.com', 'https://solana-rpc.publicnode.com'].filter(Boolean);
export const hasSolscan = () => Boolean(env.SOLSCAN_API_KEY);

export const SOL = 'So11111111111111111111111111111111111111112';
const SYSTEM = '11111111111111111111111111111111';
const TOKEN_PROGRAMS = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'];

/* ---------- Jupiter: prices, holders, audit, organic volume ---------- */
// Jupiter rate limits bursts, so background feeds queue up with a gap between
// them. Lookups a visitor is waiting on skip the queue. A 429 is retried once.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const GAP = env.NODE_ENV === 'test' ? 0 : env.JUPITER_API_KEY ? 100 : 1200;
let nextSlot = 0;
async function jup(path, { feed = false, retry = true } = {}) {
  if (feed) {
    const at = Math.max(Date.now(), nextSlot);
    nextSlot = at + GAP;
    if (at > Date.now()) await wait(at - Date.now());
  }
  try { return await fetchJson('jupiter', `${JUP}/tokens/v2/${path}`, { headers: jupHeaders }); }
  catch (e) {
    if (e.status !== 429 || !retry || !GAP) throw e;
    await wait(2000);
    return jup(path, { feed, retry: false });
  }
}
export const jupCategory = (cat, interval, limit = 100) => jup(`${cat}/${interval}?limit=${limit}`, { feed: true });
export const jupRecent = () => jup('recent', { feed: true });
export const jupSearch = (q) => cached(`jup:s:${q}`, 20_000, () => jup(`search?query=${encodeURIComponent(q)}`));
export async function jupMints(mints) {
  const out = [];
  for (let i = 0; i < mints.length; i += 100) out.push(...await jup(`search?query=${mints.slice(i, i + 100).join(',')}`));
  return out;
}

/* ---------- DexScreener: pools, pairs, socials ---------- */
export const dexTokens = (mints) => fetchJson('dexscreener', `https://api.dexscreener.com/tokens/v1/solana/${mints.join(',')}`);
export const dexPools = (mint) => cached(`dex:p:${mint}`, 20_000, () =>
  fetchJson('dexscreener', `https://api.dexscreener.com/token-pairs/v1/solana/${mint}`));

/* ---------- GeckoTerminal: candles, trades ---------- */
const gecko = (path) => fetchJson('geckoterminal', `https://api.geckoterminal.com/api/v2/networks/solana/${path}`);
export const FRAMES = { '1m': ['minute', 1], '5m': ['minute', 5], '15m': ['minute', 15], '1h': ['hour', 1], '4h': ['hour', 4], '1d': ['day', 1] };
export const candles = (pool, mint, frame) => cached(`gt:c:${pool}:${mint}:${frame}`, frame === '1m' ? 20_000 : 60_000, async () => {
  const [unit, agg] = FRAMES[frame];
  const j = await gecko(`pools/${pool}/ohlcv/${unit}?aggregate=${agg}&limit=300&currency=usd&token=${mint}`);
  return (j.data?.attributes?.ohlcv_list || [])
    .map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }))
    .sort((a, b) => a.time - b.time).filter((c, i, a) => !i || c.time > a[i - 1].time);
});
export const trades = (pool, mint) => cached(`gt:t:${pool}:${mint}`, 15_000, async () => {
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
  for (const [i, url] of RPCS.entries()) {
    try {
      const j = await fetchJson(i === 0 && env.SOLANA_RPC_URL ? 'rpc' : 'public rpc', url, { body: { jsonrpc: '2.0', id: 1, method, params } });
      if (j.error) throw new Error(j.error.message);
      return j.result;
    } catch (e) { last = e; }
  }
  throw last;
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
  const t = await rpc('getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }]);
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

/* ---------- Solscan Pro (optional): labels, full holders, transfers ---------- */
const solscan = (path, params, ttl = 60_000) => {
  const q = new URLSearchParams(params).toString();
  return cached(`ss:${path}?${q}`, ttl, async () => {
    const j = await fetchJson('solscan', `https://pro-api.solscan.io/v2.0/${path}?${q}`, { headers: { token: env.SOLSCAN_API_KEY } });
    if (!j.success) throw new Error(j.errors?.message || 'solscan error');
    return j;
  });
};
export const ssHolders = async (mint, page) => (await solscan('token/holders', { address: mint, page, page_size: 40 })).data;
export const ssTokenMeta = async (mint) => (await solscan('token/meta', { address: mint }, 10 * 60_000)).data;
export const ssAccountMeta = async (address) => (await solscan('account/metadata', { address }, 60 * 60_000)).data;
export const ssPortfolio = async (address) => (await solscan('account/portfolio', { address, exclude_low_score_tokens: true })).data;
export const ssTransfers = async (kind, address, page) => {
  const j = await solscan(`${kind}/transfer`, { address, page, page_size: 40, exclude_amount_zero: true }, 20_000);
  return (j.data || []).map((t) => ({
    tx: t.trans_id, time: t.block_time * 1000, from: t.from_address, to: t.to_address, mint: t.token_address,
    amount: t.amount / 10 ** t.token_decimals, type: String(t.activity_type || '').replace(/^ACTIVITY_(SPL_)?/, '').toLowerCase().replaceAll('_', ' '), flow: t.flow || null,
  }));
};
