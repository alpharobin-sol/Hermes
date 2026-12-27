import type React from "react"
import type { Metadata } from "next"
import Image from "next/image"
import Link from "next/link"
import { notFound } from "next/navigation"
import { AlertTriangle, ArrowRight, ChevronRight } from "lucide-react"

import { cn } from "@/lib/utils"
import { YieldAPI, type YieldRoute } from "@/lib/api/yield-api"
import { isTopRated, TOP_RATED_MIN_SCORE } from "@/lib/top-rated"
import {
  apyWindowText,
  rewardNote,
  rewardShort,
  exitStat,
  exitTight,
  watchNote,
  explainRoute,
  ordinal,
  routeLabel,
  routeSlug,
  sourceName,
  typeLabel,
  usd,
  whatCanGoWrong,
} from "@/lib/route-copy"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Collateral, collateralSummary, depthSummary, MarketChanges, MarketFacts, marketFacts, marketSources, SwapDepth } from "@/components/app/market"
import { CoinGeckoCredits, coingeckoFacts } from "@/components/app/coingecko-market"
import { WhoHolds } from "@/components/app/who-holds"
import { YearInRoute } from "@/components/app/year-in-route"
import { routeMarketData } from "@/lib/api/market-data-api"
import { MarketCheckAPI } from "@/lib/api/market-check-api"
import { checkedSymbols, MarketCheckCredits, tokenControlFacts, venuesSummary, VenuesTable } from "@/components/app/market-check"
import { LaunchApp } from "@/components/site/launch-app"
import { LiveDot } from "@/components/site/live-dot"
import { RouteList, bySafety, percent } from "@/components/site/route-list"
import { ScoreShowcase, scoreColor } from "@/components/site/score-showcase"
import { SITE_URL } from "@/lib/site"
import { comparePath } from "@/lib/compare"

// A page per route ("JitoSOL APY today"): the live rate, the Safety Score part by part, what can go wrong, how to
// get in and out, and the other routes for the same token. Hermes's own data for searches no one else answers live.
// Rendered on the server and refreshed at most once a minute. If the API is down the last good page stays up, with
// the time it was read. A route whose source fails drops out, like it does in the app.
export const revalidate = 60

const TOKEN_ICONS: Record<string, string> = {
  SOL: "/brand-logos/solanaTokenMark.svg",
  USDC: "/brand-logos/usdcLogoMark.svg",
  USDT: "/brand-logos/tetherLogoMark.svg",
  JupUSD: "/brand-logos/jupusdLogoMark.png",
}

async function allRoutes(): Promise<YieldRoute[]> {
  return YieldAPI.getRoutes(undefined, { revalidate: 60, signal: AbortSignal.timeout(10_000) })
}

// No pages at build time: each renders on its first visit and is kept for a minute after. A deploy never waits on
// the API, and an API that is down during a build can't fail it.
export async function generateStaticParams() {
  return []
}

// The route for this address, with every route for the comparison. A failed read throws, so Next keeps the last
// good page instead of caching an error.
async function load(slug: string): Promise<{ route: YieldRoute; routes: YieldRoute[] }> {
  if (!/^[a-z0-9-]{1,48}$/.test(slug)) notFound()
  const routes = await allRoutes()
  const route = routes.find((candidate) => routeSlug(candidate) === slug)
  if (!route) notFound()
  return { route, routes }
}

const readAt = (route: YieldRoute) =>
  new Date(route.updatedAt).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  }) + " UTC"

// One line on what the route is, for the top of the page and the search snippet
function intro(route: YieldRoute): string {
  if (route.curator) {
    return `Kamino's ${route.name} vault, curated by ${route.curator}. Lend ${route.token} across several Kamino reserves from your own wallet.`
  }
  if (route.category === "lending") {
    return `Lend ${route.token} on ${route.name} from your own wallet and earn the interest borrowers pay.`
  }
  return `${route.name}'s liquid staking token. Swap SOL for ${route.receipt} and it earns staking rewards in your own wallet.`
}

const UNSCORED = "A route gets a score once every part has live data. Until then it shows with its TVL risk and stays out of Top rated."

