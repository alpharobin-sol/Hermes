import type React from "react"
import Image from "next/image"
import Link from "next/link"
import {
  Activity,
  ArrowRight,
  ArrowRightLeft,
  Bell,
  Check,
  CircleDollarSign,
  Coins,
  Landmark,
  ListOrdered,
  ShieldCheck,
  TrendingUp,
  Wallet,
  type LucideIcon,
} from "lucide-react"

import { cn } from "@/lib/utils"
import { YieldAPI, type YieldRoute } from "@/lib/api/yield-api"
import { isTopRated, TOP_RATED_MIN_SCORE } from "@/lib/top-rated"
import { routePath } from "@/lib/route-copy"
import { RouteLogo } from "@/components/route-logo"
import { Mark } from "@/components/app/layout/mark"
import { NetworkPill } from "@/components/app/layout/network-pill"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { HeroBoard, type BoardColumn } from "@/components/site/hero-board"
import { HeroFresco, type FrescoPin } from "@/components/site/hero-fresco"
import { ScoreShowcase, type ShowcaseRoute } from "@/components/site/score-showcase"
import { LiveDot } from "@/components/site/live-dot"
import { LaunchApp } from "@/components/site/launch-app"
import { RouteFinder } from "@/components/site/route-finder"
import banner from "@/public/brand/aurora-banner.jpg"
import bannerDepth from "@/public/brand/aurora-banner-depth.jpg"

// The landing page: what Hermes is, with the live board, rates, numbers and a real Safety Score breakdown in it.
// The app itself is at /app. Live data renders on the server, refreshed at most once a minute, so search engines
// see real numbers. If the API is down, every live part is left out rather than filled in.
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

const TOKENS = [
  { symbol: "SOL", icon: "/brand-logos/solanaTokenMark.svg" },
  { symbol: "USDC", icon: "/brand-logos/usdcLogoMark.svg" },
  { symbol: "JupUSD", icon: "/brand-logos/jupusdLogoMark.png" },
]

const TYPE: Record<YieldRoute["category"], string> = { "liquid-staking": "Liquid staking", lending: "Lending" }
// A lending route with a curator is a vault
const typeOf = (route: YieldRoute) => (route.curator ? "Lending vault" : TYPE[route.category])

const percent = (apy: number) => `${(apy * 100).toFixed(2)}%`

// Safety first, then APY: the app's default sort
const bySafety = (a: YieldRoute, b: YieldRoute) => (b.safety?.score ?? -1) - (a.safety?.score ?? -1) || b.apy - a.apy

function usdShort(value: number): string {
  if (value >= 1e9) return `$${(value / 1e9).toFixed(1)}B`
  if (value >= 1e6) return `$${Math.round(value / 1e6)}M`
  return `$${Math.round(value).toLocaleString("en-US")}`
}

const PILLARS = [
  {
    eyebrow: "Compare",
    title: "Every rate, side by side",
    body: "Yield routes for SOL, USDC and JupUSD, read from the chain and the protocols every minute.",
    href: "/app",
    cta: "See the rates",
  },
  {
    eyebrow: "Rate",
    title: "A Safety Score on every route",
    body: `0 to 100 from live data. Hermes opens on Top rated: only the routes that score ${TOP_RATED_MIN_SCORE} or more.`,
    href: "#safety",
    cta: "How the score works",
  },
  {
    eyebrow: "Route",
    title: "One deposit, signed by you",
    body: "Type an amount and every route quotes it. Hermes builds the deposit for the one you pick, and your wallet signs it.",
    href: "#how",
    cta: "How it works",
  },
]

const SCORE_ROWS = [
  { label: "Size", detail: "What the route holds. Full points at $1B.", points: "25" },
  { label: "Track record", detail: "How long it has held deposits. Full points at four years.", points: "25" },
  { label: "Outflows", detail: "What left in the last 30 days, counted in tokens.", points: "25" },
  { label: "Exit", detail: "The borrowed share, or a 10,000-token sale against pool value.", points: "25" },
  { label: "Backing", detail: "Less behind a token or share than holders are owed, checked on chain.", points: "−25", deduction: true },
  { label: "Watch", detail: "Deposits paused by Hermes's watch: a value pushed up or down, a run, or collateral off its price.", points: "−25", deduction: true },
  { label: "Validator spread", detail: "One validator holding most of a pool's stake.", points: "up to −10", deduction: true },
  { label: "Incidents", detail: "A hack of the protocol or its team.", points: "up to −25", deduction: true },
]

