import Link from "next/link"
import { ArrowRight } from "lucide-react"

import type { YieldRoute } from "@/lib/api/yield-api"
import { protocolName } from "@/lib/protocol-logos"
import { RouteLogo } from "@/components/route-logo"
import { HomeFigures } from "@/components/site/home-figures"
import { LogoRow } from "@/components/site/logo-row"

// Under the hero: the protocols Hermes builds deposits into, their logos passing in one row, and the live figures.
// The heading says integrations. A protocol is called a partner only once a deal is agreed (AGENTS.md), so partnership
// is the invitation beside it, not a claim about the names in the row.

const FACTS = ["Non-custodial", "No Hermes fee today", "Beta: real funds"]
// The row repeats until it is longer than the widest frame, so the loop never shows a gap
const ROW_MIN = 12

export function HomeIntegrations({ routes }: { routes: YieldRoute[] }) {
  const live = routes.filter((route) => route.status !== "delisted")
  const byProtocol = new Map<string, YieldRoute>()
  for (const route of [...live].sort((a, b) => b.tvl - a.tvl)) {
    if (!byProtocol.has(route.protocol)) byProtocol.set(route.protocol, route)
  }
  const protocols = [...byProtocol.values()]
  if (protocols.length === 0) return null
  const repeats = Math.max(1, Math.ceil(ROW_MIN / protocols.length))

  const names = protocols.map((route) => (
    <li key={route.protocol} className="logo-item">
      <RouteLogo routeId={route.id} name={protocolName(route.protocol)} className="logo-coin size-8 md:size-10" />
      <span className="whitespace-nowrap text-lead font-semibold tracking-tight md:text-title">{protocolName(route.protocol)}</span>
    </li>
  ))

  return (
    <section aria-labelledby="integrations-title" className="site-frame pt-16 md:pt-24">
      <div className="flex items-center justify-between gap-5 text-body">
        <h2 id="integrations-title" className="font-medium text-muted-foreground">
          Integrations
        </h2>
        <Link
          href="/docs/contact"
          className="group inline-flex min-h-6 items-center gap-1.5 font-medium text-foreground transition-colors hover:text-teal"
        >
          Partner with Hermes
          <ArrowRight className="size-4 transition-transform duration-200 motion-safe:group-hover:translate-x-0.5" aria-hidden="true" />
        </Link>
      </div>

      <LogoRow label="the logos">
        <ul className="logo-track m-0 list-none p-0">{names}</ul>
        {/* The same names again, so the row loops: hidden from screen readers, and gone when motion is reduced */}
        {Array.from({ length: repeats }, (_, index) => (
          <ul key={index} aria-hidden="true" className="logo-track logo-track-copy m-0 list-none p-0">
            {names}
          </ul>
        ))}
      </LogoRow>

      <HomeFigures routes={live} />

      <ul className="m-0 mt-8 flex list-none flex-wrap justify-center gap-x-4 gap-y-1 p-0 text-small text-muted-foreground">
        {FACTS.map((fact, index) => (
          <li key={fact} className="flex items-center gap-4">
            {index > 0 && <span aria-hidden="true" className="diamond max-sm:hidden" />}
            {fact}
          </li>
        ))}
      </ul>
    </section>
  )
}
