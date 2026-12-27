import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
process.env.NODE_ENV = 'test';
await import('./mock.js');
const { openPool, amm } = await import('./pool.js');
const require = createRequire(import.meta.url), w = require('@solana/web3.js'), T = require('@solana/spl-token');
const liq = await import('../lib/liquidity.js');
const K = () => w.Keypair.generate().publicKey, connection = new w.Connection('http://rpc.test', { fetch: (...a) => globalThis.fetch(...a) });

test('a top-up buys, adds to the pool and burns the pool tokens in one transaction', async () => {
  const mint = K(), owner = K(), { pool } = await openPool(mint);
  const t = await liq.topUp({ mint: String(mint), owner: String(owner), pump: 50_000, connection });
  assert.ok(t.spend <= 50_000 && t.spend > 49_900, String(t.spend));
  const calls = t.ixs.filter((x) => x.programId.equals(amm.programId)).map((x) => amm.coder.instruction.decode(x.data));
  assert.deepEqual(calls.map((c) => c.name), ['buyV2', 'deposit']);
  const burn = t.ixs.at(-1), b = T.decodeBurnInstruction(burn, T.TOKEN_2022_PROGRAM_ID);
  assert.ok(b.keys.mint.pubkey.equals(pool.lpMint)); assert.equal(String(b.data.amount), String(calls[1].data.lpTokenAmountOut), 'every pool token it gets is burned');
  assert.ok(Number(calls[0].data.maxQuoteAmountIn) + Number(calls[1].data.maxQuoteAmountIn) <= 50_000e6, 'can never spend more than was set aside');
  const m = new w.TransactionMessage({ payerKey: owner, recentBlockhash: String(K()), instructions: [w.ComputeBudgetProgram.setComputeUnitLimit({ units: 1 }), w.ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1 }), ...t.ixs] }).compileToLegacyMessage();
  assert.ok(m.serialize().length + 65 <= 1232, 'fits in one transaction');
});
test('one top-up never adds more than 5% of the pool', async () => {
  const mint = K(); await openPool(mint);
  const t = await liq.topUp({ mint: String(mint), owner: String(K()), pump: 5e6, connection });
  assert.ok(t.spend <= 300_000 && t.spend > 299_000, String(t.spend));
});
test('the plan holds up at any pool size', () => {
  for (let n = 0; n < 400; n++) {
    const base = BigInt(Math.floor(1e13 * (1 + Math.random() * 60))), quote = BigInt(Math.floor(1e10 * 10 ** (Math.random() * 4))), supply = BigInt(Math.floor(1e10 * 10 ** (Math.random() * 4)));
    const cost = (b) => (((quote * b) / (base - b) + 1n) * 10125n) / 10000n + 1n, budget = BigInt(Math.floor(Number(quote) * Math.random() * 0.05));
    const p = liq.plan({ base, quote, supply, budget, cost }); if (!p) continue;
    const left = base - p.buy, held = quote + cost(p.buy);
    assert.ok(p.spend <= budget); assert.ok((left * p.lp) / supply + 1n <= p.buy, 'bought enough coins to add'); assert.ok((held * p.lp) / supply <= p.maxQuote);
  }
  assert.equal(liq.plan({ base: 10n ** 15n, quote: 10n ** 12n, supply: 10n ** 12n, budget: 0n, cost: () => 5n }), null);
});
test('only fee payouts from our coins count, and dust does not open a pool', () => {
  const move = (source, destination, n) => ({ parsed: { type: 'transferChecked', info: { source, destination, tokenAmount: { amount: String(n) } } } });
  const tx = { blockTime: 5, transaction: { message: { instructions: [move('stranger', 'home', 9e6)] } }, meta: { err: null, innerInstructions: [{ instructions: [move('v1', 'home', 2e6), move('v1', 'creator', 2e6), move('v2', 'home', 1e6)] }] } };
  const coins = [{ mint: 'A', vault: 'v1' }, { mint: 'B', vault: 'v2' }, { mint: 'C', vault: 'v3' }];
  assert.deepEqual(liq.readFees(tx, coins, 'home'), [{ mint: 'A', pump: 2, at: 5000 }, { mint: 'B', pump: 1, at: 5000 }]);
  assert.deepEqual(liq.readFees({ ...tx, meta: { err: {} } }, coins, 'home'), []);
  const PUMP = 'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn', b = (mint, n) => ({ owner: 'pool', mint, uiTokenAmount: { uiAmountString: String(n) } });
  const open = (post, pre = []) => liq.opensPool({ meta: { err: null, preTokenBalances: pre, postTokenBalances: post } }, 'M', 'pool');
  assert.equal(open([b('M', 2e8), b(PUMP, 5e6)]), true); assert.equal(open([b('M', 1), b(PUMP, 1)]), false); assert.equal(open([b('M', 2e8), b(PUMP, 5e6)], [b('M', 2e8), b(PUMP, 5e6)]), false, 'an ordinary trade');
});
