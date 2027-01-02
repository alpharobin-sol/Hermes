<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="frontend/public/brand/hermes-wordmark-dark.svg">
  <img src="frontend/public/brand/hermes-wordmark-light.svg" alt="Hermes Agg" width="260">
</picture>

### Your guide to Solana yield. Live rates side by side, a Safety Score on every route, and a deposit you sign in your own wallet.

[hermesagg.xyz](https://www.hermesagg.xyz) · [App](https://www.hermesagg.xyz/app) · [Routes](https://www.hermesagg.xyz/routes) · [Docs](https://www.hermesagg.xyz/docs) · [@Hermes_agg](https://x.com/Hermes_agg) · [Telegram](https://t.me/+I2pSaIdIykgwMDQ0)

**Mainnet beta on Solana:** real funds · SOL, USDC and JupUSD · non-custodial · no Hermes fee today

**[Hermes for Android](mobile/README.md)** on Solana Seeker: [download the APK](https://github.com/alpharobin-sol/hermes-android/releases/tag/hermes-android-v1.0.3) or find it in the [Solana dApp Store](https://www.hermesagg.xyz/seeker)

Long Tail hackathon: [Screenshots](#screenshots) · [Set up](#set-up) · [How CoinGecko API is used](#how-coingecko-api-is-used) · [How Solana is used](#how-solana-is-used) · [Built from 1 December](#built-from-1-december-2026)

</div>

---

Hermes is a Solana yield aggregator: it compares live Solana yields for SOL, USDC and JupUSD (JitoSOL, mSOL, INF, jupSOL, hSOL, Kamino Lend, Jupiter Lend, Project 0, Nysa RWA Prime, Hastra PRIME, OnRe ONyc, Perena USD*) and scores each route for risk. Solana yield is spread across dozens of protocols, each with its own app and its own rate. Hermes reads the live rates from the chain and from each protocol, shows them side by side, and rates every route with a Safety Score built from live data. Pick a route and Hermes builds the deposit. Your wallet signs it, and the money goes straight to the protocol. It never passes through Hermes.

A swap aggregator finds the best route for a trade. Hermes does the same for Solana yield, and tells you how far to trust each route.

Hermes went live on 23 October 2026. For the Long Tail hackathon (Superteam Earn x CoinGecko, Seeker Mobile Apps track) it became a native Android app for the Seeker, with CoinGecko's market data in every route. What was built from 1 December is [listed by date below](#built-from-1-december-2026).

## Screenshots

All four show Hermes on live mainnet data.

**1. The app on a computer.** Every SOL route quoting 10 SOL after costs, Jito picked with its live APY, Safety Score and what a deposit costs, and the deposit panel.

![The app on a computer: every SOL route quoting 10 SOL after costs, Jito picked with its live APY, Safety Score and what a deposit costs, and the deposit panel](.github/assets/readme-app.jpg)

**2. Hermes for Android on Solana Seeker.** Live quotes for every SOL route, a year in JitoSOL from CoinGecko's data, and a deposit review signed with Mobile Wallet Adapter.

![Hermes for Android: live quotes for every SOL route, a year in JitoSOL from CoinGecko's data, and a deposit review signed with Mobile Wallet Adapter](.github/assets/readme-android.jpg)

**3. CoinGecko on a route.** JitoSOL's market price against the SOL behind it, its worst close in a year, its holders, and 10 SOL in JitoSOL a year ago against 10 SOL held.

![A route page's On the market section: JitoSOL's market price against the SOL behind it, its worst close in a year, holders, and a year in JitoSOL against holding SOL, with Data powered by CoinGecko](.github/assets/readme-coingecko.jpg)

**4. Solana activity.** Solana's 414.87M staked SOL by country, from 682 validators, at [hermesagg.xyz/intelligence](https://www.hermesagg.xyz/intelligence).

![Solana activity: Solana's 414.87M staked SOL by country on a globe, Germany 32.2%, from 682 validators](.github/assets/readme-solana.jpg)

## Set up

You need Node 22 and npm. No key is needed to run Hermes: with every setting left empty, the API reads live mainnet rates from public sources.

```bash
git clone https://github.com/alpharobin-sol/Hermes.git
cd Hermes

# 1. The API on http://localhost:3000
cd backend
cp .env.example .env
npm install
npm run dev

# 2. The app on http://localhost:3001, in a second terminal from the repo's root
cd frontend
cp .env.example .env.local
npm install
npm run dev
```

Open [localhost:3001/app](http://localhost:3001/app). The API answers at `curl localhost:3000/health` and `curl "localhost:3000/api/yields?token=SOL"`.

Hermes for Android also needs JDK 17 or 21 and the Android SDK (platform 36, build tools, NDK) with `ANDROID_HOME` set. It reads Hermes's live API unless you point it at yours:

```bash
cd mobile
cp .env.example .env
npm install
npx expo prebuild -p android
npx expo run:android   # a debug build on a phone or emulator
```

Release builds and how to check the published APK's signature: [Run it](mobile/README.md#run-it).

### Settings

Every example file holds empty values or public defaults. `.env` and `.env.local` are ignored by git, and production's keys live on Render and Vercel.

| Example file | For | Needed to start |
| --- | --- | --- |
| [`backend/.env.example`](backend/.env.example) | The API: Solana RPCs, Jupiter, CoinGecko, the database, alerts, Tala and the admin | Nothing. Each key turns a feature on |
| [`frontend/.env.example`](frontend/.env.example) | The web app: the API's address, the network and the browser's RPC | Nothing |
| [`mobile/.env.example`](mobile/.env.example) | Hermes for Android: the API and RPC it reads | Nothing. It uses Hermes's live API |

What each key adds to a local run:

| Setting | Adds |
| --- | --- |
| `COINGECKO_API_KEY` | CoinGecko's onchain data (pools, a year's daily closes, holders) and the live price. Without it, prices only, with tight limits |
| `JUPITER_API_KEY` | 60 swap calls a minute in place of 30 |
| `DATABASE_URL` | Rate history, charts, alerts and the admin. Without it, a route whose score needs Hermes's own history shows as not scored yet |
| `SOLANA_HISTORY_RPC_URL` | What staking tokens and Jupiter Lend have earned, in Portfolio |
| `RESEND_API_KEY` | Email alerts and the admin's sign-in codes |
| `TELEGRAM_BOT_TOKEN`, `ANTHROPIC_API_KEY` | Tala, the Telegram bot, and its answers |

To test deposits with test SOL, set `SOLANA_NETWORK=devnet` (API) and `NEXT_PUBLIC_SOLANA_NETWORK=devnet` (app) together. If the two don't match, the app turns deposits off.

The checks CI runs:

```bash
cd backend && npm test && npm run build
cd frontend && npm run build && npm run check:type && npm run check:shape && npm run check:tokens
```

## How CoinGecko API is used

> Since 29 Dec 2026, when the hackathon's free Analyst key ended, Hermes reads this market data from free sources: prices from Pyth's price accounts on chain (Jupiter for tokens Pyth doesn't price, and every 24-hour move), pools read from the chain (each DEX's pool accounts and vaults, with only their 24-hour volume from GeckoTerminal), candles and token facts from GeckoTerminal, and top holders on chain. The table below is how CoinGecko served it until then, and still does with `MARKET_DATA=coingecko` and a key.

Hermes reads rates and safety from the chain. CoinGecko adds the market side: what the token you hold trades at, and how it has traded. You see both before you sign (screenshot 3).

| What you see | CoinGecko API |
| --- | --- |
| A staking token's market price against the SOL behind it in its pool, live while a route's Details are open | `/simple/price`, WebSocket `CGSimplePrice` |
| The gap over 7, 30 or 90 days, USDC against $1, and Portfolio's yield split from SOL's own move | `/coins/{id}/market_chart` |
| A year on the market: the worst close under its value, and 10 SOL in the token against 10 SOL held | `/onchain/networks/solana/pools/{pool}/ohlcv/day` |
| Its trading pools and their depth, and an alert when they empty | `/onchain/networks/solana/tokens/{mint}/pools` |
| Who holds it, and who can mint or freeze it | `/onchain/networks/solana/tokens/{mint}/info`, `/top_holders`, `/holders_chart` |
| Every market it trades on, with the selling that moves its price 2% | `/coins/{id}/tickers?depth=true` |
| A price check in every swap, Portfolio in dollars and the Android widget | `/simple/price` |
| The DEX pools on [Solana activity](https://www.hermesagg.xyz/intelligence) and in each route's globe | `/onchain/networks/solana/pools`, `/new_pools`, `/pools/multi/{addresses}`, `/tokens/multi/{mints}`, `/coins/markets` |
| Each $HERMES buy in the Telegram group, seconds after it lands | WebSocket `OnchainTrade` |

- **Server side only.** Hermes's API holds the key, calls CoinGecko and serves the answers to the site and the Android app. No key ships in an app or in this repo.
- **One budget.** A single price read a minute answers every caller, slower data is kept for up to 6 hours, and each WebSocket stream stops at a daily credit cap. Code: [`backend/src/services/coingecko.ts`](backend/src/services/coingecko.ts).
- **Credited where it shows.** Every screen with CoinGecko data says "Data powered by" beside CoinGecko's logo, linked to CoinGecko, and "On-chain data provided by GeckoTerminal" beside onchain data.
- **On Hermes's own pages only.** CoinGecko's data never goes into Hermes's public API, MCP server or webhooks.

Each row with the question it answers: [How Coingecko API is used](mobile/README.md#how-coingecko-api-is-used) in the Android app's README.

<p>
  Data powered by
  <a href="https://www.coingecko.com/en/api/?utm_source=hermes&utm_medium=referral"><picture><source media="(prefers-color-scheme: dark)" srcset="frontend/public/brand-logos/coingecko/coingecko-on-dark.svg"><img src="frontend/public/brand-logos/coingecko/coingecko-on-light.svg" alt="CoinGecko" height="20"></picture></a>
</p>

## How Solana is used

Hermes runs on Solana mainnet beta with real funds. It reads the chain to rate each route, builds the transactions you sign, and checks them on chain once they land.

| Part | What Hermes does on Solana |
| --- | --- |
| **Rates** | Reads each staking route's stake pool account: the SOL it holds against the tokens out, epoch by epoch, over each epoch's real length from its first block. Marinade's state for mSOL, Sanctum Infinity's pool for INF and Project 0's bank accounts for its lending rate. |
| **Safety Score** | Validator spread from each stake pool's validator list, and a backing check that the pool's validators and reserve cover what holders are owed. Deposit limits, LTVs and the collateral behind each Kamino reserve come from Kamino's market and reserve accounts. |
| **Deposits** | Builds every transaction unsigned, version 0, with you as fee payer and the only signer: stake pool deposits (Jito), Marinade's deposit, Jupiter swaps, Jupiter Lend deposits, and Project 0 deposits built from its program's IDL. Kamino's come from Kamino's transaction API and pass Hermes's checks first. Each is simulated before your wallet sees it, its compute limit set from the simulation and its priority fee capped. |
| **Signing and sending** | Your wallet signs: Solana Wallet Adapter on the web, Mobile Wallet Adapter on Android. Swaps carry a Jito tip and Jito's DontFront marker and go to Jito's block engine, with the network as the fallback. Hermes follows each one until it lands or its blockhash expires. |
| **Rent** | Reads rent from the chain, counts which accounts your wallet already holds, and closes every account a full withdrawal empties, its rent back to you. |
| **After it lands** | Matches the landed transaction to the one Hermes built, reads what moved in and out of the wallet, and measures each swap against its quote. |
| **Portfolio** | Your token accounts and your Kamino and Project 0 positions, and what staking tokens and Jupiter Lend have earned, from the wallet's history. |
| **The watch** | Reads the stake pools behind every route and the programs each route runs on, so a token whose value is pushed, as in the Hylo exploit on 11 Dec 2026, pauses deposits into the routes exposed to it. Withdrawals never stop. |
| **Solana activity** | Places each validator's stake in a country from Solana's vote accounts and the address each validator announces (screenshot 4). |
| **Names** | SNS and AllDomains names for a connected wallet. |
| **$HERMES** | Hermes's SPL token: supply, mint and freeze authorities and holders, read from the chain on [hermesagg.xyz/token](https://www.hermesagg.xyz/token). |

On Solana Seeker, the Android app adds:

- **Solana Mobile's template.** Built from `npx solana-mobile create` (expo-kit-wallet): a native app, not a web wrapper.
- **Mobile Wallet Adapter.** Every deposit, withdrawal and Reroute is signed and sent with `signAndSendTransaction`, with Seed Vault on a Seeker.
- **Seeker identity.** The wallet's `.skr` name and the Seeker Genesis Token badge, read on mainnet.
- **The Solana dApp Store.** Listed as Hermes: Solana Yield. [hermesagg.xyz/seeker](https://www.hermesagg.xyz/seeker) opens the listing on a phone and shows a code to scan on a computer.

More in [How Solana Mobile is used](mobile/README.md#how-solana-mobile-is-used).

## Built from 1 December 2026

Hermes went live on 23 October 2026 with live rates, the Safety Score and deposits from your own wallet. From 1 to 15 December, 59 pull requests (172 commits) went into this repo. The Android app in [`mobile/`](mobile) is new in that time, all of it.

Where: **Android** is the native app, **Site** is [hermesagg.xyz](https://www.hermesagg.xyz), **API** is `api.hermesagg.xyz`, **Admin** is Hermes's own dashboard and **Telegram** is Tala.

### Hermes for Android, on Solana Seeker

| Feature | What it does | Where | From |
| --- | --- | --- | --- |
| **Native Android app** | Everything the website's app has: every route with live quotes, Best quote, Match, Split, Pay with, a route's Details, Portfolio, Withdraw, Reroute and Getting started. Signed with Mobile Wallet Adapter | Android | 9 Dec |
| **Seeker identity** | Your `.skr` name and the Seeker Genesis badge on the wallet card | Android | 9 Dec |
| **Alerts on the phone** | A background check with notifications on the phone, or alerts by email or Telegram | Android | 9 Dec |
| **Home screen widget** | SOL's price and 24-hour move from CoinGecko, your positions, and the top rated route for SOL and USDC | Android | 10 Dec |
| **On the Solana dApp Store** | Listed as Hermes: Solana Yield, with [hermesagg.xyz/seeker](https://www.hermesagg.xyz/seeker) to find it | Android, Site | 13 Dec |
| **Over-the-air updates** | New code downloads in the background, is checked against its SHA-256 and runs on the next launch. From 1.0.3 | Android, Site | 14 Dec |
| **Install counts** | Installs, new installs per day and versions for Hermes's admin, from the update check. Keeps a keyed hash of a random id, never a wallet. From 1.0.3 | Android, Admin | 24 Dec |
| **App transactions** | What the Android app built, what landed, what failed and why, and the money in and out, for Hermes's admin. Every version of the app | Admin | 27 Dec |
| **The route globe in Details** | Where a staking route's validators run, or where its token trades, on a globe you drag. From 1.0.3 | Android | 15 Dec |

### CoinGecko's market data across Hermes

| Feature | What it does | Where | From |
| --- | --- | --- | --- |
| **Price against value** | A staking token's market price against the SOL behind it in its pool, as at value, watch or below, and the gap over 7, 30 or 90 days | Site, Android, API | 9 Dec |
| **A year on the market** | Its worst daily close under its own earlier high, the days 1% or more under, and 10 SOL put in a year ago against 10 SOL held | Site, Android | 9 Dec |
| **USDC against $1** | Now and its worst hour in 90 days, with a warning before a deposit when it trades 0.5% or more under | Site, Android | 9 Dec |
| **Portfolio in dollars** | Every position at CoinGecko's prices with the 24-hour move. Jupiter's price stands in only when CoinGecko has none | Site, Android | 9 Dec |
| **Market check** | A price check in every swap, who can mint or freeze each token, every market a staking token trades on with its 2% depth, and an alert when its pools empty | Site, Android, API | 9 Dec |
| **Live price** | CoinGecko's price stream while a route's Details are open | Site, Android | 10 Dec |
| **Who holds it** | The holder count and its 30-day move, and the largest 10 by name, each read on chain as a program or a wallet | Site, Android | 10 Dec |
| **Yield or SOL's price** | What a SOL position made, split into the yield and SOL's own move | Site, Android | 10 Dec |
| **Buys feed** | Tala posts each $HERMES buy seconds after CoinGecko's trade stream names it | Telegram | 10 Dec |
| **Solana activity** | [hermesagg.xyz/intelligence](https://www.hermesagg.xyz/intelligence): Solana's stake by country on a globe, and the DEX pools Hermes tracks from CoinGecko's onchain data, with every formula in Docs | Site, API | 15 Dec |

### Safety and intelligence

| Feature | What it does | Where | From |
| --- | --- | --- | --- |
| **Market risk** | Deposit room, borrowers' LTV and liquidation threshold, withdrawal caps, the protocol's cut, a backing check that counts in the score, and a record of every change to a route's terms | Site, Android, API | 7 Dec |
| **The watch** | After the Hylo exploit on 11 Dec: a token's value jumping or falling, deposits running or collateral off its price pauses new deposits into the route and alerts its followers. Withdrawals never stop | Site, Android, API | 12 Dec |
| **The Solana-wide watch** | Every staking token a route takes in or lends against, and the programs each route runs on, so a push like Hylo's pauses the routes exposed to it | API, Admin | 12 Dec |
| **Collateral from the chain** | Which collateral can back each Kamino reserve, read from each market's own accounts | API | 14 Dec |
| **Charts you can trace back** | APY, deposits and Safety over 7, 30 or 90 days, with pins for what happened: watch signs, changes to terms, leaving or rejoining Top rated | Site, Admin, Android | 15 Dec |
| **APYs measured per epoch** | Each epoch's APY from the token's value at its end, over the epoch's real length, as Sanctum and Jito work it out | API | 15 Dec |
| **Rewards counted while funded** | A vault's own reward shown apart from its lending APY, with the day it runs out, and counted only until then over 1 month, 6 months or a year | Site, Android, API | 15 Dec |
| **Hastra PRIME** | USDC into Hastra's PRIME, private credit from Figure's home equity loans, in one transaction built from Hastra's own programs: deposit, Pay with, withdraw and Reroute | Site, Android, API | 26 Dec |
| **OnRe ONyc** | USDC into ONyc, reinsurance yield from OnRe, built from OnRe's own program (or the market when it gives more), with OnRe's country restrictions in Docs and the Terms | Site, Android, API | 28 Dec |
| **Perena USD*** | USDC into Perena's USD* vault and back, built with Perena's own vault SDK, withdrawals through the vault, with how little can leave at once and Perena's country limits shown | Site, Android, API | 30 Dec |
| **Portfolio history** | Every successful transaction of the connected wallet, read from the chain, newest first: what moved and a Solscan link, Hermes's own transactions tagged with their route, spam airdrops left out, few wallets per visitor an hour | Site, Android, API | 31 Dec |
| **Comparison pages** | A page for every pair of routes on the same token (`/compare/jitosol-vs-msol`): both routes' live APY, Safety Score, deposits and exit side by side, what can go wrong with each and questions answered from live data, linked from each route page and listed in the sitemap | Site | 27 Dec |
| **Weekly report** | `/reports`: every finished week (Monday to Sunday UTC) worked out from Hermes's own rate history, each route's average APY, its move from the week before, its median Safety Score and its deposits, with a page per week, each saved once it ends and kept for good, in the sitemap and the footer | Site | 27 Dec |
| **Second swap router** | Every swap a wallet signs is priced on Jupiter and DFlow at the same moment, and Hermes builds whichever pays out more, still with the user as the only signer, simulated and MEV-protected. The review names the router: "DFlow via Manifest" | Site, Android, API | 27 Dec |
| **The Hermes vault (not deployed)** | Hermes's own USDC vault program in [`vault/`](vault): lends through Kamino Lend or any protocol with an adapter, each capped and added by a timelocked proposal, withdrawals never stopped, a fee on each withdrawal capped at 0.5% in the program (2 Jan), and a post-quantum signature on every admin change. Tested against Kamino's mainnet reserve. [docs/VAULT.md](docs/VAULT.md) | Solana program | 1 Jan |

### Swaps and moves

| Feature | What it does | Where | From |
| --- | --- | --- | --- |
| **Hermes sends when a wallet can't** | When a wallet's own send fails, the wallet only signs and Hermes sends | Site | 6 Dec |
| **Swap routing** | Every swap from Jupiter's Swap API V2, put together and simulated by Hermes with you as the only signer, and swap depth for every staking token | API | 7 Dec |
| **MEV protection** | Every swap carries a Jito tip and Jito's DontFront marker, and goes through Jito's block engine | Site, Android, API | 7 Dec |
| **Pay with** | Pay for a deposit in another token: SOL into a USDC route, USDC into a SOL route | Site, Android | 7 Dec |
| **Out in any token** | Withdraw into SOL or USDC, and Reroute across tokens | Site, Android | 7 Dec |
| **One signature** | A withdrawal, a swap and a deposit in one transaction where they fit | Site, Android, API | 7 Dec |
| **Learning from every swap** | Each swap measured against its quote once it lands. Slippage, the ranking and fees follow what really filled | API, Admin | 7 Dec |
| **Learning from every send** | Each failed send traced to its cause. Hermes changes how it sends when a path keeps failing | Site, API, Admin | 11 Dec |
| **Why a transaction stopped** | Each transaction that never lands keeps where it stopped and why (declined, the wallet failed, the network refused it), with the wallet app and screen | Site, Android, API, Admin | 29 Dec |
| **Journeys** | For Hermes's admin: where people stop, weekly cohorts, time to first deposit, who left, top wallets, where visits come from, segments to download, each wallet's story and score card, a daily digest and spike alerts | Admin | 29 Dec |
| **Cheaper deposits** | A lower fee ceiling, rent counted for your wallet's accounts, and every emptied account closed with its rent back | Site, Android, API | 11 Dec |
| **A wallet with no SOL** | Says what to send before anything is built, in place of a failed simulation | Site, Android, API | 13 Dec |
| **Nysa RWA Prime** | A USDC vault Nysa curates on Kamino, lending to borrowers who post tokenized real-world assets: deposit, Pay with, withdraw and Reroute | Site, Android, API | 15 Dec |
| **JupUSD Earn** | Jupiter's stablecoin lent through Jupiter Lend for jlJupUSD: a third token beside SOL and USDC, with deposit, Pay with, withdraw, Reroute and a check of JupUSD against $1 | Site, API (Android with its next update) | 18 Dec |
| **Claim links** | Gift SOL, USDC, JupUSD, a staking token or a Jupiter Lend position with a link. The one-time wallet's key stays in the link, the person who opens it claims into their own wallet and pays the claim's fee unless the sender turns on Sponsor gas, a link can ask a question that must be answered first, a pasted link shows a preview card, and both transactions carry Hermes's mark | Site, API, Android (from the next over-the-air update) | 19 Dec |
| **Share card** | Portfolio draws a card of what a wallet earns, one position or all of them, with the live APY and Safety Score read on the server and amounts shown or hidden, to download or share; no wallet address on it | Site | 19 Dec |
| **Saved by routing** | Portfolio shows what Hermes's choice of route saved on each landed deposit, withdrawal and Reroute, against the next best route it checked (the protocol's deposit, Jupiter or DFlow), in dollars when built, beside the Hermes fee (none); since 28 Dec every swap review names the next best route and how much less it pays | Site, Android (over-the-air update) | 22 Dec, 28 Dec |

### For developers, AI agents and partners

| Feature | What it does | Where | From |
| --- | --- | --- | --- |
| **Public API** | `/v1`, read only: routes, scores, history, terms, Match, swap fills, the score's method, a Safety badge, and signed webhooks with a key | API | 7 Dec |
| **MCP server** | Eleven read-only tools for AI agents, with setup for Claude, Grok and Cursor | API | 7 Dec |
| **Status page** | [hermesagg.xyz/status](https://www.hermesagg.xyz/status) and `/v1/health`, with 90 days of uptime from Hermes's own record | Site, API | 7 Dec |
| **Developer keys** | A developer got their own key on Docs' API page with an email code (closed 18 Dec, as keys move to a paid plan), and the admin sees who calls the API by website, AI agent or kind of client, without keeping an IP | Site, API, Admin | 15 Dec |
| **Paid API keys and pay per call** | A paid key is 20 USDC on Solana for 30 days at 150 requests a minute, bought or renewed on Docs' API page from any wallet by Solana Pay and found on chain by its reference; an agent with no key pays 0.001 USDC a call past the free 30 with x402 | Site, API, Admin | 18 Dec |
| **Pay for the API in $HERMES** | Paid keys and x402 calls take $HERMES beside USDC at the same price in dollars, priced at its lowest Jupiter price of the last hour and held 5 minutes, whole tokens rounded up | Site, API, Admin | 21 Dec |
| **Partner API** | A protocol Hermes routes to reads, with a key, what Hermes routed into it and out of it | API, Admin | 15 Dec |
| **Hermes's mark on chain** | Every transaction Hermes builds names a Hermes account, so what Hermes routes can be counted on chain, as DefiLlama's volume adapter does | API | 17 Dec |

### The site, the admin and Telegram

| Feature | What it does | Where | From |
| --- | --- | --- | --- |
| **Docs** | A page per topic with search, including the API, the Partner API, the Market check, What Hermes checks and Solana activity | Site | 5 Dec |
| **Find your route** | Three questions on the landing page, then the live routes that fit | Site | 5 Dec |
| **Terms, Privacy and cookies** | The terms, a privacy policy written from the code, and a consent banner | Site | 5 Dec |
| **Brand** | [hermesagg.xyz/brand](https://www.hermesagg.xyz/brand): the name, the logo in vector, colours, type, Tala, and a kit to download | Site | 5 Dec |
| **Admin dashboard** | Email code and authenticator sign-in, roles, and an audit log the database won't let anyone edit. Pauses, caps, the banner and the score's settings without a deploy | Admin | 5 Dec |
| **Every screen** | Phones, phones in desktop mode, tablets, laptops and wide screens, each laid out on purpose | Site | 6 Dec |
| **Deposit to your wallet** | Portfolio's Deposit shows the wallet's address as a Solana Pay QR code for SOL, USDC or JupUSD, to copy or scan, and says when funds arrive. Over the air from 1.0.3 | Site, Android | 1 Jan |
| **Users and Insights** | Distinct wallets per day without keeping a wallet in the counts, and pages for wallets, activity, transactions and protocols | Admin | 8 Dec |
| **A route's Details on a phone** | The picked route in full inside the phone's deposit card | Site | 9 Dec |
| **Tala** | The Telegram group's welcome check and anti-spam, the buys feed, links on request, and alerts for anyone who links Telegram | Telegram | 9 Dec |
| **Mainnet countdown** | [hermesagg.xyz/mainnet](https://www.hermesagg.xyz/mainnet), live at 14:00 UTC on 14 Dec | Site | 11 Dec |
| **Intelligence** | Every check per protocol, a report for every sign the watch raised, and a heat map of where each staking route's stake runs | Admin | 12 Dec |
| **$HERMES** | [hermesagg.xyz/token](https://www.hermesagg.xyz/token): supply, authorities, market and holders, read from the chain | Site, API | 14 Dec |
| **Admin records you can download** | A transaction ID and the exact time on every transaction, users per range, Reroutes counted in volume, and CSV or Excel downloads of transactions, wallets, activity, protocols, days, users, usage and API calls | Admin | 18 Dec |

## How it works

| Step | What happens |
| --- | --- |
| **1. Compare** | Every route for your token, with its live APY, side by side. The app opens on Top rated: routes with a Safety Score of 80 or more. |
| **2. Rate** | Each route's Safety Score, part by part, with what it measured and where the data came from. |
| **3. Quote** | Type an amount and every route quotes it live, entry and exit costs taken off, over a month, six months or a year. |
| **4. Deposit** | Hermes builds the transaction, checks it and simulates it. Your wallet signs. |
| **5. Watch** | Portfolio tracks what you hold and earn. Alerts on your device, by email or on Telegram tell you when a rate drops or a better route appears, and Reroute moves you in signed steps. |

## Routes

Hermes routes to these protocols. A route shows only while its live rate loads, and takes deposits only after it passes the [integration gate](docs/INTEGRATIONS.md).

| Route | You hold | Type | Deposit |
| --- | --- | --- | --- |
| Jito | JitoSOL | Liquid staking | Jito's stake pool or Jupiter, whichever gives more |
| Marinade | mSOL | Liquid staking | Marinade's program or Jupiter, whichever gives more |
| Sanctum Infinity | INF | Liquid staking | Jupiter |
| Jupiter, Helius | jupSOL, hSOL | Liquid staking | Jupiter |
| Kamino Lend | A position in your own Kamino account | Lending: SOL, USDC | Kamino's transaction API, checked and simulated |
| Hastra PRIME | PRIME in the wallet, worth more wYLDS as Hastra posts each price | Private credit: USDC | Hermes, from Hastra's Anchor programs, simulated |
| OnRe ONyc | ONyc in the wallet, worth more USDC each day at OnRe's NAV | Reinsurance: USDC | Hermes, from OnRe's program and IDL, simulated |
| Perena USD* | USD* in the wallet, worth more USDC each day at Perena's price | Yield stablecoin: USDC | Perena's vault SDK, checked and simulated by Hermes |
| Jupiter Lend | jlWSOL, jlUSDC | Lending: SOL, USDC | Jupiter Lend's deposit instruction |
| Project 0 (formerly marginfi) | A position in your own Project 0 account | Lending: USDC | Built by Hermes from the program's interface |
| Nysa RWA Prime | Shares in a Kamino vault Nysa curates, staked in the vault's farm | Lending vault: USDC | Kamino's transaction API, checked and simulated |

Hermes no longer offers Binance (BNSOL), Drift (dSOL), Bybit (bbSOL), JPool (JSOL), BlazeStake (bSOL), the Steakhouse USDC vault or any USDT route (12 Dec 2026). Anyone holding one still sees it in Portfolio, with Withdraw.

Live APYs, scores and deposits: [hermesagg.xyz/routes](https://www.hermesagg.xyz/routes).

## Safety Score

| Part | Points | Measures |
| --- | --- | --- |
| Size | 25 | Deposits in the route now |
| Track record | 25 | How long the protocol has held deposits |
| Outflows | 25 | The largest fall in deposits in the last 30 days, counted in tokens so a price drop doesn't read as a run |
| Exit | 25 | Lending: how much of the reserve is borrowed. Liquid staking: what a 10,000-token sale returns against the token's value in its pool, so a depeg counts |
| Validator spread | Up to −10 | One validator holding most of a stake pool's stake |
| Incidents | Up to −25 | A hack on the protocol or its team in the last year, from DefiLlama's hacks list |
| Backing and the watch | −25 each | Less behind a token than holders are owed, or a sign from the watch while it lasts |

Risk follows the score: low from 80, moderate from 60. The score reads live data. It doesn't cover smart contract bugs or a sudden depeg, and the app says so before you sign. Code: [`backend/src/services/safety.ts`](backend/src/services/safety.ts).

## Non-custodial by design

- **Hermes holds nothing.** The API builds unsigned transactions. Your wallet signs and sends them.
- **No keys.** Hermes never asks for or handles a private key or seed phrase.
- **Every transaction is checked before you sign.** Only the programs a deposit needs, you as the only signer, no stray transfers or approvals.
- **Simulated first.** A deposit or withdrawal that would fail stops before your wallet sees it. The app shows the SOL for fees and any account rent before you sign.
- **Deposit limits.** No Hermes cap on SOL or USDC deposits (10,000 per JupUSD deposit). A protocol's own limit still applies, and a swap that moves the price over 1% is refused.

More in [SECURITY.md](SECURITY.md).

## Architecture

```mermaid
flowchart LR
  W(["Your wallet"]) -->|"signs and sends"| S[("Solana")]
  A["Web app: Next.js on Vercel<br/>Android app: Expo"] -->|"unsigned transaction"| W
  A <-->|"routes, scores, quotes"| API["API: Express on Render"]
  API <-->|"accounts, simulation"| S
  API <-->|"rates, quotes, builds"| P["Protocol APIs: Jupiter, Kamino, Marinade"]
  API <-->|"market data"| CG["CoinGecko"]
  API <-->|"rate history"| DB[("Postgres on Supabase")]
  API -->|"alerts"| N["Web push, email, Telegram"]
```

```
hermes/
├── frontend/           Next.js app → Vercel (root: frontend)
│   ├── app/(site)/     landing page, route pages, Solana activity, status, $HERMES
│   ├── app/(docs)/     Docs
│   ├── app/(app)/      the app: routes, Portfolio, Settings
│   ├── app/admin/      the admin dashboard
│   ├── components/     site and app components
│   └── lib/            API clients, route words, transaction sending
├── backend/            Express API → Render (root: backend)
│   ├── src/api/        endpoints and rate limits
│   ├── src/registry/   every route, its rate source and deposit status
│   ├── src/services/   rates, Safety Score, quotes, deposits, withdrawals, Reroute, Portfolio, alerts, CoinGecko
│   └── src/tala/       Tala, the Telegram bot
├── mobile/             Hermes for Android (Expo), on Solana Seeker
├── docs/               team notes: vision, the integration gate, the engine, partners, DefiLlama (index in docs/README.md)
├── design-system/      the brand book, tokens and component cards
├── .github/            CI and the secret scan, Dependabot, labels, code owners, issue and pull request templates, README images
├── .gitleaks.toml      the secret scan's rules
├── render.yaml         Render blueprint for the API
└── AGENTS.md           what is live, every decision and the rules
```

## API

Base URL: `https://api.hermesagg.xyz`

### Public API, for other apps

Read only, open to any site: 30 requests a minute without a key, 600 with a key ([get one on Docs](https://www.hermesagg.xyz/docs/api#keys)). A key also registers signed webhooks: Hermes posts to your server when a route you follow changes. OpenAPI at `/v1/openapi.json`, docs at [hermesagg.xyz/docs/api](https://www.hermesagg.xyz/docs/api), and an MCP server at `/mcp` so AI agents (Claude, Grok, Cursor) can call the same data as tools.

| Endpoint | What it does |
| --- | --- |
| `GET /v1/routes?token=SOL&topRated=true&mint=…` | Every live route, Safety Score first, then APY |
| `GET /v1/routes/:id` | One route by id, page slug or the mint of its token, with its swap depth |
| `GET /v1/routes/:id/history`, `/changes` | Its APY, TVL and Safety Score over time, and changes to its terms |
| `GET /v1/protocols` | Each protocol's routes, score range, backing and incidents |
| `GET /v1/match?token=SOL&horizon=6m` | The routes that fit a risk, horizon and liquidity need |
| `GET /v1/swaps/fills` | What Hermes's swaps filled at against their quotes |
| `GET /v1/badge/:id.svg` | The route's Safety Score as a badge for any page |
| `GET /v1/health`, `/v1/status` | Whether Hermes is working, and whether it takes deposits right now |
| `POST /v1/webhooks` | With a key: a webhook for a route's changes, signed with its own secret |

### The app's API

| Endpoint | What it does |
| --- | --- |
| `GET /api/yields?token=SOL` | Live routes for a token: APY, TVL, Safety Score, risk, exit cost and deposit status |
| `POST /api/deposit/quotes` | Quotes one amount on every route at once |
| `POST /api/deposit/quote`, `/build` | Quotes one route and builds its unsigned transactions |
| `POST /api/deposit/split` | Builds a split across top rated routes |
| `GET /api/portfolio/:address` | What a wallet holds in each route and what it has earned |
| `POST /api/withdraw/quote`, `/build` | Withdrawal quote and unsigned transactions |
| `POST /api/move/quote`, `/build`, `/finish` | Reroute from one route to another |
| `GET /api/peg/:id`, `/api/market-check/:id` | A route's CoinGecko market data and its Market check |
| `/api/alerts/*` | Alert sign-ups: web push, email, Telegram |
| `GET /health` | Status, and whether rate history records |

Full reference: [backend/README.md](backend/README.md).

## Deploy

| Part | Host | Settings |
| --- | --- | --- |
| Web app | Vercel, root directory `frontend` | [`frontend/.env.example`](frontend/.env.example) |
| API | Render, from [`render.yaml`](render.yaml) | Every secret stays on Render: [`backend/.env.example`](backend/.env.example) |
| Rate history | Supabase Postgres | `DATABASE_URL` on Render |
| Android app | A signed APK on GitHub releases and the Solana dApp Store | [`mobile/store/LISTING.md`](mobile/store/LISTING.md) |

## Docs

| Doc | For |
| --- | --- |
| [hermesagg.xyz/docs](https://www.hermesagg.xyz/docs) | Users: how Hermes works, in plain words |
| [hermesagg.xyz/docs/api](https://www.hermesagg.xyz/docs/api) | Developers and AI agents: the public API and the MCP server |
| [hermesagg.xyz/status](https://www.hermesagg.xyz/status) | Whether Hermes is working right now, and 90 days of uptime |
| [mobile/README.md](mobile/README.md) | Hermes for Android |
| [AGENTS.md](AGENTS.md) | What is live, every decision and the rules |
| [docs/VISION.md](docs/VISION.md) | What Hermes is for and where it's going |
| [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md) | The checks every route passes before it takes deposits |
| [docs/VAULT.md](docs/VAULT.md) | The Hermes vault: its spec, adapter standard, post-quantum design and threat model |
| [docs/](docs/README.md) | Every team note, grouped: the engine, Solana activity, partners, DefiLlama, growth |
| [design-system/](design-system/README.md) | The brand book: voice, colour, type, the plaque and arch, tokens and components |
| [backend/README.md](backend/README.md) | The API: rate sources, Safety Score, endpoints |
| [frontend/README.md](frontend/README.md) | The web app: layout, settings, design |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How changes are made |
| [SECURITY.md](SECURITY.md) | How deposits are checked, and how to report a vulnerability |

## Roadmap

- [x] **Index:** live rates and a Safety Score on every route
- [x] **Router:** live quotes after costs, and deposits from your own wallet
- [x] **Signals and Reroute:** alerts on the routes you watch or hold, and moves you sign
- [x] **Hermes for Android** on Solana Seeker
- [ ] More stablecoin routes
- [ ] **Autopilot:** an opt-in Hermes vault that allocates, exits and rebalances for you. It needs a Hermes program, an outside security review and caps before real funds go in.

## Contact

X [@Hermes_agg](https://x.com/Hermes_agg) · Telegram [group](https://t.me/+I2pSaIdIykgwMDQ0) · team@hermesagg.xyz · Found a security issue? See [SECURITY.md](SECURITY.md#reporting-a-vulnerability).

## License

Copyright © 2026 Hermes. All rights reserved. The code is public to read, not to reuse: see [LICENSE](LICENSE).

Third-party parts keep their own terms. The fonts (Cormorant Garamond, Inter) are free under the [SIL Open Font License](frontend/assets/fonts), the artworks are public domain or open access, each protocol's logo belongs to that protocol, and CoinGecko's logo belongs to CoinGecko.

---

Rates change and every route carries risk. Hermes shows the highest APY among the routes it lists and never promises a return. Mainnet beta means real funds: start small.
