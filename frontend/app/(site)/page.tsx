import type React from "react"
import Link from "next/link"
import { ArrowRight } from "lucide-react"

import { YieldAPI, type YieldRoute } from "@/lib/api/yield-api"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { HomeCompare } from "@/components/site/home-compare"
import { HeroPanel } from "@/components/site/hero-panel"
import { HeroStatues } from "@/components/site/hero-statues"
import { ScoreExample } from "@/components/site/home-sections"
import { HomeFeatures } from "@/components/site/home-features"
import { DevelopersSection, StatsBand, TrustSection } from "@/components/site/home-trust"
import { proofRoutes, scoreExampleRoute } from "@/components/site/home-picks"
import { RouteLogo } from "@/components/route-logo"
import { protocolLabel } from "@/lib/protocol-logos"
import { isTopRated, routePaused } from "@/lib/top-rated"

// The landing page: the question Hermes answers, a comparison that needs no wallet, one route's score with its
// sources, two routes side by side as the review shows them, and short answers. The app itself is at /app.
// Live data renders on the server, refreshed at most once a minute, so search engines see real numbers. If the API is
// down, the comparison says so and the worked examples are left out rather than filled in.
export const revalidate = 60

async function liveRoutes(): Promise<YieldRoute[] | null> {
  try {
    const routes = await YieldAPI.getRoutes(undefined, { revalidate: 60, signal: AbortSignal.timeout(10_000) })
    return routes.length > 0 ? routes : null
  } catch {
    return null
  }
}

const FACTS = ["Non-custodial", "No Hermes fee today", "Beta: real funds, capped per deposit"]

const FAQS = [
  {
    question: "What is Hermes?",
    answer:
      "A way to compare yield on Solana before you deposit. Hermes shows live staking and lending rates side by side, what each route would leave after costs, a Route score, and what it takes to withdraw. When you pick a route, it builds the deposit and you sign it in your own wallet.",
  },
  {
    question: "Does Hermes hold my funds?",
    answer:
      "No. Each deposit goes straight from your wallet to the protocol in a transaction you sign, and so does each withdrawal. What you get back, like JitoSOL or a Kamino position, is yours. Hermes has no vault of its own and never sees your keys.",
  },
  {
    question: "Do I need a wallet to compare?",
    answer:
      "No. Rates, projected returns, Route scores and exit terms are open to anyone. A wallet is only needed to deposit, and nothing is sent until you approve it there.",
  },
  {
    question: "How is the Route score worked out?",
    answer:
      "Four parts from live data, 25 points each: size, track record, 30-day outflows and how easily you can exit. Up to 10 points come off when one validator holds most of a pool's stake, and up to 25 for a recent hack of the protocol or its team. Every part shows what it measured and where the number came from. The score does not cover smart contract bugs or a sudden depeg.",
  },
  {
    question: "What can go wrong?",
    answer:
      "A staking token can trade below its SOL value for a while. A bug in a protocol's program could lose funds. A lending reserve can be fully borrowed, so withdrawals wait until borrowers repay. A protocol or its team can be hacked. Rates move. The Route score weighs what live data can show, but it doesn't remove the risk. Start small.",
  },
  {
    question: "Does Hermes charge a fee?",
    answer:
      "Not today. If that changes, Docs and the route will say so before you deposit. You pay Solana network fees, in SOL, and any fee the protocol charges. Swaps can carry price impact, which Hermes shows before you sign.",
  },
]

// The same answers, for search engines
const FAQ_DATA = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQS.map((faq) => ({
    "@type": "Question",
    name: faq.question,
    acceptedAnswer: { "@type": "Answer", text: faq.answer },
  })),
}

export default async function Landing() {
  const routes = await liveRoutes()
  const scoreRoute = routes ? scoreExampleRoute(routes) : null
  const pair = routes ? proofRoutes(routes) : null
  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(FAQ_DATA) }} />
      <Hero routes={routes} />
      {routes && <RoutesTo routes={routes} />}
      <Statement />
      {routes && <Features routes={routes} scoreRoute={scoreRoute} pair={pair} />}
      <CompareSection routes={routes} />
      {scoreRoute && <ScoreSection route={scoreRoute} />}
      <TrustSection />
      <DevelopersSection route={routes ? apiExampleRoute(routes) : null} />
      <Questions />
    </div>
  )
}

