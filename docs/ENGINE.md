# Hermes engine

The plan for Hermes's routing engine (owner's ask, 7 December 2026): route yield, swaps, risk and capital together. Price aggregation plus yield aggregation: a capital routing engine, the base of what the owner calls the Solana Liquidity OS. `docs/VISION.md` says why, `AGENTS.md` tracks what ships, and every new route still passes `docs/INTEGRATIONS.md` one at a time.

The engine learns from what happens on chain: every quote, build and confirmed transaction updates how Hermes judges a path. It does that with plain statistics Hermes can show, never a model it can't explain.

## Decisions (owner, 7 Dec 2026)

- Jupiter's free plan: one key (`JUPITER_API_KEY` on Render, set by the owner 7 Dec) at 60 requests a minute for the organisation. Swaps use it; Lend and prices stay on lite-api. Live quotes stay in the visitor's browser, and each real quote happens when the deposit is built.
- RFQ only when the user stays the only signer. Jupiter's RFQ (JupiterZ) needs the market maker to pay the fee and sign at settlement, so it stays out. Hermes compares Jupiter's router, DFlow and OKX through Jupiter's Swap API V2 with JupiterZ excluded, and refuses any transaction with a second signer, Jupiter's gas sponsor included.
- Still open: whether the US rule reads venue terms as well as issuer terms (Jupiter's interface terms exclude US wallets, its API licence doesn't), and which new routes go first (JupUSD Earn, Kamino's RWA USDC vault, Hastra PRIME, JLP). Until the owner decides, the rule stays as it is and no new route goes in.

## Research (7 Dec 2026)

- Swaps: Jupiter launched Swap API V2 (`api.jup.ag/swap/v2`) on 31 Mar 2026: `/build` returns instructions from its router (no Jupiter fee, the user the only signer); `/order` and `/execute` run a meta-aggregator (Jupiter's router, JupiterZ, DFlow, OKX) and send through Jupiter's own sender. The v1 endpoints Hermes uses still answer but are no longer maintained, and lite-api.jup.ag will be retired with no date set. Keys: free 1 request a second, $25 a month for 10.
- MEV: Solana has no public mempool; sandwiches come from leaders. For a user who signs in their own wallet, the slippage limit is the defence that always holds. Hermes's fixed 0.5% is loose: Jupiter's real-time estimate gave 0.15% for 1 SOL to USDC. Private sending (Helius MEV Protect, which skips leaders linked to sandwiches; Jito bundles) only applies when Hermes sends the transaction itself, which wallets increasingly steer apps away from.
- Swap then deposit: Jupiter's router already reaches Jupiter Lend's jl tokens and staking tokens in one swap. Nothing found compares routes across protocols and then swaps into the one picked (Kamino Lend, Project 0): that is new.
- Market risk: every input below can be read from the chain or the protocol's own API, without a key. Kamino's and Jupiter Lend's admins are Squads multisigs with 12-hour and 6-hour time locks; Project 0's admin is unconfirmed; Marinade's is a council vote of 3 days.
- RWA: most tokenized treasuries need issuer KYC and an allowlisted wallet, so a router can't build them. What can be routed reuses Hermes's own paths: Kamino vaults lending against RWA collateral, RWA tokens with deep Jupiter liquidity, and more Jupiter Lend Earn pools.

## Engine I: market risk (built 7 Dec 2026)

What each route's market looks like right now, read live, so the router and the Safety Score weigh more than APY. Code: `backend/src/services/market.ts` (every source read every 10 minutes, kept a day when one fails), `frontend/components/app/market.tsx` (The market today and the changes, under the picked route and on each route page). `AGENTS.md` (Live) has the full account.

- Room to deposit (built). A reserve's deposit limit and what is left: Kamino reserves (`depositLimit`), Project 0 banks (`deposit_limit`), Kamino vaults (`deposit_cap`), Marinade's staking cap. A lending amount over the room gets "No quote" with the reason, before anything is built. Jupiter Lend Earn has no deposit cap; its limit is on withdrawals, which Hermes already shows.
- Borrowers' terms (built). For lending: the highest LTV any collateral gets and where it is liquidated, which collateral and how many kinds, the borrow limit, Kamino's withdrawal cap, and the cut. Project 0's weights and rate curve are recorded for the change log, not shown yet.
- Backing (solvency, built), checked on chain:
  - Stake pools: the SOL in the validator list plus the reserve equals the pool's total, every entry is current for the epoch, and the token's supply matches the pool's.
  - Marinade: active stake, cooling down and the reserve, less unstake tickets, back mSOL's supply at its price.
  - Sanctum Infinity: the SOL value of every token it holds adds up to its total.
  - Lending: the value of a share only rises. A drop means a loss was spread over depositors.
  - Kamino vaults: what the vault holds and has lent backs its shares at the share price.
  A failed check takes 25 points off the Safety Score (the Backing deduction) and the route leaves Top rated. A check between updates (a new epoch) waits instead of failing. A fall in value shows as a loss for 30 days.
- Parameter changes (built). Hermes keeps each market's parameters (LTV, thresholds, limits, rate curve, fees, oracle settings) and records every change with the date, before and after (`GET /api/yields/:id/changes`, 90 days). The route shows its changes, and anyone following it gets a Terms changed alert.
- Depegs: already measured (a sale against the pool value, in the score's exit part and as an alert at 1%).

## Engine II: swap routing (built in part, 7 Dec 2026)

- Swap API V2 (built). Every swap Hermes builds (a staking token deposit, a withdrawal back to SOL, a Reroute between staking tokens) and every swap quote it takes comes from `api.jup.ag/swap/v2/build` with the key: Jupiter's router returns the instructions and Hermes assembles the transaction, the user paying and the only signer, simulated before the wallet sees it, the compute limit set from that simulation and the priority fee capped at 0.001 SOL. Code: `backend/src/services/swap.ts`. One queue paces the key's 60 calls a minute (30 without a key) in two lanes: a wallet's quotes and builds first, background reads only while less than half the minute is used (`backend/src/services/jupiter.ts`). Lend and price calls stay on lite-api, counted per IP, off the key's budget. The site's live quotes still run in the visitor's browser on lite-api.
- `/order` (measured, not used). Jupiter's meta-aggregator (its router, JupiterZ, DFlow, OKX). With nothing excluded, 1 SOL to USDC went to JupiterZ, gasless, with a market maker signing: out by the owner's rule. With JupiterZ excluded, on 7 Dec for all ten staking tokens in and out at 1 and 10 SOL (40 quotes), it picked Jupiter's own router every time and returned between 0 and 0.02 basis points less than `/build`. Its transactions are made for Jupiter's `/execute`, which sends them itself. So Hermes builds from `/build` and measures again before adding a venue. Measured again on 7 Dec for Pay with's pairs (SOL to USDC at 1, 10 and 50 SOL, USDC to SOL, USDC to JitoSOL and USDC to jlWSOL at 100, 1,000 and 10,000 USDC, SOL to jlUSDC at 1, 10 and 50 SOL; 30 quotes, each venue asked at the same moment): `/order` with JupiterZ excluded picked DFlow 5 times and Jupiter's router 25, and returned 0.4 to 5.9 bps less than `/build` every time (median 2.0); with JupiterZ allowed it picked a market maker 7 times and still returned 0.4 to 6.1 bps less every time. `/order` takes Jupiter's fee (2 bps on SOL/USDC, 5 on USDC/JitoSOL); `/build` takes none. `/build` went mostly through BisonFi (22 of 30), Hadron (16) and Manifest (9).
- Titan (measured, not used). Titan's public DART router (`POST api.titan.exchange/dart/swap`, no key, 1 request a second, up to 1 bps fee, instructions with the user the only signer) covers a fixed list of pairs, SOL/USDC among them, no staking tokens. On 7 Dec, 18 SOL/USDC quotes at the same moment as `/build` (1 to 50 SOL, 100 to 10,000 USDC): less in 17, by up to 2.3 bps (median 1.2), more in one, by 0.14 bps. Titan's full meta-aggregator (Gateway, or the Developers Portal: a sandbox key free at 1 request a second, then $25 a month for 10) needs a key from the owner. So no venue is added: a venue goes in when it pays more often, by more than its added calls cost, with the user still the only signer.
- Swap depth (built). Each staking token quoted at 0.1, 1, 10, 100, 1,000 and 10,000, SOL in and tokens out, every 30 minutes in the background lane, as a cost against the pool value. Kept in `swap_depth` (90 days) and read back at start. The exit cost (10 tokens out) and the Safety Score's exit (10,000 out) read from it, so the sweep replaced their own quotes. Shown under the picked route on a laptop and on each route page. Code: `backend/src/services/depth.ts`, `SwapDepth` in `frontend/components/app/market.tsx`.
- Slippage (built). Jupiter's real-time estimate (`slippageBps=rtse`), never above the old fixed 0.5%: on 7 Dec it gave 0.5% for staking tokens and 0.15% for SOL to USDC. Setting it from Hermes's own measured shortfalls waits on Engine IV.
- Still to do: MEV-aware sending when Hermes sends a signed transaction itself (Helius with MEV Protect, or a Jito bundle with a small tip), measured, never claimed. Titan's Developers Portal (a key from the owner) as a second meta-aggregator check.

## Engine III: capital routing (built in part, 7 Dec 2026)

- Pay with (built). A deposit paid with another token the wallet holds: SOL into a USDC route, USDC into a SOL route. The amount stays in the route's token, so the live quotes, caps, split and earnings read as before, and Hermes works out the payment: a first quote at Jupiter's prices, then the payment scaled by what that quote buys (Swap API V2 `/build` ignores exact-out). Jupiter's router reaches staking tokens and Jupiter Lend's jl tokens straight from SOL or USDC (USDC to jlWSOL through Jupiter Lend Earn, USDC to JitoSOL through JupLend AMM), so those routes are one swap, built by Engine II. Kamino Lend, Kamino vaults and Project 0 are two signed steps: the swap into the route's token, then `POST /api/deposit/finish` reads what landed from the confirmed swap (the Reroute code) and builds the plain deposit of that, within the cap and the room left, under 30 minutes after the swap. Paid in SOL, a route keeps back its own hold-back plus the swap's accounts and fees (about 0.0042 SOL more). The browser's estimate is an exact-out quote on lite-api's v1, off the key's budget; the review shows the API's own quote, the one it builds. Code: `backend/src/services/pay-with.ts`, `frontend/components/app/pay-with.tsx`, `pay-dialog.tsx`.
- Still to do: one transaction for Project 0 and Kamino (the swap's instructions, then the deposit's built for the swap's minimum out), so a lending deposit paid in another token signs once.
- Reroute across tokens, and withdrawals into any token.
- Split by depth: where one route's curve says size costs, spread across routes.

## Engine IV: learning from every transaction

- Each confirmed deposit, withdrawal and Reroute already matched on chain (usage) also records what was quoted against what landed, by path and size, never the wallet.
- From that: each path's real shortfall against its quote and how often it lands, used to rank paths, set slippage per route, and pick the priority fee.
- Shown on the admin's Data health, and in Docs once it has enough transactions behind it.

## New routes, through the gate

One at a time, each with a live rate, a Safety Score and an exit. Candidates from the research, waiting on the owner's choice: JupUSD Earn (Jupiter Lend), Kamino's RWA USDC vault, Hastra PRIME and AUTO, JLP (labelled for price risk like an LP), and more staking tokens (dfdvSOL, pSOL, vSOL, pdSOL, jagSOL). Excluded while Hermes doesn't geo-block: OnRe ONyc, Maple syrupUSDC, Ondo USDY, Perena, Etherfuse, Plume Nest. Not routable by anyone without issuer KYC: BUIDL, USTB, VBILL, OUSG, BENJI, ACRED.
