import type { Metadata } from "next"
import Link from "next/link"
import { ArrowUpRight } from "lucide-react"

import { ActivityAPI, ACTIVITY_WINDOWS, type ActivityWindow, type Dashboard, type StakeAnswer } from "@/lib/api/intelligence-api"
import { Explorer, type ExplorerInitial } from "@/components/intelligence/explorer"
import type { Layer } from "@/components/intelligence/globe-view"

// Solana activity (owner's ask, 15 Dec 2026, with a brief and four globe references): where Solana's stake runs, by the
// country each validator's server sits in, and how the pools Hermes tracks are trading. CoinGecko supplies the market
// data and Hermes works out the rest, each figure marked with who produced it. Read on the server every minute so a
// crawler sees real numbers; the explorer reads again in the browser. Nothing here places a user or a wallet anywhere.
export const revalidate = 60

const TITLE = "Solana activity"
const DESCRIPTION =
  "Where Solana's stake runs, country by country, and how the pools Hermes tracks are trading: liquidity, volume and growth across DEXs, with every figure's source named."

export const metadata: Metadata = {
  title: `${TITLE}: stake by country and market activity · Hermes`,
  description: DESCRIPTION,
  alternates: { canonical: "/intelligence" },
  openGraph: { type: "website", url: "/intelligence", siteName: "Hermes", title: `${TITLE} · Hermes`, description: DESCRIPTION, locale: "en_US" },
  twitter: { card: "summary_large_image", site: "@Hermes_agg", title: `${TITLE} · Hermes`, description: DESCRIPTION },
}

type Search = Promise<Record<string, string | string[] | undefined>>

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

function initialFrom(params: Record<string, string | string[] | undefined>): ExplorerInitial {
  const layer = one(params.layer)
  const window = one(params.window)
  const dex = one(params.dex)
  const asset = one(params.asset)
  const route = one(params.route)
  return {
    layer: (layer === "markets" ? "markets" : "stake") as Layer,
    window: ACTIVITY_WINDOWS.includes(window as ActivityWindow) ? (window as ActivityWindow) : "24h",
    dex: dex && /^[a-z0-9_-]{1,64}$/i.test(dex) ? dex : null,
    asset: asset && BASE58.test(asset) ? asset : null,
    route: route && /^[a-z0-9-]{1,64}$/.test(route) ? route : null,
  }
}

export default async function IntelligencePage({ searchParams }: { searchParams: Search }) {
  const initial = initialFrom(await searchParams)
  // The default view is read on the server and kept a minute; a filtered link is read in the browser
  const plain = initial.window === "24h" && !initial.dex && !initial.asset
  const [dashboard, stake] = await Promise.all([
    plain ? ActivityAPI.dashboard({ window: "24h" }, { next: { revalidate: 60 } } as RequestInit).catch(() => null) : Promise.resolve(null),
    !initial.route ? ActivityAPI.stake(undefined, { next: { revalidate: 300 } } as RequestInit).catch(() => null) : Promise.resolve(null),
  ])

  return (
    <div className="pb-8">
      <section aria-labelledby="intel-title" className="site-frame pt-8 md:pt-12">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0 max-w-[760px]">
            <span className="eyebrow-pill">
              <span className="diamond" aria-hidden="true" />
              Intelligence
            </span>
            <h1 id="intel-title" className="mt-4 text-balance font-display text-display-sm font-semibold md:text-display">
              Solana, seen from Hermes
            </h1>
            <p className="mt-4 max-w-[640px] text-balance text-body text-muted-foreground md:text-lead">
              Where the network’s stake runs, country by country, and how the pools Hermes tracks are trading. Turn the globe, pick a country or a
              pool, and every number names where it came from.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/app" className="btn-teal pill-44 whitespace-nowrap">
              <span>Compare Solana yield</span>
              <ArrowUpRight className="size-4" aria-hidden="true" />
            </Link>
            <Link href="/docs/intelligence" className="btn-frame pill-44 whitespace-nowrap">
              How to read this
            </Link>
          </div>
        </div>
      </section>

      <div className="site-frame pt-8 md:pt-10">
        <Explorer initial={initial} initialDashboard={dashboard as Dashboard | null} initialStake={stake as StakeAnswer | null} />
      </div>

      <section aria-labelledby="read-title" className="site-frame pt-16 md:pt-24">
        <div className="grid grid-cols-1 gap-x-16 gap-y-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,2fr)]">
          <h2 id="read-title" className="font-display text-heading font-semibold md:text-display-sm">
            What this is, and isn’t
          </h2>
          <ul className="grid max-w-[760px] grid-cols-1 gap-4 text-body text-muted-foreground">
            <li>
              <span className="font-semibold text-foreground">Stake by country</span> places each validator’s stake where its server is hosted, from the
              public network address it announces. That is the machine’s location, not who runs it, and an address can be placed in the wrong country.
            </li>
            <li>
              <span className="font-semibold text-foreground">The markets globe is abstract.</span> Each ring is a DEX and each bead a pool, sized by its
              liquidity. Nothing on it is a place, and Hermes never places a person or a wallet on a map.
            </li>
            <li>
              <span className="font-semibold text-foreground">The pools are Hermes’s tracked dataset,</span> not all of Solana: the deepest and most traded
              pools of tokens CoinGecko lists, plus the pools behind Hermes’s routes. A change shows only when enough of them have the history to back it.
            </li>
            <li>
              <span className="font-semibold text-foreground">None of it is advice.</span> These are readings of the market, not a forecast. Hermes’s routes
              and Safety Scores are in the app.
            </li>
          </ul>
        </div>
      </section>
    </div>
  )
}
