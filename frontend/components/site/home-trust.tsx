import Link from "next/link"
import { ArrowRight, ArrowUpRight } from "lucide-react"

import type { YieldRoute } from "@/lib/api/yield-api"
import { CodeSheet } from "./code-sheet"

// Two landing sections that say what Hermes is as a company would: how it treats your funds, and how other apps can use
// its judgement. Every figure comes from the live routes or the code.

const REPO = "https://github.com/alpharobin-sol/Hermes"

const TRUST = [
  { title: "Your wallet signs", body: "Hermes builds the transaction. Nothing is sent until you approve it in your own wallet." },
  { title: "Straight to the protocol", body: "Funds go from your wallet into the protocol's own program. Hermes never holds them and never sees your keys." },
  { title: "Checked first", body: "Every deposit is simulated before you sign. You see what goes in, what comes back and what it costs." },
  { title: "Public code", body: "The app and the API are open on GitHub, so anyone can read what a transaction does." },
]

// How Hermes treats funds: one line, then four short columns under a rule each
export function TrustSection() {
  return (
    <section aria-labelledby="trust-title" className="site-frame pt-24 md:pt-36">
      <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between md:gap-16">
        <div className="flex flex-col gap-5">
          <span className="eyebrow flex items-center gap-2.5">
            <span aria-hidden="true" className="size-1.5 bg-hero-gold" />
            Your funds
          </span>
          <h2 id="trust-title" className="max-w-[760px] text-balance font-display text-display-sm font-medium md:text-display lg:text-display-lg">
            You sign everything. <span className="text-muted-foreground">Hermes holds nothing.</span>
          </h2>
        </div>
        <Link href="/docs/risks" className="inline-flex shrink-0 items-center gap-1.5 text-body font-semibold text-foreground hover:text-teal">
          What can go wrong
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
      <ul className="m-0 mt-10 grid list-none gap-x-8 gap-y-10 p-0 sm:grid-cols-2 md:mt-14 lg:grid-cols-4">
        {TRUST.map(({ title, body }) => (
          <li key={title} className="flex flex-col gap-2 border-t border-gilt pt-5">
            <h3 className="text-lead font-semibold">{title}</h3>
            <p className="m-0 text-body text-muted-foreground">{body}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}

// Hermes's judgement for other apps: the public API, with a live answer for the first top rated route
export function DevelopersSection({ route }: { route: YieldRoute | null }) {
  const answer = route
    ? `{
  "name": "${route.name}",
  "token": "${route.token}",
  "apy": ${route.apy.toFixed(4)},
  "exitCost": ${typeof route.exitCost === "number" ? route.exitCost.toFixed(4) : "null"},
  "risk": "${route.risk}",
  "topRated": true,
  "safety": {
    "score": ${route.safety?.score ?? "null"},
    "parts": [ … ]
  }
}`
    : "{ … }"
  return (
    <section aria-labelledby="developers-title" className="site-frame grid grid-cols-[minmax(0,1fr)] gap-10 pt-24 md:pt-36 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:items-center lg:gap-16">
      <div className="flex flex-col gap-5">
        <span className="eyebrow flex items-center gap-2.5">
          <span aria-hidden="true" className="size-1.5 bg-hero-gold" />
          Developers
        </span>
        <h2 id="developers-title" className="text-balance font-display text-display-sm font-medium md:text-display">
          Hermes&apos;s judgement, <span className="text-muted-foreground">in your app.</span>
        </h2>
        <p className="max-w-[440px] text-body text-muted-foreground md:text-lead">
          A read-only API and an MCP server for AI agents. Free to start, with no sign-up.
        </p>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <Link href="/docs/api" className="btn-primary pill pill-40 gap-2 text-body">
            Read the API docs
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
          <a href={REPO} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-body font-semibold hover:text-teal">
            Hermes on GitHub
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </a>
        </div>
      </div>
      <CodeSheet
        large
        head={
          <>
            <span className="font-semibold text-(--sheet-text)">GET</span>
            <span className="min-w-0 truncate text-body font-medium">/v1/routes?token=SOL&amp;topRated=true</span>
          </>
        }
        foot={route ? "The first top rated SOL route in the API's answer now, shortened." : "The API's answer, shortened."}
      >
        {answer}
      </CodeSheet>
    </section>
  )
}
