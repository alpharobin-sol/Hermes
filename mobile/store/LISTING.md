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
- Short description (50 at most): Compare Solana yields. Deposit from your wallet.
- Icon: `icon-512.png` (512 square, no transparency)
- Banner: `hermes-web-banner-1200x600.png`
- Screenshots: 4 to 8 phone screenshots, 9:16, under 3 MB each, at least 1080 wide, all the same size as the first,
  taken on the phone (Routes, a route page, its year on the market, a deposit, Portfolio). A video can take a slot
  (mp4, 30 MB at most).
- Category: Solana Mobile picks it on approval (Finance fits). Countries: all.

Long description:

> Hermes is a guide to Solana yield. It shows live rates for Solana yield routes side by side, rates every route with a
> Safety Score built from live data, and leads with the routes that score well.
>
> Each route shows how it trades on the market, from CoinGecko: a staking token's price against the SOL behind it, its
> worst close in a year, the pools it trades in and who holds it, and for USDC routes, USDC against $1.
>
> Pick a route and Hermes builds the deposit. You sign it in your own wallet with Mobile Wallet Adapter, and routed
> deposits never touch Hermes. Portfolio shows what you hold and what it has earned, with Withdraw. Alerts on the phone
> tell you when a route leaves Top rated, its rate drops, a reserve runs nearly dry or a token slips under its value.
>
> Real funds on Solana mainnet, capped per deposit in beta. Nothing here is a promise of a return. Price data by
> CoinGecko.

Notes for review:

> Connect any Mobile Wallet Adapter wallet. Routes, route pages and alerts work without a wallet. Deposits and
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
   `signingConfig signingConfigs.debug` line inside `buildTypes { release { ... } }`, then
   `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`. The APK is
   `android/app/build/outputs/apk/release/app-release-unsigned.apk`.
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

Releases: [1.0.0](https://github.com/alpharobin-sol/Hermes/releases/tag/hermes-android-v1.0.0) (9 Dec 2026),
[1.0.1](https://github.com/alpharobin-sol/Hermes/releases/tag/hermes-android-v1.0.1) (once the owner signs and publishes
it).
