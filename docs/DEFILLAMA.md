# Hermes on DefiLlama

Hermes holds no funds, so it has no TVL of its own: every deposit already counts in the TVL of the protocol it lands in. DefiLlama lists a protocol like this by its volume (owner's call, 17 Dec 2026: "Volume"). This file is the plan, the adapter and the listing form. The pull request's description, filled in on DefiLlama's own template, is [`defillama/PULL_REQUEST.md`](defillama/PULL_REQUEST.md). Nothing is submitted yet: Steps says what is left.

## How Hermes's volume is found on chain

Every transaction Hermes builds names one of two read-only accounts, and no one else's transactions do:

| Account | On | Since |
| --- | --- | --- |
| `jitodontfront1111111111Hermes11111111111111` | Every swap, on its Jito tip (`backend/src/services/jito.ts`) | 7 Dec 2026 |
| `HermesAgg11111111111111111111111111111111111` | Everything else: deposits, withdrawals and Reroutes without a swap, on a transfer of 0 SOL from the wallet to itself (`backend/src/services/hermes-mark.ts`) | the deploy of the PR that adds it |

The mark goes in only when the transaction still fits Solana's 1,232 bytes, after each builder has decided what fits. So it never adds a signature, and a transaction too large for it goes without it and isn't counted. `HERMES_ONCHAIN_MARK=false` on Render turns it off. Neither account holds anything or signs, and `HermesAgg1…` is off the curve, so no one holds a key for it. Privacy and Fees and limits in Docs say so.

Checked on 17 Dec 2026 against mainnet through a local API, with public wallets and every transaction simulated: Jupiter Lend SOL and USDC deposits, a first Project 0 USDC deposit, a first Nysa RWA Prime deposit (1,166 bytes with the mark), Kamino Lend withdrawals (part and all) and the first step of three Reroutes all carried the mark and passed; swaps, Pay with and withdrawals into another token carried the DontFront account as before. The mark alone, simulated: 150 compute units, 50 bytes (82 when the transaction doesn't already name the System program).

## The volume adapter

[`docs/defillama/hermes-agg/index.ts`](defillama/hermes-agg/index.ts) goes in DefiLlama's dimension-adapters repo as `aggregators/hermes-agg/index.ts`. It follows that repo's rules (its AGENTS.md, read 17 Dec 2026): a Dune query inline, `version: 1`, the `TIME_RANGE` macro, `dependencies: [Dependencies.DUNE]`, `doublecounted: true` (the deposits are Kamino's, Jupiter Lend's and the rest's TVL, and swaps are Jupiter's volume), and a day that Dune hasn't finished indexing throws rather than storing $0.

What it counts, per Hermes transaction: what moved in and out of the wallet that signed it (SOL in the wallet itself, tokens in the accounts it owns), netted per token and priced at Dune's hourly price. Its volume is what left the wallet or what reached it, whichever is larger: a deposit counts what went in, a withdrawal what came out, a swap the larger side. Tokens Dune has no price for (jl tokens, vault shares) count nothing, and the other side of the transaction carries it. The volume carries two labels, as DefiLlama's checklist asks (`breakdownMethodology`): Swaps, the transactions with the DontFront account, and Deposits and withdrawals, the ones with Hermes's own account. Network fees and account rent ride in the SOL side, a few cents at most. A move made in two transactions (a two-step Pay with or Reroute) counts twice, once per transaction.

Checked in DefiLlama's own repo on 17 Dec 2026 (cloned at `00da18e`): `pnpm run ts-check` and `pnpm run ts-check-cli` pass with the adapter in place, and `pnpm test aggregators hermes-agg 2026-12-13`, run against a stand-in for Dune's API that answers in the query's shape, gave the day's volume with both labels adding up to it, $0 for a day with no Hermes transaction, and an error for a day Dune hasn't finished. Not run against Dune itself yet: this repo has no Dune key. DefiLlama asks for Dune results in the PR, so run the check below if you can; if Dune refuses a column or a function, the query gets fixed here.

### Check it on Dune first

On dune.com, open a new query and paste this. A day of Solana transactions is a large read, so a free account may run out of credits or time; a paid plan, or DefiLlama's own run, has room. It is the adapter's query for one day, 13 Dec 2026, when Hermes's swaps last landed before this note. The answer should match the Admin's Insights for the same day (Summary, the transactions that landed) to within the price differences.

```sql
WITH txs AS (
  SELECT id AS tx_id
  FROM solana.transactions
  WHERE block_time >= TIMESTAMP '2026-12-13 00:00:00' AND block_time < TIMESTAMP '2026-12-14 00:00:00'
    AND success
    AND (contains(account_keys, 'HermesAgg11111111111111111111111111111111111') OR contains(account_keys, 'jitodontfront1111111111Hermes11111111111111'))
),
activity AS (
  SELECT
    tx_id, block_time, address, token_mint_address, token_balance_owner, balance_change, token_balance_change,
    max(CASE WHEN signed AND token_mint_address IS NULL THEN address END) OVER (PARTITION BY tx_id) AS wallet
  FROM solana.account_activity
  WHERE block_time >= TIMESTAMP '2026-12-13 00:00:00' AND block_time < TIMESTAMP '2026-12-14 00:00:00'
    AND tx_success
    AND tx_id IN (SELECT tx_id FROM txs)
),
moves AS (
  SELECT
    tx_id,
    date_trunc('hour', block_time) AS hour,
    from_base58(COALESCE(token_mint_address, 'So11111111111111111111111111111111111111112')) AS mint,
    SUM(
      CASE
        WHEN token_mint_address IS NULL AND address = wallet THEN CAST(balance_change AS DOUBLE) / 1e9
        WHEN token_mint_address IS NOT NULL AND token_balance_owner = wallet THEN CAST(token_balance_change AS DOUBLE)
        ELSE 0
      END
    ) AS amount
  FROM activity
  GROUP BY 1, 2, 3
),
per_tx AS (
  SELECT
    m.tx_id,
    SUM(CASE WHEN m.amount < 0 THEN -m.amount * p.price ELSE 0 END) AS out_usd,
    SUM(CASE WHEN m.amount > 0 THEN m.amount * p.price ELSE 0 END) AS in_usd
  FROM moves m
  JOIN prices.hour p
    ON p.blockchain = 'solana'
    AND p.contract_address = m.mint
    AND p.timestamp = m.hour
    AND p.timestamp >= TIMESTAMP '2026-12-13 00:00:00'
    AND p.timestamp < TIMESTAMP '2026-12-14 00:00:00'
  GROUP BY m.tx_id
)
SELECT tx_id, out_usd, in_usd, GREATEST(out_usd, in_usd) AS volume_usd
FROM per_tx
ORDER BY volume_usd DESC
```

Each row is one Hermes transaction with its signature, so any of them can be opened on Solscan. If Dune refuses a column or a function, send the error and the query gets fixed here before the PR. Also run it for 7 Dec 2026, the first day swaps carried the DontFront account: if it finds nothing, the adapter's `start` moves to the first day that does.

## Steps

1. Done (17 Dec 2026): the mark is merged (#198) and live on the API (commit `98f9ad8`), so every deposit and withdrawal Hermes builds from then on is countable, not only swaps.
2. Fork github.com/DefiLlama/dimension-adapters into the `alpharobin-sol` account (Fork, then Create fork). This session's GitHub access can't fork another organisation's repository or open a pull request on one, so this step and step 4 are yours.
3. Give the Claude GitHub App access to the fork (claude.ai/connect-github, or the app's settings on GitHub: All repositories, or add `dimension-adapters`). Then a session can push the branch `hermes-agg` with `aggregators/hermes-agg/index.ts` to it. Without the app: on the fork, Add file, Create new file, name it `aggregators/hermes-agg/index.ts`, paste [the adapter](defillama/hermes-agg/index.ts), and commit it to a new branch `hermes-agg`.
4. Open the pull request from the fork's `hermes-agg` branch to DefiLlama's `master`, with "Allow edits by maintainers" ticked. Its title is the first line of [`defillama/PULL_REQUEST.md`](defillama/PULL_REQUEST.md), and its description the rest of that file.
5. Optional, and it helps the review: run the check above on Dune and paste the result into the pull request.
6. Make a DefiLlama account and team, and claim the listing under Protocol listings once it is up (DefiLlama asks this of every new listing).
7. DefiLlama reviews and merges. A listing goes live about 24 hours after the merge. Listing is free.

## The listing form

| Field | Answer |
| --- | --- |
| Name (shown on DefiLlama) | Hermes Agg. Six other protocols on DefiLlama are called Hermes, one with the slug `hermes`, so the name carries Agg, as the handles do |
| Twitter | https://x.com/Hermes_agg |
| Audit links | None. Hermes has no program of its own: it builds transactions into other protocols' programs |
| Website | https://www.hermesagg.xyz |
| Logo | https://www.hermesagg.xyz/brand/kit/logo/hermes-android-icon-1024.png (1024 square, the wing on Night) |
| Current TVL | None. Hermes holds no funds |
| Treasury addresses | None |
| Chain | Solana |
| Coingecko ID | Empty: $HERMES isn't on CoinGecko (GeckoTerminal's `coingecko_coin_id` is null, 17 Dec 2026) |
| Coinmarketcap ID | Empty |
| Short description | Hermes compares live Solana yield routes side by side, rates each with a Safety Score from live data, and builds the deposit for the route you pick. You sign it in your own wallet, and the deposit goes straight to the protocol: it never passes through Hermes |
| Token address and ticker | `CwJGdH1585rom1M6FQMaw9AgrW4J8TpZgDKjKYVpBAGS`, HERMES |
| Category | Interface (DefiLlama's category for apps built on other protocols) |
| Oracles | None |
| forkedFrom | None |
| Methodology | Volume: the USD value each transaction Hermes builds moved for the wallet that signed it, what left the wallet or what reached it, whichever is larger, at Dune's hourly price. Every transaction Hermes builds names `HermesAgg11111111111111111111111111111111111`, or `jitodontfront1111111111Hermes11111111111111` on a swap's Jito tip. Double counted: deposits land in Kamino, Jupiter Lend, Project 0, staking pools and Nysa's vault, and swaps route through Jupiter |
| Github org/user | alpharobin-sol |
| Referral program | No |

If $HERMES gets a CoinGecko or CoinMarketCap listing before the PR goes in, fill in its id.

## What DefiLlama may ask

- A different folder than `aggregators/`: Hermes is not a DEX aggregator, but DefiLlama has no dashboard for routed deposits. If the reviewers want another home, the adapter moves unchanged.
- Why volume counts deposits: it is what Hermes routes. The methodology says what each transaction counts and that it is double counted.
