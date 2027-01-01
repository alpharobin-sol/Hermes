import type { Metadata } from "next"
import { getImageProps } from "next/image"

import { SITE_URL } from "@/lib/site"
import { YieldAPI, type YieldRoute } from "@/lib/api/yield-api"
import { isTopRated, TOP_RATED_MIN_SCORE } from "@/lib/top-rated"
import { isMainnetLive, MAINNET_AT, MAINNET_DAY, MAINNET_MS, MAINNET_NOTE, MAINNET_PATH, MAINNET_TIME, MAINNET_YEAR } from "@/lib/mainnet"
import { RouteLogo } from "@/components/route-logo"
import { protocolName } from "@/lib/protocol-logos"
import { PageSection } from "@/components/site/page-head"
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

// Tala's delivering render, the one made for announcements, whole and framed: the square cut on phones
function TalaArt() {
  const alt = "Tala, the Hermes messenger, holding up a letter sealed with the Hermes wing"
  const wideSizes = "(min-width: 1280px) 640px, (min-width: 1024px) 50vw, 100vw"
  const {
    props: { srcSet: wideSet },
  } = getImageProps({ alt, src: talaWide, sizes: wideSizes, quality: 80 })
  const { props: square } = getImageProps({ alt, src: talaSquare, sizes: "100vw", quality: 80 })
  return (
    <div className="relative aspect-square w-full overflow-hidden rounded-card border border-border sm:aspect-video">
      <picture>
        <source media="(min-width: 640px)" srcSet={wideSet} sizes={wideSizes} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img {...square} loading="eager" fetchPriority="high" className="absolute inset-0 size-full object-cover" />
      </picture>
    </div>
  )
}

function Hero({ now }: { now: number }) {
  return (
    <section className="site-frame grid grid-cols-1 gap-10 pt-10 md:pt-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-center lg:gap-16">
      <MainnetCountdown initialNow={now} />
      <TalaArt />
    </section>
  )
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function WhatGoesLive({ routes }: { routes: YieldRoute[] | null }) {
  const protocols = routes ? new Set(routes.map((route) => route.protocol)).size : 0
  const top = routes ? routes.filter(isTopRated).length : 0
  const cards = [
    {
      title: "Every rate, side by side",
      body: routes
        ? `${count(routes.length, "yield route", "yield routes")} for SOL and USDC across ${count(protocols, "protocol", "protocols")}, each rate read live from the chain or the protocol.`
        : "Yield routes for SOL and USDC, each rate read live from the chain or the protocol.",
    },
    {
      title: "A Safety Score on every route",
      body: `0 to 100 from live data, each part shown with its source. ${
        routes
          ? `${count(top, "Safety Scores", "routes score")} ${TOP_RATED_MIN_SCORE} or more right now and ${top === 1 ? "leads" : "lead"} the list as Top rated.`
          : `Routes that score ${TOP_RATED_MIN_SCORE} or more lead the list as Top rated.`
      }`,
    },
    {
      title: "You sign every deposit",
      body: "Hermes builds the deposit for the route you pick and your wallet signs it. Routed deposits never touch Hermes, and there is no Hermes fee today.",
    },
  ]
  return (
    <section aria-labelledby="live-title" className="site-frame pt-20 md:pt-28">
      <PageSection id="live-title" eyebrow="The launch" title="What goes live" />
      <ul className="m-0 mt-8 grid list-none grid-cols-1 gap-x-10 p-0 md:grid-cols-3 lg:gap-x-16">
        {cards.map((card) => (
          <li key={card.title} className="border-t border-hairline py-5">
            <h3 className="text-balance text-lead font-semibold">{card.title}</h3>
            <p className="mt-2 text-body text-muted-foreground">{card.body}</p>
          </li>
        ))}
      </ul>
      {routes && (
        <p className="mt-4 flex items-center gap-2 text-small text-muted-foreground">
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
    <section aria-labelledby="protocols-title" className="site-frame pb-20 pt-20 md:pb-28 md:pt-28">
      <PageSection
        id="protocols-title"
        title="The protocols Hermes routes to"
        intro="Hermes reads each one live and builds the deposit for you to sign in your own wallet."
      />
      <ul className="m-0 mt-8 flex list-none flex-wrap gap-2.5 p-0">
        {[...seen.values()].map((route) => (
          <li key={route.protocol} className="pill pill-40 gap-2.5 border border-border bg-card text-body font-semibold">
            <RouteLogo routeId={route.id} name={route.name} className="pill-icon size-6" />
            <span>{protocolName(route.protocol)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