// The route the API lists first for SOL, top rated: Route score first, then APY
function apiExampleRoute(routes: YieldRoute[]): YieldRoute | null {
  return (
    routes
      .filter((route) => route.token === "SOL" && isTopRated(route) && !routePaused(route))
      .sort((a, b) => (b.safety?.score ?? -1) - (a.safety?.score ?? -1) || b.apy - a.apy)[0] ?? null
  )
}

// The hero: a field inset from the screen's edges, the question in the middle, and Compare rising from behind an
// ASCII landscape (design-system/assets/ascii). The sky is CSS; its faint characters sit behind the product and the
// land in front of it, both cut from one render so they line up at every width. Phones get a taller crop. On wide
// screens two faint statues flank the headline, and a light follows the pointer across them.
function Hero({ routes }: { routes: YieldRoute[] | null }) {
  return (
    <section id="hero" aria-labelledby="hero-title" className="hero-inset">
      <div id="hero-field" className="hero-field text-hero-ivory">
        <div aria-hidden="true" className="hero-sky" />
        <HeroStatues />
        <div aria-hidden="true" className="hero-scene">
          <picture>
            <source media="(min-width: 768px)" type="image/avif" srcSet="/art/hero-sky-1560.avif 1560w, /art/hero-sky-3120.avif 3120w" sizes="100vw" />
            <source media="(min-width: 768px)" type="image/webp" srcSet="/art/hero-sky-1560.webp 1560w, /art/hero-sky-3120.webp 3120w" sizes="100vw" />
            <source type="image/avif" srcSet="/art/hero-sky-portrait-600.avif 600w, /art/hero-sky-portrait-1200.avif 1200w" sizes="100vw" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/art/hero-sky-portrait-600.webp" srcSet="/art/hero-sky-portrait-600.webp 600w, /art/hero-sky-portrait-1200.webp 1200w" sizes="100vw" alt="" decoding="async" className="z-0" />
          </picture>
          <picture>
            <source media="(min-width: 768px)" type="image/avif" srcSet="/art/hero-land-1560.avif 1560w, /art/hero-land-3120.avif 3120w" sizes="100vw" />
            <source media="(min-width: 768px)" type="image/webp" srcSet="/art/hero-land-1560.webp 1560w, /art/hero-land-3120.webp 3120w" sizes="100vw" />
            <source type="image/avif" srcSet="/art/hero-land-portrait-600.avif 600w, /art/hero-land-portrait-1200.avif 1200w" sizes="100vw" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/art/hero-land-portrait-600.webp" srcSet="/art/hero-land-portrait-600.webp 600w, /art/hero-land-portrait-1200.webp 1200w" sizes="100vw" alt="" fetchPriority="high" decoding="async" className="z-20" />
          </picture>
        </div>

        <div className="relative z-10 flex flex-col items-center px-5 pt-[104px] text-center md:pt-[136px]">
          <p className="pill pill-28 m-0 gap-2 border border-hero-ivory/20 bg-hero-ivory/5 text-small font-medium text-hero-ivory-muted">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-hero-ivory/70" />
            Solana staking and lending, side by side
          </p>
          <h1
            id="hero-title"
            className="mt-6 max-w-[900px] text-balance font-display text-display font-medium sm:text-display-lg lg:text-hero"
          >
            Compare Solana yield <span className="text-hero-ivory-muted">before you deposit.</span>
          </h1>
          <p className="mt-5 max-w-[520px] text-pretty text-body text-hero-ivory-muted md:mt-6 md:text-lead">
            Live staking and lending rates, what you could earn after costs, and what it takes to withdraw.
          </p>
          <div className="mt-8 flex w-full max-w-[320px] flex-col gap-3 min-[480px]:w-auto min-[480px]:max-w-none min-[480px]:flex-row">
            <Link
              href="/app"
              className="pill pill-40 gap-2 whitespace-nowrap bg-hero-ivory text-body font-semibold text-[#15171B] transition-colors hover:bg-white"
            >
              Compare routes
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <Link
              href="/docs/safety-score"
              className="pill pill-40 whitespace-nowrap border border-hero-ivory/30 text-body font-semibold text-hero-ivory transition-colors hover:border-hero-ivory/60 hover:bg-hero-ivory/5"
            >
              How we score routes
            </Link>
          </div>
        </div>

        <div className="hero-product relative z-10 mx-auto">
          <HeroPanel routes={routes} />
        </div>
      </div>
    </section>
  )
}

