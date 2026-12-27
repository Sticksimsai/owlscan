# PumpScreener

Launch a Solana coin with its picture, banner and links already in place, then follow it live. Only coins launched here are listed.

## How a launch works

1. The dev fills in the coin and adds a picture and banner. Images are cropped in the browser.
2. The server builds one transaction: pay $100 in SOL to `FEE_WALLET`, create the coin on Pump.fun, and make the first buy if there is one. It is simulated on the real chain before anyone signs.
3. The dev signs. If any part fails, the whole transaction fails and no fee is taken.
4. The launch is written to disk before it is sent, so a restart can't lose a paid launch.

The dev's wallet is the Pump.fun creator and keeps the creator fees. The coin's metadata link contains a hash of its profile, so the launch transaction also signs the profile. Later edits are free and signed by the same wallet.

The very first launch with a first buy also creates a small lookup table (one extra signature). It is frozen, saved and reused by every later launch.

## Turn launches on

Launches stay off, and the button says so, until all three are set:

| Variable | Use |
|---|---|
| `FEE_WALLET` | The Solana address that receives the $100. An address only, never a private key. |
| `SOLANA_RPC_URL` | Your Solana RPC. |
| `DATA_DIR` or a disk at `/data` | Launches, profiles and images. Back this up. |

Optional:

| Variable | Use |
|---|---|
| `PUBLIC_URL` | The site's address, such as `https://yourdomain.com`. It goes into every coin's metadata permanently, so set it before the first launch and keep that domain. |
| `LAUNCH_PRICE_USD` | Defaults to 100. |
| `JUPITER_API_KEY` | Higher limits on the market feed. |
| `MIRROR_URL` | Another PumpScreener to sync profiles from. |
| `ADMIN_TOKEN` | Lets you hide a coin: `POST /v1/admin/hide` with `{ "mint": "…" }`. |

## API

```
GET /v1/tokens/:mint               chain facts and profile
GET /v1/tokens?mints=A,B           profiles for up to 100 mints
GET /v1/profiles?since=TIME        profiles changed since a time
GET /v1/profiles/export            signed log, one JSON object per line
```

60 requests a minute without a key, 600 with a free one from `/developers`. The API never passes on market data, because the feeds the website uses don't allow that.

## Run

```
npm install
npm start          # http://localhost:3000
npm run dev:mock   # offline, with made-up test data
npm test
```

## Credits

Market data is powered by Jupiter. Charts, trades and pools are from GeckoTerminal. Charts are drawn with TradingView Lightweight Charts. Keep the credits in the footer visible and check each provider's terms.

MIT licensed.
