# Partner reporting: audit and plan

Phase 0 of the owner's two partner specs (14 Dec 2026): the Partner Intelligence Dashboard and the Partner Reporting delivery spec. Both say to audit first, map the real schema, and wait for review before broad changes. This is that audit.

Goal: a protocol Hermes routes to can see the activity Hermes sends into it. It gets a dashboard, CSV downloads and a read-only API, all from one reporting service that the admin uses too.

## 1. What Hermes already records

All of it shipped on 14 Dec 2026, in Postgres (`backend/src/services/db.ts`).

| Table | What it holds | Who it covers |
|---|---|---|
| `wallets` | Public address, network, first and last seen, class (user, internal, test) | Every wallet Hermes built for or saw in the app |
| `activity_events` | In-app events (list viewed, route opened, Details or Why opened, quote asked, quote left unsigned, amount typed, alerts on) and each transaction's stages. `protocol_id` comes from the route registry, never the browser | Web after Accept All, Android until Analytics is off, API stages for everyone |
| `transactions` | One row per build: wallet, kind, route, `from_route_id`, protocol, token, mint, amount asked, USD at Jupiter's price at build (`price_source`, `price_at`), instruction fingerprint, status, slot, block time, fee, verified amount and USD, amount mismatch, RPC that answered | Every transaction Hermes built, 2 years |
| `transaction_transfers` | Net movement in or out of the fee payer per mint, raw units and decimals | Every confirmed transaction |
| `usage_daily` | Built, signed, confirmed, failed and dollars per day, kind and route. No wallet | 5 Dec to now |
| `analytics_health` | The pipeline's own counts | 90 days |

How a transaction is verified today (`services/usage.ts`, `services/transactions.ts`):

1. The API builds it and records the build (`initiated`) with the fee payer and a fingerprint of every instruction (compute budget aside).
2. The browser reports a signature (`signature_received`). One signature belongs to one build.
3. Hermes reads it from the chain. It counts only if it succeeded and carries every instruction Hermes built. Then it is `confirmed`. A failure is `failed`. Different instructions make it `mismatch`. If it never lands, it becomes `expired`.
4. A minute later and onward it is checked for `finalized`. A build never signed in 2 hours is `abandoned`.

The admin's Insights pages (`backend/src/admin/insights.ts`) already compute, per protocol: unique and returning wallets, views, builds, deposits, withdrawals, Reroutes, verified volume, success rate and assets. Its `DEFINITIONS` block states each metric.

## 2. Answers to the specs' audit questions

- **Can every interaction carry a protocol?** Route-level events can: a route opened, its Details or Why, a quote asked or left unsigned, alerts on a route. A list view does not say which routes were on screen, so impressions per protocol aren't captured (gap G1).
- **Can a signature be linked to its intent?** Yes. The build id ties the build, the reported signature and the chain read together, and stage events carry the transaction id. A quote asked before the build links only by wallet, route and time (G2, minor).
- **How are status and movements verified?** By the instruction match, the transaction's error field, finality from `getSignatureStatuses`, and the fee payer's balance changes. That part is sound.
- **Protocol unique wallets and verified volume?** Yes for plain deposits and withdrawals. Not yet for Reroutes, Pay with or multi-step flows (G3 to G5).
- **Admin auth?** An email code, then an authenticator code, roles from `ADMIN_EMAILS`, Bearer sessions stored as hashes, an IP allowlist, allowed origins, and an append-only hash-chained audit log.
- **Safest way to add partners?** A separate host, separate tables, sessions and keys, and its own middleware. The sign-in mechanics are shared code, but an admin session never works on a partner endpoint, and a partner session never works on an admin one (section 5).
- **What could leak across partners?** Every Insights function takes `protocol` as a query filter. A partner wrapper must inject scope from the membership and refuse a protocol outside it. `transactionDetail(key)` looks up any id, signature or build id, so it needs a scope check (IDOR). `walletProfile` shows a wallet across every protocol and must never reach a partner. `/v1` and `/mcp` hold no wallet data and stay as they are.

