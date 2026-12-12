/**
 * The public API's OpenAPI 3.1 description, served at /v1/openapi.json. Keep it in step with api/v1.ts and the SDK
 * (sdk/src/types.ts).
 */

const num = { type: 'number' } as const;
const nnum = { type: ['number', 'null'] } as const;
const str = { type: 'string' } as const;
const nstr = { type: ['string', 'null'] } as const;
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const nullable = (name: string) => ({ oneOf: [ref(name), { type: 'null' }] });

const tokenParam = { name: 'token', in: 'query', schema: { type: 'string', enum: ['SOL', 'USDC'] } };
const idParam = {
  name: 'id',
  in: 'path',
  required: true,
  description: "A route id (jito), its page slug (jitosol) or the mint of the token it gives (JitoSOL's mint)",
  schema: str,
};

const envelope = (data: object) => ({
  description: 'OK',
  content: { 'application/json': { schema: { type: 'object', required: ['data', 'meta'], properties: { data, meta: ref('Meta') } } } },
});
const errors = {
  '400': { description: 'Bad parameter', content: { 'application/json': { schema: ref('Error') } } },
  '404': { description: 'Unknown route, or no live rate right now', content: { 'application/json': { schema: ref('Error') } } },
  '429': { description: 'Rate limited', content: { 'application/json': { schema: ref('Error') } } },
};

