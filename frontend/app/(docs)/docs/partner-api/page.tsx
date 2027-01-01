import Link from "next/link"

import { C, Callout, Code, DocTitle, LINK, List, Section, Table, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("partner-api")

const BASE = "https://api.hermesagg.xyz/partner-api/v1"

const CURL = `curl -H "Authorization: Bearer $HERMES_PARTNER_KEY" \\
  "${BASE}/overview?from=2026-12-01&to=2026-12-16&tz=UTC"`

const JS_EXAMPLE = `const BASE = "${BASE}"
const get = (path) =>
  fetch(BASE + path, { headers: { Authorization: \`Bearer \${process.env.HERMES_PARTNER_KEY}\` } })
    .then((r) => r.json())

// What Hermes sent into your protocol over 30 days, and how it got there
const { data } = await get("/overview")
console.log(data.inflow.usd, data.inflow.protocolProgram.usd, data.inflow.marketPurchase.usd)

// Every transaction record, a page at a time
let cursor = null
do {
  const page = await get(\`/transactions?limit=500\${cursor ? \`&cursor=\${cursor}\` : ""}\`)
  for (const row of page.data) console.log(row.block_time, row.leg, row.method, row.token_amount, row.asset_symbol)
  cursor = page.meta.nextCursor
} while (cursor)`

const OVERVIEW = `{
  "data": {
    "wallets": 41,
    "returningWallets": 12,
    "interactions": 318,
    "routeOpens": 190,
    "detailViews": 64,
    "quotesOpened": 51,
    "quotesLeftUnsigned": 11,
    "alertsOn": 2,
    "deposits": 37,
    "withdrawals": 11,
    "reroutesIn": 4,
    "inflow": {
      "usd": 18240.5,
      "protocolProgram": { "legs": 12, "usd": 7020 },
      "marketPurchase": { "legs": 29, "usd": 11220.5 }
    },
    "outflow": { "usd": 2110, "protocolProgram": { … }, "marketSale": { … } },
    "netUsd": 16130.5,
    "transactions": { "submitted": 1, "succeeded": 52, "failed": 3 },
    "successRate": 0.945
  },
  "meta": {
    "protocols": [{ "id": "jito", "name": "Jito", "routed": true }],
    "window": { "from": "2026-11-16T00:00:00.000Z", "to": "2026-12-16T00:00:00.000Z", "tz": "UTC" },
    "generatedAt": "2026-12-15T12:00:00.000Z",
    "freshness": { "recordsThrough": "2026-12-15T11:59:41.000Z", "pending": 1, "unresolved": 0 },
    "definitions": { "version": "2026-12-15", … }
  }
}`

const ENDPOINTS: [string, string][] = [
  ["/overview", "Wallets, returning wallets, interactions on your routes, deposits, Reroutes in, withdrawals, verified volume in and out by how it reached you, and the success rate"],
  ["/activity", "Day by day: wallets, interactions, route opens, deposits, Reroutes in and withdrawals. And the funnel: opened your route, opened a deposit review, signed, verified. As a file, the daily report"],
  ["/volume", "Day by day, verified volume by leg (in or out), method and asset, and transactions by state"],
  ["/assets", "Per asset: wallets, verified amounts in and out, each split by method, and USD"],
  ["/opportunities", "Per route of yours: opens, detail views, reviews opened and left unsigned, deposits, withdrawals, volume and your token in and out"],
  ["/transactions", "Every record, newest first, a page at a time (limit up to 500, then nextCursor)"],
  ["/transactions/{signature}", "One transaction's records in your scope. Needs wallet-level detail"],
  ["/me", "Your partner's name, protocols, wallet-level setting and this key's limit"],
]

export default function PartnerApiDocs() {
  return (
    <>
      <DocTitle slug="partner-api">
        <p>
          For protocols Hermes routes to. Hermes builds each deposit, withdrawal and Reroute for a wallet to sign, then reads
          the result from the chain. The partner API gives your team the part of that record that touches your protocol,
          and nothing from anyone else&apos;s.
        </p>
      </DocTitle>

      <Section slug="partner-api" id="what">
        <List>
          <li>Every deposit, withdrawal and Reroute Hermes built into or out of your protocol, once it has a signature.</li>
          <li>Its state on chain: submitted, confirmed, finalized, failed or expired.</li>
          <li>
            How it reached your protocol, read from the transaction: through your program, or your token bought or sold on
            the market. Both count, and you see them apart.
          </li>
          <li>Amounts in the route&apos;s token and in dollars, and your token&apos;s own movement (JitoSOL, jlUSDC).</li>
          <li>Activity on your routes in the Hermes app: route opens, detail views, deposit reviews opened and left unsigned.</li>
          <li>The same numbers as CSV, from the same endpoints.</li>
        </List>
        <p>
          It is read only. It never builds a transaction, holds funds or asks for a private key. Records begin on 14 December
          2026.
        </p>
      </Section>

      <Section slug="partner-api" id="access">
        <p>
          There is no sign-up and no dashboard to log into. Write to <C>team@hermesagg.xyz</C> from your team&apos;s
          address. Hermes sets up your partner with the protocols you run and sends you a key, once, privately. Keys start
          with <C>hpk_</C>. Hermes keeps only a hash of each key, so a lost key is replaced, never shown again.
        </p>
        <p>
          A key reads only your protocols. Hermes can revoke a key or suspend a partner at any time, and either takes effect
          on the next request. A protocol Hermes doesn&apos;t route to yet can have a key too: it reads nothing until a
          route for it is live.
        </p>
      </Section>

      <Section slug="partner-api" id="start">
        <p>Send the key in the Authorization header:</p>
        <Code label="Shell">{CURL}</Code>
        <p>In JavaScript, on your server:</p>
        <Code label="JavaScript">{JS_EXAMPLE}</Code>
        <p>Every answer is the data and a meta block:</p>
        <Code label="JSON">{OVERVIEW}</Code>
        <Callout>
          Keep the key on your server. The partner API sends no CORS headers, so a browser page can&apos;t call it, and a
          key in a page would be readable by anyone.
        </Callout>
      </Section>

      <Section slug="partner-api" id="endpoints">
        <p>
          All under <C>{BASE}</C>, GET only. Every endpoint takes <C>from</C> and <C>to</C> (a day as{" "}
          <C>YYYY-MM-DD</C>, or an ISO time; <C>from</C> inclusive, <C>to</C> exclusive, 366 days at most, the last 30 by
          default) and <C>tz</C>, the timezone days are counted in (an IANA name such as <C>Africa/Lagos</C>, UTC by
          default). A partner with several protocols can narrow to one with <C>protocol</C>.
        </p>
        <Table head={["Endpoint", "What it returns"]} rows={ENDPOINTS.map(([path, what]) => [<C key={path}>{path}</C>, what])} />
        <p>
          <C>/transactions</C> also filters by <C>asset</C> (SOL, USDC or a mint), <C>type</C> (deposit, withdrawal,
          or reroute for a Reroute in), <C>status</C>, <C>attribution</C>, <C>method</C>, <C>leg</C> (in, out) and <C>opportunity</C> (a
          route id).
        </p>
      </Section>

      <Section slug="partner-api" id="legs">
        <p>Hermes counts each transaction once per protocol it touched, as a leg:</p>
        <Table
          head={["What happened", "Your legs"]}
          rows={[
            ["A deposit into your route, or a split part, or a deposit paid with another token", "in, a deposit"],
            ["A Reroute from another protocol into yours", "in, a Reroute in"],
            ["Money taken out of your route", "out, a withdrawal"],
            ["A Reroute between two of your routes", "out and in: a withdrawal from one, a Reroute in to the other"],
          ]}
        />
        <p>And each leg says how it reached you:</p>
        <Table
          head={["method", "What the chain shows"]}
          rows={[
            [
              <C key="p">protocol_program</C>,
              "Your program ran with your pool, reserve, vault, bank or token in the instruction: SOL into your stake pool, a supply to your reserve, or a swap route that went through your program",
            ],
            [
              <C key="mp">market_purchase</C>,
              "Your token reached the wallet through a swap, and your program didn't run: the wallet bought JitoSOL someone already held, say",
            ],
            [<C key="ms">market_sale</C>, "Your token left the wallet through a swap, and your program didn't run"],
          ]}
        />
        <p>
          For a staking token, Hermes compares depositing into your pool with buying the token on the market and builds
          whichever gives the wallet more. Either way the wallet ends up holding your token, so both count, and the API
          keeps them apart: <C>inflow.protocolProgram</C> and <C>inflow.marketPurchase</C>. A swap that went partly
          through your program counts as <C>protocol_program</C>. Lending routes always run your program.
        </p>
      </Section>

      <Section slug="partner-api" id="records">
        <p>
          Each record is one leg. <C>hermes_record_id</C> is stable and unique to Hermes. With wallet-level detail off,
          <C>transaction_signature</C> and <C>wallet_address</C> are empty.
        </p>
        <Table
          head={["Field", "What it is"]}
          rows={[
            ["hermes_record_id", "This leg's id in Hermes's records"],
            ["transaction_signature, wallet_address", "The transaction and the wallet that signed it, with wallet-level detail on"],
            ["protocol_id, opportunity_id", "Your protocol and the route (jito, kamino-usdc)"],
            ["transaction_type, leg, method", "deposit, withdrawal or reroute (a Reroute in); in or out; how it reached you"],
            ["asset_symbol, token_mint, token_amount", "The route's token (SOL or USDC) and the amount"],
            ["amount_source", "chain: what the chain shows leaving or reaching the wallet. asked: the amount Hermes built, when the route's token itself didn't move"],
            ["receipt_symbol, receipt_mint, receipt_amount", "Your token that reached or left the wallet, from the chain. Empty for positions with no token in the wallet"],
            ["usd_value, price_source, price_timestamp", "The amount in dollars at Jupiter's price when Hermes built it"],
            ["block_time, slot", "When it landed"],
            ["verification_status", "submitted, confirmed, finalized, failed or expired"],
            ["attribution_status", "verified, pending (not read yet) or rejected (failed or expired)"],
            ["hermes_recorded_at", "When Hermes built it"],
          ]}
        />
        <p>
          Volume counts only legs confirmed or finalized with attribution verified. A transaction that failed or expired
          shows with attribution rejected and adds nothing. A leg the chain couldn&apos;t tie to your protocol is never
          shown to you.
        </p>
      </Section>

      <Section slug="partner-api" id="csv">
        <p>
          <C>/activity</C> and <C>/transactions</C> also come as the reports Hermes sends partners: as CSV with{" "}
          <C>?format=csv</C> (or <C>Accept: text/csv</C>), or as an Excel workbook with <C>?format=xlsx</C>, where dates
          read as dates, dollars as dollars and a Total row closes the daily report. Each file is the table alone, its
          first row the column names. The period, freshness and definitions are in the JSON answer&apos;s{" "}
          <C>meta</C>.
        </p>
        <Table
          head={["Report", "Columns"]}
          rows={[
            [
              <span key="d">Daily, from <C>/activity</C></span>,
              "Date, Deposits, Deposited (USD), Reroutes in, Rerouted in (USD), Withdrawals, Withdrawn (USD), Net (USD), Wallets and Route views. Protocol when you have several, and Bought on market and Sold on market (USD) when the period has any. Rows start on the first day with any activity",
            ],
            [
              <span key="t">Transactions, from <C>/transactions</C></span>,
              "Time (UTC), Type (Deposit, Reroute in or Withdrawal), Amount, Token and Value (USD), oldest first. Protocol and Route when there are several, How when any was bought or sold on the market, Wallet and Transaction with wallet-level detail on (a link to Solscan in Excel), and Status when any hasn't landed",
            ],
          ]}
        />
        <p>
          Wallets on a day read &quot;fewer than 5&quot; from 1 to 4. The Total row counts the period&apos;s distinct
          wallets. Route views are the times a route of yours was opened in Hermes, by visitors who allowed analytics.
        </p>
        <p>
          <C>/overview</C>, <C>/volume</C>, <C>/assets</C> and <C>/opportunities</C> answer CSV too, with the
          JSON&apos;s fields as columns. A file of transactions holds every record in the period, up to 100,000. Ask for
          a shorter period above that.
        </p>
        <Code label="Shell">{`curl -H "Authorization: Bearer $HERMES_PARTNER_KEY" \\
  "${BASE}/activity?from=2026-12-01&to=2026-12-16&format=xlsx" -o hermes-daily.xlsx`}</Code>
        <p>Every file is logged with your key, the filters and the number of rows.</p>
      </Section>

      <Section slug="partner-api" id="privacy">
        <p>
          By default you get counts, amounts and assets, never a wallet address or a signature. Hermes can turn on
          wallet-level detail for a partner, and then its records carry both, and <C>/transactions/{"{signature}"}</C>{" "}
          answers. The{" "}
          <Link href="/docs/privacy" className={LINK}>
            Privacy policy
          </Link>{" "}
          says so.
        </p>
        <p>
          Wallets marked as Hermes&apos;s own or as test wallets are left out. A count of distinct wallets from 1 to 4 in a
          slice finer than the whole period (a day, an asset, a route) shows as <C>&quot;fewer than 5&quot;</C>, so no one
          person can be picked out. Transaction counts are exact, since they are on chain.
        </p>
        <p>
          In-app activity comes only from visitors who allowed analytics in the Hermes app. Transactions cover every wallet.
        </p>
      </Section>

      <Section slug="partner-api" id="errors">
        <p>
          Errors are <C>{"{ error: { code, message } }"}</C>. 60 requests a minute per key by default, with{" "}
          <C>RateLimit</C> headers on every answer.
        </p>
        <Table
          head={["Status", "code", "When"]}
          rows={[
            ["400", "bad_request", "A date, timezone, filter or cursor this API can't read"],
            ["401", "unauthorized", "No key, a wrong key, or a revoked one"],
            ["403", "out_of_scope", "A protocol or route that isn't yours"],
            ["403", "partner_suspended, no_protocols, wallet_level_off", "As named"],
            ["404", "not_found", "No such endpoint, or no transaction with that signature in your scope"],
            ["405", "method_not_allowed", "Anything but GET"],
            ["413", "too_many_rows", "A CSV over 100,000 rows"],
            ["429", "rate_limited", "Over the key's limit. Wait for RateLimit-Reset"],
            ["503", "unavailable", "Hermes couldn't check the key just now. Try again in a minute"],
          ]}
        />
      </Section>

      <Section slug="partner-api" id="definitions">
        <p>
          Every answer carries <C>meta.definitions</C>, the text below, with its version, so a number and its meaning
          travel together. A field that changes meaning gets a new version of the API. New fields arrive in this one.
        </p>
        <List>
          <li>Wallets: distinct wallets with a verified leg in the period. Returning: of those, the ones with a verified leg before the period.</li>
          <li>Verified volume: legs confirmed or finalized with attribution verified, in the route&apos;s token and in dollars.</li>
          <li>Success rate: confirmed or finalized, out of every transaction that ended (confirmed, finalized, failed or expired).</li>
          <li>
            Interactions: in-app events on your routes, sent only by visitors who allowed analytics: a route opened, its
            details or Why opened, a deposit review opened or left unsigned, alerts turned on.
          </li>
          <li>
            Funnel: distinct wallets, each step at or after the one before, in the period: opened a route, opened a deposit
            review, signed, deposit verified.
          </li>
          <li>Times are ISO 8601 in UTC. Days are counted in the timezone you ask for, UTC by default.</li>
        </List>
        <p>
          A difference with your own records? Write to <C>team@hermesagg.xyz</C> with the signatures. Integrating a protocol
          is not a partnership: Hermes routes to protocols, and says so.
        </p>
      </Section>
    </>
  )
}
