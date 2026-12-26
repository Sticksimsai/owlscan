# Owlscan

An open-source Solana token screener with free token profiles that any app can use.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Sticksimsai/owlscan)

## Why

Showing a coin's logo and links shouldn't cost its dev money, and terminals shouldn't have to pay to read them. Here, the wallet that launched a coin signs its profile, and everyone can read it for free.

- **Verified by signature.** Only the launch wallet can publish, so nobody has to review requests.
- **Checkable.** The full log, signatures included, is a public download.
- **Hosted by anyone.** Set `MIRROR_URL` and your copy syncs every profile, checking each signature itself.

## API

```
GET /v1/tokens/:mint               chain facts and profile
GET /v1/tokens?mints=A,B           profiles for up to 100 mints
GET /v1/profiles?since=TIME        profiles changed since a time
GET /v1/profiles/export            signed log, one JSON object per line
```

60 requests a minute without a key, 600 with a free one. Create a key at `/developers` and send it as `x-api-key`.

The public API serves only the open registry and facts read from the chain. It does not pass on market data, because the feeds the website uses don't allow that.

## Run

```
npm install
npm start          # http://localhost:3000
npm run dev:mock   # offline, with made-up test data
npm test
```

| Variable | Use |
|---|---|
| `DATA_DIR` | Where the profile log is kept. Defaults to `/data` if that folder exists. On Render, without a disk there, submissions stay off. |
| `SOLANA_RPC_URL` | Your Solana RPC. Needed for holder lists. |
| `JUPITER_API_KEY` | Higher limits on the market feed. |
| `MIRROR_URL` | Another Owlscan to sync profiles from. |
| `ADMIN_TOKEN` | Lets you hide a profile: `POST /v1/admin/hide` with `{ "mint": "…" }`. |

A mirror proves each profile was signed by the wallet it names. It relies on the source instance for having checked that this wallet launched the coin.

## Credits

Market data on the website is powered by Jupiter (Metis). Charts, trades and pools are from GeckoTerminal. Charts are drawn with TradingView Lightweight Charts. If you run a copy, keep these credits visible and check each provider's terms for your own use.

MIT licensed.
