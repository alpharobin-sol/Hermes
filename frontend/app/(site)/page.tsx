import type React from "react"
import Link from "next/link"
import { ArrowRight } from "lucide-react"

import { YieldAPI, type YieldRoute } from "@/lib/api/yield-api"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { HomeCompare } from "@/components/site/home-compare"
import { ProofCompare, ScoreExample } from "@/components/site/home-sections"
import { proofRoutes, scoreExampleRoute } from "@/components/site/home-picks"
import { HERO_FIELD_TOP } from "@/components/site/hero-field"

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
      <Hero />
      <div id="compare" className="site-frame relative z-10 -mt-14 scroll-mt-24 md:-mt-24">
        <HomeCompare routes={routes} />
      </div>
      {scoreRoute && <ScoreSection route={scoreRoute} />}
      {pair && <ProofSection pair={pair} />}
      <Questions />
    </div>
  )
}

// The field under the figure: deep oxblood, warming to terracotta where the light falls on him
// The top band stays the header's colour, so the bar and the field meet without a seam.
const FIELD =
  `linear-gradient(to bottom, ${HERO_FIELD_TOP} 0, transparent 180px), ` +
  `radial-gradient(70% 95% at 74% 58%, #6b3626 0%, #57271d 28%, #401a1a 58%, ${HERO_FIELD_TOP} 86%), ${HERO_FIELD_TOP}`

