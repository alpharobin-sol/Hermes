# Solana dApp Store listing

One app: Hermes, the native Android app in `mobile/`. The Publisher Portal is at publish.solanamobile.com. The
publisher finishes KYC there first, then connects a publishing wallet with about 0.05 SOL. Review takes about 3 to 4
business days.

The listing needs a website (https://www.hermesagg.xyz), a support email, the terms
(https://www.hermesagg.xyz/docs/terms) and the privacy policy (https://www.hermesagg.xyz/docs/privacy).

## Hermes

- Package: `xyz.hermesagg.app` (permanent once submitted)
- Name (25 at most): Hermes: Solana Yield
- Short description (50 at most): Compare Solana yields. Deposit from your wallet.
- Icon: `icon-512.png` (512 square, no transparency)
- Banner: `hermes-web-banner-1200x600.png`
- Screenshots: 4 to 8 phone screenshots, 9:16, under 3 MB each, taken on the phone (Routes, a route page, its year on
  the market, a deposit, Portfolio)
- Category: Finance

Long description:

> Hermes is a guide to Solana yield. It shows live rates for staking and lending routes side by side, rates every route
> with a Safety Score built from live data, and leads with the routes that score well.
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
