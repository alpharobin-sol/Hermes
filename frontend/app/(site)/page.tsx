import type React from "react"
import Link from "next/link"
import { ArrowRight, ArrowUpRight, Bell } from "lucide-react"

import { YieldAPI, type YieldRoute } from "@/lib/api/yield-api"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { HomeCompare } from "@/components/site/home-compare"
import { HeroPanel } from "@/components/site/hero-panel"
import { HeroReveal } from "@/components/site/hero-reveal"
import { HomeAlerts } from "@/components/site/home-alerts"
import { HomeGate } from "@/components/site/home-gate"
import { HomeScore } from "@/components/site/home-score"
import { HomeIntegrations } from "@/components/site/home-integrations"
import { DevelopersSection, TrustSection } from "@/components/site/home-trust"
import { scoreExampleRoute } from "@/components/site/home-picks"
import { isTopRated, routePaused, TOP_RATED_MIN_SCORE } from "@/lib/top-rated"

// The landing page, one idea to a screen: the question Hermes answers, what it reads behind a rate, a comparison that needs
// no wallet, one route's score to open part by part, what you can do, alerts, how funds move, the API and short answers.
// The app itself is at /app. Live data renders on the server, refreshed at most every 15 minutes, so search engines see
// real numbers. If the API is down, the comparison says so and the worked examples are left out rather than filled in.
export const revalidate = 900

async function liveRoutes(): Promise<YieldRoute[] | null> {
  try {
    const routes = await YieldAPI.getRoutes(undefined, { revalidate: 900, signal: AbortSignal.timeout(10_000) })
    return routes.length > 0 ? routes : null
  } catch {
    return null
  }
}

// What you can do on Hermes, each with its page in Docs
const STEPS = [
  { title: "Compare", body: "Every live rate, with what you'd keep after costs.", href: "/docs/quotes" },
  { title: "Deposit", body: "Built by Hermes, signed by you, straight into the protocol.", href: "/docs/routes#deposits" },
  { title: "Split", body: "One amount across the two or three best scored routes, in one approval.", href: "/docs/split" },
  { title: "Reroute", body: "When a better route opens, move to it from Portfolio.", href: "/docs/rerouting" },
  { title: "Withdraw", body: "The cost of leaving first, then your signature.", href: "/docs/withdrawing" },
  { title: "Gift", body: "Send a position to anyone with a link. It keeps earning.", href: "/docs/claim-links" },
]

// The six people ask first. Everything else is in Docs.
const FAQS = [
  {
    question: "What is Hermes?",
    answer:
      "Hermes is a guide to yield on Solana. It shows live rates from Solana protocols side by side, rates every route with a Safety Score, and builds the deposit for the route you pick. You sign it in your own wallet.",
  },
  {
    question: "Does Hermes hold my funds?",
    answer:
      "No. Each deposit goes straight from your wallet to the protocol in a transaction you sign, and so does each withdrawal. What you get back, like JitoSOL or a Kamino position, is yours. Hermes has no vault of its own and never sees your keys.",
  },
  {
    question: "What can go wrong?",
    answer:
      "A staking token can trade below its SOL value for a while. A bug in a protocol's program could lose funds. A lending reserve can be fully borrowed, so withdrawals wait until borrowers repay. A protocol or its team can be hacked. Rates move. The Safety Score weighs what live data can show, and alerts tell you when a route changes, but neither removes the risk. Start small.",
  },
  {
    question: "How is the Safety Score worked out?",
    answer:
      "Four parts from live data, 25 points each: size, track record, 30-day outflows and how easily you can exit. Up to 10 points come off when one validator holds most of a pool's stake, and up to 25 for a recent hack of the protocol or its team. Every part shows what it measured and where the number came from. The score does not cover smart contract bugs or a sudden depeg.",
  },
  {
    question: "How do I withdraw?",
    answer:
      "Open Portfolio, tap Withdraw under a position and sign. Staking tokens swap back to SOL at the market price, and Hermes shows the exit cost first. Lending pays your token back when the reserve has room. You can also take it out in another token, USDC from a SOL route or SOL from a USDC route.",
  },
  {
    question: "Does Hermes charge a fee?",
    answer:
      "Not today. You pay Solana network fees and any fee the protocol charges. Swaps can carry price impact, which Hermes shows before you sign.",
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
  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(FAQ_DATA) }} />
      <Hero routes={routes} />
      {routes && <HomeIntegrations routes={routes} />}
      <Statement />
      {routes && <GateSection routes={routes} />}
      <CompareSection routes={routes} />
      {scoreRoute && <ScoreSection route={scoreRoute} />}
      <StepsSection />
      <AlertsSection />
      <TrustSection />
      <DevelopersSection route={routes ? apiExampleRoute(routes) : null} />
      <Questions />
    </div>
  )
}

