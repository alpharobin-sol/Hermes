import type React from "react"
import Link from "next/link"
import { ArrowRight, ArrowUpRight, Code2, FileCheck2, KeyRound, Route } from "lucide-react"

import type { YieldRoute } from "@/lib/api/yield-api"
import { isTopRated, routePaused } from "@/lib/top-rated"

// Three landing sections that say what Hermes is as a company would: how much it covers, in live numbers; how it
// treats your funds; and how other apps can use its judgement. Every figure comes from the live routes or the code;
// none is Hermes's own deposits, and none is rounded up.

const REPO = "https://github.com/alpharobin-sol/Hermes"

function usd(value: number): string {
  if (value >= 1e9) return `$${(value / 1e9).toFixed(1)}B`
  if (value >= 1e6) return `$${Math.round(value / 1e6)}M`
  return `$${Math.round(value).toLocaleString("en-US")}`
}

// Under the protocols' logos: how many routes and protocols, and what sits in them. "In the routes compared" is the
// protocols' deposits, read live, never Hermes's.
export function StatsBand({ routes }: { routes: YieldRoute[] }) {
  const live = routes.filter((route) => route.status !== "delisted")
  const protocols = new Set(live.map((route) => route.protocol)).size
  const topRated = live.filter((route) => isTopRated(route) && !routePaused(route)).length
  const held = live.reduce((sum, route) => sum + (Number.isFinite(route.tvl) ? route.tvl : 0), 0)
  const stats: { value: string; label: string }[] = [
    { value: String(live.length), label: "routes compared, read live" },
    { value: String(protocols), label: "protocols on Solana, staking and lending" },
    { value: String(topRated), label: "top rated today, scored 80 or more at low risk" },
    { value: usd(held), label: "deposited across those routes, by the protocols" },
  ]
  return (
    <dl className="m-0 mt-12 grid grid-cols-2 gap-px overflow-hidden rounded-card border border-border bg-border md:mt-16 lg:grid-cols-4">
      {stats.map((stat) => (
        <div key={stat.label} className="flex flex-col gap-2 bg-background px-5 py-6 md:px-6 md:py-7">
          <dt className="sr-only">{stat.label}</dt>
          <dd className="figure m-0 text-display-sm font-semibold tracking-tight md:text-display">{stat.value}</dd>
          <dd className="m-0 max-w-[220px] text-small text-muted-foreground">{stat.label}</dd>
        </div>
      ))}
    </dl>
  )
}

const TRUST: { icon: React.ElementType; title: string; body: string }[] = [
  {
    icon: KeyRound,
    title: "Your wallet signs every step",
    body: "Hermes builds the transaction and your wallet shows it. Nothing is sent until you approve it there, and a deposit that takes two or three steps asks each time.",
  },
  {
    icon: Route,
    title: "Straight to the protocol",
    body: "A deposit goes from your wallet into the protocol's own program. Hermes has no vault, never holds your funds and never sees your keys.",
  },
  {
    icon: FileCheck2,
    title: "Checked before you sign",
    body: "Every swap Hermes builds is simulated first, with you as the only signer, and goes out with Jito's DontFront marker so it isn't run ahead of inside a bundle.",
  },
  {
    icon: Code2,
    title: "Public code",
    body: "The app, the API and the scoring are open on GitHub, so anyone can read how a route is scored and what a transaction does.",
  },
]

