<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="frontend/public/brand/hermes-wordmark-dark.svg">
  <img src="frontend/public/brand/hermes-wordmark-light.svg" alt="Hermes" width="260">
</picture>

### Your guide to Solana yield. Live rates side by side, a Route score on every route, and a deposit you sign in your own wallet.

[hermesagg.xyz](https://www.hermesagg.xyz) · [App](https://www.hermesagg.xyz/app) · [Routes](https://www.hermesagg.xyz/routes) · [Docs](https://www.hermesagg.xyz/docs) · [@Hermes_agg](https://x.com/Hermes_agg) · [Telegram](https://t.me/+I2pSaIdIykgwMDQ0)

**Mainnet beta on Solana:** real funds, capped per deposit · SOL and USDC · non-custodial · no Hermes fee today

</div>

![Hermes: your guide to Solana yield](.github/assets/readme-home.jpg)

---

Solana yield is spread across dozens of protocols, each with its own app and its own rate. Hermes reads the live rates from the chain and from each protocol, shows them side by side, and rates every route with a Route score built from live data. Pick a route and Hermes builds the deposit. Your wallet signs it, and the money goes straight to the protocol. It never passes through Hermes.

A swap aggregator finds the best route for a trade. Hermes does the same for Solana yield, and tells you how far to trust each route.

## How it works

| Step | What happens |
| --- | --- |
| **1. Compare** | Every route for your token, with its live APY, side by side. The app opens on Top rated: routes with a Route score of 80 or more. |
| **2. Rate** | Each route's Route score, part by part, with what it measured and where the data came from. |
| **3. Quote** | Type an amount and every route quotes it live, entry and exit costs taken off, over a month, six months or a year. |
| **4. Deposit** | Hermes builds the transaction, checks it and simulates it. Your wallet signs. |
| **5. Watch** | Portfolio tracks what you hold and earn. Alerts tell you when a rate drops or a better route appears, and Reroute moves you in signed steps. |

![The app: every SOL route with its live APY and Route score, and one route's score part by part](.github/assets/readme-app.jpg)

## What works today

| Feature | Status | What it does |
| --- | --- | --- |
| **Live rates** | Live | APY and deposits for every route, read from the chain or the protocol every minute. A route whose source fails drops out. Nothing is estimated. |
| **Route score** | Live | 0 to 100 from size, track record, 30-day outflows and exit, less deductions for validator concentration and recent hacks. Every part names its source. |
| **Top rated** | Live | The first screen: routes scoring 80 or more, with no lending reserve nearly all borrowed. A toggle shows every route. |
| **Live quotes** | Live | Every route quotes your amount at once, after entry and exit costs, over 1 month, 6 months or 1 year. Best after costs marks the one that leaves the most. |
| **Match** | Live | Three questions (risk, time, how fast you need the money back) rank the routes that fit. |
| **Deposits** | Beta | Staking tokens through the protocol directly or Jupiter, whichever gives more. Lending through Kamino, Jupiter Lend and Project 0. Capped per deposit. |
| **Split** | Beta | One deposit spread across two or three top rated routes, signed in one approval. |
| **Portfolio** | Live | What the connected wallet holds in each route, what it's worth and what it has earned. |
| **Withdraw** | Beta | Out of any position from Portfolio, simulated before you sign. |
| **Reroute** | Beta | When a top rated route pays more, Hermes proposes the move with its cost and the days to earn it back. You sign each step. |
| **Alerts** | Live | On your device, by email or on Telegram: a rate drop, a better route, a depeg, deposits leaving, a reserve nearly all borrowed, a score below 80. |
| **Route pages** | Live | A page per route, such as [JitoSOL APY today](https://www.hermesagg.xyz/routes/jitosol), with its live APY, score and what can go wrong. |
| **Tala** | Live | [@TalaisHermesbot](https://t.me/TalaisHermesbot), the Telegram group's moderator, the buys feed and the alerts sender. |

## Routes

Hermes routes to these protocols. A route shows only while its live rate loads, and takes deposits only after it passes the [integration gate](docs/INTEGRATIONS.md).

| Route | You hold | Type | Deposit |
| --- | --- | --- | --- |
| Jito | JitoSOL | Liquid staking | Jito's stake pool or Jupiter, whichever gives more |
| Marinade | mSOL | Liquid staking | Marinade's program or Jupiter, whichever gives more |
| Sanctum Infinity | INF | Liquid staking | Jupiter |
| Jupiter, Helius | jupSOL, hSOL | Liquid staking | Jupiter |
| Kamino Lend | A position in your own Kamino account | Lending: SOL, USDC | Kamino's transaction API, checked and simulated |
| Jupiter Lend | jlWSOL, jlUSDC | Lending: SOL, USDC | Jupiter Lend's deposit instruction |
| Project 0 (formerly marginfi) | A position in your own Project 0 account | Lending: USDC | Built by Hermes from the program's interface |

Hermes no longer offers Binance (BNSOL), Drift (dSOL), Bybit (bbSOL), JPool (JSOL), BlazeStake (bSOL), the Steakhouse USDC vault or any USDT route (12 Dec 2026). Anyone holding one still sees it in Portfolio, with Withdraw.

Live APYs, scores and deposits: [hermesagg.xyz/routes](https://www.hermesagg.xyz/routes).

![A route page: JitoSOL APY today, with its Route score, deposits and exit cost](.github/assets/readme-route.jpg)

## Route score

| Part | Points | Measures |
| --- | --- | --- |
| Size | 25 | Deposits in the route now |
| Track record | 25 | How long the protocol has held deposits |
| Outflows | 25 | The largest fall in deposits in the last 30 days, counted in tokens so a price drop doesn't read as a run |
| Exit | 25 | Lending: how much of the reserve is borrowed. Liquid staking: what a 10,000-token sale returns against the token's value in its pool, so a depeg counts |
| Validator spread | Up to −10 | One validator holding most of a stake pool's stake |
| Incidents | Up to −25 | A hack on the protocol or its team in the last year, from DefiLlama's hacks list |

Risk follows the score: low from 80, moderate from 60. The score reads live data. It doesn't cover smart contract bugs or a sudden depeg, and the app says so before you sign. Code: [`backend/src/services/safety.ts`](backend/src/services/safety.ts).

## Non-custodial by design

- **Hermes holds nothing.** The API builds unsigned transactions. Your wallet signs and sends them.
- **No keys.** Hermes never asks for or handles a private key or seed phrase.
- **Every transaction is checked before you sign.** Only the programs a deposit needs, you as the only signer, no stray transfers or approvals.
- **Simulated first.** A deposit or withdrawal that would fail stops before your wallet sees it. The app shows the SOL for fees and any account rent before you sign.
- **Beta caps.** 50 SOL or 10,000 USDC per deposit.

More in [SECURITY.md](SECURITY.md).

## Architecture

```mermaid
flowchart LR
  W(["Your wallet"]) -->|"signs and sends"| S[("Solana")]
  A["App: Next.js on Vercel"] -->|"unsigned transaction"| W
  A <-->|"routes, scores, quotes"| API["API: Express on Render"]
  API <-->|"accounts, simulation"| S
  API <-->|"rates, quotes, builds"| P["Protocol APIs: Jupiter, Kamino, Marinade"]
  API <-->|"rate history"| DB[("Postgres on Supabase")]
  API -->|"alerts"| N["Web push, email, Telegram"]
```

```
hermes/
├── frontend/           Next.js app → Vercel (root: frontend)
│   ├── app/(site)/     landing page and route pages
│   ├── app/(app)/      the app: routes, Portfolio, Settings, Docs
│   ├── components/     site and app components
│   └── lib/            API clients, route words, transaction sending
├── backend/            Express API → Render (root: backend)
│   ├── src/api/        endpoints and rate limits
│   ├── src/registry/   every route, its rate source and deposit status
│   ├── src/services/   rates, Route score, quotes, deposits, withdrawals, Reroute, Portfolio, alerts
│   └── src/tala/       Tala, the Telegram bot
├── docs/               vision and the integration gate
├── design-system/      the brand book, tokens and component cards
├── .github/            CI, issue and pull request templates, README images
├── render.yaml         Render blueprint for the API
└── AGENTS.md           what is live, every decision and the rules
```

## API

Base URL: `https://api.hermesagg.xyz` (on Render: `hermes-api-pyw9.onrender.com` answers too, but use the address that stays the same if Hermes moves)

### Public API, for other apps

Read only, open to any site: 60 requests a minute without a key, 600 with a key. A key also registers signed webhooks: Hermes posts to your server when a route you follow changes (score, APY, liquidity, depeg, outflows, terms, backing). Every route with its live rate, Route score part by part, market terms, backing check and exit cost. OpenAPI at `/v1/openapi.json`, docs at [hermesagg.xyz/docs/api](https://www.hermesagg.xyz/docs/api), a typed client in [sdk/](sdk/README.md) (`@hermesagg/sdk`), a Python client in [sdk-python/](sdk-python/README.md) (`hermesagg`, standard library only), and an MCP server at `/mcp` so AI agents (Claude, Grok, Cursor) can call the same data as tools. `GET /v1/health` and [hermesagg.xyz/status](https://www.hermesagg.xyz/status) say whether Hermes is working right now, with 90 days of uptime from its own record.

| Endpoint | What it does |
| --- | --- |
| `GET /v1/routes?token=SOL&topRated=true&mint=…` | Every live route, Route score first, then APY |
| `GET /v1/routes/:id` | One route by id, page slug or the mint of its token, with its swap depth |
| `GET /v1/routes/:id/history`, `/changes` | Its APY, TVL and Route score over time, and changes to its terms |
| `GET /v1/protocols` | Each protocol's routes, score range, backing and incidents |
| `GET /v1/match?token=SOL&horizon=6m` | The routes that fit a risk, horizon and liquidity need |
| `GET /v1/swaps/fills` | What Hermes's swaps filled at against their quotes |
| `GET /v1/methodology` | How the Route score is worked out, its live settings and every change |
| `GET /v1/badge/:id.svg` | The route's Route score as a badge for any page |
| `GET /v1/status` | Whether Hermes takes deposits right now |
| `POST /v1/webhooks` | With a key: a webhook for a route's changes, signed with its own secret |

### The app's API

| Endpoint | What it does |
| --- | --- |
| `GET /api/yields?token=SOL` | Live routes for a token: APY, TVL, Route score, risk, exit cost and deposit status |
| `POST /api/deposit/quotes` | Quotes one amount on every route at once |
| `POST /api/deposit/quote`, `/build` | Quotes one route and builds its unsigned transactions |
| `POST /api/deposit/split` | Builds a split across top rated routes |
| `GET /api/portfolio/:address` | What a wallet holds in each route and what it has earned |
| `POST /api/withdraw/quote`, `/build` | Withdrawal quote and unsigned transactions |
| `POST /api/move/quote`, `/build`, `/finish` | Reroute from one route to another |
| `GET /api/names/:address` | A wallet's SNS or AllDomains name |
| `/api/alerts/*` | Alert sign-ups: web push, email, Telegram |
| `GET /health` | Status, and whether rate history records |

Full reference: [backend/README.md](backend/README.md).

## Run it locally

Node 22.

```bash
# API on :3000
cd backend
cp .env.example .env
npm install
npm run dev

# App on :3001, in a second terminal
cd frontend
cp .env.example .env.local
npm install
npm run dev
```

Set `SOLANA_NETWORK=devnet` (API) and `NEXT_PUBLIC_SOLANA_NETWORK=devnet` (app) together to test deposits with test SOL. If the two don't match, the app turns deposits off.

## Deploy

| Part | Host | Settings |
| --- | --- | --- |
| App | Vercel, root directory `frontend` | API URL, network and RPC: [`frontend/.env.example`](frontend/.env.example) |
| API | Render, from [`render.yaml`](render.yaml) | Every secret stays on Render: [`backend/.env.example`](backend/.env.example) |
| Rate history | Supabase Postgres | `DATABASE_URL` on Render |

## Docs

| Doc | For |
| --- | --- |
| [hermesagg.xyz/docs](https://www.hermesagg.xyz/docs) | Users: how Hermes works, in plain words |
| [hermesagg.xyz/docs/api](https://www.hermesagg.xyz/docs/api) | Developers: the public API, the TypeScript and Python clients and the MCP server |
| [hermesagg.xyz/status](https://www.hermesagg.xyz/status) | Whether Hermes is working right now, and 90 days of uptime |
| [AGENTS.md](AGENTS.md) | What is live, every decision and the rules |
| [docs/VISION.md](docs/VISION.md) | What Hermes is for and where it's going |
| [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md) | The checks every route passes before it takes deposits |
| [design-system/](design-system/README.md) | The brand book: voice, colour, type, the plaque and arch, tokens and components |
| [backend/README.md](backend/README.md) | The API: rate sources, Route score, endpoints |
| [frontend/README.md](frontend/README.md) | The app: layout, settings, design |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How changes are made |
| [SECURITY.md](SECURITY.md) | How deposits are checked, and how to report a vulnerability |

## Roadmap

- [x] **Index:** live rates and a Route score on every route
- [x] **Router:** live quotes after costs, and deposits from your own wallet
- [x] **Signals and Reroute:** alerts on the routes you watch or hold, and moves you sign
- [ ] More stablecoin routes
- [ ] **Autopilot:** an opt-in Hermes vault that allocates, exits and rebalances for you. It needs a Hermes program, an outside security review and caps before real funds go in.

## Contact

X [@Hermes_agg](https://x.com/Hermes_agg) · Telegram [group](https://t.me/+I2pSaIdIykgwMDQ0) · Found a security issue? See [SECURITY.md](SECURITY.md#reporting-a-vulnerability).

## License

Copyright © 2026 Hermes. All rights reserved. The code is public to read, not to reuse: see [LICENSE](LICENSE).

The SDKs in [sdk/](sdk/) and [sdk-python/](sdk-python/) are MIT licensed, so other apps can use them.

Third-party parts keep their own terms. The fonts (Onest, Source Serif 4) are free under the [SIL Open Font License](frontend/assets/fonts), the ASCII art is drawn from original sources (see [design-system/assets/ascii](design-system/assets/ascii)), and each protocol's logo belongs to that protocol.

---

Rates change and every route carries risk. Hermes shows the highest APY among the routes it lists and never promises a return. Mainnet beta means real funds: start small.
