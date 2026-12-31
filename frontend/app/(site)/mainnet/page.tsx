import type { Metadata } from "next"
import { getImageProps } from "next/image"

import { cn } from "@/lib/utils"
import { SITE_URL } from "@/lib/site"
import { YieldAPI, type YieldRoute } from "@/lib/api/yield-api"
import { isTopRated, TOP_RATED_MIN_SCORE } from "@/lib/top-rated"
import { isMainnetLive, MAINNET_AT, MAINNET_DAY, MAINNET_MS, MAINNET_NOTE, MAINNET_PATH, MAINNET_TIME, MAINNET_YEAR } from "@/lib/mainnet"
import { RouteLogo } from "@/components/route-logo"
import { protocolName } from "@/lib/protocol-logos"
import { MainnetCountdown } from "@/components/site/mainnet-countdown"
import { LiveDot } from "@/components/site/live-dot"
import talaWide from "@/public/brand/mascot/tala-render-delivering.jpg"
import talaSquare from "@/public/brand/mascot/tala-render-delivering-square.jpg"

// The mainnet countdown (owner's ask, 11 Dec 2026, after Gloam's and Monad's): Tala with the letter, a live countdown
// to Monday 14 December, 14:00 UTC, a calendar file, and what goes live with live numbers. Kept an hour (the launch has
// passed); the countdown itself runs in the browser and turns to "is live" at zero. If the API is down, the live
// numbers are left out.
export const revalidate = 3600

async function liveRoutes(): Promise<YieldRoute[] | null> {
  try {
    const routes = await YieldAPI.getRoutes(undefined, { revalidate: 3600, signal: AbortSignal.timeout(10_000) })
    return routes.length > 0 ? routes : null
  } catch {
    return null
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const live = isMainnetLive()
  const title = live ? "Hermes mainnet is live" : `Hermes mainnet: ${MAINNET_DAY}, ${MAINNET_TIME}`
  const description = live
    ? `Hermes mainnet went live on ${MAINNET_DAY} ${MAINNET_YEAR} at ${MAINNET_TIME}. ${MAINNET_NOTE}`
    : `Hermes mainnet goes live on ${MAINNET_DAY} ${MAINNET_YEAR} at ${MAINNET_TIME}. ${MAINNET_NOTE}`
  return {
    title,
    description,
    alternates: { canonical: MAINNET_PATH },
    // The share image is this page's own, drawn by opengraph-image.tsx and twitter-image.tsx next to it
    openGraph: { type: "website", url: MAINNET_PATH, siteName: "Hermes", title, description, locale: "en_US" },
    twitter: { card: "summary_large_image", site: "@Hermes_agg", title, description },
  }
}

const EVENT_DATA = {
  "@context": "https://schema.org",
  "@type": "Event",
  name: "Hermes mainnet launch",
  description: `Hermes mainnet goes live. ${MAINNET_NOTE}`,
  startDate: MAINNET_AT,
  endDate: new Date(MAINNET_MS + 30 * 60_000).toISOString().replace(/\.\d{3}/, ""),
  eventStatus: "https://schema.org/EventScheduled",
  eventAttendanceMode: "https://schema.org/OnlineEventAttendanceMode",
  location: { "@type": "VirtualLocation", url: `${SITE_URL}/app` },
  organizer: { "@type": "Organization", name: "Hermes", url: SITE_URL },
  isAccessibleForFree: true,
  url: `${SITE_URL}${MAINNET_PATH}`,
}

export default async function MainnetPage() {
  const routes = await liveRoutes()
  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(EVENT_DATA) }} />
      <Hero now={Date.now()} />
      <WhatGoesLive routes={routes} />
      {routes && <Protocols routes={routes} />}
    </div>
  )
}

// Tala on the Night ground it was rendered on: the square render on phones, the wide one from 640px, its edges faded
// into the panel so the two darks meet without a seam
function TalaArt({ className }: { className?: string }) {
  const alt = "Tala, the Hermes messenger, holding up a letter sealed with the Hermes wing"
  const wideSizes = "(min-width: 1800px) 820px, (min-width: 1024px) 52vw, 100vw"
  const {
    props: { srcSet: wideSet },
  } = getImageProps({ alt, src: talaWide, sizes: wideSizes, quality: 80 })
  const { props: square } = getImageProps({ alt, src: talaSquare, sizes: "(min-width: 480px) 440px, 100vw", quality: 80 })
  return (
    <div className={cn("relative mx-auto aspect-square w-[84%] max-w-[440px] sm:aspect-video sm:w-full sm:max-w-[760px] lg:max-w-none", className)}>
      <picture>
        <source media="(min-width: 640px)" srcSet={wideSet} sizes={wideSizes} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          {...square}
          loading="eager"
          fetchPriority="high"
          className="absolute inset-0 size-full object-cover [mask-image:radial-gradient(ellipse_64%_62%_at_50%_46%,#000_62%,transparent_100%)] sm:[mask-image:radial-gradient(ellipse_48%_64%_at_50%_48%,#000_60%,transparent_100%)]"
        />
      </picture>
    </div>
  )
}

