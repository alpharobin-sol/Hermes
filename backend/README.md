# Hermes API

The backend for Hermes, a non-custodial yield router on Solana.

It does two things:

- Serves live yield routes: APY, TVL, Safety Score and risk tier for each route in the registry.
- Builds unsigned deposit transactions. The user's wallet signs and sends them. Hermes never holds funds.

## Layout

```
src/
├── index.ts                    # starts the server, the rate refresh, history and alerts
├── api/
│   ├── index.ts                # express app, CORS, health check, Herald's webhook
│   ├── rate-limit.ts           # per-client and global rate limits
│   ├── yields.ts               # GET /api/yields
│   ├── deposit.ts              # quotes, builds and splits
│   ├── portfolio.ts            # GET /api/portfolio/:address
│   ├── withdraw.ts             # withdrawal quotes and builds
│   ├── move.ts                 # Reroute
│   ├── names.ts                # wallet names
│   └── alerts.ts               # alert sign-ups: web push, email, Telegram
├── registry/routes.ts          # every route: protocol, token, rate source, deposit status
├── services/
│   ├── rates.ts                # live rates from the chain and the protocols
│   ├── yields.ts               # joins the registry with live rates and Safety Scores
│   ├── safety.ts               # Safety Score: size, track record, outflows, exit, deductions
│   ├── exit-cost.ts            # what selling a staking token back to SOL loses against its pool value
│   ├── route-quotes.ts         # live quotes on every route at once
│   ├── deposit.ts              # quotes every path for a deposit and builds the best one
│   ├── stake-pool-deposit.ts   # direct SPL stake pool deposits (Jito)
│   ├── marinade-deposit.ts     # direct Marinade deposits
│   ├── kamino-deposit.ts       # Kamino Lend deposits, checked against an allow-list
│   ├── kamino-vault.ts         # Kamino vault deposits and withdrawals (Steakhouse USDC)
│   ├── jupiter-lend-deposit.ts # Jupiter Lend Earn deposits from Jupiter's deposit instruction
│   ├── project0.ts             # Project 0 rates, deposits and withdrawals, from the program's interface
│   ├── jupiter.ts              # Jupiter swap API client, one queue for every call
│   ├── split.ts                # a deposit spread across top rated routes
│   ├── sol-reserve.ts          # the SOL each route's first deposit needs beyond the amount
│   ├── withdraw.ts             # withdrawals from every route
│   ├── move.ts                 # Reroute: one swap, or a withdrawal then a deposit
│   ├── portfolio.ts            # what a wallet holds in each route and what it has earned
│   ├── names.ts                # SNS and AllDomains names
│   ├── db.ts                   # Postgres pool and tables (DATABASE_URL)
│   ├── history.ts              # Hermes's own rate history
│   ├── alerts.ts               # the alert checks and web push
│   ├── email.ts                # alert and confirmation emails (Resend)
│   ├── telegram-alerts.ts      # alerts through Herald
│   ├── cache.ts                # TTL cache with a stale fallback
│   ├── compute-budget.ts       # priority fee for direct deposits
│   └── errors.ts               # errors written for users
├── herald/                     # Herald, the Telegram group's moderator: welcome check, anti-spam, answers
├── config/runtime.ts           # SOLANA_NETWORK switch
└── utils/logger.ts
```

## Where the numbers come from

Live rates come from the chain or from the protocol itself, never from an aggregator where a live source exists.

| Routes | Source | Refresh |
| --- | --- | --- |
| Stake pool LSTs: JitoSOL, BNSOL, jupSOL, dSOL, hSOL, bbSOL, JSOL, bSOL | Each pool's account on chain. APY compounds the SOL per token now against an earlier epoch: the last epoch for Jito, Binance, JPool and BlazeStake, the last 10 epochs for the Sanctum-run pools, as each protocol's app shows. TVL is the SOL the pool holds, priced with Jupiter's SOL price. | 1 minute |
| mSOL | Marinade's 14-day APY for its liquid staking program, the figure its app shows, and the SOL staked through mSOL | 5 minutes |
| INF | Sanctum Infinity's pool account on chain. APY compounds INF's SOL value against Hermes's own reading 10 epochs back. Until Hermes has a day of history, DefiLlama's APY stands in and the route names it as the source. | 1 minute |
| Kamino Lend (SOL, USDC, USDT) | Kamino API, main market | 1 minute |
| Jupiter Lend (SOL, USDC, USDT) | Jupiter Lend API, its APR compounded as Jupiter's app shows it | 1 minute |
| Project 0 (USDC, USDT) | Each bank's account on chain: deposits and borrows from its shares, the lending rate it caches, compounded | 1 minute |
| Steakhouse USDC | Where the vault lends, from Kamino's vault API, each reserve's rate from its market, after the vault's fee | 1 minute |

If a source fails, its last good rates serve for up to 15 minutes (an hour for DefiLlama), then its routes drop out. The API never shows an estimate in place of a live number.

## Safety Score

Every route gets a score from 0 to 100: four parts from live data, up to 25 points each. Each part comes back with its points, what it measured and its source.

