# Hermes Peg Watch

An Android app for Solana Seeker that watches every liquid staking token Hermes routes to. It puts each token's market
price beside the SOL it holds in its pool, tells you when one sells under that value, and gets you out to SOL with one
signature from your own wallet.

Part of [Hermes](https://www.hermesagg.xyz), a guide to Solana yield. Built for the Long Tail hackathon (Superteam
Earn x CoinGecko), Seeker Mobile Apps track.

- Download the APK: [GitHub release peg-watch-v1.0.0](https://github.com/alpharobin-sol/Hermes/releases/tag/peg-watch-v1.0.0)
- Real funds: the app runs on Solana mainnet. Start small.

## Why

A staking token such as JitoSOL is a claim on SOL in a stake pool. You can leave two ways: unstake from the pool (an
epoch or more) or sell on a DEX (now). When the market price drops under the pool value, selling now costs you the gap.
That gap is an early sign of trouble in a pool, and a wallet shows it to you only when you sell.

Peg watch shows the gap for ten staking tokens, live:

| Token   | Protocol         |
| ------- | ---------------- |
| JitoSOL | Jito             |
| mSOL    | Marinade         |
| JSOL    | JPool            |
| INF     | Sanctum Infinity |
| bSOL    | BlazeStake       |
| BNSOL   | Binance          |
| jupSOL  | Jupiter          |
| bbSOL   | Bybit            |
| hSOL    | Helius           |
| dSOL    | Drift            |

## What it does

- Peg watch: every token's gap, market price against pool value, with a state: At value (within 0.5%), Watch (0.5% to
  1% under), Below value (1% or more under), and Price stale when CoinGecko's price is over 6 hours old.
- Token page: the gap now, the market price, the pool value, what selling 10 tokens on Jupiter costs, the APY, the
  Safety Score, the gap over 7, 30 or 90 days (drag across the chart to read a point), and the DEX pools it trades in.
- Your tokens: connect your wallet to see the staking tokens it holds, each with its gap.
- Exit to SOL: sell 25%, 50% or all of a token back to SOL. Hermes builds the Jupiter swap and simulates it, your wallet
  signs and sends it. The screen shows the quote, the least you get, the cost against pool value, the slippage limit
  and the MEV protection tip before you sign.
- Peg alerts: pick the tokens to watch. About every 15 minutes the phone checks and notifies you when one sells 0.5% or
  more under its value, at most once a day per token. A tap opens the token.
- Wallet: your `.skr` name and a Seeker Genesis badge when your wallet holds the token.

Hermes never holds your funds or your keys, and charges no fee.

## Screenshots

| Peg watch                        | Wallet and alerts          |
| -------------------------------- | -------------------------- |
| ![Peg watch](docs/peg-watch.png) | ![Wallet](docs/wallet.png) |

## How Coingecko API is used

CoinGecko is the market side of every gap. The app never calls CoinGecko itself: Hermes's API holds the key on its
server, calls CoinGecko, and serves the data with its credit at `GET /api/peg` and `GET /api/peg/:id`. No key ships in
the APK. Code: [`backend/src/services/coingecko.ts`](../backend/src/services/coingecko.ts) and
[`backend/src/services/peg.ts`](../backend/src/services/peg.ts).

| CoinGecko endpoint                                                       | What Hermes reads                                                 | Kept             |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------- | ---------------- |
| `/coins/list?include_platform=true`                                      | The coin id of each token, found by its Solana mint               | A day            |
| `/simple/price?ids=…&vs_currencies=sol,usd&include_last_updated_at=true` | Every token's price in SOL and USD, in one call                   | A minute         |
| `/coins/{id}/market_chart?vs_currency=sol`                               | Price history in SOL for the gap over 7, 30 or 90 days            | 20 to 60 minutes |
| `/onchain/networks/solana/tokens/{mint}/pools`                           | The token's DEX pools: liquidity, 24-hour volume and price in SOL | 10 minutes       |

The pool value comes from the chain: Hermes reads each stake pool's account for its SOL per token, and keeps its own
record of it every 10 minutes. The gap is market price over pool value, minus one. A price over 6 hours old is shown but
not judged, so a token nobody trades (dSOL today) never reads as a crash.

Every screen with CoinGecko data says "Price data by CoinGecko" next to it, linked to CoinGecko's API page.

## How Solana Mobile is used

- Built from Solana Mobile's official template (`npx solana-mobile create`, expo-kit-wallet): a native Android app with
  Expo and React Native, not a web wrapper.
- Mobile Wallet Adapter through `@wallet-ui/react-native-kit`: `connect` to authorise, and `signAndSendTransaction` to
  sign the exit swap. On Seeker that is Seed Vault; Phantom, Solflare and Backpack work too. The wallet sees the app as
  "Hermes Peg Watch" from hermesagg.xyz.
- `.skr` names with `@solana-mobile/skr-domain` and the Seeker Genesis Token with `@solana-mobile/skr-genesis-token`,
  read on mainnet.
- Peg alerts run on the phone with `expo-background-task` and local notifications from `expo-notifications`. The watch
  list stays on the device in MMKV storage.

## Built from 1 December 2026

Hermes (the yield router at hermesagg.xyz, its API, Safety Score and swap engine) existed before the hackathon. Built
for it, from 1 December:

- This app, `mobile/`, all of it.
- The CoinGecko client and Peg watch in Hermes's API: `backend/src/services/coingecko.ts`, `backend/src/services/peg.ts`,
  `backend/src/api/peg.ts`, and the pool value series in `backend/src/services/history.ts` (`tokenValueSeries`).

The exit reuses Hermes's existing withdraw API (`POST /api/withdraw/quote` and `/build`), which builds the Jupiter swap
with the user as the only signer, simulates it, and adds a Jito tip against front-running.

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

This APK is signed with the template's debug key, which is fine for sideloading. The dApp Store build is signed with the
publisher's own release key, kept off this repo.

The app talks to Hermes's live API at `https://api.hermesagg.xyz` by default. To run the API yourself, see the
[main README](../README.md), set `COINGECKO_API_KEY` for it, and set `EXPO_PUBLIC_HERMES_API_URL` to its address.

## Privacy

The watch list stays on the phone. Connecting a wallet sends its address to Hermes to read what it holds, and Hermes
doesn't keep it. Every transaction you sign is public on Solana. Full policy:
[hermesagg.xyz/docs/privacy](https://www.hermesagg.xyz/docs/privacy). Terms:
[hermesagg.xyz/docs/terms](https://www.hermesagg.xyz/docs/terms).

Price data by [CoinGecko](https://www.coingecko.com/en/api/?utm_source=hermes&utm_medium=referral).

Scaffolded from Solana Mobile's expo-kit-wallet template: see `TEMPLATE-LICENSE`.
