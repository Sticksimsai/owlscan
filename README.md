# Owlscan

Solana token screener with full token and wallet profiles.

- **Screener**: price, market cap, volume, liquidity, holders and traders over 5m, 1h, 6h and 24h, with launchpad, pair and range filters. Filters are kept in the URL.
- **Pulse**: new, heating up and graduated launches.
- **Token profile**: chart, labelled holders, trades, pools, dev history and safety checks.
- **Wallet profile**: portfolio value, holdings, transactions and tokens launched.
- **Transaction page**: who gained and lost what.

## Run

```
npm install
npm start          # live data on http://localhost:3000
npm run dev:mock   # offline, with made-up test data
npm test
```

## Environment variables

All optional. The site works without any of them.

| Name | What it adds |
|---|---|
| `SOLSCAN_API_KEY` | Every holder page, transfers, wallet labels, funding source. Solscan's terms need Level 2 or higher for a public site, and wallet labels also start at Level 2. |
| `SOLANA_RPC_URL` | A private RPC (Helius, Triton, etc.). Recommended: public RPCs often rate limit holder lists and wallets. |
| `JUPITER_API_KEY` | Higher limits on the main market feed. |

## Data sources

Jupiter Tokens API (prices, holder counts, audit), DexScreener (pools, socials), GeckoTerminal (candles, trades), Solana RPC (holders, wallets, transactions), Solscan Pro (optional). `/api/status` shows the health of each one.
