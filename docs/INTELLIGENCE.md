# Solana activity and the globe

The owner's ask on 15 Dec 2026, from a brief and four globe references: show where Solana's activity is and how it moves, on an interactive globe, with Hermes's own judgement beside CoinGecko's data. Then: "I want the globe to also exist inside of the app, when users click details".

What shipped:

- `/intelligence` on the site (Solana activity), in the header, the footer and the sitemap.
- A globe in every route's Details: on the website's app and in the Android app.
- A Market data card on the admin's Data health.
- A Docs page, `/docs/intelligence`, with every formula.

## What it shows

Two layers, never mixed:

- **Stake.** The earth, each country raised and lit by its share of staked SOL. Every validator's stake comes from Solana's own vote accounts. Its gossip address is placed in a country with DB-IP's free country database. A staking route with its own validator list (SPL stake pools and Marinade) can show only its own validators, weighted by what its pool stakes with each.
- **Markets.** An abstract sphere: a ring per DEX, a bead per pool sized by liquidity, a line between two pools of the same pair. It is labelled abstract everywhere. No pool, wallet or person is placed at a location.

The brief's rule holds: Hermes never geolocates users or wallets. The only addresses placed are validators' public gossip addresses, read in memory and never stored.

## Data and storage

CoinGecko supplies data and Hermes works out the rest. Every row carries `observed` (CoinGecko) apart from `metrics` (Hermes).

| What | Where | Kept |
| --- | --- | --- |
| CoinGecko's pool and token figures, daily candles, Hermes's own liquidity readings | Memory | Dropped after 24 hours without a fresh read. Readings kept 25 hours |
| Tracked pool addresses with DEX, mints, why tracked, first and last seen | `activity_pools` | While tracked, then marked untracked |
| Every read: job, provider, status, asked, back, new, updated, refused, calls, error and its category | `ingestion_runs` | 30 days; the last 200 also in memory |
| Validator stake by country | Memory | An hour |
| DB-IP's country table (IPv4) | Memory | 30 days, re-read monthly |
| Tracking settings | `app_settings` (`solana_activity`) | Until changed |

CoinGecko's data never goes to `/v1`, MCP or webhooks, as for every other CoinGecko use (AGENTS.md).

## Which pools are tracked

Discovery picks pools, deduped by address, in this order, up to the cap:

1. Pools the admin added.
2. The deepest pools of every route token (wSOL, USDC, each staking token Hermes routes to) and of tokens the admin added, from $25,000 of liquidity.
3. Solana's top pools by 24-hour volume, from $100,000.
4. New pools (paid plans only), from $100,000.

Both tokens must have a CoinGecko coin id. On 15 Dec 2026 unlisted pools reported fake depth ("Stellar / USDC" $1.86B, "MONERO / USDC" $881M). Pools the admin left out never join. When a discovery returns nothing, the previous set stays.

## Schedules and budgets

Set by `COINGECKO_API_PLAN` and the key (`backend/src/services/solana-activity.ts`, `BUDGETS`):

| Plan | Pools | Pools and tokens read | Discovery | Top pool pages | New pools | Candle reads a minute | Gap between calls |
| --- | --- | --- | --- | --- | --- | --- | --- |
| pro (Analyst, the key on Render) | 150 | every 20 min | every 6 h | 10 | yes | 4 | 300 ms |
| demo | 30 | every 2 h | every 24 h | 3 | no | 1 | 2.5 s |
| keyless | off | | | | | | |

On pro that is about 800 to 1,000 calls a day of the Analyst plan's 500,000 a month. The free Analyst key lasts until 31 Dec 2026. After that the demo budget applies, or the page says Solana activity isn't available.

A tick runs every minute with one lock. A failed read waits longer each time, up to its own interval. A rate limit waits at least 2 minutes. Candles are read once per pool per UTC day, from 10 minutes after midnight.

Validators are read hourly. DB-IP's file is fetched for this month (last month if this month's isn't out yet).

## Formulas

`backend/src/services/solana-activity-metrics.ts`, tested in `solana-activity.test.ts`:

