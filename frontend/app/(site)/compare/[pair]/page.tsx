import type React from "react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, permanentRedirect } from "next/navigation"
import { ArrowRight, ChevronRight } from "lucide-react"

import { cn } from "@/lib/utils"
import { YieldAPI, type YieldRoute } from "@/lib/api/yield-api"
import { isTopRated, TOP_RATED_MIN_SCORE } from "@/lib/top-rated"
import { explainRoute, exitStat, routeLabel, routePath, routeSlug, sourceName, typeLabel, usd, whatCanGoWrong } from "@/lib/route-copy"
import { comparePath, compareSlug } from "@/lib/compare"
import { LaunchApp } from "@/components/site/launch-app"
import { LiveDot } from "@/components/site/live-dot"
import { percent } from "@/components/site/route-list"
import { scoreColor } from "@/components/site/score-showcase"
import { SITE_URL } from "@/lib/site"

// "JitoSOL vs mSOL": two routes on the same token side by side, every number live. Hermes's own data for a search
// people make before picking one. Rendered on the server and kept an hour: these pages are for search, and every pair has one.
export const revalidate = 3600

export async function generateStaticParams() {
  return []
}

async function load(pair: string): Promise<{ a: YieldRoute; b: YieldRoute }> {
  if (!/^[a-z0-9-]{1,100}$/.test(pair)) notFound()
  const routes = await YieldAPI.getRoutes(undefined, { revalidate: 3600, signal: AbortSignal.timeout(10_000) })
  // Split on "-vs-" where both halves name a route ("kamino-lend-usdc-vs-project-0-usdc")
  for (let at = pair.indexOf("-vs-"); at !== -1; at = pair.indexOf("-vs-", at + 1)) {
    const a = routes.find((route) => routeSlug(route) === pair.slice(0, at))
    const b = routes.find((route) => routeSlug(route) === pair.slice(at + 4))
    if (!a || !b || a.id === b.id || a.token !== b.token) continue
    // One address per pair: the reverse order redirects
    if (compareSlug(a, b) !== pair) permanentRedirect(comparePath(a, b))
    return { a, b }
  }
  notFound()
}

const readAt = (route: YieldRoute) =>
  new Date(route.updatedAt).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" }) + " UTC"

const higher = (x: number, y: number) => (Math.abs(x - y) < 1e-9 ? null : x > y)

function questions(a: YieldRoute, b: YieldRoute): { question: string; answer: string }[] {
  const [la, lb] = [routeLabel(a), routeLabel(b)]
  const apyWin = higher(a.apy, b.apy)
  const apy =
    apyWin === null
      ? `Both pay ${percent(a.apy)} APY today.`
      : `${apyWin ? la : lb} pays more today: ${percent(apyWin ? a.apy : b.apy)} APY against ${percent(apyWin ? b.apy : a.apy)} for ${apyWin ? lb : la}, read ${readAt(a)}.`
  const sa = a.safety?.score
  const sb = b.safety?.score
  const score =
    sa === undefined || sb === undefined
      ? `${sa === undefined ? la : lb} isn't scored yet, so Hermes can't compare their scores today.`
      : sa === sb
        ? `Both score ${sa} of 100.`
        : `${sa > sb ? la : lb} scores higher: ${Math.max(sa, sb)} of 100 against ${Math.min(sa, sb)}. A higher score means Hermes found less to watch in the live data, not no risk.`
  const top = [a, b].filter(isTopRated).map(routeLabel)
  const rated = top.length === 2 ? `Both are top rated (${TOP_RATED_MIN_SCORE} or more).` : top.length === 1 ? `Only ${top[0]} is top rated.` : `Neither is top rated today.`
  return [
    { question: `Which pays more, ${la} or ${lb}?`, answer: `${apy} Rates move, so this is today's picture, not a promise of what you will earn.` },
    { question: `Which is safer, ${la} or ${lb}?`, answer: `${score} ${rated} The score does not cover smart contract bugs or a sudden depeg.` },
    { question: `How do I get out of ${la} and ${lb}?`, answer: `${la}: ${explainRoute(a).out} ${lb}: ${explainRoute(b).out}` },
    {
      question: `Can I hold both ${la} and ${lb}?`,
      answer: `Yes. Deposit into each from your own wallet, or move between them later with Reroute in Hermes's Portfolio. Every deposit goes straight to the protocol, never through Hermes.`,
    },
  ]
}

export async function generateMetadata({ params }: { params: Promise<{ pair: string }> }): Promise<Metadata> {
  const { pair } = await params
  const { a, b } = await load(pair)
  const [la, lb] = [routeLabel(a), routeLabel(b)]
  const long = `${la} vs ${lb}: APY ${percent(a.apy)} vs ${percent(b.apy)} · Hermes`
  // Search shows about 60 characters: a long pair keeps its names and APYs and drops the brand
  const title = long.length > 62 ? `${la} vs ${lb}: ${percent(a.apy)} vs ${percent(b.apy)} APY` : long
  const score = (r: YieldRoute) => (r.safety ? `Safety ${r.safety.score}` : "not scored")
  const description = `${la} pays ${percent(a.apy)} (${score(a)}), ${lb} ${percent(b.apy)} (${score(b)}), read live today. Exit cost and risks side by side.`
  const path = `/compare/${pair}`
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", url: path, siteName: "Hermes", title, description, locale: "en_US", images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "Hermes, your guide to Solana yield" }] },
    twitter: { card: "summary_large_image", site: "@Hermes_agg", title, description, images: ["/opengraph-image"] },
  }
}

