# Solana dApp Store listings

Two apps under one publisher. The Publisher Portal is at publish.solanamobile.com. The publisher finishes KYC there
first, then connects a publishing wallet with about 0.05 SOL. Review takes about 3 to 4 business days.

Both need: a website (https://www.hermesagg.xyz), a support email, the terms (https://www.hermesagg.xyz/docs/terms)
and the privacy policy (https://www.hermesagg.xyz/docs/privacy).

## Hermes Peg Watch (native app)

- Package: `xyz.hermesagg.pegwatch` (permanent once submitted)
- Name (25 at most): Hermes Peg Watch
- Short description (50 at most): Staking tokens against their pool value
- Icon: `icon-512.png` (512 square, no transparency)
- Banner: `banner-1200x600.png`
- Screenshots: 4 to 8 phone screenshots, 9:16, under 3 MB each, taken on the phone
- Category: Finance

Long description:

> Hermes Peg Watch puts each Solana liquid staking token's market price beside the SOL it holds in its pool. JitoSOL,
> mSOL, INF, JSOL, bSOL, BNSOL, jupSOL, bbSOL, hSOL and dSOL, live.
>
> A token that sells under its pool value costs you the gap when you sell it. Peg watch shows the gap for every token,
> its history over 7, 30 or 90 days, the DEX pools it trades in, its APY and its Hermes Safety Score.
>
> Pick the tokens to watch and the phone tells you when one sells 0.5% or more under its value. Connect your wallet to
> see the staking tokens you hold, and exit to SOL with one signature: Hermes builds and checks the swap, your wallet
> signs it. Hermes never holds your funds or your keys, and charges no fee.
>
> Real funds on Solana mainnet. Nothing here is a promise of a return. Price data by CoinGecko.

Notes for review:

> Connect any Mobile Wallet Adapter wallet. Peg watch, token pages and alerts work without a wallet. Exit to SOL needs a
> wallet holding a staking token such as JitoSOL; it swaps on mainnet with real funds.

## Hermes (the website, in Solana Mobile's webshell)

- Package: `xyz.hermesagg.app` (permanent once submitted)
- URL wrapped: https://www.hermesagg.xyz/app
- Name (25 at most): Hermes: Solana Yield
- Short description (50 at most): Compare Solana yields. Deposit from your wallet.
- Icon: `icon-512.png`
- Banner: `hermes-web-banner-1200x600.png`
- Category: Finance

Long description:

> Hermes is a guide to Solana yield. It shows live rates for staking and lending routes side by side, rates every route
> with a Safety Score built from live data, and leads with the routes that score well.
>
> Pick a route and Hermes builds the deposit. You sign it in your own wallet, and routed deposits never touch Hermes.
> Portfolio shows what you hold and what it has earned, with Withdraw and Reroute. Alerts tell you when a rate drops, a
> better route opens or a reserve runs nearly dry.
>
> Real funds on Solana mainnet, capped per deposit in beta. Nothing here is a promise of a return.

Notes for review (while the private beta gate is up, until 14 December 2026):

> The app opens with an access code until our public launch on 14 December. Code for review: (the owner adds one of
> the 20 codes here in the portal, never in the repo).

Build it:

```bash
npx solana-mobile@latest webshell init hermes-webshell \
  --url https://www.hermesagg.xyz/app \
  --app-name "Hermes" \
  --application-id xyz.hermesagg.app \
  --version-code 1 --version-name 1.0.0 \
  --keystore-path hermes-release.keystore --keystore-alias hermes
cd hermes-webshell
SOLANA_MOBILE_KEYSTORE_PASSWORD=… SOLANA_MOBILE_KEY_PASSWORD=… npx solana-mobile@latest webshell build
```

## Signing keys

Each app is signed with a release key, and every update must be signed with the same key. The owner makes and keeps
the keys, backed up offline. They never go in git (`*.keystore` and `*.jks` are ignored).

```bash
keytool -genkeypair -v -keystore hermes-pegwatch.keystore -alias hermes -keyalg RSA -keysize 2048 -validity 10000
```
