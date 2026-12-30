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
│   ├── index.ts                # express app, CORS, health check, Tala's webhook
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
│   ├── telegram-alerts.ts      # alerts through Tala
│   ├── cache.ts                # TTL cache with a stale fallback
│   ├── compute-budget.ts       # priority fee for direct deposits
│   └── errors.ts               # errors written for users
├── tala/                       # Tala, the Telegram group's bot: welcome check, anti-spam, answers, buys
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

## Safety Score, history and alerts

What users see is explained in the Docs: [Safety Score](https://www.hermesagg.xyz/docs/safety-score) and [Alerts](https://www.hermesagg.xyz/docs/alerts). How they work inside is in the team's private notes.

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
| `POST /api/alerts/telegram`, `GET /api/alerts/telegram/:token` | Telegram link through Tala |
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
