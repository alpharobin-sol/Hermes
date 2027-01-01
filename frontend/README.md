# Hermes app

The site at [hermesagg.xyz](https://www.hermesagg.xyz): the landing page, the app, the route pages and Docs. Next.js 16 (App Router), React 19, Tailwind CSS 4 and the Solana wallet adapter, deployed on Vercel with `frontend` as the root directory.

Next 16 differs from older versions: read [AGENTS.md](AGENTS.md) in this folder before changing framework code.

## Layout

```
app/
├── (site)/              landing page (/) and route pages (/routes, /routes/[slug]), with their own header
├── (app)/               the app: /app (routes and deposit), /portfolio, /settings, /docs
├── layout.tsx           title, search tags and structured data
├── opengraph-image.tsx  live share image (twitter-image.tsx beside it)
├── sitemap.ts, robots.ts, manifest.ts
└── globals.css          color tokens, type and the arch shape
components/
├── site/                landing page and route page parts
├── app/                 rate board, deposit, quotes, Match, Split, Portfolio, withdraw, Reroute, alerts, onboarding
└── ui/                  dialog, sheet, accordion
lib/
├── api/                 API clients (yields, deposit, withdraw, Reroute)
├── route-copy.ts        the words for each route, shared by the app and the route pages
├── send-transaction.ts  sends a signed transaction and follows it on chain
└── top-rated.ts, onboarding.ts, alerts.ts, network.ts, site.ts
public/
├── brand/               wordmarks, mark, icons, the Aurora banner, email art
├── brand-logos/         SOL, USDC and USDT marks
└── sw.js                service worker for alerts
assets/                  fonts and art for the share images (drawn on the server)
```

## Run it

```bash
cp .env.example .env.local
npm install
npm run dev          # http://localhost:3001
npm run build        # what Vercel runs
```

The API runs on :3000 (see [../backend](../backend)).

## Settings

| Variable | What it does |
| --- | --- |
| `NEXT_PUBLIC_API_BASE_URL` | The API. Set it at build time: server-rendered pages read live rates from it |
| `NEXT_PUBLIC_SOLANA_NETWORK` | `mainnet-beta` (default) or `devnet`. Must match the API's `SOLANA_NETWORK`, or deposits turn off |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | RPC for balances and confirmations. `api.mainnet-beta.solana.com` blocks browsers |
| `NEXT_PUBLIC_SOLANA_DEVNET_RPC_URL` | RPC for devnet |
| `GOOGLE_SITE_VERIFICATION`, `BING_SITE_VERIFICATION` | Search Console codes |

Every `NEXT_PUBLIC_` value ships to the browser. Never put a secret in one.

## Design

Two themes in the colours of Guido Reni's Aurora: umber (dark, the default) and white (light, a choice in the footer and in Settings). Color tokens live in [`app/globals.css`](app/globals.css): the primary action and everything live are teal, and gold is the light and the art. Source Serif 4 Display for the homepage headline and a few editorial heads, Onest for everything else, every number in tabular figures. Ten size steps (`text-micro` to `text-hero`) in `app/globals.css`; `npm run check:type` keeps every size on them. The brand book is in [`design-system/`](../design-system/README.md).
