hermes-agg: add Hermes Agg volume on Solana

**NOTE**

#### Please enable "Allow edits by maintainers" while putting up the PR.

---

Adds `aggregators/hermes-agg/index.ts`, a new listing. Hermes routes deposits on Solana and holds no funds, so it is listed by volume, not TVL.

- Website: https://www.hermesagg.xyz
- Twitter: https://x.com/Hermes_agg

**What Hermes is.** Hermes compares Solana yield routes (staking tokens, Kamino Lend and vaults, Jupiter Lend, Project 0, Nysa's vault) and builds the deposit for the route the user picks. The user signs it in their own wallet, and the deposit lands in the protocol: it never passes through a Hermes contract. Hermes has no program of its own, so it has no events to read.

**How its transactions are found.** Every transaction Hermes builds names one of two read-only accounts, and no one else's transactions do:

| Account | On | Since |
| --- | --- | --- |
| `jitodontfront1111111111Hermes11111111111111` | Every swap, on its Jito tip (Jito's DontFront account with Hermes's name) | 7 Dec 2026 |
| `HermesAgg11111111111111111111111111111111111` | Everything else, on a transfer of 0 SOL from the wallet to itself (off the curve, so no one holds its key) | 17 Dec 2026 |

Hermes's public docs say so: https://www.hermesagg.xyz/docs/privacy#public. The code that adds them is open source: https://github.com/alpharobin-sol/Hermes/blob/main/backend/src/services/hermes-mark.ts and `backend/src/services/jito.ts`.

**What it counts.** For each successful Hermes transaction, the adapter reads what moved in and out of the wallet that signed it on Dune (`solana.account_activity`): SOL in the wallet itself and tokens in the accounts it owns, netted per token and priced at `prices.hour`. Each transaction counts what left the wallet or what reached it, whichever is larger. Volume carries two labels, `Swaps` (transactions with the DontFront account) and `Deposits and withdrawals` (transactions with Hermes's own account), and both are in `breakdownMethodology`.

**Pre-answered:**

- **Is a $0 day correct?** Yes. Hermes opened to everyone on 14 Dec 2026 and is in beta, so some days have no Hermes transaction. The query separates "no transactions" from "Dune hasn't finished the day": a day whose last indexed block is more than 10 minutes short of its end throws instead of storing $0.
- **Why `doublecounted: true`?** Deposits land in Kamino, Jupiter Lend, Project 0, stake pools and Nysa's vault, which are listed by TVL, and swaps route through Jupiter, which is listed by volume.
- **Why `aggregators/`?** Hermes routes like an aggregator: it compares venues (yield routes, and Jupiter's swap routes) and builds the transaction for the one picked. If you would rather list it elsewhere, the adapter moves unchanged.
- **Why `version: 1`?** The data comes from one Dune query a day.
- **Coverage.** Before 17 Dec 2026, only swaps carried a Hermes account, so deposits and withdrawals without a swap from 7 to 16 Dec aren't counted. `start` is 7 Dec 2026.
- **Fees.** Hermes charges no fee, so there is no fees adapter.
- **Is this related to an existing listing?** No. The six protocols named Hermes on DefiLlama are other projects, which is why the name carries Agg.
- **Do the numbers match Hermes's own dashboard?** Hermes's admin records price each transaction at Jupiter's price when it was built, and this adapter uses Dune's hourly price, so the two differ by price movement.

**How it was checked:**

- `pnpm run ts-check` and `pnpm run ts-check-cli` pass.
- `pnpm test aggregators hermes-agg 2026-12-13` was run against a stand-in for Dune's API that returns rows in the query's shape:
  - A day with volume: both labels add up to the daily total.
  - A day with no transactions: $0.
  - A day Dune hasn't indexed: throws.
- The query was not run on Dune: we have no Dune API key. If Dune rejects a column or function, tell us and we'll fix it the same day.

---

##### Name (to be shown on DefiLlama):
Hermes Agg

##### Twitter Link:
https://x.com/Hermes_agg

##### List of audit links if any:
None. Hermes has no program of its own: it builds transactions into other protocols' programs.

##### Website Link:
https://www.hermesagg.xyz

##### Logo (High resolution, will be shown with rounded borders):
https://www.hermesagg.xyz/brand/kit/logo/hermes-android-icon-1024.png

##### Current TVL:
None. Hermes holds no funds: every deposit is the TVL of the protocol it lands in.

##### Treasury Addresses (if the protocol has treasury)
None

##### Chain:
Solana

##### Coingecko ID (so your TVL can appear on Coingecko, leave empty if not listed): (https://api.coingecko.com/api/v3/coins/list)


##### Coinmarketcap ID (so your TVL can appear on Coinmarketcap, leave empty if not listed): (https://api.coinmarketcap.com/data-api/v3/map/all?listing_status=active,inactive,untracked&start=1&limit=10000)


##### Short Description (to be shown on DefiLlama):
Hermes compares live Solana yield routes side by side, rates each with a Safety Score from live data, and builds the deposit for the route you pick. You sign it in your own wallet, and the deposit goes straight to the protocol.

##### Token address and ticker if any:
CwJGdH1585rom1M6FQMaw9AgrW4J8TpZgDKjKYVpBAGS (HERMES)

##### Category (full list at https://defillama.com/categories) \*Please choose only one:
Interface

##### Oracle Provider(s): Specify the oracle(s) used (e.g., Chainlink, Band, API3, TWAP, etc.):
None

##### Implementation Details: Briefly describe how the oracle is integrated into your project:
None

##### Documentation/Proof: Provide links to documentation or any other resources that verify the oracle's usage:
None

##### forkedFrom (Does your project originate from another project):
None

##### methodology (what is being counted as tvl, how is tvl being calculated):
No TVL: Hermes holds no funds. Volume: the USD value each transaction Hermes builds moved for the wallet that signed it, what left the wallet or what reached it, whichever is larger, at Dune's hourly price. Every Hermes transaction names `HermesAgg11111111111111111111111111111111111`, or `jitodontfront1111111111Hermes11111111111111` on a swap's Jito tip. Double counted with the protocols the deposits land in and with Jupiter.

##### Github org/user (Optional, if your code is open source, we can track activity):
alpharobin-sol

##### Does this project have a referral program?
No
