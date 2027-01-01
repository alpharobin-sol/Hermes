# Solana dApp Store listing

One app: Hermes, the native Android app in `mobile/`. The Publisher Portal is at publish.solanamobile.com. Checked
against Solana Mobile's docs, the Publisher Policy (21 Jul 2026) and the Developer Agreement (30 Jun 2026) on 11 Dec 2026.

1. The publisher signs up and passes KYC (Sumsub; 18 or older). No app can be added before approval.
2. Connect a publishing wallet: a new wallet used only for publishing Hermes, kept for every future update. Hold at
   least 0.15 SOL: the portal asks for 0.05 SOL to mint the App NFT and 0.1 SOL for each Release NFT. Approve every
   signing request.
3. Fill in the app details (below) and save, which mints the App NFT. Then Releases, New Version: upload the signed APK
   and write What's New, which mints the Release NFT.
4. Review takes 3 to 4 business days for a new app and 1 to 2 for an update. Results come by email. After 5 business
   days, ask in Solana Mobile's Discord, `#dev-answers`.
5. Approved and published on 13 Dec 2026. The line over the site's header says "Hermes is live on Seeker", and Get the
   app opens hermesagg.xyz/seeker. A listing has no web page, only `solanadappstore://details?id=xyz.hermesagg.app`,
   which opens it on a phone with the dApp Store: the page offers that link on Android and the steps to find Hermes
   by name everywhere. Its screenshots are copies of `screenshots/1-home`, `2-quotes` and `5-score`
   (`frontend/public/seeker`): retake them together.

The listing needs a website (https://www.hermesagg.xyz), a support and contact email (team@hermesagg.xyz), the terms
(https://www.hermesagg.xyz/docs/terms) and the privacy policy (https://www.hermesagg.xyz/docs/privacy). The portal
opens every link: a broken or private page is the most common reason for a rejection. The terms carry the clause the
Developer Agreement asks of every app's license (The Android app and app stores: Solana Mobile is not a party and has no
liability), and the app's Settings links both pages.

What review checks, from the portal's moderator list: the pages above, no suggestion of an affiliation (protocols are
named as routes, never partners), a production build that installs, permissions that the app needs (Hermes asks only
for notifications), no crash at launch or in basic use, and the wallet flows: connect, disconnect, transaction prompts,
fees, outcomes and errors.

## Hermes

- Package: `xyz.hermesagg.app` (permanent once submitted)
- Name (25 at most): Hermes: Solana Yield
- Subtitle (50 at most): Earn on SOL & USDC. Every route rated live.
- Icon: `icon-512.png` (512 square, no transparency)
- Banner: `hermes-seeker-banner-1200x600.png` (12 Dec 2026: the subtitle beside the app on live data, over the fresco)
- Screenshots: 4 to 8 phone screenshots, 9:16, under 3 MB each, at least 1080 wide, all the same size as the first.
  A video can take a slot (mp4, 30 MB at most). In `screenshots/`, upload in this order: `1-home` (Home), `2-quotes`
  (live quotes for an amount), `3-split` (Split across top rated routes), `4-details` (a route's Details),
  `5-score` (its Safety Score part by part), `6-year` (its year on the market), `7-deposit` (the deposit review) and
  `8-aurora` (Home in Aurora). Taken on 12 Dec 2026 from the app's web preview at phone size on live mainnet data,
  after six routes and USDT came off: 1080 by 1920, about 220 to 265 KB each. Retake them when the app's screens change.
- Category: Solana Mobile picks it on approval (Finance fits). Countries: all.

Editor's Choice (the portal's section for a feature in the store; 12 Dec 2026):

- Headline (50 at most): Know the risk before you chase the yield
- Tag (12 at most): Safety Score
- Graphic (1200 square): `hermes-editors-choice-1200x1200.png` (Jito's Safety Score, part by part with its sources,
  beside the app's live quotes, under the fresco's arch with the wordmark; the foot is kept quiet in case the store
  sets the headline over it). Solana Mobile's docs don't say where the headline sits, so check the portal's Listing
  Preview after upload. The numbers are that night's live data, so redo the graphic if it is used long after.

