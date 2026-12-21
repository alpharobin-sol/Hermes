import Link from "next/link"

import { C, Callout, Code, DocTitle, H3, LINK, List, Out, Section, Table, docMetadata } from "@/components/docs/docs-ui"
import { BuyApiKey } from "@/components/docs/buy-api-key"

export const metadata = docMetadata("api")

const API = "https://api.hermesagg.xyz"

const JS_EXAMPLE = `const API = "${API}"
const get = (path) => fetch(API + path).then((r) => r.json())

// Top rated SOL routes, Safety Score first
const { data: routes } = await get("/v1/routes?token=SOL&topRated=true")
for (const r of routes) console.log(r.name, r.safety?.score, r.apy)

// One route by id, page slug or the mint of its token, with its swap depth
const { data: jito } = await get("/v1/routes/jitosol")
console.log(jito.backing?.status, jito.exitCost, jito.market?.terms)

// What 5 SOL leaves after a month, the exit cost taken off
const { data: matches } = await get(
  "/v1/match?token=SOL&risk=any&horizon=1m&amount=5",
)
console.log(matches[0].route.name, matches[0].leaves)`

const PY_EXAMPLE = `import json
from urllib.request import urlopen

API = "${API}"

def get(path):
    with urlopen(API + path) as answer:
        return json.load(answer)["data"]

# Top rated SOL routes, Safety Score first
for r in get("/v1/routes?token=SOL&topRated=true"):
    print(r["name"], r["safety"]["score"], r["apy"])

# What 5 SOL leaves after a month, the exit cost taken off
best = get("/v1/match?token=SOL&risk=any&horizon=1m&amount=5")[0]
print(best["route"]["name"], best["leaves"])`

const MCP_CURSOR = `{
  "mcpServers": {
    "hermes": { "url": "${API}/mcp" }
  }
}`

// xAI's Responses API: Grok calls Hermes from xAI's servers as a remote MCP tool
const MCP_GROK_API = `curl https://api.x.ai/v1/responses \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer $XAI_API_KEY" \\
  -d '{
    "model": "grok-4.7",
    "input": [{ "role": "user", "content": "Compare the top rated SOL routes on Hermes" }],
    "tools": [{
      "type": "mcp",
      "server_url": "${API}/mcp",
      "server_label": "hermes"
    }]
  }'`

// Each MCP tool and what it answers
const MCP_TOOLS: [string, string][] = [
  ["list_routes", "Every live route in one line each: APY, Safety Score, risk, exit, backing, deposits open, page"],
  ["get_route", "One route in full: the score part by part, market terms, backing, swap depth"],
  ["route_history", "APY, TVL, deposits and the lowest score over 7, 30 or 90 days"],
  ["route_changes", "Changes to a route's terms in the last 90 days"],
  ["list_protocols", "Each protocol's routes, score range, backing and incidents"],
  ["match_routes", "The routes that fit a risk, time and access need, ranked by what they leave"],
  ["swap_fills", "What Hermes's own swaps filled at against their quotes"],
  ["safety_methodology", "How the Safety Score is worked out, and every change to it"],
  ["deposit_status", "Whether Hermes takes deposits right now"],
  ["solana_watch", "Open signs on staking tokens across Solana, and the routes exposed to each"],
  ["service_health", "Whether Hermes is working right now, and its uptime over 90 days"],
]

// Each endpoint and what it returns
const ENDPOINTS: [string, string][] = [
  ["GET /v1/routes", "Every live route, Safety Score first, then APY. token, topRated=true and mint narrow it."],
  ["GET /v1/routes/:id", "One route, with its swap depth"],
  [
    "GET /v1/routes/:id/history",
    "APY, TVL, deposits and the Safety Score over 7, 30 or 90 days (days=), one point an hour, 6 hours or a day",
  ],
  ["GET /v1/routes/:id/changes", "Every change to its terms in the last 90 days"],
  ["GET /v1/protocols", "Each protocol's routes, score range, worst backing check and incidents"],
  ["GET /v1/match", "The routes that fit, ranked by what they leave"],
  ["GET /v1/swaps/fills", "Hermes's swap fills against their quotes over 30 days"],
  ["GET /v1/methodology", "How the Safety Score is worked out today, its live settings and every change to the method"],
  ["GET /v1/status", "Whether Hermes takes deposits right now, and its banner"],
  ["GET /v1/health", "Whether Hermes is working right now (API, live rates, history, deposits), and 90 days of uptime"],
  ["GET /v1/watch", "Open signs on staking tokens across Solana, and the routes exposed to each"],
  ["GET /v1/badge/:id.svg", "The route's Safety Score as an SVG for any page"],
  ["POST /v1/webhooks", "With a key: Hermes posts to your server when something changes on a route you follow"],
]