// The figure is original art (design-system/assets/hero/README.md). On phones a portrait crop sits under the words;
// from 768px the full frame fills the right of the field and fades into it on the left and at the top.
function Hero() {
  return (
    <section id="hero" aria-labelledby="hero-title" className="relative isolate overflow-hidden text-hero-ivory" style={{ background: FIELD }}>
      <div className="site-frame relative z-10 flex flex-col justify-center pb-8 pt-10 md:min-h-[600px] md:pb-36 md:pt-16 lg:min-h-[660px] xl:min-h-[700px]">
        <div className="max-w-[560px] md:max-w-[46%] lg:max-w-[560px] xl:max-w-[600px]">
          <p className="m-0 text-small font-medium text-hero-ivory-muted">Solana staking and lending, side by side</p>
          <h1
            id="hero-title"
            className="mt-4 text-balance font-display text-display font-medium sm:text-display-lg lg:text-hero"
          >
            Compare Solana yield before you deposit.
          </h1>
          <p className="mt-5 max-w-[480px] text-pretty text-body text-hero-ivory-muted md:mt-6 md:text-lead">
            See live staking and lending rates, what you could earn after costs, and what it takes to withdraw.
          </p>
          <div className="mt-7 flex flex-col gap-3 min-[480px]:flex-row md:mt-8">
            <Link
              href="/app"
              className="pill pill-48 gap-2 whitespace-nowrap bg-hero-ivory text-body font-semibold text-[#15171B] transition-colors hover:bg-white"
            >
              Compare routes
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <Link
              href="/docs/safety-score"
              className="pill pill-48 whitespace-nowrap border border-hero-ivory/35 text-body font-semibold text-hero-ivory transition-colors hover:border-hero-ivory/70 hover:bg-white/5"
            >
              How we score routes
            </Link>
          </div>
          <ul className="m-0 mt-7 flex list-none flex-col gap-1.5 p-0 text-small text-hero-ivory-muted sm:flex-row sm:flex-wrap sm:gap-x-5 md:mt-9">
            {FACTS.map((fact, index) => (
              <li key={fact} className="flex items-center gap-5">
                {index > 0 && <span aria-hidden="true" className="hidden h-3 w-px bg-hero-ivory/25 sm:block" />}
                {fact}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <picture className="pointer-events-none relative -mt-6 block h-[min(118vw,460px)] select-none [mask-image:linear-gradient(to_bottom,transparent,#000_22%)] md:absolute md:inset-y-0 md:right-0 md:mt-0 md:h-auto md:w-[64%] md:[mask-composite:intersect] md:[mask-image:linear-gradient(to_right,transparent,#000_34%),linear-gradient(to_bottom,transparent,#000_12%)] xl:w-[62%]">
        <source
          media="(min-width: 768px)"
          type="image/avif"
          srcSet="/art/hermes-hero-960.avif 960w, /art/hermes-hero-1440.avif 1440w, /art/hermes-hero-2048.avif 2048w"
          sizes="(min-width: 1440px) 1440px, 1280px"
        />
        <source
          media="(min-width: 768px)"
          type="image/webp"
          srcSet="/art/hermes-hero-960.webp 960w, /art/hermes-hero-1440.webp 1440w, /art/hermes-hero-2048.webp 2048w"
          sizes="(min-width: 1440px) 1440px, 1280px"
        />
        <source type="image/avif" srcSet="/art/hermes-hero-portrait-800.avif" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/art/hermes-hero-portrait-800.webp"
          alt=""
          width={800}
          height={922}
          fetchPriority="high"
          decoding="async"
          className="size-full object-cover object-[50%_8%] md:object-[62%_22%]"
        />
      </picture>
    </section>
  )
}

function SectionHead({ eyebrow, title, children, id }: { eyebrow: string; title: string; children?: React.ReactNode; id: string }) {
  return (
    <div className="flex flex-col gap-4">
      <span className="eyebrow">{eyebrow}</span>
      <h2 id={id} className="text-balance font-display text-display-sm font-medium md:text-display">
        {title}
      </h2>
      {children}
    </div>
  )
}

function ScoreSection({ route }: { route: YieldRoute }) {
  return (
    <section
      aria-labelledby="score-title"
      className="site-frame grid gap-10 pt-24 md:pt-32 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16"
    >
      <div className="lg:sticky lg:top-28 lg:self-start">
        <SectionHead id="score-title" eyebrow="Route score" title="Every number has a source.">
          <p className="max-w-[440px] text-body text-muted-foreground md:text-lead">
            A score from 0 to 100, built from live data: four parts worth 25 points each, with points taken off for a
            concentrated validator set or a recent hack. This is one route&apos;s, as Hermes read it.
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

// The product on a dark ground: two real routes the way the review lays them out
function ProofSection({ pair }: { pair: [YieldRoute, YieldRoute] }) {
  return (
    <section aria-labelledby="proof-title" className="dark relative isolate mt-24 overflow-hidden bg-background text-foreground md:mt-32">
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10"
        style={{
          background:
            "radial-gradient(60% 70% at 85% 10%, rgb(182 76 50 / 0.22), transparent 70%), radial-gradient(50% 60% at 0% 100%, rgb(71 20 24 / 0.55), transparent 70%)",
        }}
      />
      <div className="site-frame grid items-center gap-10 py-20 md:py-28 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
        <SectionHead id="proof-title" eyebrow="Before you sign" title="Staking or lending, on the same terms.">
          <p className="max-w-[440px] text-body text-muted-foreground md:text-lead">
            Each route reads the same way: what it pays, what it would leave after costs, how you get out, its score, and
            how many times your wallet will ask. Hermes&apos;s fee is kept apart from network costs.
          </p>
          <ul className="m-0 mt-2 flex max-w-[440px] list-none flex-col p-0">
            {[
              "Funds go from your wallet to the protocol, never through Hermes.",
              "A stale quote is refreshed before you can confirm.",
              "A failed quote shows as failed, never as a zero.",
            ].map((line) => (
              <li key={line} className="border-t border-hairline py-3 text-body last:border-b">
                {line}
              </li>
            ))}
          </ul>
          <Link href="/app" className="mt-2 inline-flex items-center gap-1.5 text-body font-semibold hover:text-teal">
            Open Compare
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </SectionHead>
        <ProofCompare pair={pair} />
      </div>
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
      <SectionHead id="faq-title" eyebrow="Questions" title="Plain answers.">
        <p className="text-body text-muted-foreground">
          About funds, risk and fees. More in{" "}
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