const ALERT_KINDS = [
  { title: "Rate drop", body: "A route you watch falls 20% or more, and at least half a point, in a day." },
  { title: "A better route", body: "A top rated route for the same token pays a point or more above it." },
  { title: "Reserve nearly all borrowed", body: "5% or less of a lending reserve can be withdrawn right now." },
  { title: "Score drop", body: `The route's Safety Score falls below ${TOP_RATED_MIN_SCORE}.` },
  { title: "Depeg", body: "A staking token sells for 1% or more below its SOL value." },
  { title: "Deposits leaving", body: "15% or more of a route's deposits leave in a day." },
  { title: "Terms changed", body: "A deposit limit, what borrowers may take, a fee or the price feed changes." },
  { title: "Backing check failed", body: "Less is behind a token or share than its holders are owed." },
  { title: "Pools emptying", body: "A staking token's trading pools lose 35% or more of their liquidity in a day." },
  { title: "Value jump or fall", body: "At once: a token's or share's value moves more than staking explains, and Hermes pauses deposits." },
  { title: "Collateral off its price", body: "At once: collateral behind a route's loans trades well under what the protocol counts." },
  { title: "A token it holds moved", body: "At once: a staking token a route holds or lends against is pushed up or down anywhere on Solana." },
]

const AUDIENCES: { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: Coins,
    title: "SOL holders",
    body: "SOL sitting in a wallet earns nothing. Swap it for a staking token that scores well, and swap back to SOL at the market price any time.",
  },
  {
    icon: ArrowRightLeft,
    title: "Leaving an exchange",
    body: "Staking on an exchange today? Top rated shows established routes first, in plain words, and the keys stay yours.",
  },
  {
    icon: CircleDollarSign,
    title: "Stablecoin savers",
    body: "Lend USDC on Kamino Lend, Jupiter Lend, Project 0 and Nysa's RWA Prime vault. No impermanent loss, and you see how much can be withdrawn.",
  },
  {
    icon: Activity,
    title: "Rate watchers",
    body: "Every rate on one board, live quotes for any amount, and an alert when a better top rated route opens.",
  },
]

const CUSTODY = [
  {
    title: "You sign every move",
    body: "Hermes builds an unsigned transaction and your wallet signs it. Hermes never sees a key or a seed phrase, and no Hermes vault holds your funds.",
  },
  {
    title: "Simulated before you sign",
    body: "Hermes simulates deposits and withdrawals before you sign. The dialog shows what you put in, what you get and what it costs.",
  },
  {
    title: "Every number has a source",
    body: "Each rate and each part of the score names where it came from: the chain, the protocol, or DefiLlama where nothing else exists.",
  },
]

const ROADMAP = [
  {
    status: "Live",
    title: "The Index",
    body: "Live rates and a Safety Score for every yield route Hermes lists.",
  },
  {
    status: "Live",
    title: "The Router",
    body: "Live quotes for any amount, the deposit built for the route you pick or split across top rated ones, and withdrawals from Portfolio.",
  },
  {
    status: "Live",
    title: "Signals and Reroute",
    body: "Alerts for the routes you watch and the positions you hold, on your phone, by email or on Telegram, and Reroute: Hermes proposes a better top rated route and you sign.",
  },
  {
    status: "Later",
    title: "Autopilot",
    body: "An opt-in vault that reroutes and exits on signals for you. Only after a Hermes program, an outside security review and deposit caps.",
  },
]

const STATUS_DOT: Record<string, string> = { Live: "bg-success", Next: "bg-beta-dot", Later: "bg-placeholder" }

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
    question: "Which routes can I use?",
    answer:
      "Five liquid staking tokens (JitoSOL, mSOL, INF, jupSOL and hSOL), Kamino Lend and Jupiter Lend for SOL and USDC, Jupiter Lend for JupUSD (Jupiter's stablecoin), and Project 0 (formerly marginfi) for USDC. Every route on Hermes deposits inside Hermes. They are in beta, capped at 50 SOL, 10,000 USDC or 10,000 JupUSD per deposit.",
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
    question: "What does Top rated mean?",
    answer:
      "The view Hermes opens with: only routes that score 80 or more, and no lending reserve that is nearly all borrowed. It means fewer surprises, not no risk. Tap All routes to compare everything.",
  },
  {
    question: "Can I spread a deposit across several routes?",
    answer:
      "Yes. Turn on Split beside the amount. Hermes splits it evenly across the two or three top rated routes with the highest Safety Scores for that token. You approve once in your wallet, each part is an ordinary deposit, and each shows in Portfolio. While in beta a whole split stays within one deposit's cap.",
  },
  {
    question: "How do I withdraw?",
    answer:
      "Open Portfolio, tap Withdraw under a position and sign. Staking tokens swap back to SOL at the market price, and Hermes shows the exit cost first. Lending pays your token back when the reserve has room. You can also take it out in another token, USDC from a SOL route or SOL from a USDC route.",
  },
  {
    question: "Can Hermes move my funds to a better route?",
    answer:
      "Yes, with Reroute: Hermes proposes, you sign. In Portfolio, Hermes proposes a reroute under a position when a top rated route for the same token pays at least half a point more today. Tap Reroute to see the cost, what the new route earns in a year at today's rates and how long it takes to make the cost back. A staking token to a staking token is one swap. A reroute with lending in it is two steps you sign one after the other, and if the second fails the funds wait in your wallet. A reroute can change the token too, SOL to USDC or back, in one to three steps.",
  },
  {
    question: "Can Hermes alert me?",
    answer:
      "Yes. Tap the bell under a route, or turn on alerts for your positions in Portfolio. Hermes tells your phone or computer, your email or your Telegram when a rate falls, a better top rated route opens, a staking token trades below its value, deposits leave, a reserve is nearly all borrowed, or a score drops below 80. On iPhone, add Hermes to your Home Screen first, or use email or Telegram. Hermes stores your notification address, email address or Telegram chat and the routes you watch or hold, never your wallet.",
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
  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(FAQ_DATA) }} />
      <Hero routes={routes} />
      {routes && <RateTape routes={routes} />}
      {routes && <FindYourRoute routes={routes} />}
      <Why />
      {routes && <LiveNumbers routes={routes} />}
      <HowItWorks routes={routes} />
      <SafetyScore routes={routes} />
      <Alerts />
      <Audiences />
      <Custody />
      <Roadmap />
      <Questions />
      <ClosingCall />
    </div>
  )
}