Description (one paragraph; 12 Dec 2026, after the App Store copy of Robinhood, Coinbase, Phantom, Revolut,
Wealthfront, Kraken, Cash App and Betterment: a verb and the tickers in the subtitle, an outcome first, trust early, the
risk line last):

> Hermes shows where your SOL and USDC earn on Solana, and rates each route before you deposit. It compares live yields
> across Jito, Marinade, Kamino, Jupiter, Sanctum and more. Each route gets a Safety Score out of 100, built from data
> Hermes reads on chain: size, track record, outflows, how easily you can exit, and its backing. Every score shows its
> sources. Hermes learns from every swap it builds, so Best quote ranks routes by what they really fill at, not just
> what they quote. Deposit, split across top rated routes, pay with another token or move to a better route. Alerts
> tell you when a rate, score or backing changes. You sign every transaction in your own wallet, and Hermes never holds
> your funds. Rates vary and DeFi carries risk, including loss of funds. Price data by CoinGecko.

Notes for review:

> Connect any Mobile Wallet Adapter wallet. Routes, each route's Details and alerts work without a wallet. Deposits and
> withdrawals move real funds on mainnet; 0.05 SOL is enough to try one.

The website at hermesagg.xyz stays the web version. It needs no dApp Store listing of its own while the native app
carries the name; if one is wanted later, Solana Mobile's web shell wraps it under a different package.

## Signing key

The app is signed with a release key, and every update must be signed with the same key. The owner makes and keeps the
key, backed up offline. It never goes in git (`*.keystore` and `*.jks` are ignored).

```bash
keytool -genkeypair -v -keystore hermes-release.keystore -alias hermes -keyalg RSA -keysize 2048 -validity 10000
```

The key was made on 9 Dec 2026 (alias `hermes`, RSA 2048). Its certificate's SHA-256 digest, which every Hermes APK
carries and anyone can check with `apksigner verify --print-certs`:

```
93452cc4728987dfd8d2879e95207233990b8c8fb8352593badd74cd448cb433
```

A release, step by step:

1. Raise `version` and `android.versionCode` in `app.json` (1.0.0 was versionCode 1).
2. Build without a signature: `npx expo prebuild -p android --clean`, then in `android/app/build.gradle` delete the
   `signingConfig signingConfigs.debug` line inside `buildTypes { release { ... } }`, raise Gradle's class memory in
   `android/gradle.properties` (`org.gradle.jvmargs=-Xmx3072m -XX:MaxMetaspaceSize=1536m`: since expo-updates the
   default 512m runs out), then `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`. The APK is
   `android/app/build/outputs/apk/release/app-release-unsigned.apk`. Record the version's native fingerprint in
   `store/runtimes.json` (`node node_modules/expo-updates/bin/cli fingerprint:generate --platform android`, its `hash`),
   with the versionCode: updates for that version are checked against it (below).
3. The owner signs it, outside the repo, in the folder that holds the keystore:

   ```bash
   apksigner sign --ks hermes-release.keystore --ks-key-alias hermes --out hermes-android-X.Y.Z.apk hermes-android-X.Y.Z-unsigned.apk
   apksigner verify --print-certs hermes-android-X.Y.Z.apk
   ```

   Run each line alone: a second pasted line can land in the password prompt.

4. Publish a GitHub release tagged `hermes-android-vX.Y.Z` with the signed APK, then upload the same APK to the
   Publisher Portal.

What's New for 1.0.1 (versionCode 2), for the portal's release form:

> A home screen widget with SOL's price, your positions and the best top rated route for SOL and USDC. A Market check on
> each route: who can mint or freeze its token, the markets it trades on, and a price check against CoinGecko before you
> swap. An alert when a staking token's trading pools empty fast. App data is no longer copied to backups.