// The protocols Hermes routes to, from the live list: each one's own mark and name. Never "partners" or "trusted
// by": Hermes builds deposits into their programs, nothing more.
function RoutesTo({ routes }: { routes: YieldRoute[] }) {
  const seen = new Map<string, YieldRoute>()
  for (const route of routes) {
    if (route.status === "delisted") continue
    if (!seen.has(route.protocol)) seen.set(route.protocol, route)
  }
  const protocols = [...seen.values()].sort((a, b) => b.tvl - a.tvl)
  if (protocols.length === 0) return null
  return (
    <section aria-labelledby="routes-to-title" className="site-frame pt-16 md:pt-20">
      <h2 id="routes-to-title" className="text-center text-small font-medium text-muted-foreground">
        Hermes compares {protocols.length} protocols on Solana
      </h2>
      <ul className="m-0 mt-8 flex list-none flex-wrap items-center justify-center gap-x-7 gap-y-5 p-0 md:gap-x-12 md:gap-y-6">
        {protocols.map((route) => (
          <li key={route.protocol} className="flex items-center gap-2 md:gap-2.5">
            <RouteLogo routeId={route.id} name={protocolLabel(route.protocol)} className="size-6 md:size-7" />
            <span className="text-body font-semibold tracking-tight text-foreground md:text-lead">{protocolLabel(route.protocol)}</span>
          </li>
        ))}
      </ul>
      <ul className="m-0 mt-10 flex list-none flex-wrap justify-center gap-x-4 gap-y-1 p-0 text-small text-muted-foreground">
        {FACTS.map((fact, index) => (
          <li key={fact} className="flex items-center gap-4">
            {index > 0 && <span aria-hidden="true" className="diamond" />}
            {fact}
          </li>
        ))}
      </ul>
      <StatsBand routes={routes} />
    </section>
  )
}

// What Hermes is, in one statement: dark where it says the problem, fading where it says the answer
function Statement() {
  return (
    <section aria-label="What Hermes does" className="site-frame py-24 md:py-36">
      <p className="mx-auto max-w-[980px] text-balance text-center font-display text-display-sm font-medium md:text-display lg:text-display-lg">
        Yield on Solana is spread across staking pools and lending markets, each with its own rate, costs and exit.{" "}
        <span className="text-muted-foreground/70">
          Hermes puts them side by side, with what each would leave you and how you get out, before your wallet signs
          anything.
        </span>
      </p>
    </section>
  )
}

// A section's label: a short line in capitals after a small square, the reference's eyebrow
function Eyebrow({ children, center = false }: { children: React.ReactNode; center?: boolean }) {
  return (
    <span className={`eyebrow flex items-center gap-2.5 ${center ? "justify-center" : ""}`}>
      <span aria-hidden="true" className="size-1.5 bg-ornament" />
      {children}
    </span>
  )
}

// A section heading in two tones: the claim in ink, its follow-through muted
function SectionTitle({ id, title, follow, className }: { id: string; title: string; follow?: string; className?: string }) {
  return (
    <h2 id={id} className={`text-balance font-display text-display-sm font-medium md:text-display ${className ?? ""}`}>
      {title}
      {follow && <span className="text-muted-foreground"> {follow}</span>}
    </h2>
  )
}

