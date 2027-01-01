import type { Metadata } from "next"
import Image from "next/image"
import Link from "next/link"
import { AlertCircle, ArrowRight } from "lucide-react"

import { YieldAPI, type YieldRoute } from "@/lib/api/yield-api"
import { isTopRated, TOP_RATED_MIN_SCORE } from "@/lib/top-rated"
import { typeLabel } from "@/lib/route-copy"
import { RoutesTable } from "@/components/site/routes-table"

// Every route Hermes deposits into, by token, each opening its own page. Facts first: how many, how many top rated,
// when they were read. Then Compare's own rows. Live on the server, refreshed at most every 15 minutes. If the API is
// down the page says so and shows no figures.
export const revalidate = 900

export const metadata: Metadata = {
  title: "Solana Yield Routes: Live APYs and Safety Scores · Hermes",
  description:
    "Every Solana yield route Hermes deposits into, for SOL, USDC and JupUSD, with today's APY, what it leaves after costs and a Safety Score from live data.",
  alternates: { canonical: "/routes" },
}

const TOKENS = [
  { symbol: "SOL", icon: "/brand-logos/solanaTokenMark.svg" },
  { symbol: "USDC", icon: "/brand-logos/usdcLogoMark.svg" },
  { symbol: "JupUSD", icon: "/brand-logos/jupusdLogoMark.png" },
]

const bySafety = (a: YieldRoute, b: YieldRoute) => (b.safety?.score ?? -1) - (a.safety?.score ?? -1) || b.apy - a.apy

// "10 liquid staking, 2 lending", from the routes themselves
function kinds(routes: YieldRoute[]): string {
  const counts = new Map<string, number>()
  for (const route of routes) counts.set(typeLabel(route), (counts.get(typeLabel(route)) ?? 0) + 1)
  return [...counts].map(([type, count]) => `${count} ${type.toLowerCase()}`).join(", ")
}

async function liveRoutes(): Promise<YieldRoute[] | null> {
  try {
    const routes = await YieldAPI.getRoutes(undefined, { revalidate: 900, signal: AbortSignal.timeout(10_000) })
    return routes.length > 0 ? routes : null
  } catch {
    return null
  }
}

export default async function RoutesIndex() {
  const routes = await liveRoutes()
  const groups = TOKENS.map((token) => ({ ...token, routes: (routes ?? []).filter((route) => route.token === token.symbol).sort(bySafety) })).filter(
    (group) => group.routes.length > 0
  )
  const times = (routes ?? []).map((route) => Date.parse(route.updatedAt)).filter((time) => !Number.isNaN(time))
  const oldest = times.length > 0 ? new Date(Math.min(...times)).toISOString().slice(11, 16) : null

  return (
    <div className="site-frame pb-20 pt-10 md:pb-28 md:pt-16">
      <header className="grid gap-8 border-b border-hairline pb-10 md:pb-12 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end lg:gap-16">
        <div className="flex max-w-[640px] flex-col gap-4">
          <span className="eyebrow">Routes</span>
          <h1 className="text-balance font-display text-display font-medium md:text-display-lg">Every route, with the facts first.</h1>
          <p className="text-body text-muted-foreground md:text-lead">
            Every Solana yield route Hermes deposits into, with today&apos;s APY, what one token would leave after a
            year, the Safety Score and the exit. Open one for every part of its score and what can go wrong.
          </p>
        </div>
        {routes && (
          <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 sm:gap-10">
            <Fact label="Routes" value={String(routes.length)} />
            <Fact label={`Top rated, ${TOP_RATED_MIN_SCORE}+`} value={String(routes.filter(isTopRated).length)} />
            <Fact label="Oldest reading" value={oldest ? `${oldest} UTC` : "Unknown"} />
          </dl>
        )}
      </header>

      {groups.length === 0 ? (
        <p role="status" className="mt-10 flex items-start gap-2.5 text-body text-muted-foreground">
          <AlertCircle className="mt-1 size-4 shrink-0 text-warning" aria-hidden="true" />
          Live rates are unavailable right now, so no routes are listed. No figure here is a zero. Try again in a minute.
        </p>
      ) : (
        <div className="mt-12 flex flex-col gap-14 md:mt-14">
          {groups.map((group) => (
            <section key={group.symbol} id={group.symbol.toLowerCase()} aria-labelledby={`${group.symbol}-title`} className="scroll-mt-24">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
                <div className="flex items-center gap-3">
                  <Image src={group.icon} alt="" width={32} height={32} className="size-8" />
                  <div>
                    <h2 id={`${group.symbol}-title`} className="text-title font-semibold">
                      {group.symbol} routes
                    </h2>
                    <p className="text-small text-muted-foreground">{kinds(group.routes)}</p>
                  </div>
                </div>
                <Link
                  href={`/app?token=${group.symbol}&view=all`}
                  className="inline-flex items-center gap-1.5 text-body font-semibold hover:text-teal"
                >
                  Compare with an amount
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </div>
              <RoutesTable routes={group.routes} label={`${group.symbol} routes`} />
            </section>
          ))}
          <p className="m-0 max-w-[720px] text-small text-muted-foreground">
            Sorted by Safety Score, then APY. Projected net is one token held a year at today&apos;s APY, with today&apos;s
            exit cost taken off and no entry swap counted. The score doesn&apos;t count smart contract bugs or a sudden
            depeg.
          </p>
        </div>
      )}
    </div>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="label-caps">{label}</dt>
      <dd className="figure m-0 text-heading font-semibold">{value}</dd>
    </div>
  )
}