// Where the route stands against Top rated
function ratedSentence(route: YieldRoute): string {
  if (!route.safety) return UNSCORED
  if (isTopRated(route)) return `It is top rated: ${TOP_RATED_MIN_SCORE} or more, and Hermes opens on routes like it.`
  return route.safety.score >= TOP_RATED_MIN_SCORE
    ? "It scores 80 or more, but its reserve is nearly all borrowed, so it sits outside Top rated."
    : `Top rated needs ${TOP_RATED_MIN_SCORE} or more, so Hermes shows it under All routes.`
}

// The score with every part, for the question about it
function scoreSentence(route: YieldRoute): string {
  if (!route.safety) return `It is not scored yet. ${UNSCORED}`
  const parts = route.safety.parts.map((part) => `${part.label.toLowerCase()} ${part.points}/${part.max}`).join(", ")
  const taken = (route.safety.deductions ?? []).filter((deduction) => deduction.points < 0)
  const deductions = taken.length > 0 ? ` Deductions: ${taken.map((d) => `${d.label.toLowerCase()} −${-d.points}`).join(", ")}.` : ""
  return `${route.safety.score} of 100 from live data: ${parts}.${deductions} ${ratedSentence(route)}`
}

function questions(route: YieldRoute): { question: string; answer: string }[] {
  const label = routeLabel(route)
  const moves =
    route.category === "liquid-staking"
      ? "It moves as Solana's staking rewards change from one epoch to the next."
      : "It moves as borrowers borrow more or less."
  const cap = route.depositCap ? ` In beta, up to ${route.depositCap.toLocaleString("en-US")} ${route.token} per deposit.` : ""
  return [
    {
      question: `What is the ${label} APY today?`,
      answer: `${percent(route.apy)} as of ${readAt(route)}, from ${sourceName(route)}${route.apyWindow ? `, measured over ${route.apyWindow}` : ""}.${rewardNote(route)} ${moves} It is today's rate, not a promise of what you will earn.`,
    },
    {
      question: `What is ${label}'s Safety Score?`,
      answer: `${scoreSentence(route)} The score does not cover smart contract bugs or a sudden depeg.`,
    },
    {
      question: `How do I deposit into ${label}?`,
      answer: `Open it in Hermes, connect your wallet and type an amount. Hermes builds the deposit, simulates it, and your wallet signs it. The funds go straight to ${route.name}, never through Hermes.${cap}`,
    },
    {
      question: `How do I get out of ${label}?`,
      answer: `${explainRoute(route).out} Hermes's Portfolio has a Withdraw button for it, in this token or another, and Reroute to move it to another route.`,
    },
    { question: `What can go wrong with ${label}?`, answer: whatCanGoWrong(route) },
  ]
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const { route } = await load(slug)
  const label = routeLabel(route)
  const score = route.safety ? `, Safety ${route.safety.score}` : ""
  const title = `${label} APY Today: ${percent(route.apy)}${score} · Hermes`
  // Under 160 characters with the longest route name, so search results show it whole
  const description = `${label} pays ${percent(route.apy)} APY today, read live. ${
    route.safety ? `Safety Score ${route.safety.score}/100.` : "Not scored yet."
  } What can go wrong, how to exit, and a deposit you sign yourself.`
  const path = `/routes/${slug}`
  return {
    title,
    description,
    alternates: { canonical: path },
    // The share image is the route's own, drawn by opengraph-image.tsx and twitter-image.tsx next to this page
    openGraph: { type: "website", url: path, siteName: "Hermes", title, description, locale: "en_US" },
    twitter: { card: "summary_large_image", site: "@Hermes_agg", title, description },
  }
}

