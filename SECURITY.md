# Security

Hermes is a non-custodial router for Solana yield, live on mainnet beta with real funds. It builds unsigned transactions. Your wallet signs and sends them. No Hermes vault or contract holds money today.

## What Hermes never does

- Hold your funds. Every deposit goes from your wallet straight to the protocol.
- Ask for, store or handle a private key or seed phrase.
- Sign for you. Every transaction waits for your wallet.
- Message you first. Hermes admins never DM first, on Telegram, X or anywhere else. Anyone who does is not Hermes.

## How every transaction is checked

The API builds each transaction, checks it and simulates it before it reaches your wallet.

| Route | Built from | Checks before you sign |
| --- | --- | --- |
| Staking tokens through Jupiter | Jupiter's swap API | You are the only signer, so no co-signer can be slipped in. The minimum you receive is held to the quote on chain. Price impact is capped. |
| Jito, Marinade direct | The stake pool and Marinade programs, built by Hermes | Simulated. Built only when it gives more than a Jupiter swap. |
| Kamino Lend | Kamino's transaction API | Only the programs a deposit uses. No top-level token transfer or approval. Wrapped SOL moves only between your own accounts. SOL leaving the wallet beyond the deposit is bounded. |
| Jupiter Lend | Jupiter Lend's deposit instruction | Jupiter Lend's program only, you the only signer. |
| Steakhouse USDC | Kamino's vault API | Only the vault, farm, token and compute budget programs, this vault and its farm, token accounts only for you. Simulated: exactly the deposit leaves the wallet, and SOL only for rent. |
| Project 0 | The program's interface, built by Hermes | Simulated: exactly the deposit leaves the wallet, and SOL only for rent. An account that borrows is refused. |
| Withdrawals and Reroute | The same builders | Simulated. SOL may not leave the wallet beyond the fee and a token account. |

A compromised protocol response can at worst fail. It can't move funds you didn't ask to move.

Beta caps limit what any one deposit can risk: 50 SOL or 10,000 USDC.

## Secrets

| Do | Don't |
| --- | --- |
| Keep API keys, RPC URLs with keys, the database URL, bot tokens and email keys on Render only | Commit a key, a token or a `.env` file |
| Use `NEXT_PUBLIC_` variables only for values anyone may see | Put a secret in a `NEXT_PUBLIC_` variable: it ships to every browser |
| Rotate a key at once if it ever lands in a commit | Paste keys into issues, pull requests or chats |

`.env` files are ignored by git. The full list of settings is in [`backend/.env.example`](backend/.env.example), [`frontend/.env.example`](frontend/.env.example) and [`mobile/.env.example`](mobile/.env.example). CI scans every pull request and every push to `main` for keys with [gitleaks](https://github.com/gitleaks/gitleaks) and the rules in [`.gitleaks.toml`](.gitleaks.toml), and fails when it finds one.

## API protections

- Rate limits per client and across everyone on the endpoints that read the chain or call Jupiter.
- CORS limited to the Hermes site.
- Tala's Telegram webhook checks a secret header before anything else, and catches every error so it can't stop the API.

## Reporting a vulnerability

Please report security issues privately, never in a public issue.

1. Use GitHub's private reporting: the **Security** tab of this repository, then **Report a vulnerability**.
2. Or send a direct message to [@Hermes_agg](https://x.com/Hermes_agg) on X asking for a private channel. Don't put the details in the first message.

Tell us what you found, how to reproduce it, and what it could put at risk. We reply as soon as we can and keep you posted until it's fixed. Please give us time to fix an issue before you share it.

In scope: the site at hermesagg.xyz, the API, and the code in this repository.

Out of scope: bugs in the protocols Hermes routes to (report those to the protocol), social engineering, and load or denial-of-service tests.

There is no bug bounty today.