export default async function ComparePage({ params }: { params: Promise<{ pair: string }> }) {
  const { pair } = await params
  const { a, b } = await load(pair)
  const [la, lb] = [routeLabel(a), routeLabel(b)]
  const faqs = questions(a, b)
  const bestApy = Math.max(a.apy, b.apy)
  const bestScore = Math.max(a.safety?.score ?? -1, b.safety?.score ?? -1)

  type Row = { label: string; cell: (r: YieldRoute) => React.ReactNode }
  const rows: Row[] = [
    { label: "APY today", cell: (r) => <span className={cn("font-semibold", r.apy === bestApy && a.apy !== b.apy && "text-ink")}>{percent(r.apy)}</span> },
    {
      label: "Safety Score",
      cell: (r) =>
        r.safety ? (
          <span className={cn("font-semibold", r.safety.score === bestScore && scoreColor(r.safety.score))}>
            {r.safety.score}
            <span className="font-medium text-muted-foreground"> / 100</span>
          </span>
        ) : (
          <span className="text-muted-foreground">Not scored yet</span>
        ),
    },
    { label: "Top rated", cell: (r) => (isTopRated(r) ? "Yes" : "No") },
    { label: "Deposited", cell: (r) => usd(r.tvl) },
    {
      label: "Getting out",
      cell: (r) => {
        const exit = exitStat(r)
        return exit ? `${exit.value} ${exit.label}` : "—"
      },
    },
    { label: "Type", cell: (r) => typeLabel(r) },
    { label: "You hold", cell: (r) => r.receipt ?? `A ${r.name} position` },
    { label: "Rate from", cell: (r) => sourceName(r) },
  ]

  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Routes", item: `${SITE_URL}/routes` },
          { "@type": "ListItem", position: 2, name: `${la} vs ${lb}`, item: `${SITE_URL}/compare/${pair}` },
        ],
      },
      { "@type": "FAQPage", mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } })) },
    ],
  }

  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
      <section className="site-frame pt-6 md:pt-10">
        <nav aria-label="Breadcrumb" className="mb-4 text-small text-muted-foreground">
          <ol className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0">
            <li>
              <Link href="/routes" className="hover:text-foreground">
                Routes
              </Link>
            </li>
            <li aria-hidden="true">
              <ChevronRight className="size-3.5" />
            </li>
            <li aria-current="page" className="font-medium text-foreground">
              {la} vs {lb}
            </li>
          </ol>
        </nav>

        <div className="plaque arch [--arch:44px] md:[--arch:80px] shadow-plaque">
          <div className="plaque-inner">
            <div className="px-5 pb-7 pt-10 text-center sm:px-8 md:px-12 md:pb-9 md:pt-14">
              <span className="eyebrow-pill">
                <span className="diamond" aria-hidden="true" />
                {a.token} routes compared
              </span>
              <h1 className="mt-4 text-balance font-display text-display font-semibold sm:text-display-lg">
                {la} vs {lb}
              </h1>
              <p className="mx-auto mt-4 max-w-[560px] text-body text-muted-foreground md:text-lead">
                Both earn on {a.token}. Here is how they compare today, every number read live.
              </p>
              <div className="mt-6 flex justify-center">
                <LaunchApp href={`/app?token=${encodeURIComponent(a.token)}`} className="pill-48 text-body" />
              </div>
            </div>

            <div className="border-t border-hairline bg-plate px-3 py-2 sm:px-6">
              <table className="w-full border-collapse text-small tabular-nums md:text-body">
                <caption className="sr-only">
                  {la} and {lb} side by side
                </caption>
                <thead>
                  <tr>
                    <th scope="col" className="w-[34%] py-3 text-left"><span className="sr-only">Measure</span></th>
                    {[a, b].map((r) => (
                      <th key={r.id} scope="col" className="py-3 text-left font-semibold">
                        <Link href={routePath(r)} prefetch={false} className="hover:text-ink">
                          {routeLabel(r)}
                        </Link>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.label} className="border-t border-hairline">
                      <th scope="row" className="py-3 pr-3 text-left label-caps text-micro font-semibold text-muted-foreground">
                        {row.label}
                      </th>
                      {[a, b].map((r) => (
                        <td key={r.id} className="py-3 pr-3 align-top">
                          {row.cell(r)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <p className="mt-3 flex items-center justify-center gap-2 text-center text-small text-muted-foreground">
          <LiveDot className="shrink-0" />
          <span>Read {readAt(a)} · refreshed every hour</span>
        </p>
      </section>

      <section className="site-frame grid grid-cols-1 gap-6 pt-16 md:pt-24 lg:grid-cols-2">
        {[a, b].map((r) => (
          <div key={r.id} className="rounded-card border border-hairline bg-card p-5 md:p-6">
            <h2 className="font-display text-heading font-semibold">What can go wrong with {routeLabel(r)}</h2>
            <p className="mt-3 text-body text-muted-foreground">{whatCanGoWrong(r)}</p>
            <Link href={routePath(r)} prefetch={false} className="mt-4 inline-flex items-center gap-1.5 text-body font-semibold hover:text-ink">
              {routeLabel(r)} in full
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        ))}
      </section>

      <section className="site-frame pt-16 pb-16 md:pt-24 md:pb-24">
        <h2 className="font-display text-display-sm font-semibold md:text-display">Questions</h2>
        <dl className="m-0 mt-6 flex max-w-[760px] flex-col gap-6">
          {faqs.map((f) => (
            <div key={f.question}>
              <dt className="text-lead font-semibold">{f.question}</dt>
              <dd className="m-0 mt-2 text-body text-muted-foreground">{f.answer}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  )
}
