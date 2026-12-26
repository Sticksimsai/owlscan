// One token shape for every page, plus the safety checks.
const vol = (s) => (s?.buyVolume || 0) + (s?.sellVolume || 0);
const win = (s) => ({
  change: s?.priceChange ?? null, volume: vol(s), buys: s?.numBuys || 0, sells: s?.numSells || 0,
  buyVolume: s?.buyVolume || 0, sellVolume: s?.sellVolume || 0, traders: s?.numTraders || 0, netBuyers: s?.numNetBuyers || 0,
  holderChange: s?.holderChange ?? null, liquidityChange: s?.liquidityChange ?? null,
  organic: (s?.buyOrganicVolume || 0) + (s?.sellOrganicVolume || 0),
});
const http = (u) => (/^https?:\/\//i.test(u || '') ? u : null);

export function normalize(j) {
  const t = {
    mint: j.id, name: j.name || '', symbol: j.symbol || '', icon: http(j.icon), decimals: j.decimals,
    price: j.usdPrice ?? null, mcap: j.mcap ?? null, fdv: j.fdv ?? null, liquidity: j.liquidity ?? null,
    holders: j.holderCount ?? null, supply: j.totalSupply ?? null, circulating: j.circSupply ?? null,
    program: j.tokenProgram?.startsWith('Tokenz') ? 'Token-2022' : 'SPL Token',
    launchpad: j.launchpad || null, curve: j.bondingCurve ?? null,
    graduatedAt: j.graduatedAt ? Date.parse(j.graduatedAt) : null,
    createdAt: Date.parse(j.firstPool?.createdAt || j.createdAt) || null, pool: j.graduatedPool || j.firstPool?.id || null,
    dev: j.dev || null, verified: Boolean(j.isVerified), organicScore: j.organicScore ?? null,
    links: { website: http(j.website), twitter: http(j.twitter), telegram: http(j.telegram) },
    audit: {
      mintOff: j.audit?.mintAuthorityDisabled ?? null, freezeOff: j.audit?.freezeAuthorityDisabled ?? null,
      top: j.audit?.topHoldersPercentage ?? null, devHolds: j.audit?.devBalancePercentage ?? null,
      devMints: j.audit?.devMints ?? null, devGrads: j.audit?.devMigrations ?? null,
    },
    stats: { m5: win(j.stats5m), h1: win(j.stats1h), h6: win(j.stats6h), h24: win(j.stats24h) },
    quote: null, dex: null,
  };
  t.checks = checks(t);
  t.flags = t.checks.filter((c) => c.level === 'bad').length;
  return t;
}

export function checks(t) {
  const a = t.audit, out = [];
  const add = (id, level, label, detail) => out.push({ id, level, label, detail });
  const soft = t.verified ? 'warn' : 'bad'; // established tokens (USDC etc.) legitimately keep authorities
  if (a.mintOff != null) a.mintOff ? add('mint', 'ok', 'Supply is fixed', 'Mint authority is revoked') : add('mint', soft, 'Supply can grow', 'Mint authority is still active');
  if (a.freezeOff != null) a.freezeOff ? add('freeze', 'ok', 'Wallets can’t be frozen', 'Freeze authority is revoked') : add('freeze', soft, 'Wallets can be frozen', 'Freeze authority is still active');
  if (a.top != null) add('top', a.top > 50 ? soft : a.top > 25 ? 'warn' : 'ok', `Top holders own ${a.top.toFixed(1)}%`, 'Share held by the largest wallets');
  if (a.devHolds != null) add('dev', a.devHolds > 10 ? 'bad' : a.devHolds > 3 ? 'warn' : 'ok', `Dev holds ${a.devHolds.toFixed(2)}%`, 'Creator wallet balance');
  if (a.devMints != null) {
    const g = a.devGrads || 0;
    add('serial', a.devMints > 50 ? (g / a.devMints < 0.05 ? soft : 'warn') : a.devMints > 5 ? 'warn' : 'ok',
      a.devMints === 1 ? 'First token from this dev' : `Dev launched ${a.devMints.toLocaleString('en-US')} tokens`, `${g.toLocaleString('en-US')} graduated`);
  }
  if (t.mcap && t.liquidity != null) {
    const r = (t.liquidity / t.mcap) * 100;
    add('liq', r < 1 ? soft : r < 4 ? 'warn' : 'ok', `Liquidity is ${r < 10 ? r.toFixed(1) : Math.round(r)}% of market cap`, r < 4 ? 'Large sells will move the price hard' : 'Healthy depth for its size');
  }
  const h = t.stats.h24;
  if (h.volume > 5000) {
    const o = (h.organic / h.volume) * 100;
    add('organic', o < 5 ? 'warn' : 'ok', `${o < 10 ? o.toFixed(1) : Math.round(o)}% organic volume`, 'Volume Jupiter attributes to real traders, 24h');
  }
  return out;
}

export function mergePairs(t, pairs) {
  const mine = pairs.filter((p) => p.baseToken?.address === t.mint).sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0));
  const p = mine[0];
  if (!p) return t;
  t.quote = p.quoteToken?.symbol || null; t.dex = p.dexId; t.pool = p.pairAddress;
  t.banner = http(p.info?.header) || t.banner || null;
  t.links.website ||= http(p.info?.websites?.[0]?.url);
  for (const s of p.info?.socials || []) if (['twitter', 'telegram', 'discord'].includes(s.type)) t.links[s.type] ||= http(s.url);
  return t;
}