## 3. Gaps

| # | Gap | Effect on partner numbers | Fix |
|---|---|---|---|
| G1 | List views don't name the routes shown | No impressions per protocol | Later: add the routes on screen to `opportunity_list_viewed`. Until then partners get route opens and detail views, labeled as such |
| G2 | Quote events don't carry the build id | Funnel steps join by wallet, route and order, not by id | Acceptable now. The funnel counts unique wallets per step, each at or after the one before |
| G3 | A Reroute records only its destination protocol, and no verified amount | The source protocol never sees its outflow. The destination gets no inflow volume | Reporting legs (section 4): every transaction becomes one or two protocol legs, out and in |
| G4 | Pay with records the route's token, but the wallet paid in another token | Verified amount is empty for Pay with deposits | The in-leg's amount comes from what reached the protocol: the receipt token's balance change, or the protocol account read (G6) |
| G5 | Steps of a multi-step flow aren't linked, and a step without a swap isn't recorded | A three-step Reroute shows as unrelated rows | A `flow_id` passed from each step to the next. Steps stay out of volume; the flow's final leg counts |
| G6 | Positions with no receipt token in the wallet (Kamino Lend, Kamino vaults, Project 0) can't be measured from wallet transfers when the same transaction moves the money on | Some leg amounts can't be verified | Mark those amounts `unverified` and show the amount asked as "asked", never as verified. Later: read the protocol account's change from the transaction's accounts |
| G7 | Staking-token deposits are often a Jupiter swap that buys the token from a pool, not a deposit into the protocol's own program | A partner could be shown "deposit volume" that never reached its program | Record how each leg reached the protocol: `protocol_program` (its program ran in the transaction) or `market_purchase` (its token reached the wallet through a swap). Report them separately (decision D2) |
| G8 | No stored attribution state or evidence | Partners can't tell verified from unresolved | Columns on the leg: `attribution_status`, `method`, `evidence` (programs seen, receipt mint movement), set when the chain is read and again on a re-read |
| G9 | Web events come only after Accept All | Funnel counts undercount web visitors | Label funnel numbers "from visitors who allowed analytics". Transactions cover every wallet |
| G10 | Before 14 Dec 13:30 UTC there are daily counts only | No wallets or signatures for those days | Aggregate lines only, labeled, as the admin's Summary does now |
| G11 | Days are UTC only | Exports can't follow a partner's timezone | A `tz` setting (IANA name) on exports and API day buckets. Dashboards show UTC unless set |
| G12 | Corrections aren't logged | A re-read silently changes a record | An append-only `transaction_corrections` log: field, before, after, why, who |

## 4. The canonical reporting service

One module, `backend/src/services/reporting.ts`, owns every metric. The admin's Insights, the partner dashboard, CSV exports and the partner API all call it with a `Scope`:

```ts
type Scope = {
  protocols: string[] | 'all';   // from the session or key, never from the request
  include: 'users' | 'all';      // internal and test wallets: admin only
  walletLevel: boolean;          // addresses and signatures shown or not
  audience: 'admin' | 'partner'; // partners never get abandoned builds, mismatches, failure text or RPC names
};
```

Insights' queries move into it unchanged first, and the admin's numbers must not move (a test pins them). Then it gains legs.

**Reporting legs** (new table `transaction_legs`): every transaction gets one row per protocol it touches.

| Transaction | Legs |
|---|---|
| Deposit, split part, Pay with | `in` to the route's protocol |
| Withdrawal | `out` from the route's protocol |
| Reroute | `out` from the source protocol, `in` to the destination |
| Step | None. It belongs to a flow; the flow's legs count |

Each leg holds: protocol, route, asset mint, amount (raw and decimal), `amount_source` (`chain`, `asked`), method (`protocol_program`, `market_purchase`), `attribution_status`, evidence and USD with price source and time. Existing records are backfilled from `transactions` and `transaction_transfers`.

