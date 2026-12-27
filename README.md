# PumpScreener

Launch a Solana coin with its picture, banner and links already in place, then follow it live. Only coins launched here are listed.

## How a launch works

1. The dev fills in the coin and adds a picture and banner.
2. The server builds one transaction: $100 in SOL to the treasury, create the coin on Pump.fun paired with $PUMP at a 1% creator fee, and lock that fee 50/50 between the creator and the treasury. It is simulated on the real chain before anyone signs.
3. If any part fails, all of it fails and no fee is taken.

The very first launch also creates a small lookup table (one extra signature). It is frozen, saved and reused.

## How refunds work

- `lib/losses.js` holds all the maths. It is pure and tested.
- Trades of every coin launched here are read from the chain into `trades.jsonl`.
- Weeks close on Monday 00:00 UTC. Half the treasury is shared between wallets that ended the week down, by loss size, never more than the loss, nothing under $1.
- **You send them.** After a week closes, open `/payouts`, check the list, connect the treasury wallet and approve. The treasury's key is never on the server. A refund is written down before it is sent, so nobody is paid twice.

## After graduation

- The on-chain 50/50 split never changes. Only what the treasury does with its half does.
- Fees paid out to the treasury before a coin's PumpSwap pool opens go to refunds. Fees paid out after are set aside for that coin's pool (`fees.jsonl`, `graduated.jsonl`) and kept out of the refund pot.
- On `/payouts`, press **Add to pool**. One transaction buys the coin with about half, adds both sides to the pool and burns the pool tokens. It can't be undone. Top-ups are capped at 5% of the pool and refused if the price moves more than 2% (`lib/liquidity.js`, `liquidity.jsonl`).
- Fees only reach the treasury when someone presses **Pay out fees** on the coin's page.

Known limit: someone can fake a loss by trading between two of their own wallets. Look at the biggest wallets before you approve.

## Turn launches on

Launches stay off, and the button says so, until all three are set:

| Variable | Use |
|---|---|
| `TREASURY_WALLET` | The treasury's Solana address (`FEE_WALLET` also works). An address only, never a private key. It is locked into every coin's fee split, so it can't be changed for coins already launched. |
| `SOLANA_RPC_URL` | Your Solana RPC. Reading trades makes a lot of calls, so use a paid one. |
| `DATA_DIR` or a disk at `/data` | Launches, images, trades, weekly rounds and payouts. Back this up. |

Optional: `PUBLIC_URL` (set it before the first launch, it goes into every coin permanently), `LAUNCH_PRICE_USD` (100), `JUPITER_API_KEY`, `ADMIN_TOKEN` (hide a coin with `POST /v1/admin/hide`).

## Run

```
npm install
npm start          # http://localhost:3000
npm run dev:mock   # offline, with made-up test data
npm test
```

## Credits

Market data is powered by Jupiter. Charts and pools are from GeckoTerminal, drawn with TradingView Lightweight Charts. Keep the credits on the docs page and check each provider's terms.
