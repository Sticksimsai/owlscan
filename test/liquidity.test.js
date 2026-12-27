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
  const mint = K(), owner = K(), boss = K(), { pool } = await openPool(mint);
  const t = await liq.topUp({ mint: String(mint), owner: String(owner), payer: String(boss), pump: 50_000, connection });
  assert.ok(t.spend <= 50_000 && t.spend > 49_900, String(t.spend));
  const calls = t.ixs.filter((x) => x.programId.equals(amm.programId)).map((x) => amm.coder.instruction.decode(x.data));
  assert.deepEqual(calls.map((c) => c.name), ['buyV2', 'deposit']);
  const burn = t.ixs.at(-1), b = T.decodeBurnInstruction(burn, T.TOKEN_2022_PROGRAM_ID);
  assert.ok(b.keys.mint.pubkey.equals(pool.lpMint)); assert.equal(String(b.data.amount), String(calls[1].data.lpTokenAmountOut), 'every pool token it gets is burned');
  assert.ok(Number(calls[0].data.maxQuoteAmountIn) + Number(calls[1].data.maxQuoteAmountIn) <= 50_000e6, 'can never spend more than was set aside');
  const m = new w.TransactionMessage({ payerKey: boss, recentBlockhash: String(K()), instructions: [w.ComputeBudgetProgram.setComputeUnitLimit({ units: 1 }), w.ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1 }), ...t.ixs] }).compileToLegacyMessage();
  assert.ok(m.serialize().length + 1 + 64 * m.header.numRequiredSignatures <= 1232, 'fits in one transaction');
});
test('one top-up never adds more than 5% of the pool', async () => {
  const mint = K(); await openPool(mint);
  const t = await liq.topUp({ mint: String(mint), owner: String(K()), payer: String(K()), pump: 5e6, connection });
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
test('fees are split by where they came from, not when they were collected', () => {
  const move = (source, destination, n) => ({ parsed: { type: 'transferChecked', info: { source, destination, tokenAmount: { amount: String(n) } } } }), at = { vault: 'v', pool: 'p' };
  const tx = { blockTime: 5, transaction: { message: { instructions: [move('stranger', 'home', 9e6)] } }, meta: { err: null, innerInstructions: [{ instructions: [move('p', 'v', 2e6), move('curve', 'v', 1e6), move('v', 'home', 3e6)] }] } };
  assert.deepEqual(liq.readFees(tx, at, 'home'), { fromPool: 2, out: 3, at: 5000 });
  assert.equal(liq.readFees({ ...tx, meta: { err: {} } }, at, 'home'), null); assert.equal(liq.readFees(tx, { vault: 'x', pool: 'y' }, 'home'), null);
  const e = (fromPool, out) => ({ fromPool, out });
  assert.deepEqual(liq.divide([e(0, 10), e(8, 7), e(10, 5)]), { pre: 13, post: 9, waiting: 0 });
  assert.deepEqual(liq.divide([e(12, 0), e(0, 8)]), { pre: 2, post: 6, waiting: 0 }, 'pool fees moved in one transaction and collected in the next');
  assert.deepEqual(liq.divide([e(6, 0)]), { pre: 0, post: 0, waiting: 6 }, 'nothing counts until it reaches the payout wallet');
});
