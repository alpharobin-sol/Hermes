# Hermes for Android

Hermes on Solana Seeker: your guide to Solana yield, as a native Android app. It shows live rates for Solana yield
routes side by side, rates each one with a Safety Score built from live data, and builds the deposit for the
route you pick. Your wallet signs it. Routed deposits never touch Hermes.

The same Hermes as [hermesagg.xyz](https://www.hermesagg.xyz), on the same API, with CoinGecko's market data woven into
every route. Built for the Long Tail hackathon (Superteam Earn x CoinGecko), Seeker Mobile Apps track.

- Download the APK: [Hermes for Android 1.0.2](https://github.com/alpharobin-sol/Hermes/releases/tag/hermes-android-v1.0.2)
  ([hermes-android-1.0.2.apk](https://github.com/alpharobin-sol/Hermes/releases/download/hermes-android-v1.0.2/hermes-android-1.0.2.apk),
  about 48 MB). Open it on your phone, and Android asks once to allow installs from your browser. Or find Hermes: Solana
  Yield in the Solana dApp Store on a Seeker ([hermesagg.xyz/seeker](https://www.hermesagg.xyz/seeker)).
- Real funds: the app runs on Solana mainnet, in beta, capped at 50 SOL or 10,000 USDC per deposit. Start small.

## What it does

- Home: every route Hermes deposits into, for SOL (five staking tokens, Kamino Lend, Jupiter Lend) and USDC (Kamino
  Lend, Jupiter Lend, Project 0, Nysa RWA Prime), laid out like the website on a phone. Top rated first:
  routes with a Safety Score of 80 or more, sorted by Safety, APY or Match (three questions on risk, time and access).
  Type an amount and every route quotes it live, with what it leaves over 1 month, 6 months or a year after entry and
  exit costs, and Best quote on the winner. Split spreads a deposit across the two or three highest-scoring top rated
  routes, and Pay with pays for a deposit in SOL or USDC, whichever the route doesn't take. A first launch opens Getting
  started: four steps to a first deposit, each ticking itself, with a tour of the Safety Score on the real screen.
- A route in detail: Details on the deposit card opens the picked route inside it, as on the website's phone card.
  Today's APY and its rank, the Safety Score part by part with each source, the market today (deposit room, borrowers'
  terms, withdrawal caps, the protocol's cut, the backing check, swap depth and every change to its terms), what a
  first deposit costs for your wallet, APY and deposits over 7, 30 or 90 days from Hermes's own record, and the route
  on the market from CoinGecko (below), all from live data, then a link to its page on hermesagg.xyz.
- Market check: on every route, who can mint or freeze its tokens (Hermes's read of each mint account beside
  GeckoTerminal's flags), how much SOL its trading pools hold, and where a staking token trades with the selling that
  moves each market 2%.
- Deposit: type an amount and Hermes quotes it live, shows what you get, the path, the least you get, price impact,
  slippage, a price check against CoinGecko, any one-time rent and the MEV protection tip. Hermes builds and simulates the transaction, your wallet signs
  and sends it with Mobile Wallet Adapter.
- Portfolio: what your wallet holds in each route, its value, what it has earned, how much came from the yield and how
  much from SOL's price, and for staking tokens the market gap. Withdraw from any position, into its own token or SOL
  or USDC, and Reroute it to another route, for the same token or across, in one to three signatures.
- Alerts: follow a route, or every route you hold, on this phone, by email or on Telegram. About every 15 minutes the
  phone checks and tells you when a route leaves Top rated, its APY drops sharply, a lending reserve runs nearly dry, a
  staking token sells under its value or its trading pools empty, or USDC trades under $1. At most once a day per route
  and kind. The phone's own notifications keep the list on the phone; email and Telegram send it to Hermes, as the
  website does.
- Seeker: your `.skr` name and a Seeker Genesis badge on the wallet card.
- Home screen widget: SOL's price and its move over 24 hours from CoinGecko, what your wallet holds across
  Hermes's routes and its move over 24 hours, and the top rated route with the best APY for SOL and for USDC. It follows
  the phone's dark mode (Night or Aurora), shows the routes when it is tall enough, and refreshes every 30 minutes (every
  15 or so with alerts on). Tap a route to open it.
- Updates without a new download: from 1.0.3 the app checks hermesagg.xyz when it opens, downloads any newer build of
  its own code in the background, checks every file against its SHA-256 and runs it the next time it opens. Settings
  says when an update runs. Anything native still comes as a new APK.

Hermes never holds your funds or your keys, and charges no fee.

## Screenshots

| Routes                     | A route                    | On the market                            | Deposit                      |
| -------------------------- | -------------------------- | ---------------------------------------- | ---------------------------- |
| ![Routes](docs/routes.png) | ![JitoSOL](docs/route.png) | ![A year on the market](docs/market.png) | ![Deposit](docs/deposit.png) |

## How Coingecko API is used

Hermes reads rates and safety from the chain and the protocols. CoinGecko adds the market side: what the token you
hold actually trades at, and how it has traded. Each use answers a question a depositor has before signing:

| Question                                       | What Hermes shows                                                                                                                | CoinGecko endpoint                                                                                                                                    |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does my staking token sell at what it's worth? | Market price against the SOL behind it in its pool (read on chain by Hermes), with a state: at value, watch, below               | `/simple/price` (SOL and USD), `/coins/list?include_platform=true`                                                                                    |
| Has it slipped lately?                         | The gap over 7, 30 or 90 days, against Hermes's own record of the pool value                                                     | `/coins/{id}/market_chart`                                                                                                                            |
| How far under its value has it ever traded?    | A year on the market: its worst daily close under its own earlier high, days 1% or more under, and what holding it earned in SOL | `/onchain/networks/solana/pools/{pool}/ohlcv/day` from its deepest SOL pool, a full year in two pages                                                 |
| What did a year in it do?                      | A chart of 10 SOL put into the token a year ago against 10 SOL held, and what staking added in SOL and in dollars                | the same daily closes, and `/coins/solana/market_chart` for SOL's price then and now                                                                  |
| Is it trading at value right now?              | The market price live while a route's Details are open, updated about every 10 seconds                                           | WebSocket `wss://stream.coingecko.com/v1`, the `CGSimplePrice` channel                                                                                |
| Can I get out, and where?                      | The DEX pools it trades in, their depth and today's volume                                                                       | `/onchain/networks/solana/tokens/{mint}/pools`                                                                                                        |
| Who holds it?                                  | The holder count and its move over 30 days, the largest 10 by name, and how much of them sits in programs no key controls        | `/onchain/networks/solana/tokens/{mint}/info`, `/top_holders`, `/holders_chart`                                                                       |
| My USDC route pays in USDC: is USDC at $1?     | USDC against $1 now and its worst hour in 90 days, and a warning before a deposit at 0.5% under                                  | `/simple/price`, `/coins/usd-coin/market_chart`                                                                                                       |
| What is my portfolio worth?                    | Each position and the total in US dollars, and the total's move over 24 hours from prices alone, also on the home screen widget  | `/simple/price` (SOL, USDC, USDT, `include_24hr_change`)                                                                                              |
| Did I earn this, or did SOL move?              | What a SOL position made since its deposits, split into the yield and SOL's own price, each deposit at SOL's price that hour     | `/coins/solana/market_chart` (hourly for 90 days, daily for a year)                                                                                   |
| Is this swap priced fairly?                    | Price check before every swap: what lands against what leaves, at CoinGecko's prices. Amber from 0.5% under, red from 1%         | `/simple/price`                                                                                                                                       |
| Can anyone mint more, or freeze mine?          | Who holds each token's mint and freeze authority: GeckoTerminal's flags, beside Hermes's own read of the mint account            | `/onchain/networks/solana/tokens/{mint}/info`                                                                                                         |
| Where else can it be sold?                     | Every market it trades on, exchanges and onchain, with 24-hour volume and the selling that moves its price 2%                    | `/coins/{id}/tickers?depth=true`                                                                                                                      |
| Are its trading pools emptying?                | Its pools' liquidity in SOL, and an alert when it falls 35% or more within a day                                                 | `/onchain/networks/solana/tokens/{mint}/pools`, read every 30 minutes                                                                                 |
| Where does it trade across Solana?             | The route globe in Details: the token's pools among those Hermes tracks, ringed by DEX, with liquidity and volume                | `/onchain/networks/solana/tokens/{mint}/pools`, `/onchain/networks/solana/pools/multi/{addresses}`, `/onchain/networks/solana/pools/{pool}/ohlcv/day` |
| Who just bought the Hermes token?              | Tala, Hermes's Telegram bot, posts each buy seconds after it lands                                                               | WebSocket, the `OnchainTrade` channel for the token's pools                                                                                           |

The app shows every row but Tala's buys, which post in the Telegram group: the year chart, the live price and the
largest holders in each route's Details, and the yield split in Portfolio. The widget carries SOL's price and the portfolio.
The route globe comes with 1.0.3.

A staking token's value in SOL only rises, so a close under an earlier high is a fall under its value. The worst close
is a floor on how far it fell. A price over 6 hours old is shown but not judged, so a token nobody trades never reads as
a crash.

The app never calls CoinGecko itself. Hermes's API holds the key on its server, calls CoinGecko, keeps the answers in
memory (prices a minute, history and pools up to an hour, the year's record and holders 6 hours) and serves them with
their credit: `GET /api/peg`, `GET /api/peg/:id`, `GET /api/peg/:id/live`, `GET /api/peg/:id/record`,
`GET /api/peg/stable`, `GET /api/widget` for the home screen widget, and for the
Market check `GET /api/market-check/:id`, `GET /api/market-check/prices` and `GET /api/market-check/drains`. Portfolio's
dollar values come with `GET /api/portfolio/:address`, which names each price's source: CoinGecko, or Jupiter for a token
CoinGecko doesn't answer for. No key ships in
the APK. Every screen with CoinGecko data says "Data powered by" beside CoinGecko's logo, the logo from CoinGecko's
Brand Kit and linked to CoinGecko, and "On-chain data provided by GeckoTerminal" beside onchain data (in the app from
1.0.3, through an over-the-air update; 1.0.2 says "Price data by CoinGecko"). The website's route pages and app show
the same data.

Code: [`backend/src/services/coingecko.ts`](../backend/src/services/coingecko.ts),
[`peg.ts`](../backend/src/services/peg.ts), [`market-record.ts`](../backend/src/services/market-record.ts),
[`backend/src/api/peg.ts`](../backend/src/api/peg.ts), and in the app
[`market-cards.tsx`](src/features/hermes/market-cards.tsx) and [`route-details.tsx`](src/features/hermes/route-details.tsx).

## How Solana Mobile is used

- Built from Solana Mobile's official template (`npx solana-mobile create`, expo-kit-wallet): a native Android app with
  Expo and React Native, not a web wrapper.
- Mobile Wallet Adapter through `@wallet-ui/react-native-kit`: `connect` to authorise, and `signAndSendTransaction` to
  sign every deposit and withdrawal. On Seeker that is Seed Vault; Phantom, Solflare and Backpack work too. The wallet
  sees the app as Hermes from hermesagg.xyz.
- `.skr` names with `@solana-mobile/skr-domain` and the Seeker Genesis Token with `@solana-mobile/skr-genesis-token`,
  read on mainnet.
- Alerts run on the phone with `expo-background-task` and local notifications from `expo-notifications`. What you
  follow stays on the device in MMKV storage, unless you also choose email or Telegram.

## Built from 1 December 2026

Hermes (the yield router at hermesagg.xyz, its API, Safety Score and deposits) went live on 23 October 2026. This app,
`mobile/`, was built for the hackathon from 1 December, all of it. Every feature Hermes gained in that time, on the
website, the API and here, is listed with its date in the [main README](../README.md#built-from-1-december-2026).

In the published app, 1.0.2 (13 December):

- Home with every route, live quotes and Best quote over 1 month, 6 months or a year, Top rated, the Safety, APY and
  Match sorts, Split, Pay with SOL or USDC, and Getting started with a tour of the Safety Score (9 to 12 December).
- A route's Details: the Safety Score part by part, the market today and every change to its terms, swap depth, what a
  first deposit costs your wallet, its APY and deposits over time (7 to 12 December).
- CoinGecko in every route: the market price against the SOL behind it, a year on the market, the live price, who
  holds it, USDC against $1, and the Market check (9 and 10 December).
- Deposits, Withdraw into any token and Reroute, signed with Mobile Wallet Adapter, with MEV protection and a price
  check against CoinGecko (7 to 12 December).
- Portfolio in dollars at CoinGecko's prices with the 24-hour move, the yield split from SOL's price, and `.skr` names
  with the Seeker Genesis badge (9 and 10 December).
- Alerts on the phone, by email or on Telegram, including when a staking token's pools empty (9 December).
- The home screen widget (10 December).

Built and waiting for 1.0.3, which the owner signs:

- Over-the-air updates: new code downloads in the background and runs on the next launch (14 December).
- In-app events for Hermes's own records, with a switch in Settings (14 December).
- Charts you can trace back, with pins for what happened to a route (15 December).
- The route globe in Details: where a staking route's validators run, or where its token trades (15 December).
- Nysa's logo on the Nysa RWA Prime route, and its reward shown apart under the APY and counted only while funded
  (15 December). The route itself shows in every version, since the app reads its routes from the API.
- The best route always shows on Home: Best APY, or Best quote once an amount is typed, picked from every route for
  the token and listed under Top rated with a line when it isn't top rated (15 December).

The API work behind it, all from 1 December: CoinGecko's client and every read in the table above
(`backend/src/services/coingecko.ts`, `peg.ts`, `market-record.ts`, `market-check.ts`, `coingecko-stream.ts`,
`peg-stream.ts`, `sol-history.ts`, `solana-activity.ts`), the widget's answer (`backend/src/api/widget.ts`) and the
update endpoint (`frontend/app/android/updates/route.ts`).

Deposits and withdrawals reuse Hermes's existing API (`POST /api/deposit/quote` and `/build`, `POST /api/withdraw/quote`
and `/build`), which builds each transaction with the user as the only signer, simulates it, and adds a Jito tip
against front-running on swaps.

## Run it

You need Node 22, JDK 17 or 21, and the Android SDK (platform 36, build tools, NDK) with `ANDROID_HOME` set.

```bash
cd mobile
npm install
cp .env.example .env          # optional: point the app at another API or RPC
npx expo prebuild -p android  # generates android/
npx expo run:android          # a debug build on a phone or emulator over USB
```

A release APK:

```bash
cd mobile/android
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
# app/build/outputs/apk/release/app-release.apk
```

This APK is signed with the template's debug key, which is fine for sideloading on your own phone. The published APK is
built without a signature and signed with the owner's release key, which stays off this repo (steps in
[store/LISTING.md](store/LISTING.md#signing-key)). To check a download is Hermes's own:

```bash
apksigner verify --print-certs hermes-android-1.0.2.apk
# Signer #1 certificate SHA-256 digest: 93452cc4728987dfd8d2879e95207233990b8c8fb8352593badd74cd448cb433
```

The app talks to Hermes's live API at `https://api.hermesagg.xyz` by default. To run the API yourself, see the
[main README](../README.md), set `COINGECKO_API_KEY` for it, and set `EXPO_PUBLIC_HERMES_API_URL` to its address.

## Privacy

What you follow stays on the phone. Connecting a wallet sends its address to Hermes to read what it holds and to build
the transactions you ask for, and Hermes keeps it with the transactions it builds. While Analytics is on in Settings,
the app also tells Hermes what you do in it, with that address. The phone keeps the address while the wallet is
connected, so the home screen widget can show your positions; Disconnect forgets it. The check for updates sends only
the app's version and the ids of its builds. Every transaction you sign is public on Solana. Full policy:
[hermesagg.xyz/docs/privacy](https://www.hermesagg.xyz/docs/privacy). Terms:
[hermesagg.xyz/docs/terms](https://www.hermesagg.xyz/docs/terms).

<p>
  Data powered by
  <a href="https://www.coingecko.com/en/api/?utm_source=hermes&utm_medium=referral"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/images/coingecko-on-dark.png"><img src="assets/images/coingecko-on-light.png" alt="CoinGecko" height="20"></picture></a>
</p>

On-chain data provided by [GeckoTerminal](https://www.geckoterminal.com/?utm_source=hermes&utm_medium=referral).

Scaffolded from Solana Mobile's expo-kit-wallet template: see `TEMPLATE-LICENSE`.