// The route the API lists first for SOL, top rated: Safety Score first, then APY
function apiExampleRoute(routes: YieldRoute[]): YieldRoute | null {
  return (
    routes
      .filter((route) => route.token === "SOL" && isTopRated(route) && !routePaused(route))
      .sort((a, b) => (b.safety?.score ?? -1) - (a.safety?.score ?? -1) || b.apy - a.apy)[0] ?? null
  )
}

// The hero: a field inset from the screen's edges, one line, one button, and the routes rising from behind an ASCII
// landscape (design-system/assets/ascii). The page opens on the words and an empty sky, and the routes slide up a moment
// later (.hero-product). It follows the theme: night to a gold dawn, or day with the same gold low on the horizon. The
// sky is CSS; its faint characters sit behind the product and the land in front of it, both cut from one render so they
// line up at every width. Phones get a taller crop. In the sky is the seated Hermes, in characters: on either side of
// the headline, or above it under 1024px, where the words leave him room. A lens under the pointer lights him and the hills.
function Hero({ routes }: { routes: YieldRoute[] | null }) {
  return (
    <section id="hero" aria-labelledby="hero-title" className="hero-inset">
      <div id="hero-field" className="hero-field text-foreground">
        <div aria-hidden="true" className="hero-sky" />
        <div aria-hidden="true" className="hero-scene">
          <picture>
            <source media="(min-width: 768px)" type="image/avif" srcSet="/art/hero-sky-1560.avif 1560w, /art/hero-sky-3120.avif 3120w" sizes="100vw" />
            <source media="(min-width: 768px)" type="image/webp" srcSet="/art/hero-sky-1560.webp 1560w, /art/hero-sky-3120.webp 3120w" sizes="100vw" />
            <source type="image/avif" srcSet="/art/hero-sky-portrait-600.avif 600w, /art/hero-sky-portrait-1200.avif 1200w" sizes="100vw" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/art/hero-sky-portrait-600.webp" srcSet="/art/hero-sky-portrait-600.webp 600w, /art/hero-sky-portrait-1200.webp 1200w" sizes="100vw" alt="" decoding="async" className="hero-sky-type z-0 opacity-50" />
          </picture>
          <HeroLand name="hero-land" className="hidden dark:block" />
          <HeroLand name="hero-land-day" className="block dark:hidden" />
        </div>
        <HeroReveal />

        <div className="relative z-10 flex flex-col items-center px-5 pt-[288px] text-center md:pt-[320px] lg:pt-[176px]">
          <h1
            id="hero-title"
            data-hero-words
            className="m-0 max-w-[900px] text-balance font-display text-display font-medium sm:text-display-lg lg:text-hero"
          >
            Your guide <span className="text-muted-foreground">to Solana yield</span>
          </h1>
          <p data-hero-words className="mt-5 max-w-[520px] text-balance text-body text-muted-foreground md:mt-6 md:text-lead">
            Live rates side by side, and a Safety Score on every route.
          </p>
          <Link
            href="/app"
            data-hero-words
            className="btn-primary pill pill-40 mt-8 gap-2 whitespace-nowrap text-body font-semibold"
          >
            Compare routes
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="hero-product relative z-10 mx-auto">
          <HeroPanel routes={routes} />
        </div>
      </div>
    </section>
  )
}

