# LiqRadar

**How close is your Solana perp to liquidation, and how likely is it to get there?**

LiqRadar is a read-only risk radar for perpetual futures on Solana. Pick a market, side, collateral, leverage and your venue's maintenance margin. It shows the liquidation price, the distance to it, and the **probability that price touches it within your time horizon**. It also stress-tests the position and tells you the highest leverage that keeps that probability under 1%, 5% or 10%.

Prices come from **Pyth, read directly from Solana accounts**. LiqRadar also checks the oracle itself: it flags feeds that are stale, have a wide confidence band, or diverge from where the same token actually trades on Solana DEX pools.

![LiqRadar screenshot](docs/screenshot.png)

> Built for the [Solana Perps & Prediction Markets hackathon](https://hackathons.solana.com/hackathons/perps-and-prediction-markets) (1–8 Dec 2026). Category: infrastructure / risk dashboards. All code in this repo was written during the hackathon window.

## Why it matters

Perp traders size positions by feel. Venues show a liquidation price but not *how likely* you are to reach it in the next day or week, given how the market is actually moving. LiqRadar answers that in one screen, before you open the trade and while it runs.

Liquidations are triggered by oracles, not by the chart a trader is looking at. Showing oracle freshness, confidence and divergence next to the position makes a hidden risk visible.

## Features

- **Live Pyth prices from Solana.** Decodes Pyth Receiver `PriceUpdateV2` accounts (Pyth push oracle, shard 0) fetched with one batched `getMultipleAccounts` call, and checks each account's feed id before trusting it.
- **Oracle health.** Shows each feed's age, confidence as a % of price, and divergence against the GeckoTerminal market price of the same token on Solana, with stale / wide-confidence / diverges flags.
- **Liquidation engine.** Equity ≤ maintenance margin × notional. Long `E·(1−1/L)/(1−m)`, short `E·(1+1/L)/(1+m)`.
- **Touch probability.** Driftless GBM with 7-day hourly realised volatility from the deepest Solana pool of each token; reflection principle `P = 2·(1 − N(|ln(B/S)| / σ√T))`.
- **Stress test.** PnL, equity and liquidation state at −30% to +30%.
- **Safe-leverage solver.** The highest leverage whose touch probability stays under 1%, 5% or 10%.
- **Watchlist + alerts.** Positions stay in your browser (localStorage). Browser notifications fire when price comes within your alert distance. You can share a watchlist as a link.
- **No wallet, no keys, no signatures.** Nothing leaves your browser except public price requests.

Markets: SOL, BTC, ETH, JUP, BONK, WIF.

## How Solana is used

- Prices are read from the **Pyth push oracle on Solana** (`pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT`). Each feed's account is the PDA of `[shard u16 LE, feed_id]`, and LiqRadar parses the account bytes itself in `public/data.js`.
- Volatility and the market cross-check come from **Solana DEX pools** (deepest pool per token via GeckoTerminal by CoinGecko).
- The screen shows the current Solana slot so you can see the data is live.

## Run it

Static site plus two small Cloudflare Pages Functions. There is no build step.

```bash
npm install
npx wrangler pages dev public          # http://localhost:8788
npm test                                # risk-engine and decoder unit tests
LIVE=1 npm test                         # also reads real Pyth accounts from mainnet
```

Deploy: `npx wrangler pages deploy public --project-name liqradar`. To use your own RPC (e.g. Helius), set `RPC_URL` in the Pages project's environment variables.

### Layout

```
public/index.html      UI
public/app.js          rendering, watchlist, alerts
public/risk.js         pure risk engine (liq price, vol, touch probability, safe leverage, oracle health)
public/data.js         Pyth PriceUpdateV2 decoder, Solana RPC + GeckoTerminal fetchers
functions/api/pyth.js  same-origin RPC proxy (public RPCs rate-limit browsers)
functions/api/ohlcv.js cached 7-day hourly closes
test/                  node:test unit tests
```

## Limits (read before trusting a number)

- Maintenance margin, fees, funding, borrow fees and partial-liquidation rules differ by venue and market. Enter your venue's maintenance margin and treat the output as an estimate.
- The probability model assumes no drift and normal returns. Crypto has fat tails and gaps, so read it as a lower bound.
- Some sponsored Pyth push-feed accounts update infrequently. Perp venues usually post fresher Pyth pull updates in the same transaction. When the on-chain account is stale, LiqRadar flags it and falls back to the market price for the risk numbers.
- Not financial advice.

## What was built during the hackathon

Everything in this repository: the risk engine, the Pyth account decoder, the oracle-health checks, the UI, watchlist and alerts, the Pages Functions, and the tests.

## License

MIT