const ERROR_SHAPE = `{ "error": { "code": "not_found", "message": "Unknown route." } }`

const METHOD_EXAMPLE = `"meta": {
  "scoreMethod": {
    "version": "2026-12-12",
    "settings": "52a157ca"
  }
}`

const WEBHOOK_CREATE = `curl -X POST ${API}/v1/webhooks \\
  -H "x-api-key: $HERMES_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "url": "https://yourapp.com/hermes",
    "events": ["score.dropped", "backing.failed", "liquidity.low"],
    "routes": ["jitosol", "kamino-lend-usdc"]
  }'`

const WEBHOOK_RECEIVE = `import crypto from "node:crypto"
import express from "express"

// A post from Hermes, signed with your secret and
// under 5 minutes old, or null
function verify(rawBody, header, secret) {
  const parts = Object.fromEntries(
    String(header ?? "").split(",").map((p) => p.trim().split("=")),
  )
  const t = Number(parts.t)
  if (!t || Math.abs(Date.now() / 1000 - t) > 300) return null
  const expected = crypto
    .createHmac("sha256", secret)
    .update(\`\${t}.\${rawBody}\`)
    .digest()
  const given = Buffer.from(parts.v1 ?? "", "hex")
  if (given.length !== expected.length) return null
  if (!crypto.timingSafeEqual(given, expected)) return null
  return JSON.parse(rawBody)
}

const app = express()

// Read the body raw, so the signature checks
// the exact bytes Hermes sent
app.post(
  "/hermes",
  express.text({ type: "application/json" }),
  (req, res) => {
    const event = verify(
      req.body,
      req.get("Hermes-Signature"),
      process.env.HERMES_WEBHOOK_SECRET,
    )
    // Not from Hermes, or too old
    if (!event) return res.sendStatus(400)
    if (
      event.type === "score.dropped" ||
      (event.type === "watch.flagged" && event.data.depositsPaused)
    ) {
      pauseDeposits(event.route.id)
    }
    res.sendStatus(200)
  },
)`

const WEBHOOK_RECEIVE_PY = `import hashlib, hmac, json, time

def verify(raw_body: bytes, header: str, secret: str):
    """A post from Hermes, signed with your secret and
    under 5 minutes old, or None"""
    parts = dict(
        p.strip().split("=", 1) for p in (header or "").split(",") if "=" in p
    )
    t = parts.get("t", "")
    if not t.isdigit() or abs(time.time() - int(t)) > 300:
        return None
    expected = hmac.new(
        secret.encode(), t.encode() + b"." + raw_body, hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(expected, parts.get("v1", "")):
        return None
    return json.loads(raw_body)`

const WEBHOOK_EVENT = `{
  "id": "evt_6Rk2…",
  "type": "liquidity.low",
  "createdAt": "2026-12-07T21:40:00.000Z",
  "network": "mainnet-beta",
  "route": {
    "id": "kamino-usdc",
    "slug": "kamino-lend-usdc",
    "name": "Kamino Lend",
    "apy": 0.0712,
    "safety": { "score": 81 },
    "topRated": true,
    …
  },
  "data": { "withdrawable": 0.041 },
  "scoreMethod": {
    "version": "2026-12-07",
    "settings": "52a157ca"
  }
}`

const BADGE_HTML = `<a href="https://www.hermesagg.xyz/routes/jitosol">
  <img src="${API}/v1/badge/jitosol.svg"
       alt="Hermes Safety Score for JitoSOL" height="20">
</a>`