// How Hermes treats funds, on an ink field with the seated Hermes faint behind it
export function TrustSection() {
  return (
    <section aria-labelledby="trust-title" className="trust-inset pt-24 md:pt-36">
      <div className="trust-field text-hero-ivory">
        <div aria-hidden="true" className="trust-art">
          <picture>
            <source type="image/avif" srcSet="/art/hermes-statue-520.avif 520w, /art/hermes-statue-1040.avif 1040w" sizes="(min-width: 1024px) 520px, 70vw" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/art/hermes-statue-520.webp"
              srcSet="/art/hermes-statue-520.webp 520w, /art/hermes-statue-1040.webp 1040w"
              sizes="(min-width: 1024px) 520px, 70vw"
              alt=""
              loading="lazy"
              decoding="async"
            />
          </picture>
        </div>
        <div className="site-frame relative z-10 grid gap-12 py-16 md:py-24 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-20">
          <div className="flex flex-col gap-5">
            <span className="eyebrow flex items-center gap-2.5 text-hero-ivory-muted">
              <span aria-hidden="true" className="size-1.5 bg-[#B64C32]" />
              Your funds
            </span>
            <h2 id="trust-title" className="text-balance font-display text-display-sm font-medium md:text-display">
              You sign everything. <span className="text-hero-ivory-muted/70">Hermes holds nothing.</span>
            </h2>
            <p className="max-w-[420px] text-body text-hero-ivory-muted md:text-lead">
              Hermes compares and builds. Your wallet decides. Funds move between your wallet and the protocol, and
              nowhere else.
            </p>
            <Link href="/docs/risks" className="inline-flex items-center gap-1.5 text-body font-semibold text-hero-ivory hover:text-white">
              What can go wrong
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
          <ul className="m-0 grid list-none gap-px self-start overflow-hidden rounded-card border border-hero-ivory/12 bg-hero-ivory/12 p-0 sm:grid-cols-2">
            {TRUST.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex flex-col gap-3 bg-[#17191d] p-6 md:p-7">
                <Icon className="size-5 text-hero-ivory-muted" strokeWidth={1.75} aria-hidden="true" />
                <h3 className="text-body font-semibold text-hero-ivory">{title}</h3>
                <p className="m-0 text-small leading-relaxed text-hero-ivory-muted">{body}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

// Hermes's judgement for other apps: the public API, with a live answer for the first top rated route
export function DevelopersSection({ route }: { route: YieldRoute | null }) {
  const sample = route
    ? `{
  "data": [
    {
      "name": "${route.name}",
      "type": "${route.category}",
      "apy": ${route.apy.toFixed(4)},
      "safety": { "score": ${route.safety?.score ?? "null"}, "parts": [ … ] },
      "exitCost": ${typeof route.exitCost === "number" ? route.exitCost.toFixed(4) : "null"},
      "risk": "${route.risk}",
      …
    }
  ],
  "meta": { "network": "mainnet-beta", … }
}`
    : `{
  "data": [ … ],
  "meta": { "network": "mainnet-beta", … }
}`
  return (
    <section aria-labelledby="developers-title" className="site-frame grid gap-10 pt-24 md:pt-36 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:items-center lg:gap-16">
      <div className="flex flex-col gap-5">
        <span className="eyebrow flex items-center gap-2.5">
          <span aria-hidden="true" className="size-1.5 bg-ornament" />
          Developers
        </span>
        <h2 id="developers-title" className="text-balance font-display text-display-sm font-medium md:text-display">
          Hermes&apos;s judgement, <span className="text-muted-foreground">in your app.</span>
        </h2>
        <p className="max-w-[440px] text-body text-muted-foreground md:text-lead">
          A read-only public API and a TypeScript SDK: every route with its live rate, Route score part by part, backing
          check, market terms and exit cost. One request, no key.
        </p>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <Link href="/docs/api" className="btn-primary pill pill-40 gap-2 text-body">
            Read the API docs
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
          <a href={`${REPO}/tree/main/sdk`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-body font-semibold hover:text-teal">
            SDK on GitHub
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </a>
        </div>
      </div>
      <figure className="dark m-0 overflow-hidden rounded-panel border border-border bg-background text-foreground shadow-dialog">
        <div className="flex items-center justify-between gap-4 border-b border-hairline px-5 py-3">
          <span className="flex items-center gap-2 text-small font-medium">
            <span className="rounded-tile bg-accent px-1.5 py-0.5 text-micro font-semibold text-teal">GET</span>
            /v1/routes?token=SOL&amp;topRated=true
          </span>
          <span className="hidden text-micro text-muted-foreground sm:inline">200 · application/json</span>
        </div>
        <pre className="m-0 overflow-x-auto px-5 py-5 font-mono text-small leading-relaxed text-muted-foreground">
          <code>{sample}</code>
        </pre>
        <figcaption className="border-t border-hairline px-5 py-3 text-micro text-muted-foreground">
          {route ? `The first top rated SOL route as the API returns it now, shortened.` : "The API's answer, shortened."}
        </figcaption>
      </figure>
    </section>
  )
}