// The hills, one drawing for each theme. Lazy, because a browser never fetches a lazy picture that isn't shown, so only
// the theme's own is downloaded; it is on the first screen, so it starts at once all the same.
function HeroLand({ name, className }: { name: string; className: string }) {
  const set = (wide: boolean, type: "avif" | "webp") =>
    wide
      ? `/art/${name}-1560.${type} 1560w, /art/${name}-3120.${type} 3120w`
      : `/art/${name}-portrait-600.${type} 600w, /art/${name}-portrait-1200.${type} 1200w`
  return (
    <picture className={className}>
      <source media="(min-width: 768px)" type="image/avif" srcSet={set(true, "avif")} sizes="100vw" />
      <source media="(min-width: 768px)" type="image/webp" srcSet={set(true, "webp")} sizes="100vw" />
      <source type="image/avif" srcSet={set(false, "avif")} sizes="100vw" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/art/${name}-portrait-600.webp`} srcSet={set(false, "webp")} sizes="100vw" alt="" loading="lazy" decoding="async" data-hero-land className="z-20" />
    </picture>
  )
}

// What Hermes is, in one statement: dark where it says the problem, fading where it says the answer
function Statement() {
  return (
    <section aria-label="What Hermes does" className="site-frame py-24 md:py-36">
      <p className="mx-auto max-w-[980px] text-balance text-center font-display text-display-sm font-medium md:text-display lg:text-display-lg">
        Solana yield is spread across dozens of apps, each with its own words, its own rate and its own way out.{" "}
        <span className="text-muted-foreground/70">
          Hermes is the guide. It compares the routes, scores each one and builds the deposit you sign.
        </span>
      </p>
    </section>
  )
}

// A section's label: a short line in capitals after a small square, the reference's eyebrow
function Eyebrow({ children, center = false }: { children: React.ReactNode; center?: boolean }) {
  return (
    <span className={`eyebrow flex items-center gap-2.5 ${center ? "justify-center" : ""}`}>
      <span aria-hidden="true" className="size-1.5 bg-hero-gold" />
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

// What a rate leaves out: live routes pass through Hermes and come out whole
function GateSection({ routes }: { routes: YieldRoute[] }) {
  return (
    <section id="how" aria-labelledby="gate-title" className="scroll-mt-24 px-1.5 md:px-3">
      <div className="dawn pb-10 pt-14 md:pb-16 md:pt-20">
        <div className="mx-auto flex max-w-[760px] flex-col items-center gap-5 px-5 text-center">
          <Eyebrow center>How it works</Eyebrow>
          <SectionTitle id="gate-title" title="A rate is one number." follow="Hermes reads the rest." />
        </div>
        <HomeGate routes={routes} />
        <p className="dawn-note m-0 mt-6 px-5 text-center text-small font-medium">At today&apos;s rates, after the cost of getting out. Rates move.</p>
      </div>
    </section>
  )
}

// The working comparison, under one line
function CompareSection({ routes }: { routes: YieldRoute[] | null }) {
  return (
    <section id="compare" aria-labelledby="compare-section-title" className="site-frame scroll-mt-24 pt-24 md:pt-36">
      <div className="flex flex-col gap-5">
        <Eyebrow>Compare</Eyebrow>
        <SectionTitle id="compare-section-title" title="Try it with your amount." follow="Every route answers." />
      </div>
      <div className="mt-8 md:mt-10">
        <HomeCompare routes={routes} />
      </div>
    </section>
  )
}

function ScoreSection({ route }: { route: YieldRoute }) {
  return (
    <section
      id="safety"
      aria-labelledby="score-title"
      className="site-frame grid scroll-mt-24 grid-cols-[minmax(0,1fr)] gap-10 pt-24 md:pt-36 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] lg:items-center lg:gap-16"
    >
      <SectionHead id="score-title" eyebrow="Safety Score" title="A score you can open." follow="Every part names its source.">
        <p className="max-w-[420px] text-body text-muted-foreground md:text-lead">
          0 to 100 from live data, four parts of 25. {TOP_RATED_MIN_SCORE} or more is Top rated.
        </p>
        <Link href="/docs/safety-score" className="inline-flex items-center gap-1.5 text-body font-semibold hover:text-teal">
          How we score routes
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </SectionHead>
      <HomeScore route={route} />
    </section>
  )
}

// Everything Hermes does once you've picked, one ruled line each, a whole line to tap
function StepsSection() {
  return (
    <section
      id="steps"
      aria-labelledby="steps-title"
      className="site-frame grid scroll-mt-24 grid-cols-[minmax(0,1fr)] gap-10 pt-24 md:pt-36 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] lg:gap-16"
    >
      <SectionHead id="steps-title" eyebrow="In the app" title="One guide," follow="in and out." />
      <ul className="m-0 list-none border-b border-hairline p-0">
        {STEPS.map((step) => (
          <li key={step.title} className="border-t border-hairline">
            <Link href={step.href} className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 py-5 md:grid-cols-[180px_minmax(0,1fr)_auto] md:py-6">
              <span className="font-display text-heading font-medium transition-colors group-hover:text-teal">{step.title}</span>
              <span className="text-body text-muted-foreground max-md:col-start-1 max-md:row-start-2 md:text-lead">{step.body}</span>
              <ArrowUpRight className="size-5 text-muted-foreground transition-colors group-hover:text-teal max-md:col-start-2 max-md:row-span-2 max-md:row-start-1" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function AlertsSection() {
  return (
    <section
      id="alerts"
      aria-labelledby="alerts-title"
      className="site-frame grid scroll-mt-24 grid-cols-[minmax(0,1fr)] gap-10 pt-24 md:pt-36 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)] lg:items-center lg:gap-16"
    >
      <div className="lg:order-2">
        <SectionHead id="alerts-title" eyebrow="Alerts" title="Hermes watches." follow="You hear when it matters.">
          <p className="max-w-[420px] text-body text-muted-foreground md:text-lead">
            A rate falls, a better route opens, a way out gets tight. Tap the bell under any route.
          </p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <Link href="/app" className="btn-frame pill-40 w-fit gap-2 text-body">
              <Bell className="size-4" aria-hidden="true" />
              Turn on alerts
            </Link>
            <Link href="/docs/alerts" className="inline-flex items-center gap-1.5 text-body font-semibold hover:text-teal">
              Everything it watches
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </SectionHead>
      </div>
      <HomeAlerts />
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
