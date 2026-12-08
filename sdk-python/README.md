# hermesagg

A Python client for the Hermes public API.

Hermes rates every Solana yield route it routes to with a Safety Score built from live data. This client gives your code the same judgement:

- each route's live APY, TVL and where they come from
- the Safety Score part by part (size, track record, outflows, exit), with deductions and sources
- market terms: deposit room, borrowers' LTV and liquidation threshold, withdrawal caps, the protocol's cut
- a backing check read from the chain
- exit cost and swap depth for staking tokens
- every change to a route's terms in the last 90 days
- Match: the routes that fit a risk, horizon and liquidity need
- what Hermes's own swaps really filled at against their quotes
- the score's method version, so a stored score is only compared with one worked out the same way

Read only, plus signed webhooks with a key. No wallet, no transactions. Standard library only, Python 3.9 or later.

APY is today's rate, never a promise of returns.

## Install

```sh
pip install hermesagg
```

## Use

```python
from hermesagg import Hermes

hermes = Hermes()

# Top rated SOL routes, Safety Score first
answer = hermes.routes(token="SOL", top_rated=True)
for r in answer["data"]:
    print(r["name"], r["safety"]["score"], f"{r['apy'] * 100:.2f}%")

# One route by id, page slug or the mint of its token, with its swap depth
jito = hermes.route("jitosol")["data"]
print(jito["backing"]["status"], jito["exitCost"])

# What 5 SOL leaves after a month, the exit cost taken off
best = hermes.match("SOL", risk="any", horizon="1m", amount=5)["data"][0]
print(best["route"]["name"], best["leaves"])
```

Every answer is a dict, `{"data": ..., "meta": ...}`, with the same fields as the API (camelCase, as Hermes sends them). `meta["asOf"]` says when Hermes answered, and each route carries its own `source` and `updatedAt`.

`meta["scoreMethod"]` is `{"version", "settings"}`: the day the score's method last changed and a hash of its live settings. Store both with any score you keep. Two scores compare only while both match.

## Methods

| Method | Endpoint | What it returns |
| --- | --- | --- |
| `routes(token=None, top_rated=False, mint=None)` | `GET /v1/routes` | Every live route, Safety Score first, then APY |
| `route(id)` | `GET /v1/routes/{id}` | One route by id (`jito`), slug (`jitosol`) or the mint of its token, with swap depth |
| `history(id, days=None)` | `GET /v1/routes/{id}/history` | APY, TVL, deposits and the Safety Score over 7, 30 or 90 days |
| `changes(id)` | `GET /v1/routes/{id}/changes` | Changes to the route's terms in the last 90 days |
| `protocols()` | `GET /v1/protocols` | Each protocol's routes, score range, backing and incidents |
| `match(token, risk=None, horizon=None, access=None, amount=None)` | `GET /v1/match` | The routes that fit, ranked by what they leave |
| `fills()` | `GET /v1/swaps/fills` | Hermes's swap fills against quotes, 30 days |
| `methodology()` | `GET /v1/methodology` | How the Safety Score is worked out, its live settings and every change |
| `status()` | `GET /v1/status` | Whether Hermes takes deposits right now |
| `health()` | `GET /v1/health` | Whether Hermes is working right now, and its uptime over 90 days |
| `badge_url(id)` | `GET /v1/badge/{id}.svg` | The address of the route's Safety badge (no request) |
| `webhooks.events()` | `GET /v1/webhooks/events` | What a webhook can follow |
| `webhooks.create(url, events=None, routes=None)` | `POST /v1/webhooks` | A new webhook, with its secret (key needed) |
| `webhooks.list()`, `.delete(id)`, `.test(id)` | `/v1/webhooks` | Your key's webhooks, delete one, send a signed ping |

Rates and shares are decimals: an `apy` of `0.05` is 5%.

## Limits and keys

- Without a key: 60 requests a minute.
- With a key: 600 a minute, and webhooks. Ask Hermes on X (x.com/Hermes_agg) or Telegram.

```python
import os
hermes = Hermes(api_key=os.environ["HERMES_API_KEY"])
```

## Webhooks

With a key, Hermes posts to your HTTPS address when something changes on a route you follow: the score falls below Top rated, the APY drops sharply, a lending reserve runs nearly dry, a staking token sells under its value, deposits leave fast, the market terms change, or the backing check fails.

```python
hook = hermes.webhooks.create(
    "https://yourapp.com/hermes",
    events=["score.dropped", "backing.failed"],
    routes=["jitosol", "kamino-lend-usdc"],  # or leave out for every route
)["data"]
# hook["secret"] signs every post. It is shown only now: keep it.
```

Check each post with the raw body, before parsing it:

```python
from flask import Flask, request
from hermesagg import HermesError, verify_webhook

app = Flask(__name__)

@app.post("/hermes")
def hermes_webhook():
    try:
        event = verify_webhook(request.get_data(), request.headers.get("Hermes-Signature"), os.environ["HERMES_WEBHOOK_SECRET"])
    except HermesError:
        return "", 400  # not from Hermes, or more than 5 minutes old
    print(event["type"], event["route"] and event["route"]["id"], event["data"])
    return "", 200
```

Answer any 2xx within 10 seconds. 50 failures in a row turn a webhook off; `webhooks.test(id)` turns it back on when the ping lands.

## Errors

Every failure raises `HermesError` with `status` (0 when no answer came), `code` and a plain message. A 429 carries `retry_after` in seconds.

```python
from hermesagg import Hermes, HermesError

try:
    Hermes().route("nope")
except HermesError as e:
    print(e.status, e.code)  # 404 not_found
```

Codes: `not_found`, `bad_token`, `bad_mint`, `bad_days`, `bad_risk`, `bad_horizon`, `bad_access`, `bad_amount`, `bad_url`, `bad_events`, `bad_routes`, `key_required`, `too_many`, `rate_limited`, `unavailable`, `internal`, `timeout`, `network`, `bad_response`. `verify_webhook` raises `bad_signature` or `stale_signature`.

## Options

| Option | Default | |
| --- | --- | --- |
| `api_key` | none | Your key: a higher limit, and webhooks |
| `base_url` | `https://hermes-api-pyw9.onrender.com` | |
| `timeout` | `20.0` | Seconds |

## More

- Docs: https://www.hermesagg.xyz/docs/api
- OpenAPI: https://hermes-api-pyw9.onrender.com/v1/openapi.json
- For AI agents: the same data as MCP tools at https://hermes-api-pyw9.onrender.com/mcp
- TypeScript: `@hermesagg/sdk`

MIT licensed. Hermes routes to these protocols; it is not partnered with them.