function SectionHead({ eyebrow, title, intro, className }: { eyebrow: string; title: React.ReactNode; intro?: string; className?: string }) {
  return (
    <div className={cn("mx-auto mb-10 max-w-[700px] text-center md:mb-14", className)}>
      <span className="eyebrow-pill">
        <span className="diamond" aria-hidden="true" />
        {eyebrow}
      </span>
      <h2 className="mt-4 text-balance font-display text-display-sm font-semibold md:text-display">{title}</h2>
      {intro && <p className="mx-auto mt-3.5 max-w-[600px] text-balance text-body text-muted-foreground md:text-lead">{intro}</p>}
    </div>
  )
}

// The three top rated routes in the app's order, riding figures on the hero's fresco
function frescoPins(routes: YieldRoute[]): FrescoPin[] {
  return routes
    .filter(isTopRated)
    .sort(bySafety)
    .slice(0, 3)
    .map((route) => ({
      id: route.id,
      href: routePath(route),
      apy: route.apy,
      label:
        route.category === "liquid-staking" && route.receipt
          ? route.receipt
          : route.name.includes(route.token)
            ? route.name
            : `${route.name} ${route.token}`,
      score: route.safety?.score ?? 0,
    }))
}

// The top rated routes per token, for the hero's board
function boardColumns(routes: YieldRoute[]): BoardColumn[] {
  return TOKENS.map((token) => ({
    ...token,
    routes: routes
      .filter((route) => route.token === token.symbol && isTopRated(route))
      .sort(bySafety)
      .slice(0, 4)
      .map((route) => ({
        id: route.id,
        href: routePath(route),
        name: route.name,
        type: typeOf(route),
        apy: route.apy,
        score: route.safety?.score ?? 0,
      })),
  })).filter((column) => column.routes.length > 0)
}