export default async function RoutePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { route, routes } = await load(slug)
  const label = routeLabel(route)
  const sameToken = routes.filter((candidate) => candidate.token === route.token).sort(bySafety)
  const faqs = questions(route)

  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Routes", item: `${SITE_URL}/routes` },
          { "@type": "ListItem", position: 2, name: `${route.token} routes`, item: `${SITE_URL}/routes#${route.token.toLowerCase()}` },
          { "@type": "ListItem", position: 3, name: label, item: `${SITE_URL}/routes/${slug}` },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: faqs.map((faq) => ({ "@type": "Question", name: faq.question, acceptedAnswer: { "@type": "Answer", text: faq.answer } })),
      },
    ],
  }

  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
      <Hero route={route} sameToken={sameToken} />
      <Score route={route} />
      <OnTheMarket route={route} />
      <MarketCheckSection route={route} />
      <Market route={route} />
      <InAndOut route={route} />
      <Compare route={route} sameToken={sameToken} />
      <Questions label={label} faqs={faqs} />
    </div>
  )
}

function Hero({ route, sameToken }: { route: YieldRoute; sameToken: YieldRoute[] }) {
  const label = routeLabel(route)
  const best = Math.max(...sameToken.map((candidate) => candidate.apy))
  const rank = [...sameToken].sort((a, b) => b.apy - a.apy).findIndex((candidate) => candidate.id === route.id) + 1
  const exit = exitStat(route)
  const stats: { label: string; value: React.ReactNode; note: React.ReactNode }[] = [
    {
      label: "APY today",
      value: <span className={cn(route.apy === best && "text-ink")}>{percent(route.apy)}</span>,
      note: (
        <>
          {sameToken.length === 1 ? `The only ${route.token} route` : route.apy === best ? `Highest of ${sameToken.length} ${route.token} routes` : `${ordinal(rank)} of ${sameToken.length} ${route.token} routes by APY`}
          {route.reward && <span className="block">{rewardShort(route)}</span>}
        </>
      ),
    },
    {
      label: "Safety Score",
      value: route.safety ? (
        <span>
          <span className={scoreColor(route.safety.score)}>{route.safety.score}</span>
          <span className="font-sans text-body font-medium text-muted-foreground"> / 100</span>
        </span>
      ) : (
        <span className="font-display text-heading font-bold text-muted-foreground">Not scored yet</span>
      ),
      note: isTopRated(route) ? (
        <span className="flex items-center gap-1.5">
          <span className="diamond" aria-hidden="true" />
          Top rated
        </span>
      ) : route.safety ? (
        `Below Top rated (${TOP_RATED_MIN_SCORE}+)`
      ) : (
        "Waiting on live data"
      ),
    },
    { label: "Deposited", value: usd(route.tvl), note: `in ${route.name}` },
    ...(exit ? [{ label: route.category === "liquid-staking" ? "Exit cost" : "Exit", value: exit.value, note: exit.label }] : []),
  ]

  return (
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
          <li>
            <Link href={`/routes#${route.token.toLowerCase()}`} className="hover:text-foreground">
              {route.token}
            </Link>
          </li>
          <li aria-hidden="true">
            <ChevronRight className="size-3.5" />
          </li>
          <li aria-current="page" className="font-medium text-foreground">
            {label}
          </li>
        </ol>
      </nav>

      <div className="plaque arch [--arch:44px] md:[--arch:80px] shadow-plaque">
        <div className="plaque-inner">
          <div className="px-5 pb-7 pt-10 text-center sm:px-8 md:px-12 md:pb-9 md:pt-14">
            <span className="eyebrow-pill">
              <Image src={TOKEN_ICONS[route.token] ?? TOKEN_ICONS.SOL} alt="" width={14} height={14} className="size-3.5" />
              {typeLabel(route)} · {route.token}
            </span>
            <h1 className="mt-4 font-display text-display font-semibold sm:text-display-lg lg:text-hero">
              {label} APY today
            </h1>
            <p className="mx-auto mt-4 max-w-[560px] text-body text-muted-foreground md:text-lead">{intro(route)}</p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <LaunchApp href={`/app?route=${encodeURIComponent(route.id)}`} className="pill-48 flex-1 text-body max-sm:[--pill-px:4px] sm:flex-none" />
              <Link href="#compare" className="btn-frame pill-48 flex-1 whitespace-nowrap text-body max-sm:[--pill-px:4px] sm:flex-none">
                Compare {route.token} routes
              </Link>
            </div>
            <ul className="m-0 mt-6 flex list-none flex-wrap justify-center gap-x-5 gap-y-2 p-0 text-small font-medium">
              {[
                route.depositCap ? `Beta: up to ${route.depositCap.toLocaleString("en-US")} ${route.token} per deposit` : "Beta",
                "No Hermes fee today",
                "You sign in your own wallet",
              ].map((fact) => (
                <li key={fact} className="flex items-center gap-2">
                  <span className="diamond" aria-hidden="true" />
                  {fact}
                </li>
              ))}
            </ul>
          </div>

          <dl className={cn("m-0 grid grid-cols-2 border-t border-hairline bg-plate", stats.length === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
            {stats.map((stat, index) => (
              <div
                key={stat.label}
                className={cn(
                  "flex flex-col gap-1.5 border-hairline px-5 py-5 md:px-7 md:py-6",
                  index % 2 === 0 && "border-r",
                  index < 2 && "border-b lg:border-b-0",
                  index < stats.length - 1 && "lg:border-r"
                )}
              >
                <dt className="label-caps text-micro">{stat.label}</dt>
                <dd className="m-0 text-heading font-semibold leading-none md:text-display-sm">{stat.value}</dd>
                <dd className="m-0 text-small text-muted-foreground">{stat.note}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      <WatchNote route={route} />

      {exitTight(route) && (
        <p className="mt-4 flex items-start gap-2.5 rounded-row border border-warning-line bg-warning-surface px-4 py-3 text-body">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
          Almost all of this reserve is borrowed right now, so a withdrawal may wait until borrowers repay. The rate is high
          because the reserve is scarce.
        </p>
      )}

      <p className="mt-3 flex items-center justify-center gap-2 text-center text-small text-muted-foreground">
        <LiveDot className="shrink-0" />
        <span>
          Read {readAt(route)} · APY{apyWindowText(route)} and deposits from {sourceName(route)} · refreshed every minute
        </span>
      </p>
    </section>
  )
}


function SectionTitle({ eyebrow, title, intro }: { eyebrow: string; title: React.ReactNode; intro?: string }) {
  return (
    <div>
      <span className="eyebrow-pill">
        <span className="diamond" aria-hidden="true" />
        {eyebrow}
      </span>
      <h2 className="mt-4 font-display text-display-sm font-semibold md:text-display">{title}</h2>
      {intro && <p className="mt-3 max-w-[520px] text-body text-muted-foreground md:text-lead">{intro}</p>}
    </div>
  )
}

function Score({ route }: { route: YieldRoute }) {
  const label = routeLabel(route)
  return (
    <section
      id="score"
      className={cn(
        "site-frame grid scroll-mt-24 items-center gap-8 pt-16 md:pt-24",
        route.safety && "lg:grid-cols-2 lg:gap-14"
      )}
    >
      <div>
        <SectionTitle
          eyebrow="Safety Score"
          title={route.safety ? `Why ${label} scores ${route.safety.score}` : `${label} isn't scored yet`}
          intro={route.safety ? `${route.safety.score} of 100 from live data. ${ratedSentence(route)}` : UNSCORED}
        />
        <p className="mt-4 text-body text-muted-foreground">
          Four parts from live data, 25 points each, then deductions for the backing check, validator spread and incidents.
          It does not cover smart contract bugs or a sudden depeg.
        </p>
        <Link href="/docs/safety-score" className="mt-5 inline-flex items-center gap-1.5 text-body font-semibold hover:text-ink">
          How the score works
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
      {route.safety ? (
        <div className="arch flex justify-center rounded-b-card border border-frame bg-plate px-4 pb-8 pt-14 [--arch:80px] md:px-10 md:pb-10 md:pt-16 md:[--arch:120px]">
          <ScoreShowcase
            route={{
              id: route.id,
              name: route.name,
              subtitle: `${route.receipt ?? route.token} · ${typeLabel(route)}`,
              score: route.safety.score,
              parts: route.safety.parts,
              deductions: route.safety.deductions ?? [],
            }}
            label={null}
            note="Live from the Hermes API. Each part names what it measured and its source."
          />
        </div>
      ) : null}
    </section>
  )
}

// CoinGecko's market data for the route: a staking token's price against its value and its year on the market, or the
// stablecoin a route pays in against $1. Left out when the API can't read it, so the page still renders.
async function OnTheMarket({ route }: { route: YieldRoute }) {
  const data = await routeMarketData(route, { revalidate: 60, signal: AbortSignal.timeout(5_000) })
  if (!data) return null
  const symbol = route.receipt ?? route.token
  const facts = coingeckoFacts(data, symbol)
  if (facts.length === 0) return null
  const staking = route.category === "liquid-staking"
  return (
    <section id="on-the-market" className="site-frame grid grid-cols-1 scroll-mt-24 gap-8 pt-16 md:pt-24 lg:grid-cols-2 lg:gap-14">
      <div>
        <SectionTitle
          eyebrow="On the market"
          title={staking ? `${symbol} against its value` : `${route.token} against $1`}
          intro={
            staking
              ? `What ${symbol} sells for against the SOL behind it in its pool, and how far under its value it has traded in a year.`
              : `This route pays you back in ${route.token}, so Hermes watches what ${route.token} trades at.`
          }
        />
        <p className="mt-4 text-body text-muted-foreground">
          {staking
            ? `Its value only rises, so a close under an earlier high is a fall under its value: the worst close is a floor on how far it fell. Hermes reads the pool value on chain and the market price from CoinGecko, live while it is on your screen, and warns from 0.5% under.`
            : `Prices from CoinGecko every minute. Hermes warns before a deposit when ${route.token} trades 0.5% or more under $1.`}
        </p>
        <CoinGeckoCredits data={data} size="small" className="mt-4 text-small text-muted-foreground" />
      </div>
      <MarketFacts facts={facts} className="content-start sm:grid-cols-2" />
      {data.record?.record && <YearInRoute record={data.record.record} symbol={symbol} className="lg:col-span-2" />}
      {data.record?.holders?.top?.length ? (
        <WhoHolds holders={data.record.holders} symbol={symbol} className="lg:col-span-2" />
      ) : null}
    </section>
  )
}

// The Market check: who controls the route's tokens (GeckoTerminal's flags and Hermes's read of each mint account) and,
// for a staking token, where it trades and how deep (CoinGecko). Left out when the API can't read it.
async function MarketCheckSection({ route }: { route: YieldRoute }) {
  const check = await MarketCheckAPI.check(route.id, { revalidate: 60, signal: AbortSignal.timeout(5_000) }).catch(() => null)
  if (!check) return null
  const facts = tokenControlFacts(check, route.name)
  if (facts.length === 0 && !check.venues) return null
  const symbol = route.receipt ?? route.token
  const staking = route.category === "liquid-staking"
  return (
    <section id="market-check" className="site-frame grid scroll-mt-24 gap-8 pt-16 md:pt-24 lg:grid-cols-2 lg:gap-14">
      <div>
        <SectionTitle
          eyebrow="Market check"
          title={staking ? `Who controls ${symbol}, and where it trades` : `Who controls ${checkedSymbols(check)}`}
          intro={
            staking
              ? `Whether anyone can mint more ${symbol} or freeze yours, and how much selling each market takes before its price falls 2%.`
              : `Whether anyone can mint more ${checkedSymbols(check)} or freeze yours.`
          }
        />
        <p className="mt-4 text-body text-muted-foreground">
          Hermes reads each token&apos;s mint account on chain beside GeckoTerminal&apos;s flags. Before you sign any swap, Hermes also checks what
          you get against CoinGecko&apos;s prices.
        </p>
        {check.venues && <p className="mt-4 text-body text-muted-foreground">{venuesSummary(check.venues, symbol)}</p>}
        {!check.venues && check.venuesNote && staking && <p className="mt-4 text-body text-muted-foreground">{check.venuesNote}</p>}
        <MarketCheckCredits check={check} size="small" className="mt-4 text-small text-muted-foreground" />
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        {facts.length > 0 && <MarketFacts facts={facts} className="content-start sm:grid-cols-2" />}
        {check.venues && <VenuesTable venues={check.venues} symbol={symbol} />}
      </div>
    </section>
  )
}

// The record of changes, read on the server with the page. Null when it can't be read, so the page still renders.
async function loadChanges(route: YieldRoute) {
  try {
    return await YieldAPI.getChanges(route.id, { revalidate: 60, signal: AbortSignal.timeout(5_000) })
  } catch {
    return null
  }
}

// The route's market today and every change to its terms, from the same live reads as the app
async function Market({ route }: { route: YieldRoute }) {
  if (!route.market) return null
  const facts = marketFacts(route)
  const record = await loadChanges(route)
  const sources = marketSources(route)
  const lending = route.category === "lending"
  return (
    <section id="market" className="site-frame grid grid-cols-1 scroll-mt-24 gap-8 pt-16 md:pt-24 lg:grid-cols-2 lg:gap-14">
      <div>
        <SectionTitle
          eyebrow="Market"
          title={`${routeLabel(route)}'s terms today`}
          intro={
            lending
              ? "How much room is left, what borrowers may take against their collateral and the protocol's cut, read live."
              : "How much room is left, the pool's cut and what a swap in or out costs, read live."
          }
        />
        <p className="mt-4 text-body text-muted-foreground">
          {sources ? `Read every 10 minutes from ${sources}. ` : ""}
          {route.depth ? "Swap depth quoted on Jupiter every 30 minutes. " : ""}Hermes records each change to these terms below, and alerts
          anyone following the route.
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-6">
        {facts.length > 0 && <MarketFacts facts={facts} className="sm:grid-cols-2" />}
        {route.depth && (
          <div>
            <h3 className="text-lead font-semibold">Swap depth</h3>
            <p className="mt-1 text-body text-muted-foreground">{depthSummary(route)}</p>
            <SwapDepth route={route} className="mt-3" />
          </div>
        )}
        {route.collateral && route.collateral.items.length > 0 && (
          <div>
            <h3 className="text-lead font-semibold">What backs the loans</h3>
            <p className="mt-1 text-body text-muted-foreground">{collateralSummary(route)}</p>
            <Collateral route={route} limit={12} className="mt-3" />
          </div>
        )}
        <div>
          <h3 className="text-lead font-semibold">Changes to its terms</h3>
          <MarketChanges route={route} changes={record?.changes ?? null} since={record?.since ?? null} className="mt-3" />
        </div>
      </div>
    </section>
  )
}

// What the minute watch sees on the route: a hold on new deposits, or a sign it is watching
function WatchNote({ route }: { route: YieldRoute }) {
  const note = watchNote(route)
  if (!note) return null
  const critical = note.tone === "critical"
  return (
    <p
      className={cn(
        "mt-4 flex items-start gap-2.5 rounded-row border px-4 py-3 text-body",
        critical ? "border-destructive-line bg-destructive-surface" : "border-warning-line bg-warning-surface"
      )}
    >
      <AlertTriangle className={cn("mt-0.5 size-4 shrink-0", critical ? "text-destructive" : "text-warning")} aria-hidden="true" />
      {note.text}
    </p>
  )
}

function InAndOut({ route }: { route: YieldRoute }) {
  const { what, yieldFrom, out } = explainRoute(route)
  const rows = [
    ["What it is", what],
    ["Yield from", yieldFrom],
    ["Getting out", out],
  ]
  return (
    <section className="site-frame grid grid-cols-1 gap-4 pt-16 md:pt-24 lg:grid-cols-2">
      <div className="plaque arch [--arch:72px]">
        <div className="plaque-inner h-full px-6 pb-7 pt-12 md:px-9 md:pt-14">
          <h2 className="font-display text-heading font-bold md:text-display-sm">How it works</h2>
          <dl className="m-0 mt-5 flex flex-col gap-4">
            {rows.map(([term, text]) => (
              <div key={term} className="flex flex-col gap-1 border-t border-hairline pt-3">
                <dt className="label-caps text-micro">{term}</dt>
                <dd className="m-0 text-body">{text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      <div className="plaque arch [--arch:72px]">
        <div className="plaque-inner h-full px-6 pb-7 pt-12 md:px-9 md:pt-14">
          <h2 className="font-display text-heading font-bold md:text-display-sm">What can go wrong</h2>
          <p className="mt-5 border-t border-hairline pt-3 text-body">{whatCanGoWrong(route)}</p>
          <p className="mt-4 text-body text-muted-foreground">
            The Safety Score weighs what live data can show, and alerts tell you when this route changes. Neither removes the
            risk. Start small.
          </p>
          <Link href="/docs/risks" className="mt-4 inline-flex items-center gap-1.5 text-body font-semibold hover:text-ink">
            Risks in Docs
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  )
}

function Compare({ route, sameToken }: { route: YieldRoute; sameToken: YieldRoute[] }) {
  return (
    <section id="compare" className="site-frame scroll-mt-24 pt-16 md:pt-24">
      {/* From 1280px the heading sits beside the list, like the landing page's questions */}
      <div className="mx-auto grid max-w-[760px] grid-cols-1 gap-8 xl:max-w-none xl:grid-cols-[minmax(0,1fr)_minmax(0,760px)] xl:items-start xl:gap-16">
        <div className="text-center xl:sticky xl:top-28 xl:pt-8 xl:text-left">
          <SectionTitle
            eyebrow={`${sameToken.length} ${route.token} routes`}
            title={`Every ${route.token} route, live`}
          />
          <p className="mx-auto mt-3 max-w-[520px] text-body text-muted-foreground xl:mx-0">
            Sorted by Safety Score, then APY, the way Hermes opens. The diamond marks Top rated.
          </p>
        </div>
        <div>
          <div className="plaque">
            <div className="plaque-inner overflow-hidden">
              <RouteList routes={sameToken} currentId={route.id} />
            </div>
          </div>
          {sameToken.length > 1 && (
            <nav aria-label={`Compare ${routeLabel(route)}`} className="mt-5">
              <p className="m-0 text-center text-small text-muted-foreground">Side by side</p>
              <ul className="m-0 mt-2 flex list-none flex-wrap justify-center gap-2 p-0">
                {sameToken
                  .filter((other) => other.id !== route.id)
                  .map((other) => (
                    <li key={other.id}>
                      <Link href={comparePath(route, other)} className="btn-soft pill-32 text-small">
                        {routeLabel(route)} vs {routeLabel(other)}
                      </Link>
                    </li>
                  ))}
              </ul>
            </nav>
          )}
          <p className="mt-4 text-center">
            <Link href="/routes" className="inline-flex items-center gap-1.5 text-body font-semibold hover:text-ink">
              Routes for every token
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </p>
        </div>
      </div>
    </section>
  )
}

function Questions({ label, faqs }: { label: string; faqs: { question: string; answer: string }[] }) {
  return (
    <section id="faq" className="site-frame flex scroll-mt-24 flex-wrap gap-x-16 gap-y-6 pb-16 pt-16 md:pb-24 md:pt-24 lg:grid lg:grid-cols-[minmax(0,0.85fr)_minmax(0,2fr)]">
      <div className="flex-[1_1_260px]">
        <SectionTitle eyebrow="Questions" title={`${label}, plainly`} />
        <p className="mt-3.5 text-body text-muted-foreground">
          Every number here is live. More in{" "}
          <Link href="/docs" className="font-medium text-ink underline underline-offset-2">
            Docs
          </Link>
          .
        </p>
      </div>
      <Accordion type="single" collapsible defaultValue="item-0" className="min-w-0 flex-[999_1_560px] border-b border-frame">
        {faqs.map((faq, index) => (
          <AccordionItem key={faq.question} value={`item-${index}`} className="border-b-0 border-t border-frame">
            <AccordionTrigger className="py-4 font-display text-title font-bold text-foreground md:py-5 md:text-heading">
              {faq.question}
            </AccordionTrigger>
            <AccordionContent className="max-w-[760px] pb-6 pr-10 text-body text-muted-foreground">
              {faq.answer}
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  )
}