export default function ApiDocs() {
  return (
    <>
      <DocTitle slug="api">
        <p>
          The judgement behind Hermes, for your app: every route Hermes routes to, with its live rate, Safety Score part by
          part, market terms, backing check and exit cost. Read only, and free to start with no sign-up.
        </p>
      </DocTitle>

      <Section slug="api" id="what">
        <List>
          <li>Every live route: today&apos;s APY, TVL and where they come from.</li>
          <li>The Safety Score part by part, each with what it measured and its source, and every deduction.</li>
          <li>
            Market terms: the room left under a deposit limit, borrowers&apos; highest LTV and where they are liquidated,
            withdrawal caps and the protocol&apos;s cut.
          </li>
          <li>The backing check Hermes reads from the chain: is the token or share fully backed, and has its value fallen.</li>
          <li>Exit cost and swap depth for staking tokens, at six sizes each way.</li>
          <li>
            What backs a lending route&apos;s loans: the collateral borrowers post, how much, and its price on the market
            and at the protocol.
          </li>
          <li>
            The watch: a value jump or fall, deposits running, collateral off its price, or a staking token the route holds
            moving anywhere on Solana (kind <C>exposure</C>), and whether Hermes paused deposits.
          </li>
          <li>The Solana-wide watch: open signs on staking tokens Hermes&apos;s routes hold or lend against, with the routes exposed to each.</li>
          <li>Every change to a route&apos;s terms in the last 90 days, before and after.</li>
          <li>Match: the routes that fit a risk, a time and when the money may be needed.</li>
          <li>What Hermes&apos;s own swaps really filled at against their quotes.</li>
        </List>
        <p>
          It never reads a wallet, builds a transaction or asks for a key. With a key, it can also tell your server when a
          route you follow changes (Webhooks, below). APY is today&apos;s rate, never a promise of returns.
        </p>
      </Section>

      <Section slug="api" id="start">
        <p>One request, no key:</p>
        <Code label="Shell">{`curl "${API}/v1/routes?token=SOL&topRated=true"`}</Code>
        <p>
          It is plain HTTP and JSON, so any language reads it with nothing to install. In JavaScript, in a browser,
          Node 18 and later, Deno, Bun or an edge runtime:
        </p>
        <Code label="JavaScript">{JS_EXAMPLE}</Code>
        <p>In Python, with the standard library:</p>
        <Code label="Python">{PY_EXAMPLE}</Code>
        <p>
          AI agents can read the same data with no code, through the MCP server (For AI agents, below).
        </p>
        <p>
          Every answer is <C>{"{ data, meta }"}</C>. <C>meta.asOf</C> says when Hermes answered, and <C>meta.network</C>{" "}
          is <C>mainnet-beta</C>. The full description is in OpenAPI 3.1 at{" "}
          <Out href={`${API}/v1/openapi.json`}>/v1/openapi.json</Out>. Feed it to an OpenAPI code generator if you want
          typed code in your language.
        </p>
      </Section>

      <Section slug="api" id="endpoints">
        <p>
          The API is at <C>{API}</C>, an address that stays the same wherever Hermes runs. A route&apos;s <C>id</C> is Hermes&apos;s id (<C>jito</C>), its page&apos;s slug (
          <C>jitosol</C>) or the mint of the token it gives (JitoSOL&apos;s mint). <C>token</C> is <C>SOL</C> or{" "}
          <C>USDC</C>. <C>mint</C> on <C>/v1/routes</C> takes a deposit token&apos;s mint (every USDC route) or a staking or
          jl token&apos;s (the one route that gives it).
        </p>
        <Table
          head={["Endpoint", "What it returns"]}
          rows={ENDPOINTS.map(([path, what]) => [<C key={path}>{path}</C>, what])}
        />
        <p>
          Match asks what the{" "}
          <Link href="/docs/match" className={LINK}>
            app&apos;s Match
          </Link>{" "}
          asks, and ranks the same way: what the amount leaves over the time at today&apos;s APY, the exit cost taken off.
        </p>
        <Table
          head={["Parameter", "Values", "Default"]}
          rows={[
            ["token", "SOL, USDC", "Required"],
            ["risk", "low (Top rated only), moderate (Safety 60 or more, not high risk), any", "low"],
            ["horizon", "1m, 6m, 1y", "1y"],
            ["access", "any-day (leaves out lending reserves 95% or more borrowed), can-wait", "any-day"],
            ["amount", "In the token", "1"],
          ]}
        />
      </Section>

      <Section slug="api" id="route">
        <p>Rates and shares are decimals: an APY of 0.05 is 5%.</p>
        <Table
          head={["Field", "What it is"]}
          rows={[
            ["apy", "Today's APY. apyWindow says how far back it looks, as the protocol's own app does"],
            [
              "reward",
              "The part of apy a vault's curator pays into the vault as a reward, a simple yearly rate, and endsAt, when what's left runs out at today's pace. null when there is none",
            ],
            [
              "safety",
              <>
                The score, 0 to 100, its four parts (size, track record, outflows, exit) and its deductions, each with what it
                measured and its source. <C>null</C> while a part is still loading.{" "}
                <Link href="/docs/safety-score" className={LINK}>
                  How it works
                </Link>
              </>,
            ],
            ["topRated", "A score of 80 or more and risk low"],
            ["risk", "low, moderate or high, from the score"],
            ["backing", "ok, waiting (a stake pool between epochs), short (less behind it than holders are owed) or loss (its value fell in 30 days)"],
            ["market.terms", "Deposit limit and room, borrow limit, borrowers' LTV and liquidation threshold, the withdrawal cap, the protocol's cut"],
            ["utilization, withdrawable", "Lending: the share borrowed, and the share that can leave now"],
            ["mint, receiptMint", "The deposit token's mint, and the mint of the token you receive. receiptMint is null when the deposit is a position in the protocol's accounts"],
            ["exitCost", "The share lost leaving today: a swap back to SOL for staking tokens, 0 for lending"],
            ["depth", "On /v1/routes/:id only: what buying and selling a staking token costs at 0.1 to 10,000"],
            [
              "collateral",
              "On /v1/routes/:id only, lending: what borrowers post where it can back the reserve's loans, each with its USD value, its share of the reserve, the market's price, the protocol's price and a flag when it is well off its peg or valued above the market",
            ],
            [
              "watch",
              "What Hermes's watch sees now, or null: whether it paused deposits, why, until when, and each sign (value-jump, value-fall, fast-outflow, collateral, exposure)",
            ],
            ["deposit", "Whether Hermes takes deposits into it now, and the beta cap per deposit"],
            ["source, updatedAt", "Where the APY and TVL come from, and when they were read"],
            ["links", "The route in the Hermes app, its page, and the protocol's site"],
          ]}
        />
      </Section>

      <Section slug="api" id="method">
        <p>
          Every answer says which method worked out its scores: a version that changes when what the score measures
          changes, and a hash of the live settings (the Top rated line, each part&apos;s weight, the deductions).
        </p>
        <Code label="JSON">{METHOD_EXAMPLE}</Code>
        <p>
          Store both with any score you keep. Two scores compare only while both match. <C>/v1/methodology</C> lists the
          parts and deductions with today&apos;s points, and every change to the method with its date. History gives each
          point&apos;s lowest score, so you can see how long a route has held its score.
        </p>
      </Section>

      <Section slug="api" id="badge">
        <p>A route&apos;s Safety Score as a small image for your page, live, with no code:</p>
        <p className="flex flex-wrap items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`${API}/v1/badge/jitosol.svg`} alt="Hermes Safety Score for JitoSOL" height={20} className="h-5 w-auto" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`${API}/v1/badge/kamino-lend-usdc.svg`} alt="Hermes Safety Score for Kamino Lend USDC" height={20} className="h-5 w-auto" />
        </p>
        <Code label="HTML">{BADGE_HTML}</Code>
        <List>
          <li>Teal for the low tier (a score of 80 or more), ochre for moderate, vermilion for high and sand while a route has no score.</li>
          <li>It takes a route&apos;s id, slug or the mint of its token, and refreshes every 5 minutes.</li>
          <li>An unknown route still answers with a grey badge, so your page never shows a broken image.</li>
          <li>Link it to the route&apos;s page, as above, so your readers can see how the score was worked out.</li>
        </List>
      </Section>

      <Section slug="api" id="limits">
        <Table
          head={["", "Requests a minute"]}
          rows={[
            ["Without a key", "30, per client, free"],
            ["Paid key", "150, per key: 20 USDC (or $20 in $HERMES) for 30 days, with webhooks"],
            ["Pay per call (x402)", "No limit: 0.001 USDC (or $0.001 in $HERMES) a call past the free 30"],
          ]}
        />
        <p>
          Send a key in the <C>x-api-key</C> header. A key also lets you register webhooks. Keys given out before paid keys
          keep their own limit.
        </p>
        <p>
          Every answer carries <C>RateLimit-Limit</C>, <C>RateLimit-Remaining</C> and <C>RateLimit-Reset</C>. Answers say how
          long they can be cached: 30 seconds for routes and Match, 5 minutes for history, changes and fills. Any site can
          call the API from a browser.
        </p>
        <p>
          <C>GET /v1/health</C> says whether Hermes is working right now (the API, live rates, rate history, deposits) and
          gives 90 days of uptime from Hermes&apos;s own record: a check every 5 minutes. Your app can pause its own flows
          while the status is <C>degraded</C> or <C>paused</C>. People can read the same at{" "}
          <Link href="/status" className="font-semibold text-foreground underline underline-offset-4">
            hermesagg.xyz/status
          </Link>
          .
        </p>
      </Section>

      <Section slug="api" id="keys">
        <p>
          Without a key the API answers 30 requests a minute, enough to try it and to run a small app. A paid key answers
          150 a minute and lets you register webhooks: 20 USDC on Solana for 30 days, paid from your own wallet, or the
          same in $HERMES. Name your app, pick what you pay with, pay with the code or the link, and the key shows here once the payment lands, usually within a few seconds.
          Hermes keeps only a hash of it, so copy it when it shows.
        </p>
        <BuyApiKey api={API} />
        <p>
          A key never renews by itself, and Hermes never takes a payment you didn&apos;t send. To renew, choose Renew a
          key and give the key: each payment adds 30 days, from the day it lapses or from today if
          it already has. A key that lapses answers like no key until it is renewed, and keeps its webhooks. Keys given out
          before paid keys keep working as before.
        </p>
        <Callout tone="warning">
          <p>Keep a key on your server. A key sent from a browser can be read by anyone who opens the page.</p>
        </Callout>
      </Section>

      <Section slug="api" id="x402">
        <p>
          An agent or app with no key can pay for each call past the free 30 a minute with{" "}
          <Out href="https://www.x402.org">x402</Out>: 0.001 USDC a call, or the same in $HERMES, on Solana, with no account
          and no key. Over the free limit, the API answers <C>402 Payment Required</C> with what to pay, the client signs a
          transfer for that amount and sends the call again with it, and Hermes answers once the payment settles.
        </p>
        <List>
          <li>
            The 402 carries the terms in the <C>PAYMENT-REQUIRED</C> header (x402 version 2) and in its body (version 1): the
            scheme <C>exact</C>, Solana mainnet, the amount and the address to pay, as two options: USDC and $HERMES. Your
            client pays with whichever it holds.
          </li>
          <li>
            Send the signed payment in <C>PAYMENT-SIGNATURE</C> (version 2) or <C>X-PAYMENT</C> (version 1). The answer
            carries the settlement in <C>PAYMENT-RESPONSE</C>.
          </li>
          <li>
            A facilitator pays the network fee and settles the transfer, so the paying wallet needs only USDC or $HERMES, no SOL. A payment
            that doesn&apos;t verify is answered with a new 402, and nothing is charged.
          </li>
          <li>
            x402 clients handle all of this for you: wrap <C>fetch</C> with an x402 client that holds a Solana signer, and
            call the API as usual. It works the same on <C>/mcp</C>.
          </li>
        </List>
        <Callout>
          <p>
            $HERMES is priced in dollars from its market, taken as its lowest price in the last hour and held for 5
            minutes, in whole tokens rounded up. A key&apos;s order holds its $HERMES amount while it waits for the payment.
          </p>
        </Callout>
      </Section>

      <Section slug="api" id="webhooks">
        <p>
          With a key, Hermes posts to your server when something changes on a route you follow, so you never poll. The
          signals are the ones Hermes&apos;s own alerts watch, and the watch&apos;s two, sent at once.
        </p>
        <Table
          head={["Event", "When"]}
          rows={[
            [<C key="a">score.dropped</C>, "The Safety Score fell below the Top rated line since a day ago"],
            [<C key="b">apy.dropped</C>, "The APY fell 20% or more, and at least half a point, in a day"],
            [<C key="c">liquidity.low</C>, "5% or less of a lending reserve can be withdrawn right now"],
            [<C key="d">depeg</C>, "A staking token sells 1% or more under its value in its pool"],
            [<C key="e">deposits.outflow</C>, "15% or more of the route's deposits, in its token, left in a day"],
            [<C key="f">terms.changed</C>, "A market parameter changed in the last day: limits, LTVs, fees, the rate curve, the price feed"],
            [<C key="g">backing.failed</C>, "Hermes's check of the chain found less behind the token than holders are owed, or its value fell"],
            [
              <C key="h">watch.flagged</C>,
              "At once: the token's or share's value jumped or fell more than it ever does, the deposits ran, or a staking token the route holds or lends against moved anywhere on Solana (data.kind exposure). data.depositsPaused says whether Hermes paused new deposits",
            ],
            [
              <C key="i">collateral.flagged</C>,
              "At once: collateral behind a lending route's loans trades well off its peg or under the protocol's price, and is a real part of the route",
            ],
          ]}
        />
        <p>Register one from your server with your key:</p>
        <Code label="Shell">{WEBHOOK_CREATE}</Code>
        <p>
          Leave <C>routes</C> out to follow every route, and <C>events</C> out to follow every event. The answer holds the
          webhook&apos;s <C>secret</C>, shown only this once: keep it, since it signs every post.{" "}
          <C>GET /v1/webhooks/events</C> lists the events.
        </p>
        <p>Each post is JSON, with the route as the API describes it and what changed:</p>
        <Code label="JSON">{WEBHOOK_EVENT}</Code>
        <p>
          Every post carries <C>Hermes-Signature: t=…,v1=…</C>, an HMAC-SHA256 of the time, a dot and the raw body, keyed
          with your webhook&apos;s secret. Check it before you act, and refuse a post more than 5 minutes old. In Node,
          with nothing to install beyond your server:
        </p>
        <Code label="JavaScript">{WEBHOOK_RECEIVE}</Code>
        <p>In Python, with the standard library. Pass the body as the bytes that arrived:</p>
        <Code label="Python">{WEBHOOK_RECEIVE_PY}</Code>
        <List>
          <li>Answer with any 2xx within 10 seconds. Hermes doesn&apos;t follow redirects.</li>
          <li>
            A webhook made before 12 December to follow every event also gets <C>watch.flagged</C> and{" "}
            <C>collateral.flagged</C>.
          </li>
          <li>
            Each event goes once a day per webhook and route. A send that fails is tried again at the next check while the
            signal holds, with the same event type, so key your handling on <C>route.id</C> and <C>type</C>.
          </li>
          <li>
            50 failures in a row turn a webhook off. <C>POST /v1/webhooks/:id/test</C> sends a signed ping, and turns it
            back on when it lands.
          </li>
          <li>Up to 5 webhooks a key, HTTPS only, never to a private or local address.</li>
          <li>
            List them with <C>GET /v1/webhooks</C> and delete one with <C>DELETE /v1/webhooks/:id</C>. Revoking a key stops
            its webhooks at once.
          </li>
        </List>
        <Callout tone="warning">
          <p>
            Register and receive webhooks on your server: both need the key or the secret. A browser can&apos;t call these
            endpoints.
          </p>
        </Callout>
      </Section>

      <Section slug="api" id="mcp">
        <p>
          The same data is a Model Context Protocol server, so an AI agent such as Claude, Grok or Cursor can look up
          routes, scores and Match on its own, with no code. Add this address to the agent:
        </p>
        <Code label="Address">{`${API}/mcp`}</Code>
        <H3>Claude</H3>
        <p>In Claude Code:</p>
        <Code label="Shell">{`claude mcp add --transport http hermes ${API}/mcp`}</Code>
        <p>In Claude&apos;s apps, add it as a custom connector with the address above.</p>
        <H3>Grok</H3>
        <p>
          On grok.com, open <Out href="https://grok.com/connectors">Connectors</Out>, choose New Connector, then Custom,
          and paste the address. In Grok Build, xAI&apos;s command line agent:
        </p>
        <Code label="Shell">{`grok mcp add --transport http hermes ${API}/mcp`}</Code>
        <p>
          Through xAI&apos;s API, give the request an <C>mcp</C> tool with the address. Grok calls Hermes from xAI&apos;s
          servers, so your app needs no MCP client of its own.
        </p>
        <Code label="Shell">{MCP_GROK_API}</Code>
        <p>In xAI&apos;s Python SDK the tool is:</p>
        <Code label="Python">{`mcp(server_url="${API}/mcp", server_label="hermes")`}</Code>
        <H3>Cursor</H3>
        <p>
          Put it in <C>.cursor/mcp.json</C>:
        </p>
        <Code label="JSON">{MCP_CURSOR}</Code>
        <H3>Tools</H3>
        <Table head={["Tool", "What it answers"]} rows={MCP_TOOLS.map(([name, what]) => [<C key={name}>{name}</C>, what])} />
        <List>
          <li>Read only, like the API: no tool moves funds, builds a transaction or reads a wallet.</li>
          <li>
            Each tool answers with the endpoint&apos;s own <C>{"{ data, meta }"}</C> as JSON. <C>list_routes</C> and{" "}
            <C>match_routes</C> give each route in one line, and <C>get_route</C> gives it in full.
          </li>
          <li>
            The server tells the agent how to read the numbers: APY is today&apos;s rate, a high score means less risk found
            in the data, not none, and every answer names its source and links the route&apos;s page.
          </li>
          <li>
            The same limits as the API, one budget across both: 30 requests a minute without a key, then pay per call with
            x402, or a paid key at 150. With a key, send it as{" "}
            <C>x-api-key</C>: in Claude Code or Grok Build, add <C>{'--header "x-api-key: <your key>"'}</C>. Where an agent
            offers only a token field, the server also takes the key as <C>{"Authorization: Bearer <your key>"}</C>: in
            xAI&apos;s API, set <C>authorization</C> on the <C>mcp</C> tool to the key.
          </li>
          <li>Streamable HTTP, protocol versions 2024-11-05 to 2025-11-25, with no sessions.</li>
        </List>
      </Section>

      <Section slug="api" id="errors">
        <p>A failed request answers with a status and a code:</p>
        <Code label="JSON">{ERROR_SHAPE}</Code>
        <Table
          head={["Status", "Code", "When"]}
          rows={[
            ["400", "bad_token, bad_days, bad_risk, bad_horizon, bad_access, bad_amount", "A parameter Hermes can't take"],
            ["400", "bad_url, bad_events, bad_routes", "A webhook Hermes can't take"],
            ["401", "key_required", "A webhook call without a valid key"],
            ["404", "not_found", "An unknown route, or one with no live rate right now"],
            ["405", "method_not_allowed", "Anything but GET, outside your webhooks: the API is read only"],
            ["402", "", "Over the free limit without a key while pay per call is open: pay with x402, or use a key"],
            ["409", "too_many", "A key's sixth webhook"],
            ["429", "rate_limited", "Over the limit. Wait for RateLimit-Reset"],
            ["500", "internal", "Something failed on Hermes. Try again shortly"],
            ["503", "unavailable", "History, changes or webhooks can't be reached right now"],
            ["503", "payments_unavailable", "An x402 payment can't be checked right now. Nothing was charged"],
          ]}
        />
        <p>On a 429, <C>RateLimit-Reset</C> gives the seconds until you can call again.</p>
      </Section>

      <Section slug="api" id="data">
        <p>
          Every number comes from the chain or the protocol itself, read by Hermes, with its source beside it. A route whose
          source fails leaves the answer, the way it leaves the app: the API never fills a gap with an old or made-up number.
        </p>
        <p>
          Swap fills are published only for a pair and size with 5 or more landed swaps, so no single trade can be picked
          out. Hermes keeps counts only, never a wallet or a transaction.
        </p>
        <p>
          When you show a Safety Score or a rate from Hermes, name Hermes and link the route&apos;s page (
          <C>links.page</C>), so your users can see how it was worked out. The score doesn&apos;t cover contract bugs or a
          sudden depeg: see{" "}
          <Link href="/docs/risks" className={LINK}>
            What can go wrong
          </Link>
          .
        </p>
      </Section>
    </>
  )
}