What's New for 1.0.3 (versionCode 4, published 1 Jan 2027):

> Deposit to your wallet with a QR code. The app opens on the last rates at once and refreshes them in the background,
> and updates download at less than half the size. From this version, updates arrive without a new download.

What's New for 1.0.2 (versionCode 3):

> A new look in Night and Aurora, laid out like Hermes on a phone's browser. Everything the website's app has is here
> now: live quotes for every route with Best quote over 1 month, 6 months or a year, Match, Split across top rated
> routes, Pay with SOL or USDC, Withdraw into another token, Reroute between routes, alerts by email or Telegram as well
> as on the phone, and Getting started on a first launch. Details on the card opens each route in full: the year in the
> route, the live market price, who holds it and what a deposit costs your wallet.

What's New for 1.0.3 (versionCode 4):

> Fixes and new features now reach the app without a new download: it checks for them when it opens and runs them the
> next time. The app also tells Hermes how you use it, as the website does: the routes you open, the amounts you type
> and the quotes you ask for, with your wallet's address, so Hermes can see which routes people pick and where they
> stop. Never a balance or a key. Turn it off any time in Settings, under Analytics.

Notes for review, from 1.0.3:

> From 1.0.3 the app updates its own JavaScript and images over the air (Expo Updates): on launch it asks
> https://www.hermesagg.xyz/android/updates, downloads the files the answer names and checks each against its SHA-256
> before running it. Native code, permissions and the signing key change only through a new APK submitted here.

## Updates without a new APK

From 1.0.3 the app runs expo-updates. On each launch it asks https://www.hermesagg.xyz/android/updates with its
runtime version (its `version`), downloads the newest update for that version in the background and runs it from the
next launch. An update carries only JavaScript and images: anything native (a new package with native code, a plugin, a
permission, `app.json`'s Android settings, Expo's own version) needs a new APK with a higher version, and phones on the
old version keep the old code. Settings shows "updated" and the date beside the version while an update runs.

Keep `mobile/package.json` and its lock at the versions the APK was built with: a bumped package with native code changes the fingerprint and the update is refused (27 Dec 2026, after Dependabot's #213 did that). Raise them with the next APK.

One click (27 Dec 2026): on GitHub, Actions → Publish Android update → Run workflow (publish, dry-run or rollback). It runs steps 2 to 4 below on `main` on GitHub's servers and opens the manifest PR; merge it and the site's deploy turns the update on. The steps by hand:

1. Merge the change to `main` as usual, and check it in the web preview.
2. On a checkout of `main`, in `mobile/`: `node scripts/publish-update.mjs --dry-run` exports the bundle and says what
   would go out. It refuses when the checkout's native fingerprint differs from the APK's in `store/runtimes.json`: then
   the change needs a new APK.
3. `node scripts/publish-update.mjs` uploads the files to the GitHub pre-release `hermes-android-updates-<version>`
   (named by SHA-256, only those it lacks), reads each back and checks its hash, then writes the manifest into
   `frontend/lib/android-updates.json`. Needs `gh` signed in with write access to the repo.
4. Commit that file on a branch and merge it through a PR. Phones get the update once Vercel deploys it.
5. To undo: `node scripts/publish-update.mjs --rollback`, then merge that file the same way. Phones go back to the code
   their APK shipped with, at their next two launches. Publishing again moves them forward.

An update counts only when it is newer than the APK's own build: the app runs whichever is newest. So publish after the
APK is built, never from a build older than it.

The trust root is the site's deploy: the manifest names each file's SHA-256, and the app refuses a file that doesn't
match. Updates are not code-signed: that needs a certificate inside the APK and its key kept outside the repo.

Releases: [1.0.0](https://github.com/alpharobin-sol/hermes-android/releases/tag/hermes-android-v1.0.0) (9 Dec 2026),
[1.0.1](https://github.com/alpharobin-sol/hermes-android/releases/tag/hermes-android-v1.0.1) (once the owner signs and publishes
it).