| Part | Measures | 0 points | 25 points | Source |
| --- | --- | --- | --- | --- |
| Size | Money in the route now (TVL) | $10M or less | $1B or more (log scale) | the route's rate source |
| Track record | How long the protocol has held deposits | new | 4 years or more | `trackedSince` in the registry: the first day DefiLlama recorded the protocol |
| Outflows | Largest fall in deposits within the last 30 days, in tokens so price moves don't count | 40% or more | 10% or less | Hermes's own history once it covers two weeks. Until then Kamino's history, or DefiLlama's pool history in SOL. |
| Exit, lending | Share of the reserve that can't be withdrawn right now: borrowed (Kamino), or borrowed or held back by the withdrawal limit (Jupiter Lend) | 100% | 90% or less | rate source |
| Exit, liquid staking | Price impact of selling 10,000 of the token for SOL | 5% or more | 1% or less | Jupiter quote |

The history behind the score refreshes in the background (outflows every hour, exit quotes every 30 minutes), so requests don't wait on it. Right after a restart, a request waits up to 12 seconds for it. A route with any part missing has `safety: null`. Jupiter Lend's history on DefiLlama has gaps, so outflows accept two weeks of data in the window and say how many days they saw. The score does not measure smart contract or depeg risk.

The risk tier follows the score: low at 80 and above, moderate from 60, high below. A route without a score gets its tier from TVL: low at $100M and above, moderate from $10M, high below. A lending reserve with 95% or more borrowed or held back is at least moderate, since withdrawals may have to wait.

## History

With `DATABASE_URL` set (Supabase Postgres in production, Session pooler string), Hermes records every route's APY, TVL, deposits in its own token, token value and withdrawable share every 10 minutes in `rate_snapshots`, and keeps 90 days. It feeds the Safety Score's outflows and INF's APY. It is never in the quote path, and if the database is down everything else keeps working. `GET /health` shows whether history is on and when it last recorded.

## Alerts

Three ways, the user's pick: web push on the device, email (Resend, confirmed by a link) or Telegram (through Herald). Each is offered only while it is set up (`GET /api/alerts/channels`). A sign-up stores the watched route ids and, for Portfolio's positions bell, the held route ids. Never the wallet.

Every 10 minutes the API checks watched and held routes against its history and sends at most one alert per device or address, route and kind a day: `apy-drop` (down 20% or more and at least half a point in a day), `better-route` (a top rated route for the same token paying a point more than a watched route, or half a point more than a held one), `depeg` (a staking token selling on Jupiter 1% or more below its pool value), `outflow` (15% or more of a route's deposits gone in a day), `exit-tight` (5% or less of a lending reserve withdrawable) and `left-top-rated` (Safety Score below 80). Email and Telegram bundle each check's changes into one message. Needs `DATABASE_URL`.

## Endpoints

| Endpoint | What it does |
| --- | --- |
| `GET /api/yields?token=SOL` | Routes Hermes can deposit into for one token, with APY, its window, TVL, `safety` (`{ score, parts, deductions }` or `null`), risk, `exitCost`, `solReserve` and `deposit` (`live` or `beta` on the API's network). `all=true` adds view-only routes |
| `POST /api/deposit/quotes` `{ token, amount, routeIds? }` | Quotes one amount on every direct route at once, and hands back the Jupiter swaps for the browser to quote |
| `POST /api/deposit/quote` `{ routeId, amount, slippageBps?, userPublicKey? }` | Quotes one route. A direct deposit is compared with a Jupiter swap and wins unless the swap leads by 0.01% or more. Lending quotes with a wallet return `setupCostSol`, the rent of a first deposit |
| `POST /api/deposit/build` `{ routeId, amount, userPublicKey, slippageBps? }` | The quote plus unsigned base64 transactions to sign and send in order |
| `POST /api/deposit/split` | Builds every part of a split across top rated routes |
| `GET /api/portfolio/:address` | What a wallet holds in each route, what it's worth and what it has earned. `?fresh=1` reads again |
| `POST /api/withdraw/quote`, `/build` | A withdrawal's quote, then its unsigned transactions |
| `POST /api/move/quote`, `/build`, `/finish` | Reroute: the quote, the first step, and the deposit of what the first step paid |
| `GET /api/names/:address` | The wallet's SNS or AllDomains name |
| `GET /api/alerts/channels` | Which alert channels are set up |
| `GET /api/alerts/key`, `POST /api/alerts/subscribe`, `/unsubscribe` | Web push |
| `POST /api/alerts/email/*` | Email sign-up, confirm and unsubscribe |
| `POST /api/alerts/telegram`, `GET /api/alerts/telegram/:token` | Telegram link through Herald |
| `GET /health` | Status, whether history records and when it last did |

Amounts are in UI units, such as `"1.5"` SOL.

## Run it

```bash
cp .env.example .env
npm install
npm run dev        # watch mode
npm run build && npm start
```

Set `SOLANA_NETWORK=devnet` to build deposits with test SOL. Yield data always comes from mainnet.

## Adding a route

1. Add it to `src/registry/routes.ts` with its rate source and an empty `deposit`.
2. Check the API's APY and TVL against the protocol's own app.
3. Follow `docs/INTEGRATIONS.md` before giving it a deposit status.