**States shown to partners** (mapped from the pipeline's real states):

| Partner state | From | Counts as verified volume |
|---|---|---|
| `submitted` | initiated with a signature, signature_received, verification_error | No |
| `confirmed` | confirmed | Yes, when attribution is `verified` |
| `finalized` | finalized | Yes, when attribution is `verified` |
| `failed` | failed | No |
| `expired` | expired | No |

Attribution is separate: `pending`, `verified`, `unresolved`, `rejected`. Mismatches and abandoned builds stay internal. Unresolved legs are never assigned to a partner. They stay on the admin's Data health.

**Definitions** live in one versioned block, served with every answer (`meta.definitions`), so the admin page, a CSV and an API answer quote the same text.

## 5. Partners, members and access

New tables:

- `partners`: id, name, slug, status (pending, active, suspended, archived), wallet_level (off by default), created_by, timestamps.
- `partner_protocols`: partner, protocol id from the registry (the registry stays the source of protocol identity), status.
- `partner_members`: partner, email, role (owner, admin, analyst, viewer), status (invited, active, suspended), invited_by, timestamps. One active membership per partner and email.
- `partner_totp`, `partner_sessions`: like the admin's, keyed by member, with a distinct HMAC label so a code or token can't cross over.
- `partner_api_keys`: partner, name, hash, prefix `hpk_`, per-minute limit, created_by, revoked_at, last_used_at. A `/v1` key can't read partner data, and a partner key can't use `/v1`'s higher limit.
- `partner_api_usage`: day, key, endpoint, calls.
- `partner_exports`: who, partner or admin, kind, filters, timezone, rows, status, created_at, expires_at.
- `partner_audit`: append-only and hash-chained like `admin_audit`. It records sign-ins, invitations, role changes, key events and every export.

Sign-in at `partners.hermesagg.xyz` (a host rewrite to `frontend/app/partners`, like the admin): an email code, then an authenticator code (decision D3). Each request resolves member, then partner, then protocols on the server. A suspended partner or member loses access at once.

### Authorization matrix

| Action | Viewer | Analyst | Admin | Owner | Hermes admin |
|---|---|---|---|---|---|
| See own protocols' analytics | Yes | Yes | Yes | Yes | Every partner |
| See transaction rows (signature, address) | If wallet_level | If wallet_level | If wallet_level | If wallet_level | Yes |
| Download CSV | No | Yes | Yes | Yes | Yes, audited |
| Read API docs | Yes | Yes | Yes | Yes | Yes |
| Issue or revoke API keys | No | No | D4 | D4 | Yes |
| Invite members, change roles | No | No | Up to admin | Yes | Yes |
| Map protocols, set wallet_level, suspend | No | No | No | No | Owner role only |
| Change a record or its attribution | No | No | No | No | Through the correction log only |

## 6. Read-only partner API

`https://api.hermesagg.xyz/partner-api/v1`, `GET` only, with `Authorization: Bearer hpk_...`. Any other method answers 405. No CORS: it is for servers. Rate limit 60 a minute per key by default, set per key by Hermes.

| Endpoint | Returns |
|---|---|
| `/overview` | Unique wallets, returning wallets, interactions, route opens, deposit and withdrawal counts and verified volume (by method), success rate, freshness |
| `/activity` | Daily series: wallets, interactions, funnel steps (unique wallets) |
| `/volume` | Daily series: verified in and out by asset and method, counts by state |
| `/assets` | Per mint: wallets, counts, verified amounts and USD |
| `/opportunities` | Per route: opens, detail views, quotes asked, deposits, verified volume |
| `/transactions` | Cursor pages of legs with their transaction (filters: from, to, tz, asset mint, type, status, attribution, opportunity) |
| `/transactions/{signature}` | One transaction's legs in this partner's scope, else 404 |

Every answer: `{ data, meta: { protocols, window: { from, to, tz }, generatedAt, freshness: { recordsThrough, pending, unresolved }, definitions } }`. Errors: `{ error: { code, message } }`. Dates are ISO 8601 UTC, `from` inclusive and `to` exclusive. A changed field means `/v2`, while additions stay in `/v1`. There is no confirmation or write endpoint: a partner checks signatures against its own records and raises a difference with team@hermesagg.xyz.

The dashboard calls the same service through `/api/partner/*` with a session, and exports come from `/api/partner/exports/*`. The admin gets `/api/admin/partners/*` and `/api/admin/insights/export`.

### Export columns (CSV)

`hermes_record_id, transaction_signature, wallet_address, protocol_id, protocol_name, opportunity_id, transaction_type, leg, method, asset_symbol, token_mint, token_amount, amount_source, usd_value, price_source, price_timestamp, block_time, slot, verification_status, attribution_status, hermes_recorded_at`

A header block carries when it was made, the range, timezone, filters, freshness and the definitions version. A missing value stays blank and the definitions say why. Exports stream directly up to 100,000 rows. Above that they run in the background behind a link that expires in 24 hours.

## 7. Plan

Each step ships through its own PR, with the Privacy page changed first where something new is shared.

1. **Reporting service and legs.** Move Insights into `services/reporting.ts` with Scope, add legs, attribution, `flow_id` and the correction log, and backfill. The admin's numbers stay the same (test).
2. **Admin exports.** CSV downloads on Summary, Transactions and Protocols, audited.
3. **Partners in the admin.** A Partners page to create, map protocols, invite, suspend, set wallet_level, issue keys, and view export history and API usage.
4. **Partner sign-in and dashboard.** `partners.hermesagg.xyz`: Overview, Activity, Transactions, Assets, Reports (CSV), Team, API. The same design system, phones to desktops, Night and Aurora.
5. **Partner API.** `/partner-api/v1`, GET only, keys, limits, usage.
6. **Hardening.** The isolation and reconciliation tests below, rate limits, freshness, the Privacy and Terms updates, and a runbook in this file.

## 8. Tests that must pass

- Two partners, A (Kamino) and B (Jupiter): every partner endpoint, export and API route returns only its own protocol. Tried with a changed query (`protocol=jupiter`), a changed path (another signature or record id), another partner's key, an admin token on a partner route and a partner token on an admin route. Each answers 404 or 403 and leaks no count.
- A Reroute from Kamino to Project 0 shows as an outflow to Kamino's partner and an inflow to Project 0's, never both to one.
- A failed, expired or mismatched transaction never adds to verified volume. An unresolved leg is never assigned.
- Partner totals equal the admin's totals for the same protocol, window and definitions.
- Every non-GET call to the partner API answers 405, and no route writes.
- A suspended partner, a suspended member and a revoked key are refused on the next request.
- Every export writes an audit row. A viewer can't export.
- With wallet_level off, no address and no signature appear in any answer or CSV.

## 9. Decisions for the owner

- **D1. What partners see per transaction.** Signatures and wallet addresses are public on chain, and the protocol already sees every deposit into its program. What is new is that each one came through Hermes. Hermes's swaps carry its marker and Project 0 accounts sit at Hermes's index, so much of that is visible on chain already. Recommended: a per-partner switch, off by default, turned on by you when a partner agrees to terms. The Privacy page says so before any partner sees it.
- **D2. Staking tokens bought on the market.** When Hermes buys JitoSOL through Jupiter from a DEX pool, the SOL never reaches Jito's stake pool. Recommended: count `protocol_program` legs as the partner's deposit volume and show `market_purchase` beside it as "acquired through Hermes".
- **D3. Partner sign-in.** Recommended: an email code and an authenticator code, as for the admin.
- **D4. Who issues API keys.** Recommended: Hermes admins only at first, and partner owners later.

Funnel counts under 5 in any slice finer than the whole window show as "fewer than 5", so a single person can't be picked out. Transaction counts are exact, since they are on chain.
