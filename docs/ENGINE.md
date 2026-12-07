# Hermes engine

The plan for Hermes's routing engine (owner's ask, 7 December 2026): route yield, swaps, risk and capital together. Price aggregation plus yield aggregation: a capital routing engine, the base of what the owner calls the Solana Liquidity OS. `docs/VISION.md` says why, `AGENTS.md` tracks what ships, and every new route still passes `docs/INTEGRATIONS.md` one at a time.

The engine learns from what happens on chain: every quote, build and confirmed transaction updates how Hermes judges a path. It does that with plain statistics Hermes can show, never a model it can't explain.

## Decisions (owner, 7 Dec 2026)

- Jupiter's free plan: one key (`JUPITER_API_KEY` on Render) at 1 request a second, shared by every server call. Live quotes lean on price impact curves the server refreshes in the background, and each real quote happens when the deposit is built.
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

## Engine II: swap routing

- Move every swap to Swap API V2 with the key: `/build` for swaps Hermes composes, `/order` with JupiterZ excluded where the swap is the whole deposit. Keep lite-api while it answers.
- Price impact curves per route and direction (sizes on a log scale, 0.01 to 100 SOL), refreshed in the background, stored in the history: impact before an amount is typed, per-route size limits, and the live quote between refreshes.
- Slippage from the curve and Jupiter's real-time estimate, in place of the fixed 0.5%.
- MEV-aware sending: when Hermes sends a signed transaction itself, it goes through Helius with MEV Protect; a Jito bundle with a small tip where it pays. Measured, never claimed.
- More venues as quote sources only where the user stays the only signer: DFlow and OKX through `/order`; Titan's free tier as an independent check.

## Engine III: capital routing

- Any token in: SOL into a USDC route (and back) through the best swap path, then the deposit. One transaction where Hermes builds the deposit's instructions (Jupiter Lend, Project 0), the deposit taking the swap's minimum out; two signed steps otherwise (Kamino), the second built from what landed, the way Reroute's second step is.
- Reroute across tokens, and withdrawals into any token.
- Split by depth: where one route's curve says size costs, spread across routes.

## Engine IV: learning from every transaction

- Each confirmed deposit, withdrawal and Reroute already matched on chain (usage) also records what was quoted against what landed, by path and size, never the wallet.
- From that: each path's real shortfall against its quote and how often it lands, used to rank paths, set slippage per route, and pick the priority fee.
- Shown on the admin's Data health, and in Docs once it has enough transactions behind it.

## New routes, through the gate

One at a time, each with a live rate, a Safety Score and an exit. Candidates from the research, waiting on the owner's choice: JupUSD Earn (Jupiter Lend), Kamino's RWA USDC vault, Hastra PRIME and AUTO, JLP (labelled for price risk like an LP), and more staking tokens (dfdvSOL, pSOL, vSOL, pdSOL, jagSOL). Excluded while Hermes doesn't geo-block: OnRe ONyc, Maple syrupUSDC, Ondo USDY, Perena, Etherfuse, Plume Nest. Not routable by anyone without issuer KYC: BUIDL, USTB, VBILL, OUSG, BENJI, ACRED.
