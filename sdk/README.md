# @hermesagg/sdk

A typed client for the Hermes public API.

Hermes rates every Solana yield route it routes to with a Safety Score built from live data. This SDK gives your app the same judgement:

- each route's live APY, TVL and where they come from
- the Safety Score part by part (size, track record, outflows, exit), with deductions and sources
- market terms: deposit room, borrowers' LTV and liquidation threshold, withdrawal caps, the protocol's cut
- a backing check read from the chain
- exit cost and swap depth for staking tokens
- every change to a route's terms in the last 90 days
- Match: the routes that fit a risk, horizon and liquidity need
- what Hermes's own swaps really filled at against their quotes
- the score's method version, so a stored score is only compared with one worked out the same way
- a Safety badge for any page

Read only, plus signed webhooks with a key. No wallet, no transactions. Zero dependencies. Node 20 or later, browsers, Deno, Bun and edge runtimes.

APY is today's rate, never a promise of returns.

## Install

```sh
npm install @hermesagg/sdk
```

## Use

```ts
import { Hermes } from '@hermesagg/sdk';

const hermes = new Hermes();

// Top rated SOL routes, Safety Score first
const { data: routes, meta } = await hermes.routes({ token: 'SOL', topRated: true });
for (const r of routes) console.log(r.name, r.safety?.score, `${(r.apy * 100).toFixed(2)}%`);

// One route by id, page slug or the mint of its token, with its swap depth
const { data: jito } = await hermes.route('jitosol');
console.log(jito.backing?.status, jito.exitCost, jito.depth?.out);

// What 5 SOL leaves after a month, the exit cost taken off
const { data: matches } = await hermes.match({ token: 'SOL', risk: 'any', horizon: '1m', amount: 5 });
console.log(matches[0].route.name, matches[0].leaves);
```

Every answer is `{ data, meta }`. `meta.asOf` says when Hermes answered, and each route carries its own `source` and `updatedAt`.

`meta.scoreMethod` is `{ version, settings }`: the day the score's method last changed and a hash of its live settings. Store both with any score you keep. Two scores compare only while both match. `methodology()` lists the parts, deductions and every change.

## Methods

| Method | Endpoint | What it returns |
| --- | --- | --- |
| `routes({ token?, topRated?, mint? })` | `GET /v1/routes` | Every live route, Safety Score first, then APY. `mint` takes a deposit token's mint or a staking or jl token's |
| `route(id)` | `GET /v1/routes/{id}` | One route by id (`jito`), slug (`jitosol`) or the mint of its token, with swap depth |
| `history(id, { days? })` | `GET /v1/routes/{id}/history` | APY, TVL, deposits and the Safety Score over 7, 30 or 90 days |
| `changes(id)` | `GET /v1/routes/{id}/changes` | Changes to the route's terms in the last 90 days |
| `protocols()` | `GET /v1/protocols` | Each protocol's routes, score range, backing and incidents |
| `match({ token, risk?, horizon?, access?, amount? })` | `GET /v1/match` | The routes that fit, ranked by what they leave |
| `fills()` | `GET /v1/swaps/fills` | Hermes's swap fills against quotes, 30 days |
| `methodology()` | `GET /v1/methodology` | How the Safety Score is worked out, its live settings and every change |
| `status()` | `GET /v1/status` | Whether Hermes takes deposits right now |
| `health()` | `GET /v1/health` | Whether Hermes is working right now, and its uptime over 90 days |
| `badgeUrl(id)` | `GET /v1/badge/{id}.svg` | The address of the route's Safety badge (no request) |
| `webhooks.events()` | `GET /v1/webhooks/events` | What a webhook can follow |
| `webhooks.create({ url, events?, routes? })` | `POST /v1/webhooks` | A new webhook, with its secret (key needed) |
| `webhooks.list()`, `.delete(id)`, `.test(id)` | `/v1/webhooks` | Your key's webhooks, delete one, send a signed ping |

```html
<a href="https://www.hermesagg.xyz/routes/jitosol">
  <img src="https://api.hermesagg.xyz/v1/badge/jitosol.svg" alt="Hermes Safety Score for JitoSOL" height="20">
</a>
```