// Reni's Aurora in an arch, with a plaque over its lower edge: the headline on the left, the live board on the right
function Hero({ routes }: { routes: YieldRoute[] | null }) {
  const columns = routes ? boardColumns(routes) : []
  return (
    <section className="site-frame pt-4 md:pt-8">
      <figure className="m-0 rounded-t-[100px] rounded-b-card border border-gilt bg-card p-1 md:rounded-t-[245px]">
        <HeroFresco
          src={banner}
          depth={bannerDepth}
          alt="Guido Reni's Aurora fresco with the Hermes mark as Apollo leading the Hours"
          pins={frescoPins(routes ?? [])}
        />
      </figure>

      <div className="plaque arch relative mx-1 -mt-6 border-gilt [--arch:36px] md:[--arch:64px] shadow-plaque sm:mx-auto sm:max-w-[1040px] xl:max-w-[88%] md:-mt-[clamp(24px,6.5vw,96px)]">
        <div className={cn("plaque-inner grid", columns.length > 0 && "lg:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)]")}>
          <div className={cn("px-5 pb-7 pt-5 sm:px-8 sm:pb-8 sm:pt-7 lg:px-10 lg:pb-10 lg:pt-9", columns.length === 0 && "text-center")}>
            <NetworkPill size={28} />
            <h1 className="mt-4 text-balance font-display text-display font-semibold sm:text-display-lg lg:text-hero">
              Your guide to Solana yield
            </h1>
            <p
              className={cn(
                "mt-4 max-w-[470px] text-body text-muted-foreground md:mt-5 md:text-lead",
                columns.length === 0 && "mx-auto"
              )}
            >
              Live Solana yield rates, side by side. A Safety Score on every route. The deposit built
              for the one you pick.
            </p>
            <div className={cn("mt-6 flex flex-wrap items-center gap-3 md:mt-7", columns.length === 0 && "justify-center")}>
              <LaunchApp className="pill-48 flex-1 whitespace-nowrap text-body max-sm:[--pill-px:4px] sm:flex-none" />
              {/* With live rates, the second way in is the three questions. Without them, how it works. */}
              <Link
                href={columns.length > 0 ? "#match" : "#how"}
                className="btn-frame pill-48 flex-1 whitespace-nowrap text-body max-sm:[--pill-px:4px] sm:flex-none"
              >
                {columns.length > 0 ? "Find your route" : "How it works"}
              </Link>
            </div>
            <ul
              className={cn(
                "m-0 mt-6 flex list-none flex-wrap gap-x-5 gap-y-2 p-0 text-small font-medium md:mt-7",
                columns.length === 0 && "justify-center"
              )}
            >
              {FACTS.map((fact) => (
                <li key={fact} className="flex items-center gap-2">
                  <span className="diamond" aria-hidden="true" />
                  {fact}
                </li>
              ))}
            </ul>
          </div>
          {columns.length > 0 && (
            <div className="border-t border-hairline bg-plate px-4 py-4 sm:px-6 sm:py-5 lg:border-l lg:border-t-0 lg:px-7 lg:py-8">
              <HeroBoard columns={columns} total={routes?.length ?? 0} />
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

// Every route, live, running across the page like a ticker, each opening its own page. The list runs twice so the
// loop has no seam; the second run is hidden from screen readers and the keyboard.
function RateTape({ routes }: { routes: YieldRoute[] }) {
  const sorted = [...routes].sort(bySafety)
  const best = Math.max(...routes.map((route) => route.apy))
  return (
    <section aria-label="Live rates" className="mt-12 border-y border-hairline bg-card md:mt-16">
      <div className="flex items-center">
        <span className="label-caps flex shrink-0 items-center gap-2 border-r border-hairline px-4 py-3.5 md:px-6">
          <LiveDot />
          Live
        </span>
        <div className="min-w-0 flex-1 overflow-hidden [mask-image:linear-gradient(to_right,transparent,#000_4%,#000_96%,transparent)] motion-reduce:overflow-x-auto">
          <ul
            className="animate-marquee m-0 flex w-max list-none items-center p-0"
            style={{ "--marquee-duration": `${sorted.length * 4}s` } as React.CSSProperties}
          >
            {[...sorted, ...sorted].map((route, index) => (
              <li key={`${route.id}-${index}`} aria-hidden={index >= sorted.length || undefined} className="flex items-center whitespace-nowrap">
                <Link
                  href={routePath(route)}
                  tabIndex={index >= sorted.length ? -1 : undefined}
                  className="group flex items-center gap-2.5 py-3.5 pl-6"
                >
                  <span className="text-body font-semibold underline-offset-4 group-hover:underline">{route.name}</span>
                  <span className="text-micro font-medium text-muted-foreground">{route.token}</span>
                  <span className={cn("text-body font-semibold", route.apy === best && "text-ink")}>{percent(route.apy)}</span>
                  <span className="text-micro text-muted-foreground">{route.safety ? `Safety ${route.safety.score}` : "Not scored"}</span>
                </Link>
                <span className="diamond ml-3.5" aria-hidden="true" />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

// Three questions, one at a time, and the live routes that fit: the app's Match on the landing page
function FindYourRoute({ routes }: { routes: YieldRoute[] }) {
  return (
    <section
      id="match"
      className="reveal site-frame scroll-mt-24 pt-20 md:pt-32 xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,760px)] xl:items-start xl:gap-16"
    >
      <SectionHead
        className="xl:sticky xl:top-28 xl:mx-0 xl:mb-0 xl:pt-8 xl:text-left xl:[&>p]:mx-0"
        eyebrow="Find your route"
        title={
          <>
            Three questions. <span className="text-muted-foreground">Routes that fit you.</span>
          </>
        }
        intro="How much risk, how long, and when you might need it back. Hermes ranks the live routes that fit by what each leaves over that time, exit costs taken off."
      />
      <RouteFinder routes={routes} />
    </section>
  )
}

function Why() {
  return (
    <section id="why" className="reveal site-frame scroll-mt-24 pt-20 md:pt-32">
      <div className="text-center">
        <span className="eyebrow-pill">
          <span className="diamond" aria-hidden="true" />
          Why Hermes
        </span>
      </div>
      <h2 className="mx-auto mt-5 max-w-[940px] text-center font-display text-display-sm font-semibold sm:text-display md:text-display-lg">
        Solana yield is spread across dozens of apps. <span className="text-muted-foreground">Hermes is the guide.</span>
      </h2>
      <p className="mx-auto mt-5 max-w-[640px] text-center text-body text-muted-foreground md:text-lead">
        Each protocol has its own app, its own words and its own rate, and the rate it shows is not always what you keep.
        Hermes compares the routes, scores each one and builds the deposit. Your funds go straight to the protocol.
      </p>
      <ul className="m-0 mt-12 grid grid-cols-1 list-none gap-9 p-0 md:mt-16 md:grid-cols-3 md:gap-10">
        {PILLARS.map((pillar) => (
          <li key={pillar.title} className="flex flex-col border-t border-gilt pt-5">
            <span className="label-caps text-ornament">{pillar.eyebrow}</span>
            <h3 className="mt-2 font-display text-heading font-bold">{pillar.title}</h3>
            <p className="mt-2 text-body text-muted-foreground">{pillar.body}</p>
            <Link href={pillar.href} className="mt-4 inline-flex items-center gap-1.5 self-start text-body font-semibold hover:text-ink">
              {pillar.cta}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

// Four live numbers on a Night plaque
function LiveNumbers({ routes }: { routes: YieldRoute[] }) {
  const deposited = routes.reduce((sum, route) => sum + (Number.isFinite(route.tvl) ? route.tvl : 0), 0)
  const stats: { icon: LucideIcon; value: string; label: string; best?: boolean }[] = [
    { icon: ListOrdered, value: String(routes.length), label: "routes compared live" },
    { icon: Landmark, value: usdShort(deposited), label: "deposited across those routes" },
    { icon: ShieldCheck, value: String(routes.filter(isTopRated).length), label: `top rated, scoring ${TOP_RATED_MIN_SCORE} or more` },
    { icon: TrendingUp, value: percent(Math.max(...routes.map((route) => route.apy))), label: "highest APY right now", best: true },
  ]
  const borders = ["border-b border-r lg:border-b-0", "border-b lg:border-b-0 lg:border-r", "border-r", ""]

  return (
    <section aria-label="Hermes in numbers" className="reveal site-frame pt-16 md:pt-24">
      <div className="dark arch rounded-b-card border border-gilt bg-card p-1 text-foreground [--arch:32px] md:p-1.5 md:[--arch:56px]">
        <div className="plaque-inner grid grid-cols-2 lg:grid-cols-4">
          {stats.map((stat, index) => (
            <div key={stat.label} className={cn("flex flex-col gap-3 border-hairline p-5 md:flex-row md:items-center md:gap-4 md:p-7", borders[index])}>
              <span className="medallion size-11 md:size-12" aria-hidden="true">
                <stat.icon className="size-5" />
              </span>
              <span className="flex flex-col">
                <span className={cn("text-heading font-semibold leading-none md:text-display-sm", stat.best && "text-ink")}>{stat.value}</span>
                <span className="mt-1.5 text-small text-muted-foreground">{stat.label}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
      <p className="mt-3 flex items-center justify-center gap-2 text-center text-small text-muted-foreground">
        <LiveDot />
        From the chain and the protocols, refreshed every minute
      </p>
    </section>
  )
}

function HowItWorks({ routes }: { routes: YieldRoute[] | null }) {
  const sol = (routes ?? []).filter((route) => route.token === "SOL" && isTopRated(route)).sort(bySafety)
  const steps = [
    {
      numeral: "I",
      title: "Pick a token and amount",
      body: "SOL, USDC or JupUSD. Type an amount and every route quotes it at once, refreshed every 15 seconds.",
      visual: <AmountVisual />,
    },
    {
      numeral: "II",
      title: "Compare the routes",
      body: "Hermes opens on Top rated. Each row shows the route, its Safety Score and its APY, or, once you type an amount, what it leaves after costs over a month, six months or a year.",
      visual: sol.length > 0 ? <CompareVisual routes={sol.slice(0, 3)} /> : <IconVisual icon={ListOrdered} />,
    },
    {
      numeral: "III",
      title: "Open Why",
      body: "See each part of the route's Safety Score, what it measured and where the number came from, before any money moves.",
      visual: sol[0]?.safety ? <ScoreVisual route={sol[0]} /> : <IconVisual icon={ShieldCheck} />,
    },
    {
      numeral: "IV",
      title: "Sign in your wallet",
      body: "Hermes builds the deposit and simulates it. You sign. The tokens land in your wallet, and Portfolio withdraws them.",
      visual: <SignVisual />,
    },
  ]

  return (
    <section id="how" className="reveal site-frame scroll-mt-24 pt-20 md:pt-32">
      <SectionHead eyebrow="How it works" title="Four steps, one signature" intro="No account and no sign-up. Connect a wallet when you are ready to deposit." />
      <ol className="m-0 grid grid-cols-1 list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((step) => (
          <li key={step.numeral} className="plaque arch flex [--arch:96px]">
            <div className="plaque-inner flex w-full flex-col">
              <div className="h-[232px] overflow-hidden border-b border-hairline bg-plate px-5 pb-4 pt-14">{step.visual}</div>
              <div className="flex flex-1 flex-col gap-1.5 p-4 md:p-5">
                <span aria-hidden="true" className="font-display text-heading font-semibold leading-none text-ornament">
                  {step.numeral}
                </span>
                <h3 className="mt-1 font-display text-heading font-bold">{step.title}</h3>
                <p className="text-body text-muted-foreground">{step.body}</p>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

// The amount box from the app, drawn small
function AmountVisual() {
  return (
    <div aria-hidden="true" className="flex h-full flex-col justify-center gap-3">
      <div className="rounded-field border border-frame bg-card px-3 py-2.5">
        <span className="label-caps text-micro">You deposit</span>
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <span className="text-heading font-semibold leading-none">
            2.5<span className="ml-0.5 inline-block h-6 w-px translate-y-0.5 bg-foreground align-baseline" />
          </span>
          <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-frame bg-secondary px-2.5 text-small font-semibold">
            <Image src={TOKENS[0].icon} alt="" width={16} height={16} className="size-4" />
            SOL
          </span>
        </div>
      </div>
      <div className="flex gap-1.5">
        {TOKENS.map((token, index) => (
          <span
            key={token.symbol}
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-micro font-semibold",
              index === 0 ? "border-gilt bg-card" : "border-hairline text-muted-foreground"
            )}
          >
            <Image src={token.icon} alt="" width={14} height={14} className="size-3.5" />
            {token.symbol}
          </span>
        ))}
      </div>
    </div>
  )
}

// Live top rated SOL routes, as rows
function CompareVisual({ routes }: { routes: YieldRoute[] }) {
  const best = Math.max(...routes.map((route) => route.apy))
  return (
    <ul aria-hidden="true" className="m-0 flex h-full list-none flex-col justify-center gap-1.5 p-0">
      {routes.map((route) => (
        <li key={route.id} className="flex items-center gap-2.5 rounded-row border border-hairline bg-card px-2.5 py-2">
          <RouteLogo routeId={route.id} name={route.name} className="size-7 text-small" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-body font-semibold">{route.name}</span>
            <span className="text-micro text-muted-foreground">Safety {route.safety?.score}</span>
          </span>
          <span className={cn("text-body font-semibold", route.apy === best && "text-ink")}>{percent(route.apy)}</span>
        </li>
      ))}
    </ul>
  )
}

// The top route's live score, part by part
function ScoreVisual({ route }: { route: YieldRoute }) {
  const safety = route.safety!
  return (
    <div aria-hidden="true" className="flex h-full flex-col justify-center gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-body font-semibold">{route.name}</span>
        <span>
          <span className="text-heading font-semibold text-success">{safety.score}</span>
          <span className="text-micro text-muted-foreground"> / 100</span>
        </span>
      </div>
      {safety.parts.map((part) => (
        <div key={part.key} className="flex flex-col gap-1">
          <span className="flex items-baseline justify-between text-micro">
            <span className="font-semibold">{part.label}</span>
            <span className="text-muted-foreground">
              {part.points}/{part.max}
            </span>
          </span>
          <span className="h-1 rounded-full bg-hairline">
            <span className="block h-1 rounded-full bg-foreground/60" style={{ width: `${(part.points / part.max) * 100}%` }} />
          </span>
        </div>
      ))}
    </div>
  )
}

// A wallet's approval card, drawn small
function SignVisual() {
  return (
    <div aria-hidden="true" className="flex h-full items-center justify-center">
      <div className="w-full max-w-[212px] rounded-field border border-frame bg-card p-3 shadow-raised">
        <div className="flex items-center gap-2 text-small font-semibold">
          <span className="grid size-6 place-items-center rounded-full bg-secondary">
            <Wallet className="size-3.5" />
          </span>
          Your wallet
        </div>
        <p className="mt-2 text-micro text-muted-foreground">Approve transaction</p>
        <dl className="m-0 mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-micro">
          <dt className="text-muted-foreground">Built by</dt>
          <dd className="m-0 text-right font-medium">Hermes</dd>
          <dt className="text-muted-foreground">Signed by</dt>
          <dd className="m-0 text-right font-medium">You</dd>
          <dt className="text-muted-foreground">Simulated</dt>
          <dd className="m-0 flex items-center justify-end gap-1 font-medium">
            <Check className="size-3 text-success" />
            Yes
          </dd>
        </dl>
        <div className="mt-3 grid grid-cols-2 gap-1.5 text-micro font-semibold">
          <span className="pill pill-28 border border-frame">Reject</span>
          <span className="pill pill-28 bg-foreground text-background">Approve</span>
        </div>
      </div>
    </div>
  )
}

function IconVisual({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <div aria-hidden="true" className="grid h-full place-items-center">
      <span className="medallion size-16">
        <Icon className="size-7" />
      </span>
    </div>
  )
}

// The top scoring route, for the live breakdown
function topScored(routes: YieldRoute[]): ShowcaseRoute | null {
  const top = routes.filter((route) => route.safety).sort(bySafety)[0]
  if (!top?.safety) return null
  return {
    id: top.id,
    name: top.name,
    subtitle: `${top.receipt ?? top.token} · ${typeOf(top)}`,
    score: top.safety.score,
    parts: top.safety.parts,
    deductions: top.safety.deductions ?? [],
  }
}

function SafetyScore({ routes }: { routes: YieldRoute[] | null }) {
  const top = routes ? topScored(routes) : null
  return (
    <section id="safety" className="reveal site-frame scroll-mt-24 pt-20 md:pt-32">
      <div className={cn("grid gap-4", top && "lg:grid-cols-2")}>
        <div className="plaque arch [--arch:80px] md:[--arch:120px]">
          <div className="plaque-inner h-full px-6 pb-6 pt-12 md:px-10 md:pb-10 md:pt-16">
            <span className="eyebrow-pill">
              <span className="diamond" aria-hidden="true" />
              Safety Score
            </span>
            <h2 className="mt-4 font-display text-display-sm font-semibold md:text-display">A score on every route</h2>
            <p className="mt-3.5 max-w-[520px] text-body text-muted-foreground md:text-lead">
              0 to 100, built from live data. Four parts worth 25 points each, then deductions. Top rated means{" "}
              {TOP_RATED_MIN_SCORE} or more, and no lending reserve that is nearly all borrowed.
            </p>
            <ul className="m-0 mt-7 list-none border-t border-hairline p-0">
              {SCORE_ROWS.map((row) => (
                <li key={row.label} className="flex items-center justify-between gap-4 border-b border-hairline py-3">
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-body font-semibold">{row.label}</span>
                    <span className="text-small text-muted-foreground">{row.detail}</span>
                  </span>
                  <span className={cn("whitespace-nowrap text-body font-semibold", row.deduction && "text-destructive")}>{row.points}</span>
                </li>
              ))}
            </ul>
            <p className="mt-5 text-body text-muted-foreground">
              It does not cover smart contract bugs or a sudden depeg.{" "}
              <Link href="/docs/safety-score" className="font-medium text-ink underline underline-offset-2">
                Read more in Docs
              </Link>
            </p>
          </div>
        </div>
        {top && (
          <div className="arch relative flex items-center justify-center overflow-hidden rounded-b-card border border-frame bg-plate px-4 pb-10 pt-16 [--arch:80px] md:px-10 md:pb-14 md:pt-20 md:[--arch:120px]">
            <Image src={banner} alt="" fill sizes="(min-width: 1800px) 760px, (min-width: 1024px) 50vw, 100vw" className="object-cover object-[78%_50%] opacity-25 blur-[3px]" />
            <div aria-hidden="true" className="absolute inset-0 bg-linear-to-t from-plate via-plate/70 to-plate/30" />
            <div className="relative flex w-full justify-center">
              <ScoreShowcase route={top} />
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

function Alerts() {
  return (
    <section id="alerts" className="reveal site-frame grid grid-cols-1 scroll-mt-24 items-center gap-10 pt-20 md:pt-32 lg:grid-cols-2 lg:gap-16">
      <div className="arch order-2 rounded-b-card border border-frame bg-secondary/60 px-4 pb-4 pt-14 [--arch:80px] sm:px-6 sm:pb-6 md:px-8 md:pb-8 md:pt-20 md:[--arch:120px] lg:order-1">
        <ul aria-label="What alerts cover" className="m-0 flex list-none flex-col gap-3 p-0">
          {ALERT_KINDS.map((kind, index) => (
            <li
              key={kind.title}
              className={cn(
                "flex gap-3 rounded-field border border-hairline bg-card p-3.5 shadow-raised",
                index % 2 === 1 && "sm:ml-8",
                index % 2 === 0 && "sm:mr-8"
              )}
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-tile border border-hairline bg-background">
                <Mark className="h-5" />
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="label-caps text-micro">Hermes</span>
                <span className="text-body font-semibold">{kind.title}</span>
                <span className="text-small text-muted-foreground">{kind.body}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="order-1 lg:order-2">
        <span className="eyebrow-pill">
          <span className="diamond" aria-hidden="true" />
          Alerts
        </span>
        <h2 className="mt-4 font-display text-display-sm font-semibold md:text-display">Alerts, not another dashboard</h2>
        <p className="mt-3.5 max-w-[520px] text-body text-muted-foreground md:text-lead">
          You should not have to watch rates all day. Tap the bell under a route, or turn on alerts for your positions, and
          Hermes checks every 10 minutes. Your phone, your inbox or your Telegram hears about it when something changes.
        </p>
        <ul className="m-0 mt-6 flex max-w-[600px] list-none flex-col gap-2.5 p-0 text-body">
          {[
            "Notifications on your phone or computer, email, or Telegram through Tala. You pick when you tap the bell.",
            "Android in Chrome. iPhone from the Home Screen, iOS 16.4 or later, or email or Telegram.",
            "Alerts for your positions follow your wallet: a route joins when you deposit and leaves when you withdraw.",
            "Hermes keeps your notification address, email or Telegram chat and the routes you watch or hold. Never your wallet.",
          ].map((line) => (
            <li key={line} className="flex items-start gap-3">
              <span className="diamond mt-2 shrink-0" aria-hidden="true" />
              {line}
            </li>
          ))}
        </ul>
        <Link href="/app" className="btn-frame pill-48 mt-7 text-body">
          <Bell className="size-4" aria-hidden="true" />
          Turn on alerts
        </Link>
      </div>
    </section>
  )
}

function Audiences() {
  return (
    <section id="who" className="reveal site-frame scroll-mt-24 pt-20 md:pt-32">
      <SectionHead
        eyebrow="Who it's for"
        title="For money that should be earning"
        intro="Yield without living in ten apps, and without guessing which ones hold up."
      />
      <ul className="m-0 grid grid-cols-1 list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-4">
        {AUDIENCES.map((audience) => (
          <li key={audience.title} className="plaque arch [--arch:96px]">
            <div className="plaque-inner flex h-full flex-col items-center gap-2 px-5 pb-6 pt-8 text-center">
              <span className="medallion mb-2 size-12" aria-hidden="true">
                <audience.icon className="size-5" />
              </span>
              <h3 className="font-display text-heading font-bold">{audience.title}</h3>
              <p className="text-body text-muted-foreground">{audience.body}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Custody() {
  return (
    <section
      id="custody"
      className="reveal site-frame grid grid-cols-1 scroll-mt-24 gap-10 pt-20 md:pt-32 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,2fr)] lg:gap-16"
    >
      <div>
        <h2 className="font-display text-display font-semibold md:text-display-lg">Funds never touch Hermes</h2>
        <Link href="/docs" className="mt-5 inline-flex items-center gap-1.5 text-body font-semibold hover:text-ink">
          Read the Docs
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
      <ul className="m-0 grid grid-cols-1 list-none gap-9 p-0 md:grid-cols-3 md:gap-8">
        {CUSTODY.map((item) => (
          <li key={item.title} className="border-t border-gilt pt-5">
            <h3 className="text-balance font-display text-heading font-bold">{item.title}</h3>
            <p className="mt-2 text-body text-muted-foreground">{item.body}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Roadmap() {
  return (
    <section id="roadmap" className="reveal site-frame scroll-mt-24 pt-20 md:pt-32">
      <SectionHead
        eyebrow="Roadmap"
        title="Where Hermes is going"
        intro="The index first, then the router, then automation. One route at a time, each one checked before it goes in."
      />
      <ol className="m-0 grid grid-cols-1 list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-4">
        {ROADMAP.map((stage, index) => (
          <li key={stage.title} className="plaque arch [--arch:96px]">
            <div className="plaque-inner flex h-full flex-col items-center gap-2 px-5 pb-6 pt-8 text-center">
              <span aria-hidden="true" className="font-display text-heading font-semibold leading-none text-ornament">
                {["I", "II", "III", "IV"][index]}
              </span>
              <h3 className="mt-1 font-display text-heading font-bold">{stage.title}</h3>
              <span className="inline-flex h-6 items-center gap-1.5 rounded-full border border-frame px-2.5 text-micro font-semibold">
                <span className={cn("size-1.5 rounded-full", STATUS_DOT[stage.status])} aria-hidden="true" />
                {stage.status}
              </span>
              <p className="mt-1 text-body text-muted-foreground">{stage.body}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

function Questions() {
  return (
    <section id="faq" className="reveal site-frame flex scroll-mt-24 flex-wrap gap-x-16 gap-y-6 pt-20 md:pt-32 lg:grid lg:grid-cols-[minmax(0,0.85fr)_minmax(0,2fr)]">
      <div className="flex-[1_1_260px]">
        <span className="eyebrow-pill">
          <span className="diamond" aria-hidden="true" />
          Questions
        </span>
        <h2 className="mt-4 font-display text-display-sm font-semibold md:text-display">Plain answers</h2>
        <p className="mt-3.5 text-body text-muted-foreground">
          About funds, risk and fees. More in{" "}
          <Link href="/docs" className="font-medium text-ink underline underline-offset-2">
            Docs
          </Link>
          .
        </p>
      </div>
      <Accordion type="single" collapsible defaultValue="item-0" className="min-w-0 flex-[999_1_560px] border-b border-frame">
        {FAQS.map((faq, index) => (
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

// The hero's arch again, at dusk: the fresco under the Night colors, with one way into the app
function ClosingCall() {
  return (
    <section className="reveal site-frame pb-16 pt-20 md:pb-24 md:pt-32">
      <div className="dark relative overflow-hidden rounded-b-card rounded-t-[110px] border border-gilt bg-card text-foreground sm:rounded-t-[200px] md:rounded-t-[300px]">
        <Image src={banner} alt="" fill sizes="(min-width: 1800px) 1536px, (min-width: 1440px) 1376px, 100vw" className="object-cover object-[37%_50%] opacity-40" />
        <div aria-hidden="true" className="absolute inset-0 bg-linear-to-b from-card/10 via-card/75 to-card" />
        <div className="relative flex flex-col items-center gap-4 px-6 pb-12 pt-40 text-center md:pb-16 md:pt-44">
          <h2 className="font-display text-display font-semibold md:text-display-lg">Find your route</h2>
          <p className="max-w-[460px] text-body text-muted-foreground md:text-lead">
            Live rates, a score on every route, and a deposit you sign yourself. Start small.
          </p>
          <div className="mt-2 flex w-full max-w-[420px] justify-center gap-3">
            <LaunchApp className="pill-48 flex-1 whitespace-nowrap text-body max-sm:[--pill-px:4px] sm:flex-none" />
            <Link href="/docs" className="btn-frame pill-48 flex-1 whitespace-nowrap text-body max-sm:[--pill-px:4px] sm:flex-none">
              Read the Docs
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}