export const OPENAPI = {
  openapi: '3.1.0',
  info: {
    title: 'Hermes public API',
    version: '1.1.0',
    description:
      "Hermes rates every Solana yield route it routes to with a Safety Score built from live data. This API gives that judgement to other apps: each route's rate, score part by part with sources, market terms, backing check, exit cost and swap depth, the Match ranking, and what Hermes's own swaps really filled at. Read only, but for a key's own webhooks. Without a key: 60 requests a minute. A key in x-api-key: 600 a minute, and webhooks: Hermes posts to your HTTPS address, signed, when something changes on a route you follow. The same answers are tools for AI agents on the MCP server at /mcp (Streamable HTTP). APY is today's rate, never a promise of returns.",
    contact: { name: 'Hermes', url: 'https://www.hermesagg.xyz/docs/api' },
  },
  servers: [{ url: 'https://api.hermesagg.xyz' }],
  components: {
    securitySchemes: {
      partnerKey: { type: 'apiKey', in: 'header', name: 'x-api-key', description: 'Optional for reads: raises the limit to 600 a minute. Needed for webhooks.' },
    },
    schemas: {
      Meta: {
        type: 'object',
        properties: {
          network: { type: 'string', enum: ['mainnet-beta', 'devnet'] },
          asOf: { type: 'string', format: 'date-time' },
          scoreMethod: {
            type: 'object',
            description: "The Safety Score's method version and a hash of its live settings. Two scores compare only while both match. See /v1/methodology",
            properties: { version: { type: 'string', description: 'The day the method last changed, YYYY-MM-DD' }, settings: { type: 'string', description: 'A hash of the live settings' } },
          },
        },
        additionalProperties: true,
      },
      Error: {
        type: 'object',
        properties: { error: { type: 'object', properties: { code: str, message: str } } },
      },
      SafetyPart: {
        type: 'object',
        properties: { key: { type: 'string', enum: ['size', 'track-record', 'outflows', 'exit'] }, label: str, points: num, max: num, detail: str, source: str },
      },
      SafetyDeduction: {
        type: 'object',
        properties: { key: { type: 'string', enum: ['validator-spread', 'incident', 'backing', 'watch'] }, label: str, points: { type: 'number', description: '0 or less' }, detail: str, source: str, link: nstr },
      },
      Safety: {
        type: 'object',
        properties: { score: { type: 'number', description: '0 to 100: the parts less the deductions' }, parts: { type: 'array', items: ref('SafetyPart') }, deductions: { type: 'array', items: ref('SafetyDeduction') } },
      },
      Backing: {
        type: 'object',
        description: "Hermes's own check of the chain that a token or share is fully backed and its value has not fallen",
        properties: { status: { type: 'string', enum: ['ok', 'waiting', 'short', 'loss'] }, detail: str, source: str, checkedAt: { type: 'string', format: 'date-time' } },
      },
      MarketTerms: {
        type: 'object',
        properties: {
          depositLimit: nnum,
          depositRoom: nnum,
          borrowLimit: nnum,
          borrowers: {
            oneOf: [
              { type: 'object', properties: { ltv: num, liquidation: num, collateral: num, against: nstr } },
              { type: 'null' },
            ],
          },
          withdrawalCap: { oneOf: [{ type: 'object', properties: { capacity: num, left: num, hours: num } }, { type: 'null' }] },
          fee: { oneOf: [{ type: 'object', properties: { share: num, of: { type: 'string', enum: ['interest', 'rewards'] } } }, { type: 'null' }] },
        },
      },
      CollateralItem: {
        type: 'object',
        properties: {
          mint: str,
          symbol: str,
          depositedUsd: { type: 'number', description: 'Deposited where it may back loans of the route\'s token, USD' },
          share: { type: 'number', description: "depositedUsd over the route's reserve: the most of it this collateral could back" },
          price: { ...nnum, description: "The market's price now, USD (Jupiter's price API)" },
          protocolPrice: { ...nnum, description: 'The price the protocol values it at, USD, when Hermes can read it' },
          peg: { type: ['string', 'null'], enum: ['usd', 'sol', null], description: 'What it should hold: a dollar, or its usual price in SOL' },
          flag: { ...nstr, description: 'Why Hermes flags it now: 5% or more off its peg, or valued 5% or more above the market' },
        },
      },
      Collateral: {
        type: 'object',
        description: "Lending, in /v1/routes/{id} only: what borrowers post against the reserve the route lends into, and whether it holds its price",
        properties: {
          items: { type: 'array', items: ref('CollateralItem'), description: 'The largest 12 and every flagged one' },
          kinds: num,
          depositedUsd: num,
          protocol: str,
          source: str,
          readAt: { type: 'string', format: 'date-time' },
        },
      },
      WatchEvent: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['value-jump', 'value-fall', 'fast-outflow', 'collateral', 'exposure'] },
          title: str,
          detail: str,
          hold: { type: 'boolean', description: 'Whether it paused new deposits into the route' },
          since: { type: 'string', format: 'date-time' },
          lastSeen: { type: 'string', format: 'date-time' },
        },
      },
      Watch: {
        type: 'object',
        description: "What Hermes's minute watch sees on the route now. Null when nothing",
        properties: {
          depositsPaused: { type: 'boolean' },
          reason: nstr,
          until: { type: ['string', 'null'], format: 'date-time', description: 'When the hold ends unless the watch sees the sign again' },
          events: { type: 'array', items: ref('WatchEvent') },
        },
      },
      DepthPoint: { type: 'object', properties: { size: num, cost: { ...nnum, description: 'Share lost against the pool value' }, impact: nnum } },
      Route: {
        type: 'object',
        properties: {
          id: str,
          slug: str,
          name: str,
          protocol: str,
          type: { type: 'string', enum: ['liquid-staking', 'lending', 'lending-vault'] },
          token: { type: 'string', description: 'What you deposit' },
          mint: { type: 'string', description: "The deposit token's mint address" },
          receipt: { ...nstr, description: 'The token you receive, for liquid staking and Jupiter Lend' },
          receiptMint: { ...nstr, description: "The mint of the token you receive. Null when the deposit is a position in the protocol's accounts" },
          curator: nstr,
          apy: { type: 'number', description: 'Decimal: 0.05 is 5%' },
          apyWindow: str,
          tvlUsd: num,
          utilization: { ...nnum, description: 'Lending: share of the supply borrowed' },
          withdrawable: { ...nnum, description: 'Lending: share of the supply that can leave now' },
          exitCost: { ...nnum, description: 'Share of value lost leaving today' },
          risk: { type: 'string', enum: ['low', 'moderate', 'high'] },
          topRated: { type: 'boolean' },
          safety: nullable('Safety'),
          backing: nullable('Backing'),
          market: { oneOf: [{ type: 'object', properties: { terms: ref('MarketTerms'), sources: { type: 'array', items: str } } }, { type: 'null' }] },
          depth: {
            description: 'Liquid staking, in /v1/routes/{id} only: what a swap in (SOL) or out (tokens) costs at six sizes',
            oneOf: [{ type: 'object', properties: { at: str, in: { type: 'array', items: ref('DepthPoint') }, out: { type: 'array', items: ref('DepthPoint') } } }, { type: 'null' }],
          },
          collateral: { ...nullable('Collateral'), description: 'Lending, in /v1/routes/{id} only' },
          watch: nullable('Watch'),
          deposit: {
            type: 'object',
            properties: {
              status: { type: ['string', 'null'], enum: ['live', 'beta', null] },
              open: { type: 'boolean' },
              cap: nnum,
              routeStatus: { type: 'string', enum: ['live', 'paused', 'delisted'] },
              reason: nstr,
            },
          },
          source: { type: 'string', description: 'Where the APY and TVL come from' },
          updatedAt: { type: 'string', format: 'date-time' },
          links: { type: 'object', properties: { app: str, page: str, protocol: str } },
        },
      },
      MethodItem: {
        type: 'object',
        properties: { key: str, max: { type: 'number', description: 'Points at most' }, measures: str, scale: str, source: str },
      },
      Fill: {
        type: 'object',
        properties: {
          pair: str,
          size: { type: 'string', enum: ['<$10', '$10-100', '$100-1k', '$1k-10k', '$10k+', 'unpriced'] },
          landed: num,
          refused: num,
          meanBps: nnum,
          sdBps: nnum,
          p95Bps: nnum,
          slippageBps: { ...nnum, description: "What Hermes sets now. Null: Jupiter's live estimate" },
          via: { type: 'object', properties: { jito: num, 'jito-rpc': num, rpc: num, wallet: num } },
        },
      },
      WebhookEventName: {
        type: 'string',
        enum: ['score.dropped', 'apy.dropped', 'liquidity.low', 'depeg', 'deposits.outflow', 'terms.changed', 'backing.failed', 'watch.flagged', 'collateral.flagged'],
      },
      Webhook: {
        type: 'object',
        required: ['id', 'url', 'events', 'routes', 'createdAt', 'active', 'disabledReason', 'lastAttemptAt', 'lastStatus', 'failures'],
        properties: {
          id: str,
          url: str,
          events: { type: 'array', items: ref('WebhookEventName') },
          routes: { type: ['array', 'null'], items: str, description: 'Route ids followed, or null for every route' },
          createdAt: { type: 'string', format: 'date-time' },
          active: { type: 'boolean', description: 'False once 50 sends in a row failed or the key was revoked. A test ping that lands turns it back on' },
          disabledReason: nstr,
          lastAttemptAt: { type: ['string', 'null'], format: 'date-time' },
          lastStatus: { type: ['number', 'null'], description: "Your server's last answer" },
          failures: { type: 'number', description: 'Failed sends in a row' },
        },
      },
      WebhookEvent: {
        type: 'object',
        description:
          'What Hermes posts to a webhook, with the headers Hermes-Signature (t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>" with the secret>), Hermes-Event-Id and Hermes-Event-Type',
        required: ['id', 'type', 'createdAt', 'network', 'route', 'data', 'scoreMethod'],
        properties: {
          id: { type: 'string', description: 'evt_…' },
          type: { oneOf: [ref('WebhookEventName'), { type: 'string', enum: ['ping'] }] },
          createdAt: { type: 'string', format: 'date-time' },
          network: str,
          route: {
            type: ['object', 'null'],
            properties: {
              id: str,
              slug: str,
              name: str,
              protocol: str,
              token: str,
              mint: nstr,
              receiptMint: nstr,
              apy: num,
              safety: { type: ['object', 'null'], properties: { score: num } },
              topRated: { type: 'boolean' },
              links: { type: 'object', properties: { page: str, api: str } },
            },
          },
          data: { type: 'object', additionalProperties: true, description: 'What changed: before and now, the changes, the exit cost' },
          scoreMethod: { type: 'object', properties: { version: str, settings: str } },
        },
      },
    },
  },
  security: [{}, { partnerKey: [] }],
  paths: {
    '/v1/routes': {
      get: {
        summary: 'Every live route, Safety Score first, then APY',
        parameters: [
          tokenParam,
          { name: 'topRated', in: 'query', schema: { type: 'boolean' } },
          {
            name: 'mint',
            in: 'query',
            description: "A deposit token's mint lists every route for it. A staking or jl token's mint lists the one route that gives it",
            schema: str,
          },
        ],
        responses: { '200': envelope({ type: 'array', items: ref('Route') }), ...errors },
      },
    },
    '/v1/routes/{id}': {
      get: { summary: 'One route, with its swap depth', parameters: [idParam], responses: { '200': envelope(ref('Route')), ...errors } },
    },
    '/v1/routes/{id}/history': {
      get: {
        summary: "APY, TVL, deposits and the Safety Score over time from Hermes's own readings",
        parameters: [idParam, { name: 'days', in: 'query', schema: { type: 'integer', enum: [7, 30, 90] } }],
        responses: {
          '200': envelope({
            type: 'object',
            properties: {
              routeId: str,
              days: { type: 'integer', enum: [7, 30, 90] },
              bin: { type: 'string', description: "'1 hour', '6 hours' or '1 day': APY, TVL and deposits are the bin's median, the score its lowest" },
              since: { ...nstr, description: "Hermes's first reading of this route, kept up to 90 days" },
              points: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    at: str,
                    apy: num,
                    tvlUsd: num,
                    deposits: { ...nnum, description: "In the route's token" },
                    score: { ...nnum, description: "The bin's lowest Safety Score. Null while the route had none" },
                  },
                },
              },
            },
          }),
          ...errors,
          '503': { description: 'The rate history is unavailable right now', content: { 'application/json': { schema: ref('Error') } } },
        },
      },
    },
    '/v1/routes/{id}/changes': {
      get: {
        summary: "Changes to the route's market parameters in the last 90 days",
        parameters: [idParam],
        responses: {
          '200': envelope({
            type: 'object',
            properties: {
              routeId: str,
              trackedSince: nstr,
              changes: { type: 'array', items: { type: 'object', properties: { at: str, label: str, before: str, after: str } } },
            },
          }),
          ...errors,
          '503': { description: 'The change record is unavailable right now', content: { 'application/json': { schema: ref('Error') } } },
        },
      },
    },
    '/v1/protocols': {
      get: {
        summary: "Each protocol's routes, score range, worst backing check and incidents",
        responses: {
          '200': envelope({
            type: 'array',
            items: {
              type: 'object',
              properties: {
                protocol: str,
                website: str,
                routes: {
                  type: 'array',
                  items: { type: 'object', properties: { id: str, name: str, token: str, score: nnum, topRated: { type: 'boolean' }, apy: num } },
                },
                tvlUsd: num,
                score: { oneOf: [{ type: 'object', properties: { min: num, max: num } }, { type: 'null' }] },
                backing: nullable('Backing'),
                incidents: {
                  type: 'array',
                  items: { type: 'object', properties: { label: str, points: num, detail: str, source: str, link: nstr } },
                },
              },
            },
          }),
          ...errors,
        },
      },
    },
    '/v1/match': {
      get: {
        summary: 'The routes that fit a risk, horizon and liquidity need, ranked by what they leave after the exit cost',
        parameters: [
          { ...tokenParam, required: true },
          { name: 'risk', in: 'query', schema: { type: 'string', enum: ['low', 'moderate', 'any'], default: 'low' } },
          { name: 'horizon', in: 'query', schema: { type: 'string', enum: ['1m', '6m', '1y'], default: '1y' } },
          { name: 'access', in: 'query', schema: { type: 'string', enum: ['any-day', 'can-wait'], default: 'any-day' } },
          { name: 'amount', in: 'query', schema: { type: 'number', default: 1 } },
        ],
        responses: {
          '200': envelope({ type: 'array', items: { type: 'object', properties: { rank: num, leaves: nnum, route: ref('Route') } } }),
          ...errors,
        },
      },
    },
    '/v1/swaps/fills': {
      get: {
        summary: "What Hermes's own swaps filled at against their quotes, 30 days, pairs with 5 or more landed",
        responses: { '200': envelope({ type: 'object', properties: { pairs: { type: 'array', items: ref('Fill') }, fits: { type: 'array', items: { type: 'object', properties: { key: str, fits: { type: 'boolean' }, at: str } } } } }), ...errors },
      },
    },
    '/v1/methodology': {
      get: {
        summary: 'How the Safety Score is worked out today, its live settings and every change to the method',
        responses: {
          '200': envelope({
            type: 'object',
            properties: {
              version: str,
              settings: { type: 'object', properties: { hash: str, values: { type: 'object', additionalProperties: true } } },
              scale: str,
              tiers: { type: 'object', properties: { low: str, moderate: str, high: str, reserveRule: str, unscored: str } },
              topRated: str,
              parts: { type: 'array', items: ref('MethodItem') },
              deductions: { type: 'array', items: ref('MethodItem') },
              notCovered: { type: 'array', items: str },
              changes: { type: 'array', items: { type: 'object', properties: { version: str, changes: { type: 'array', items: str } } } },
            },
          }),
          ...errors,
        },
      },
    },
    '/v1/badge/{id}.svg': {
      get: {
        summary: "The route's Safety Score as an SVG badge for any site",
        description:
          'Always an image: a grey one for an unknown route or one with no live rate, so a page never shows a broken image. Link it to links.page.',
        parameters: [idParam],
        responses: { '200': { description: 'The badge', content: { 'image/svg+xml': { schema: { type: 'string' } } } }, '429': errors['429'] },
      },
    },
    '/v1/status': {
      get: {
        summary: 'Whether deposits are open on Hermes, and the banner',
        responses: {
          '200': envelope({
            type: 'object',
            properties: {
              deposits: { type: 'object', properties: { open: { type: 'boolean' }, reason: nstr } },
              maintenance: { type: 'boolean' },
              banner: {
                oneOf: [
                  { type: 'object', properties: { level: { type: 'string', enum: ['info', 'warning', 'critical'] }, message: str, link: nstr, linkLabel: nstr } },
                  { type: 'null' },
                ],
              },
              topRatedMin: { type: 'number', description: 'The Safety Score a route needs to be Top rated' },
            },
          }),
          ...errors,
        },
      },
    },
    '/v1/watch': {
      get: {
        summary: 'The Solana-wide watch: every staking token read every 15 seconds, open signs and the routes exposed to each',
        description:
          "Every stake pool of the SPL, Sanctum multi-validator and Sanctum single-validator programs holding 1,000 SOL or more, every token Sanctum Infinity holds and every collateral token behind a lending route, read from its stake pool every 15 seconds. A sign: the value (SOL per token) rising 0.25% or more between two readings (plus twice each crossed epoch's staking), or falling 0.05% or more and holding at the next reading, open for a day after the last. A move inside one epoch is the signature of the Hylo exploit of 11 Dec 2026. Each sign lists the Hermes routes exposed to the token and what Hermes does there: pause deposits, alert, or record.",
        parameters: [{ name: 'tokens', in: 'query', required: false, schema: { type: 'boolean' }, description: 'Add every token watched and its last reading' }],
        responses: {
          '200': envelope({
            type: 'object',
            required: ['everySeconds', 'minSol', 'watched', 'programs', 'lastRead', 'signs', 'tokens'],
            properties: {
              everySeconds: num,
              minSol: { type: 'number', description: 'Pools holding this much SOL or more are watched' },
              watched: num,
              programs: {
                type: 'array',
                items: { type: 'object', required: ['program', 'name', 'pools', 'watched'], properties: { program: str, name: str, pools: num, watched: num } },
              },
              lastRead: { type: ['string', 'null'], format: 'date-time' },
              signs: {
                type: 'array',
                items: {
                  type: 'object',
                  required: ['token', 'mint', 'route', 'kind', 'title', 'detail', 'move', 'threshold', 'inEpoch', 'depositsPaused', 'since', 'lastSeen', 'exposure'],
                  properties: {
                    token: str,
                    mint: nstr,
                    route: { type: ['string', 'null'], description: "The Hermes route whose token this is, when it is one" },
                    kind: { type: 'string', enum: ['value-jump', 'value-fall'] },
                    title: str,
                    detail: str,
                    move: { type: 'number', description: 'The move in value, decimal' },
                    threshold: { type: 'number', description: 'The line it crossed' },
                    inEpoch: { type: ['boolean', 'null'], description: 'Between two readings of the same epoch' },
                    depositsPaused: { type: 'boolean', description: 'Hermes paused new deposits into its own route' },
                    since: { type: 'string', format: 'date-time' },
                    lastSeen: { type: 'string', format: 'date-time' },
                    exposure: {
                      type: 'array',
                      items: {
                        type: 'object',
                        required: ['route', 'name', 'how', 'share', 'action'],
                        properties: {
                          route: str,
                          name: str,
                          how: { type: 'string', enum: ['infinity', 'collateral'], description: 'Sanctum Infinity holds it, or borrowers post it against the route' },
                          share: { type: 'number', description: "The token's share of the route, decimal" },
                          action: { type: 'string', enum: ['pause', 'alert', 'record'] },
                        },
                      },
                    },
                  },
                },
              },
              tokens: {
                oneOf: [
                  {
                    type: 'array',
                    items: {
                      type: 'object',
                      required: ['symbol', 'mint', 'pool', 'program', 'sol', 'value', 'epoch', 'readAt', 'infinityShare', 'route'],
                      properties: {
                        symbol: str,
                        mint: str,
                        pool: str,
                        program: str,
                        sol: num,
                        value: { type: ['number', 'null'], description: 'SOL per token at the last reading' },
                        epoch: { type: ['number', 'null'] },
                        readAt: { type: ['string', 'null'], format: 'date-time' },
                        infinityShare: { type: ['number', 'null'], description: 'Its share of the SOL in Sanctum Infinity' },
                        route: nstr,
                      },
                    },
                  },
                  { type: 'null' },
                ],
              },
            },
          }),
          ...errors,
        },
      },
    },
    '/v1/health': {
      get: {
        summary: "Whether Hermes is working right now, and its uptime over 90 days from its own record",
        description:
          "Right now: the API, listed routes with a live rate (and which are missing), when rates were last recorded and whether deposits are open, summed up as normal, degraded or paused. Uptime: every 5 minutes the API marks the slot it ran, with how many listed routes had a live rate and whether deposits were open; a slot with no mark counts as down, with no live rate and deposits closed. Days are UTC, from the first mark, and the slot under way isn't counted. uptime is null while the record can't be read.",
        responses: {
          '200': envelope({
            type: 'object',
            required: ['status', 'api', 'rates', 'history', 'deposits', 'banner', 'uptime'],
            properties: {
              status: { type: 'string', enum: ['normal', 'degraded', 'paused'], description: 'degraded: a listed route has no live rate, or rate history is behind. paused: deposits are paused' },
              api: { type: 'object', required: ['up', 'startedAt'], properties: { up: { type: 'boolean' }, startedAt: { type: 'string', format: 'date-time' } } },
              rates: {
                type: 'object',
                required: ['live', 'listed', 'missing'],
                properties: { live: num, listed: num, missing: { type: 'array', items: str, description: 'Listed routes with no live rate right now' } },
              },
              history: {
                type: 'object',
                required: ['recording', 'lastRecorded', 'behind'],
                properties: { recording: { type: 'boolean' }, lastRecorded: { type: ['string', 'null'], format: 'date-time' }, behind: { type: 'boolean' } },
              },
              deposits: { type: 'object', required: ['open', 'maintenance', 'reason'], properties: { open: { type: 'boolean' }, maintenance: { type: 'boolean' }, reason: nstr } },
              banner: {
                oneOf: [
                  { type: 'object', properties: { level: { type: 'string', enum: ['info', 'warning', 'critical'] }, message: str, link: nstr, linkLabel: nstr } },
                  { type: 'null' },
                ],
              },
              uptime: {
                oneOf: [
                  {
                    type: 'object',
                    required: ['since', 'slotMinutes', 'days', 'total'],
                    properties: {
                      since: { type: ['string', 'null'], format: 'date-time', description: 'The first mark' },
                      slotMinutes: num,
                      days: {
                        type: 'array',
                        items: {
                          type: 'object',
                          required: ['day', 'api', 'rates', 'deposits', 'slots', 'expected'],
                          properties: {
                            day: { type: 'string', format: 'date' },
                            api: { type: ['number', 'null'], description: "Share of the day's slots the API ran" },
                            rates: { type: ['number', 'null'], description: 'Share of listed routes with a live rate over the day, a slot the API missed counting as none' },
                            deposits: { type: ['number', 'null'], description: 'Share of the day deposits were open, a slot the API missed counting as closed' },
                            slots: num,
                            expected: num,
                          },
                        },
                      },
                      total: {
                        type: 'object',
                        required: ['api', 'rates', 'deposits', 'days'],
                        properties: { api: { type: ['number', 'null'] }, rates: { type: ['number', 'null'] }, deposits: { type: ['number', 'null'] }, days: num },
                      },
                    },
                  },
                  { type: 'null' },
                ],
              },
            },
          }),
          ...errors,
        },
      },
    },
    '/v1/webhooks/events': {
      get: {
        summary: 'What a webhook can follow, and how posts are signed',
        security: [{}],
        responses: {
          '200': envelope({
            type: 'array',
            items: { type: 'object', required: ['name', 'when'], properties: { name: ref('WebhookEventName'), when: str } },
          }),
          '429': errors['429'],
        },
      },
    },
    '/v1/webhooks': {
      get: {
        summary: "Your key's webhooks",
        security: [{ partnerKey: [] }],
        responses: { '200': envelope({ type: 'array', items: ref('Webhook') }), ...{
          '401': { description: 'No API key, or not a valid one', content: { 'application/json': { schema: ref('Error') } } },
          '429': errors['429'],
          '503': { description: 'Webhooks are off on this server', content: { 'application/json': { schema: ref('Error') } } },
        } },
      },
      post: {
        summary: 'A new webhook, up to 5 a key',
        description:
          'Checked every 10 minutes; each event goes at most once a day per webhook and route. HTTPS only, never to a private address, no redirects, 10 seconds to answer with a 2xx. 50 failures in a row turn it off. The answer carries the secret, once.',
        security: [{ partnerKey: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['url'],
                properties: {
                  url: { type: 'string', description: 'Your HTTPS address' },
                  events: { type: 'array', items: ref('WebhookEventName'), description: 'Every event when left out' },
                  routes: { type: 'array', items: str, maxItems: 50, description: "Route ids, page slugs or a staking or jl token's mint. Every route when left out" },
                },
              },
            },
          },
        },
        responses: {
          '201': envelope({ allOf: [ref('Webhook'), { type: 'object', required: ['secret'], properties: { secret: { type: 'string', description: 'whsec_…: signs every post. Shown once' } } }] }),
          '400': errors['400'],
          '409': { description: 'This key has 5 webhooks already', content: { 'application/json': { schema: ref('Error') } } },
          ...{
          '401': { description: 'No API key, or not a valid one', content: { 'application/json': { schema: ref('Error') } } },
          '429': errors['429'],
          '503': { description: 'Webhooks are off on this server', content: { 'application/json': { schema: ref('Error') } } },
        },
        },
      },
    },
    '/v1/webhooks/{id}': {
      delete: {
        summary: 'Stop and delete a webhook',
        security: [{ partnerKey: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: str }],
        responses: {
          '200': envelope({ type: 'object', required: ['deleted'], properties: { deleted: { type: 'boolean' } } }),
          '404': { description: 'No such webhook for this key', content: { 'application/json': { schema: ref('Error') } } },
          ...{
          '401': { description: 'No API key, or not a valid one', content: { 'application/json': { schema: ref('Error') } } },
          '429': errors['429'],
          '503': { description: 'Webhooks are off on this server', content: { 'application/json': { schema: ref('Error') } } },
        },
        },
      },
    },
    '/v1/webhooks/{id}/test': {
      post: {
        summary: 'Send a signed ping now',
        description: 'A webhook turned off after failures comes back on when the ping lands.',
        security: [{ partnerKey: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: str }],
        responses: {
          '200': envelope({
            type: 'object',
            required: ['delivered', 'status', 'error'],
            properties: { delivered: { type: 'boolean' }, status: { type: ['number', 'null'] }, error: nstr },
          }),
          '404': { description: 'No such webhook for this key', content: { 'application/json': { schema: ref('Error') } } },
          ...{
          '401': { description: 'No API key, or not a valid one', content: { 'application/json': { schema: ref('Error') } } },
          '429': errors['429'],
          '503': { description: 'Webhooks are off on this server', content: { 'application/json': { schema: ref('Error') } } },
        },
        },
      },
    },
  },
  webhooks: {
    routeEvent: {
      post: {
        summary: 'Hermes posts this to your webhook',
        requestBody: { content: { 'application/json': { schema: ref('WebhookEvent') } } },
        responses: { '200': { description: 'Answer any 2xx within 10 seconds' } },
      },
    },
  },
} as const;