Rates and shares are decimals: an `apy` of `0.05` is 5%.

## Limits and keys

- Without a key: 60 requests a minute.
- With a key: 600 a minute, and webhooks. Ask Hermes on X (x.com/Hermes_agg) or Telegram.

```ts
const hermes = new Hermes({ apiKey: process.env.HERMES_API_KEY });
```

Keep a key on your server. A key sent from a browser can be read by anyone who opens the page.

## Webhooks

With a key, Hermes posts to your HTTPS address when something changes on a route you follow, checked every 10 minutes, each event at most once a day per webhook and route. The watch's two events go out at once.

| Event | When |
| --- | --- |
| `score.dropped` | The Safety Score fell below the Top rated line since a day ago |
| `apy.dropped` | The APY fell 20% or more, and at least half a point, in a day |
| `liquidity.low` | 5% or less of a lending reserve can be withdrawn right now |
| `depeg` | A staking token sells 1% or more under its value in its pool |
| `deposits.outflow` | 15% or more of the route's deposits left in a day |
| `terms.changed` | A market parameter changed in the last day |
| `backing.failed` | Hermes's check of the chain found less than holders are owed, or the value fell |
| `watch.flagged` | The token's or share's value moved more than staking or lending explains, or deposits left far faster than usual, or a staking token the route holds or lends against moved. Says whether Hermes paused new deposits |
| `collateral.flagged` | Collateral behind a lending route's loans fell well off its price, or the protocol values it above the market |

```ts
const hermes = new Hermes({ apiKey: process.env.HERMES_API_KEY });
const { data: hook } = await hermes.webhooks.create({
  url: 'https://yourapp.com/hermes',
  events: ['score.dropped', 'backing.failed'],
  routes: ['jitosol', 'kamino-lend-usdc'], // or leave out for every route
});
// hook.secret signs every post. It is shown only now: keep it.
```

Every post carries `Hermes-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`. Check it with the raw body, before parsing:

```ts
import { verifyWebhook } from '@hermesagg/sdk';

app.post('/hermes', express.text({ type: 'application/json' }), async (req, res) => {
  try {
    const event = await verifyWebhook(req.body, req.get('Hermes-Signature'), process.env.HERMES_WEBHOOK_SECRET!);
    console.log(event.type, event.route?.id, event.data);
    res.sendStatus(200);
  } catch {
    res.sendStatus(400); // not from Hermes, or more than 5 minutes old
  }
});
```

Answer any 2xx within 10 seconds. A failed send is tried again at the next check while the signal holds, and 50 failures in a row turn a webhook off; `webhooks.test(id)` turns it back on when the ping lands. Up to 5 webhooks a key, HTTPS only, never a private address.

## Errors

Every failure is a `HermesError` with `status` (0 when no answer came), `code` and a plain `message`. A 429 carries `retryAfter` in seconds.

```ts
import { Hermes, HermesError } from '@hermesagg/sdk';

try {
  await new Hermes().route('nope');
} catch (e) {
  if (e instanceof HermesError) console.log(e.status, e.code); // 404 not_found
}
```

Codes: `not_found`, `bad_token`, `bad_days`, `bad_risk`, `bad_horizon`, `bad_access`, `bad_amount`, `bad_url`, `bad_events`, `bad_routes`, `key_required`, `too_many`, `rate_limited`, `unavailable`, `internal`, `timeout`, `network`, `bad_response`. `verifyWebhook` throws `bad_signature` or `stale_signature`.

## Options

| Option | Default | |
| --- | --- | --- |
| `apiKey` | none | Your key: a higher limit, and webhooks |
| `baseUrl` | `https://api.hermesagg.xyz` | |
| `fetch` | the global `fetch` | For older runtimes or tests |
| `timeoutMs` | `20000` | |

## More

- Docs: https://www.hermesagg.xyz/docs/api
- OpenAPI: https://api.hermesagg.xyz/v1/openapi.json
- How the Safety Score works: https://www.hermesagg.xyz/docs/safety-score
- For AI agents: the same data as MCP tools at https://api.hermesagg.xyz/mcp
- Python: `pip install hermesagg`

MIT licensed. Hermes routes to these protocols; it is not partnered with them.
