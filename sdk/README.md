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

Read only. No wallet, no keys, no transactions. Zero dependencies. Node 18 or later, browsers, Deno, Bun and edge runtimes.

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

// One route by id or page slug, with its swap depth
const { data: jito } = await hermes.route('jitosol');
console.log(jito.backing?.status, jito.exitCost, jito.depth?.out);

// What 5 SOL leaves after a month, the exit cost taken off
const { data: matches } = await hermes.match({ token: 'SOL', risk: 'any', horizon: '1m', amount: 5 });
console.log(matches[0].route.name, matches[0].leaves);
```

Every answer is `{ data, meta }`. `meta.asOf` says when Hermes answered, and each route carries its own `source` and `updatedAt`.

## Methods

| Method | Endpoint | What it returns |
| --- | --- | --- |
| `routes({ token?, topRated? })` | `GET /v1/routes` | Every live route, Safety Score first, then APY |
| `route(id)` | `GET /v1/routes/{id}` | One route by id (`jito`) or slug (`jitosol`), with swap depth |
| `history(id, { days? })` | `GET /v1/routes/{id}/history` | APY, TVL and deposits over 7, 30 or 90 days |
| `changes(id)` | `GET /v1/routes/{id}/changes` | Changes to the route's terms in the last 90 days |
| `protocols()` | `GET /v1/protocols` | Each protocol's routes, score range, backing and incidents |
| `match({ token, risk?, horizon?, access?, amount? })` | `GET /v1/match` | The routes that fit, ranked by what they leave |
| `fills()` | `GET /v1/swaps/fills` | Hermes's swap fills against quotes, 30 days |
| `status()` | `GET /v1/status` | Whether Hermes takes deposits right now |

Rates and shares are decimals: an `apy` of `0.05` is 5%.

## Limits and keys

- Without a key: 60 requests a minute.
- With a partner key: 600 a minute. Ask Hermes on X (x.com/Hermes_agg) or Telegram.

```ts
const hermes = new Hermes({ apiKey: process.env.HERMES_API_KEY });
```

Keep a key on your server. A key sent from a browser can be read by anyone who opens the page.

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

Codes: `not_found`, `bad_token`, `bad_days`, `bad_risk`, `bad_horizon`, `bad_access`, `bad_amount`, `rate_limited`, `unavailable`, `internal`, `timeout`, `network`, `bad_response`.

## Options

| Option | Default | |
| --- | --- | --- |
| `apiKey` | none | A partner key |
| `baseUrl` | `https://hermes-api-pyw9.onrender.com` | |
| `fetch` | the global `fetch` | For older runtimes or tests |
| `timeoutMs` | `20000` | |

## More

- Docs: https://www.hermesagg.xyz/docs/api
- OpenAPI: https://hermes-api-pyw9.onrender.com/v1/openapi.json
- How the Safety Score works: https://www.hermesagg.xyz/docs/safety-score

MIT licensed. Hermes routes to these protocols; it is not partnered with them.