function SectionHead({ eyebrow, title, follow, children, id }: { eyebrow: string; title: string; follow?: string; children?: React.ReactNode; id: string }) {
  return (
    <div className="flex flex-col gap-5">
      <Eyebrow>{eyebrow}</Eyebrow>
      <SectionTitle id={id} title={title} follow={follow} />
      {children}
    </div>
  )
}

// Three things Hermes reads before a deposit, centred like the reference's feature overview
function Features({ routes, scoreRoute, pair }: { routes: YieldRoute[]; scoreRoute: YieldRoute | null; pair: [YieldRoute, YieldRoute] | null }) {
  return (
    <section aria-labelledby="features-title" className="site-frame">
      <div className="mx-auto flex max-w-[760px] flex-col items-center gap-5 text-center">
        <Eyebrow center>Before you deposit</Eyebrow>
        <SectionTitle id="features-title" title="Three things decide a deposit." follow="Hermes shows each, with its source." />
      </div>
      <div className="mt-12 md:mt-16">
        <HomeFeatures routes={routes} scoreRoute={scoreRoute} pair={pair} />
      </div>
    </section>
  )
}

// The working comparison: the heading on the left, what it does on the right, then the panel
function CompareSection({ routes }: { routes: YieldRoute[] | null }) {
  return (
    <section id="compare" aria-labelledby="compare-section-title" className="site-frame scroll-mt-24 pt-24 md:pt-36">
      <div className="grid gap-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] md:items-end md:gap-16">
        <div className="flex flex-col gap-5">
          <Eyebrow>Compare</Eyebrow>
          <SectionTitle id="compare-section-title" title="Try it with your amount." follow="No wallet needed." />
        </div>
        <p className="max-w-[460px] text-body text-muted-foreground md:text-lead">
          Type an amount and see what each top rated route would leave after costs. A row opens Compare with the same
          amount, where you can review the deposit before your wallet signs.
        </p>
      </div>
      <div className="mt-10 md:mt-12">
        <HomeCompare routes={routes} />
      </div>
    </section>
  )
}

function ScoreSection({ route }: { route: YieldRoute }) {
  return (
    <section
      aria-labelledby="score-title"
      className="site-frame grid gap-10 pt-24 md:pt-36 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16"
    >
      <div className="lg:sticky lg:top-28 lg:self-start">
        <SectionHead id="score-title" eyebrow="Route score" title="Every number has a source." follow="This is one route's, part by part.">
          <p className="max-w-[440px] text-body text-muted-foreground md:text-lead">
            A score from 0 to 100, built from live data: four parts worth 25 points each, with points taken off for a
            concentrated validator set or a recent hack.
          </p>
          <Link href="/docs/safety-score" className="inline-flex items-center gap-1.5 text-body font-semibold hover:text-teal">
            How we score routes
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </SectionHead>
      </div>
      <ScoreExample route={route} />
    </section>
  )
}

function Questions() {
  return (
    <section
      id="faq"
      aria-labelledby="faq-title"
      className="site-frame grid scroll-mt-24 gap-8 pb-24 pt-24 md:pb-32 md:pt-32 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16"
    >
      <SectionHead id="faq-title" eyebrow="Questions" title="Plain answers." follow="About funds, risk and fees.">
        <p className="text-body text-muted-foreground">
          More in{" "}
          <Link href="/docs" className="font-medium text-teal underline underline-offset-2">
            Docs
          </Link>
          .
        </p>
      </SectionHead>
      <Accordion type="single" collapsible className="min-w-0 border-b border-hairline">
        {FAQS.map((faq, index) => (
          <AccordionItem key={faq.question} value={`item-${index}`} className="border-b-0 border-t border-hairline">
            <AccordionTrigger className="py-5 text-lead font-semibold text-foreground">{faq.question}</AccordionTrigger>
            <AccordionContent className="max-w-[640px] pb-6 pr-10 text-body text-muted-foreground">{faq.answer}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  )
}