- Volume 24h: CoinGecko's rolling `h24`. Its change: the last full UTC day against the day before, from daily candles.
- Volume 7d and 30d: the sum of the last 7 or 30 full UTC days before the candles' read day, against the 7 or 30 before.
- A missing candle day counts as 0 when the pool existed, and unknown before it existed.
- A change needs both periods covered, and an earlier period at or above the growth floor: $25,000 (24h), $100,000 (7d), $250,000 (30d).
- A dataset change shows only when 50% or more of the pools cover it (`MIN_CHANGE_COVERAGE`).
- Liquidity change 24h: liquidity now against Hermes's reading within 90 minutes of 24 hours ago. There is no 7d or 30d liquidity change.
- Daily turnover: average daily window volume ÷ liquidity now.
- Activity trend: transactions in 6 hours × 4 ÷ transactions in 24 hours − 1.
- Buy share: buys ÷ (buys + sells).
- Top 5 share: the five deepest pools' liquidity ÷ all tracked liquidity.
- DEX concentration: the Herfindahl index of DEX liquidity shares, 0 to 10,000.
- Confidence: high from 90% coverage, partial from 50%, low below.
- A missing value is `null`, never 0. Nothing divides by zero.

## Endpoints

Public, read only, cached 60 seconds, every parameter validated:

- `GET /api/intelligence?window=24h|7d|30d&dex=&asset=`: the dashboard.
- `GET /api/intelligence/pools?window&dex&asset&sort=liquidity|volume|growth|new|turnover&limit=1..50&offset=0..500`
- `GET /api/intelligence/pools/:address?window`: one pool, its candles and today's readings.
- `GET /api/intelligence/stake?route=`: Solana's stake by country, and a route's.
- `GET /api/intelligence/route/:id?window`: a route's stake, and its token's markets.

Admin:

- `GET /api/admin/solana-activity` (viewer): health, jobs, budget, counts and the last 60 runs.
- `PUT /api/admin/solana-activity/config` (owner, audited): the tracking settings.
- `POST /api/admin/solana-activity/run` (operator, audited): `{ job: discovery | pools | assets | candles }`.

CoinGecko endpoints used:

- `/onchain/networks/solana/pools` (top by 24h volume)
- `/onchain/networks/solana/new_pools`
- `/onchain/networks/solana/tokens/{mint}/pools`
- `/onchain/networks/solana/pools/multi/{addresses}` (30 a call)
- `/onchain/networks/solana/tokens/multi/{addresses}`
- `/onchain/networks/solana/pools/{address}/ohlcv/day`
- `/coins/markets`

Megafilter is Analyst-only and not used.

## Settings

| Setting | Where | What |
| --- | --- | --- |
| `COINGECKO_API_KEY`, `COINGECKO_API_PLAN` | Render | The key and its plan. No key turns the markets layer off |
| `SOLANA_ACTIVITY=off` | Render | Turns tracking off without a deploy of code |
| `SOLANA_STAKE_RPC_URL` | Render | Where vote accounts and nodes are read. Default `api.mainnet-beta.solana.com` |
| `DBIP_COUNTRY_URL` | Render | A fixed URL for DB-IP's country file, if the monthly one moves |
| Tracking settings | Admin, Data health | On or off, pool cap, the two floors, tokens and pools to add, pools to leave out |

## Front end

- `frontend/components/intelligence/`: `globe-view.tsx` (globe.gl, lazily loaded, paused offscreen, no auto-spin with reduced motion), `flat-map.tsx` (the SVG fallback with no WebGL, Save-Data, or by choice), `globe-canvas.tsx` (the switch, zoom, reset and hover card), `explorer.tsx` (the page) and `route-globe.tsx` (Details).
- `frontend/public/geo/countries.json`: Natural Earth 110m plus small countries from 50m, 237 countries, 63 KB gzipped. Built by `frontend/scripts/countries-geo.mjs`, which also writes the Android copy.
- Android: `mobile/src/features/hermes/route-globe.tsx`, an orthographic SVG globe from d3-geo. JavaScript only, so it ships as an over-the-air update.

## Limits

- An IP's country is where a server is hosted, not who runs it. Jito's own validator is placed in Brazil (a LACNIC address), which puts 25% of Jito's stake there.
- IPv4 only. IPv6 gossip addresses count as unplaced.
- `pool_created_at` can reflect CoinGecko re-indexing a pool (SOL/USDC shows 1 May 2026).
- Pools outside the tracked dataset aren't counted.