function Hero({ now }: { now: number }) {
  return (
    <section className="site-frame pt-4 md:pt-8">
      <div className="dark relative overflow-hidden rounded-b-card rounded-t-[120px] border border-gilt bg-background text-foreground sm:rounded-t-[200px] lg:rounded-t-[96px]">
        {/* a warm light behind Tala */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_42%_at_50%_24%,color-mix(in_oklab,var(--ornament)_10%,transparent),transparent)] lg:bg-[radial-gradient(ellipse_42%_62%_at_75%_50%,color-mix(in_oklab,var(--ornament)_10%,transparent),transparent)]"
        />
        <div className="relative grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] lg:items-center">
          <TalaArt className="mt-6 sm:mt-10 lg:order-2 lg:mt-0" />
          <div className="relative -mt-4 px-5 pb-10 sm:-mt-10 sm:px-10 sm:pb-12 lg:order-1 lg:mt-0 lg:py-20 lg:pl-16 lg:pr-4 xl:pl-20">
            <MainnetCountdown initialNow={now} />
          </div>
        </div>
      </div>
    </section>
  )
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function WhatGoesLive({ routes }: { routes: YieldRoute[] | null }) {
  const protocols = routes ? new Set(routes.map((route) => route.protocol)).size : 0
  const top = routes ? routes.filter(isTopRated).length : 0
  const cards = [
    {
      numeral: "I",
      title: "Every rate, side by side",
      body: routes
        ? `${count(routes.length, "yield route", "yield routes")} for SOL and USDC across ${count(protocols, "protocol", "protocols")}, each rate read live from the chain or the protocol.`
        : "Yield routes for SOL and USDC, each rate read live from the chain or the protocol.",
    },
    {
      numeral: "II",
      title: "A Safety Score on every route",
      body: `0 to 100 from live data, each part shown with its source. ${
        routes
          ? `${count(top, "route scores", "routes score")} ${TOP_RATED_MIN_SCORE} or more right now and ${top === 1 ? "leads" : "lead"} the list as Top rated.`
          : `Routes that score ${TOP_RATED_MIN_SCORE} or more lead the list as Top rated.`
      }`,
    },
    {
      numeral: "III",
      title: "You sign every deposit",
      body: "Hermes builds the deposit for the route you pick and your wallet signs it. Routed deposits never touch Hermes, and there is no Hermes fee today.",
    },
  ]
  return (
    <section aria-labelledby="live-title" className="reveal site-frame pt-16 md:pt-24">
      <div className="mx-auto mb-10 max-w-[700px] text-center md:mb-14">
        <span className="eyebrow-pill">
          <span className="diamond" aria-hidden="true" />
          The launch
        </span>
        <h2 id="live-title" className="mt-4 text-balance font-display text-display-sm font-semibold md:text-display">
          What goes live
        </h2>
      </div>
      <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 md:grid-cols-3 md:gap-5">
        {cards.map((card) => (
          <li key={card.numeral} className="plaque arch [--arch:56px]">
            <div className="plaque-inner flex h-full flex-col items-center px-5 pb-7 pt-9 text-center md:px-7 md:pb-8 md:pt-10">
              <span className="eyebrow">{card.numeral}</span>
              <h3 className="mt-3 text-balance font-display text-heading font-semibold">{card.title}</h3>
              <p className="mt-3 max-w-[360px] text-body text-muted-foreground">{card.body}</p>
            </div>
          </li>
        ))}
      </ul>
      {routes && (
        <p className="mt-4 flex items-center justify-center gap-2 text-center text-small text-muted-foreground">
          <LiveDot />
          Counted from the live routes, refreshed every hour
        </p>
      )}
    </section>
  )
}

// Each protocol once, with its own logo, in the app's order (Safety, then APY)
function Protocols({ routes }: { routes: YieldRoute[] }) {
  const sorted = [...routes].sort((a, b) => (b.safety?.score ?? -1) - (a.safety?.score ?? -1) || b.apy - a.apy)
  const seen = new Map<string, YieldRoute>()
  for (const route of sorted) if (!seen.has(route.protocol)) seen.set(route.protocol, route)
  return (
    <section aria-labelledby="protocols-title" className="reveal site-frame pb-16 pt-16 md:pb-24 md:pt-24">
      <div className="mx-auto mb-8 max-w-[700px] text-center md:mb-10">
        <h2 id="protocols-title" className="text-balance font-display text-display-sm font-semibold md:text-display">
          The protocols Hermes routes to
        </h2>
        <p className="mx-auto mt-3.5 max-w-[560px] text-balance text-body text-muted-foreground md:text-lead">
          Hermes reads each one live and builds the deposit for you to sign in your own wallet.
        </p>
      </div>
      <ul className="m-0 flex list-none flex-wrap justify-center gap-2.5 p-0">
        {[...seen.values()].map((route) => (
          <li key={route.protocol} className="pill pill-40 bg-card text-body font-semibold">
            <RouteLogo routeId={route.id} name={route.name} className="pill-icon size-6" />
            <span>{protocolName(route.protocol)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
