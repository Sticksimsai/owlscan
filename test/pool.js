// Writes a graduated coin's PumpSwap pool to the mock chain. Tests only.
import { createRequire } from 'node:module';
import { chain } from './mock.js';
const require = createRequire(import.meta.url);
const w = require('@solana/web3.js'), S = require('@pump-fun/pump-swap-sdk'), P = require('@pump-fun/pump-sdk'), T = require('@solana/spl-token'), BN = require('bn.js');
const K = () => w.Keypair.generate().publicKey, T22 = T.TOKEN_2022_PROGRAM_ID, pumpKey = new w.PublicKey('pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn');
export const amm = S.OFFLINE_PUMP_AMM_PROGRAM;
const put = (k, data, owner) => chain.accounts.set(String(k), { data: [Buffer.from(data).toString('base64'), 'base64'], owner: String(owner), lamports: 1e9, executable: false, rentEpoch: 0 });

export async function openPool(mint, { base = 206_900_000n * 1_000_000n, quote = 6_000_000n * 1_000_000n, lp = 4_000_000_000_000n } = {}) {
  const key = P.canonicalPumpPoolPdaWithQuote(mint, pumpKey), many = (n) => Array.from({ length: n }, K), n = (x) => new BN(String(x));
  const ata = (m) => T.getAssociatedTokenAddressSync(m, key, true, T22);
  const pool = { poolBump: 255, index: 0, creator: P.pumpPoolAuthorityPda(mint), baseMint: mint, quoteMint: pumpKey, lpMint: S.lpMintPda(key), poolBaseTokenAccount: ata(mint), poolQuoteTokenAccount: ata(pumpKey), lpSupply: n(lp), coinCreator: P.feeSharingConfigPda(mint), isMayhemMode: false, isCashbackCoin: false, virtualQuoteReserves: n(0), creatorFeeBps: n(100), canEditCreatorFee: false, isHolderReward: false, protocolFees: n(0), creatorFees: n(0) };
  const pad = (b, size) => Buffer.concat([b, Buffer.alloc(Math.max(0, size - b.length))]);
  put(key, pad(await amm.coder.accounts.encode('pool', pool), 301), amm.programId);
  put(S.GLOBAL_CONFIG_PDA, await amm.coder.accounts.encode('globalConfig', { admin: K(), lpFeeBasisPoints: n(20), protocolFeeBasisPoints: n(5), disableFlags: 0, protocolFeeRecipients: many(8), coinCreatorFeeBasisPoints: n(5), adminSetCoinCreatorAuthority: K(), whitelistPda: K(), reservedFeeRecipient: K(), mayhemModeEnabled: false, reservedFeeRecipients: many(7), isCashbackEnabled: false, buybackFeeRecipients: many(8), buybackBasisPoints: n(5000), boostAuthority: K(), boostEnabled: false, creatorFeeConfigurable: true, maxConfigurableCreatorFeeBps: n(100) }), amm.programId);
  const mintData = Buffer.alloc(82); T.MintLayout.encode({ mintAuthorityOption: 0, mintAuthority: w.PublicKey.default, supply: 10n ** 15n, decimals: 6, isInitialized: true, freezeAuthorityOption: 0, freezeAuthority: w.PublicKey.default }, mintData);
  put(mint, mintData, T22); put(pumpKey, mintData, T22);
  for (const [m, amount] of [[mint, base], [pumpKey, quote]]) { const d = Buffer.alloc(165); T.AccountLayout.encode({ mint: m, owner: key, amount, delegateOption: 0, delegate: w.PublicKey.default, state: 1, isNativeOption: 0, isNative: 0n, delegatedAmount: 0n, closeAuthorityOption: 0, closeAuthority: w.PublicKey.default }, d); put(ata(m), d, T22); }
  return { key, pool, base, quote, lp };
}
