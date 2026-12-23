import type React from "react"
import type { Metadata } from "next"
import Link from "next/link"
import { ArrowDown, ArrowUpRight } from "lucide-react"

import { cn } from "@/lib/utils"
import { getHermesToken, type HermesToken, type TokenHolder, type TokenPool } from "@/lib/api/token-api"
import {
  HERMES_TOKEN,
  solscanAccount,
  solscanTx,
  TOKEN_LAUNCH_SUPPLY,
  TOKEN_LAUNCHED_AT,
  TOKEN_LINKS,
  TOKEN_PATH,
} from "@/lib/token"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { AddressBox } from "@/components/site/address-box"
import { LiveDot } from "@/components/site/live-dot"

// $HERMES, Hermes's token on Solana (owner's ask, 14 Dec 2026: "Build the /token page like Gloam's"). Gloam's /token
// (gloam.trade/token) is the model: the token up front, the facts that make it checkable, what it is, how to get it, the
// contract to check yourself, the questions holders ask and a line that promises nothing. Hermes's version says only
// what is true today: the facts read live from the chain (/api/token), the market from Jupiter, the pools from DEX
// Screener, and no job for the token that Hermes hasn't given it. Kept a minute; a part whose source fails is left out.
export const revalidate = 60

const SYMBOL = `$${HERMES_TOKEN.symbol}`
const TITLE = `${SYMBOL} token`
const DESCRIPTION = `${SYMBOL}, Hermes's token on Solana, launched on Bags: the contract address, its supply, who can mint or freeze it, the live price and who holds it, read from the chain.`

export const metadata: Metadata = {
  title: `${TITLE} · Hermes`,
  description: DESCRIPTION,
  alternates: { canonical: TOKEN_PATH },
  openGraph: { type: "website", url: TOKEN_PATH, siteName: "Hermes", title: `${SYMBOL}, Hermes's token on Solana`, description: DESCRIPTION, locale: "en_US" },
  twitter: { card: "summary_large_image", site: "@Hermes_agg", title: `${SYMBOL}, Hermes's token on Solana`, description: DESCRIPTION },
}

const LAUNCH_DAY = new Date(TOKEN_LAUNCHED_AT).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })

// Every answer is true whatever the live reads say: a mint or freeze authority, once removed, can never come back
const FAQS = [
  {
    question: `What is ${SYMBOL}?`,
    answer: `Hermes's token on Solana, launched on Bags. Hermes compares Solana yield routes, rates each one with a Safety Score and builds the deposit your own wallet signs. ${SYMBOL} is the token of that project and its community.`,
  },
  {
    question: `Does holding ${SYMBOL} earn me anything from Hermes?`,
    answer: `No. Holding it gives no right to Hermes's fees, revenue or profits, and Hermes pays nothing to holders. It is not a yield route either, so Hermes gives it no APY and no Safety Score.`,
  },
  {
    question: `Does Hermes buy back and burn ${SYMBOL}?`,
    answer: `Yes. Hermes's fees and API payments go to buying ${SYMBOL} on the open market and burning it, so those tokens are gone for good. Hermes charges no fee today, so buybacks start with what the API earns. Every burn is listed on this page with its transaction. It is not a promise on price.`,
  },
  {
    question: `Do I need ${SYMBOL} to use Hermes?`,
    answer: "No. Every route, quote, deposit and withdrawal on Hermes works without it. You deposit SOL, USDC or JupUSD from your own wallet. Developers and agents can use it to pay for the Hermes API.",
  },
  {
    question: "Can anyone mint more, or freeze my tokens?",
    answer: `No. The mint has no mint authority and no freeze authority, and neither can ever be set again. All ${TOKEN_LAUNCH_SUPPLY.toLocaleString("en-US")} were minted into Bags's launch pool on ${LAUNCH_DAY}, and the right to mint more was removed in the same transaction.`,
  },
  {
    question: `How do I know I have the real ${SYMBOL}?`,
    answer: `Check the address: ${HERMES_TOKEN.mint}. It is on this page, in every footer of hermesagg.xyz and on @Hermes_agg on X. Anything else calling itself ${SYMBOL} is not Hermes's, and Hermes's admins never DM first.`,
  },
  {
    question: "Where do the numbers on this page come from?",
    answer: "The supply, the authorities and the holders are read from the Solana chain by Hermes. The price, market cap and volume come from Jupiter, and the pools from DEX Screener. This page reads them again every minute.",
  },
]

const FAQ_DATA = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQS.map((faq) => ({ "@type": "Question", name: faq.question, acceptedAnswer: { "@type": "Answer", text: faq.answer } })),
}

// ---------- Numbers ----------

function usdPrice(value: number): string {
  if (value >= 1) return `$${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`
  if (value >= 0.01) return `$${value.toLocaleString("en-US", { maximumFractionDigits: 4 })}`
  return `$${value.toLocaleString("en-US", { maximumSignificantDigits: 4 })}`
}

function usdShort(value: number): string {
  if (value >= 1_000_000) return `$${(value / 1_000_000).toLocaleString("en-US", { maximumFractionDigits: 2 })}M`
  if (value >= 10_000) return `$${(value / 1_000).toLocaleString("en-US", { maximumFractionDigits: 1 })}K`
  return `$${Math.round(value).toLocaleString("en-US")}`
}

const percent = (share: number, digits = 1) => `${(share * 100).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`
const signed = (share: number) => `${share > 0 ? "+" : share < 0 ? "−" : ""}${percent(Math.abs(share))}`
const tokens = (value: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value)
const shortAddress = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`
const readTime = (iso: string) => `${new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`

// The supply exactly as the chain counts it: whole tokens with commas, then every decimal it holds
function exactSupply(raw: string, decimals: number): string {
  const padded = raw.padStart(decimals + 1, "0")
  const whole = BigInt(padded.slice(0, padded.length - decimals)).toLocaleString("en-US")
  const fraction = decimals > 0 ? padded.slice(-decimals).replace(/0+$/, "") : ""
  return fraction ? `${whole}.${fraction}` : whole
}

const DEX_NAMES: Record<string, string> = {
  bags: "Bags launch curve",
  meteora: "Meteora",
  meteoradbc: "Bags launch curve",
  raydium: "Raydium",
  orca: "Orca",
  pumpswap: "PumpSwap",
}
const dexName = (dex: string) => DEX_NAMES[dex.toLowerCase().replace(/[^a-z]/g, "")] ?? dex.charAt(0).toUpperCase() + dex.slice(1)

const HOLDER_LABELS: Record<TokenHolder["kind"], string> = {
  "launch-pool": "Bags launch pool",
  pool: "Meteora pool",
  program: "A program",
  burn: "Hermes burn wallet",
  wallet: "A wallet",
}

// ---------- Page ----------

export default async function TokenPage() {
  const token = await getHermesToken()
  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(FAQ_DATA) }} />
      <Hero token={token} />
      <Facts token={token} />
      <Market token={token} />
      <WhatItIs />
      {token?.holders && <Holders holders={token.holders} />}
      {token?.burns && <Burns burns={token.burns} />}
      <HowToGet />
      <Contract token={token} />
      <Questions />
      <p className="site-frame mx-auto max-w-[900px] pb-4 pt-16 text-balance text-center text-small text-muted-foreground md:pt-24">
        No promises on price. {SYMBOL} is Hermes&apos;s token on Solana. It is not a share in Hermes, and holding it gives no right to Hermes&apos;s fees,
        revenue or profits. Buybacks and burns are not a promise on price. Its price moves with the market and can fall. Nothing here is financial advice.
      </p>
    </div>
  )
}

// Gloam's hero leads with the token and one way to get it. Here: the token in the plaque, Buy on Bags (the page's one
// teal button), and the live price beside it when Jupiter answers.
function Hero({ token }: { token: HermesToken | null }) {
  const market = token?.market
  return (
    <section aria-labelledby="token-title" className="site-frame pt-8 md:pt-12">
      <div className="plaque arch [--arch:48px] md:[--arch:96px]">
        <div className="plaque-inner grid grid-cols-1 items-center gap-10 px-5 pb-8 pt-14 md:px-10 md:pb-12 md:pt-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)] lg:gap-14 lg:px-14 xl:px-20">
          <div className="min-w-0">
            <span className="eyebrow-pill">
              <span className="diamond" aria-hidden="true" />
              Token on Solana
            </span>
            <h1 id="token-title" className="mt-4 font-display text-display-lg font-semibold md:text-hero">
              {SYMBOL}
            </h1>
            <p className="mt-4 max-w-[560px] text-balance text-body text-muted-foreground md:text-lead">
              The token of Hermes, your guide to Solana yield. Launched on Bags, with every token started in its launch pool and no one able to mint
              more.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <a href={TOKEN_LINKS.bags} target="_blank" rel="noopener noreferrer" className="btn-teal pill-44 whitespace-nowrap">
                <span>Buy on Bags</span>
                <ArrowUpRight className="size-4" aria-hidden="true" />
              </a>
              <a href="#contract" className="btn-frame pill-44 whitespace-nowrap">
                <span>Check the contract</span>
                <ArrowDown className="size-4" aria-hidden="true" />
              </a>
            </div>
          </div>

          <div className="min-w-0 rounded-card bg-background p-4 sm:p-5 md:p-6">
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/hermes-app-icon.svg" alt="" width={44} height={44} className="size-11 shrink-0 rounded-full" />
              <span className="min-w-0">
                <span className="block text-body font-semibold">{SYMBOL}</span>
                <span className="block text-small text-muted-foreground">{HERMES_TOKEN.chain}</span>
              </span>
              {market && (
                <span className="label-caps ml-auto flex items-center gap-2">
                  <LiveDot />
                  Live
                </span>
              )}
            </div>
            {market?.priceUsd ? (
              <>
                <p className="mt-6 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="text-heading font-semibold tabular-nums min-[400px]:text-display-sm">{usdPrice(market.priceUsd)}</span>
                  {market.change24h !== null && (
                    <span className="text-body font-medium tabular-nums text-muted-foreground">{signed(market.change24h)} in 24h</span>
                  )}
                </p>
                <dl className="m-0 mt-5 grid grid-cols-2 gap-2">
                  <Stat label="Market cap" value={market.marketCapUsd ? usdShort(market.marketCapUsd) : null} />
                  <Stat label="Holders" value={(token?.holders?.count ?? market.holders)?.toLocaleString("en-US") ?? null} />
                </dl>
                <p className="mt-4 text-small text-muted-foreground">Price from Jupiter, read {readTime(market.readAt)}</p>
              </>
            ) : (
              <p className="mt-6 text-body text-muted-foreground">
                The live price didn&apos;t load just now. It is on{" "}
                <a href={TOKEN_LINKS.dexscreener} target="_blank" rel="noopener noreferrer" className="font-medium text-foreground underline underline-offset-2">
                  DEX Screener
                </a>
                .
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

function Stat({ label, value }: { label: string; value: string | null }) {
  if (!value) return null
  return (
    <div className="rounded-field bg-plate px-3 py-3 sm:px-4">
      <dt className="whitespace-nowrap text-small text-muted-foreground">{label}</dt>
      <dd className="m-0 mt-1 text-title font-semibold tabular-nums">{value}</dd>
    </div>
  )
}

// A section's heading on the left and its body on the right, as Gloam's /token sets every section from 1024px
function Split({
  id,
  eyebrow,
  title,
  intro,
  children,
  className,
}: {
  id: string
  eyebrow: string
  title: React.ReactNode
  intro?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={cn("reveal site-frame grid scroll-mt-24 grid-cols-1 gap-x-16 gap-y-8 pt-20 md:pt-28 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,2fr)]", className)}
    >
      <div className="min-w-0">
        <span className="eyebrow">{eyebrow}</span>
        <h2 id={`${id}-title`} className="mt-3 text-balance font-display text-display-sm font-semibold md:text-display">
          {title}
        </h2>
        {intro && <div className="mt-4 max-w-[440px] text-body text-muted-foreground">{intro}</div>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  )
}

// Gloam's "Built to last": four facts, each under a rule. Here every one is read from the chain or fixed by it.
function Facts({ token }: { token: HermesToken | null }) {
  const chain = token?.chain
  const facts: { value: string; body: React.ReactNode }[] = []
  if (chain) {
    facts.push({
      value: Math.round(chain.supply).toLocaleString("en-US"),
      body: chain.mintAuthority
        ? `Supply. A mint authority can still make more: ${shortAddress(chain.mintAuthority)}.`
        : "Supply. The mint has no mint authority, so no one can make more.",
    })
    facts.push(
      chain.freezeAuthority
        ? { value: "Freeze authority", body: `An authority can freeze holders' accounts: ${shortAddress(chain.freezeAuthority)}.` }
        : { value: "No freeze", body: `The mint has no freeze authority, so no one can freeze your ${SYMBOL}.` },
    )
  }
  facts.push({
    value: "No presale",
    body: (
      <>
        All {TOKEN_LAUNCH_SUPPLY.toLocaleString("en-US")} started in Bags&apos;s launch pool.{" "}
        <a href={TOKEN_LINKS.launchTx} target="_blank" rel="noopener noreferrer" className="whitespace-nowrap font-medium text-foreground underline underline-offset-2">
          See the launch ↗
        </a>
      </>
    ),
  })
  facts.push({
    value: "Solana",
    body: `An SPL token${chain ? ` with ${chain.decimals} decimals` : ""}, launched on Bags on ${LAUNCH_DAY}.`,
  })

  return (
    <Split
      id="facts"
      eyebrow="The token"
      title="Built to check"
      intro={
        <>
          <p className="m-0">Each fact here is read from the Solana chain, so you can check it on Solscan yourself.</p>
          <nav aria-label="On this page" className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-small">
            {[
              ["#market", "Market"],
              ["#holders", "Holders"],
              ["#get", "How to get it"],
              ["#contract", "Contract"],
              ["#questions", "Questions"],
            ].map(([href, label]) => (
              <a key={href} href={href} className="py-1 text-foreground underline decoration-hairline underline-offset-4 transition-colors duration-150 hover:decoration-current">
                {label}
              </a>
            ))}
          </nav>
        </>
      }
    >
      <dl className="m-0 grid grid-cols-1 gap-x-10 gap-y-8 sm:grid-cols-2">
        {facts.map((fact) => (
          <div key={fact.value} className="border-t border-frame pt-5">
            <dt className="text-heading font-semibold tabular-nums">{fact.value}</dt>
            <dd className="m-0 mt-2 text-body text-muted-foreground">{fact.body}</dd>
          </div>
        ))}
      </dl>
    </Split>
  )
}

// The market today: Jupiter's numbers and where it trades, from DEX Screener
function Market({ token }: { token: HermesToken | null }) {
  const market = token?.market
  const pools = token?.pools
  if (!market && !pools) return null
  const onCurve = market ? !market.graduatedAt : pools?.some((pool) => dexName(pool.dex) === "Bags launch curve")
  const stats: { label: string; value: string | null }[] = market
    ? [
        { label: "Price", value: market.priceUsd ? usdPrice(market.priceUsd) : null },
        { label: "Market cap", value: market.marketCapUsd ? usdShort(market.marketCapUsd) : null },
        { label: "Volume, 24h", value: market.volume24hUsd !== null ? usdShort(market.volume24hUsd) : null },
        { label: "Buys / sells, 24h", value: market.buys24h !== null && market.sells24h !== null ? `${market.buys24h} / ${market.sells24h}` : null },
      ]
    : []
  const shown = stats.filter((stat) => stat.value)

  return (
    <Split
      id="market"
      eyebrow="Market"
      title={`${SYMBOL} today`}
      intro={
        <p className="m-0">
          {onCurve
            ? "It still trades on Bags's launch curve. When the curve fills, Bags moves it to an open Meteora pool."
            : "It graduated from Bags's launch curve and trades in an open Meteora pool."}
        </p>
      }
    >
      {shown.length > 0 && (
        <dl className="m-0 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {shown.map((stat, index) => (
            <div key={stat.label} className={cn("rounded-field bg-plate px-4 py-4", index === 0 && "col-span-2 sm:col-span-1")}>
              <dt className="text-small text-muted-foreground">{stat.label}</dt>
              <dd className="m-0 mt-1 text-title font-semibold tabular-nums">{stat.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {pools && <Pools pools={pools} className={shown.length > 0 ? "mt-8" : undefined} />}
      <p className="mt-4 text-small text-muted-foreground">
        <LiveDot className="mr-2 inline-flex align-middle" />
        {market && `Price, volume and trades from Jupiter, read ${readTime(market.readAt)}. `}
        {pools && "Pools from DEX Screener."}
      </p>
    </Split>
  )
}

function Pools({ pools, className }: { pools: TokenPool[]; className?: string }) {
  return (
    <div className={className}>
      <h3 className="label-caps">Where it trades</h3>
      <ul className="m-0 mt-3 list-none border-b border-frame p-0">
        {pools.map((pool) => (
          <li key={pool.address} className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-frame py-4">
            <span className="min-w-0 flex-1">
              <span className="block text-body font-semibold">{dexName(pool.dex)}</span>
              <span className="block text-small text-muted-foreground">
                {SYMBOL} / {pool.quote} · {shortAddress(pool.address)}
                {pool.liquidityUsd ? ` · ${usdShort(pool.liquidityUsd)} deep` : ""}
              </span>
            </span>
            <a href={pool.url} target="_blank" rel="noopener noreferrer" className="btn-soft pill-36 whitespace-nowrap text-small">
              <span>Chart</span>
              <ArrowUpRight className="size-4" aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}

// Gloam's "What it does" lists the token's jobs. $HERMES has two (owner's calls): it pays for the Hermes API, keys and
// per-call, at the same price in dollars as USDC (21 Dec 2026), and Hermes's fees and API payments buy it back and burn
// it (23 Dec 2026). This says that, what it isn't, and nothing that isn't true today.
function WhatItIs() {
  const rows = [
    {
      title: "Hermes's token",
      body: `Hermes launched ${SYMBOL} on Bags as its token on Solana. Its address is in every footer of hermesagg.xyz and in Hermes for Android, so you can always check it.`,
    },
    {
      title: "Pays for the Hermes API",
      body: `Developers and AI agents can pay for the Hermes API in ${SYMBOL}: a paid key, or each call with x402, at the same price in dollars as USDC.`,
    },
    {
      title: "Bought back and burned",
      body: `Hermes's fees and API payments buy ${SYMBOL} on the open market and burn it. Hermes charges no fee today, so buybacks start with what the API earns. Every burn is listed here with its transaction.`,
    },
    {
      title: "No share in Hermes",
      body: "Holding it gives no right to Hermes's fees, revenue or profits, and Hermes pays nothing to holders. A buyback buys on the market; it is not a payout.",
    },
    {
      title: "Not needed to use Hermes",
      body: "Every route, quote, deposit and withdrawal on Hermes works without it. You deposit SOL, USDC or JupUSD from your own wallet.",
    },
    {
      title: "Not a yield route",
      body: `Hermes doesn't list ${SYMBOL} as a route or give it a Safety Score. Holding it earns nothing by itself.`,
    },
  ]
  return (
    <section aria-labelledby="what-title" className="reveal site-frame pt-20 md:pt-28">
      <div className="rounded-panel bg-card px-5 py-10 md:px-10 md:py-14 lg:px-16">
        <span className="eyebrow">What it is</span>
        <h2 id="what-title" className="mt-3 text-balance font-display text-display-sm font-semibold md:text-display">
          What {SYMBOL} is, and isn&apos;t
        </h2>
        <dl className="m-0 mt-8 overflow-hidden rounded-card bg-background md:mt-10">
          {rows.map((row, index) => (
            <div
              key={row.title}
              className={cn(
                "grid grid-cols-1 gap-x-10 gap-y-2 px-5 py-5 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)] md:px-7 md:py-6",
                index > 0 && "border-t border-hairline",
              )}
            >
              <dt className="text-body font-semibold">{row.title}</dt>
              <dd className="m-0 max-w-[640px] text-body text-muted-foreground">{row.body}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}

// Every account that holds $HERMES, read from the chain and merged by owner, the pools named
function Holders({ holders }: { holders: NonNullable<HermesToken["holders"]> }) {
  const largestWallet = holders.top.find((holder) => holder.kind === "wallet")
  return (
    <Split
      id="holders"
      eyebrow="Holders"
      title="Who holds it"
      intro={
        <p className="m-0">
          Every account that holds {SYMBOL}, read from the chain and merged by owner. The launch pool holds what no one has bought yet.
        </p>
      }
    >
      <dl className="m-0 grid grid-cols-2 gap-2 lg:grid-cols-3">
        <div className="rounded-field bg-plate px-4 py-4">
          <dt className="text-small text-muted-foreground">Holders</dt>
          <dd className="m-0 mt-1 text-title font-semibold tabular-nums">{holders.count.toLocaleString("en-US")}</dd>
        </div>
        {holders.inPools > 0 && (
          <div className="rounded-field bg-plate px-4 py-4">
            <dt className="text-small text-muted-foreground">In pools</dt>
            <dd className="m-0 mt-1 text-title font-semibold tabular-nums">{percent(holders.inPools)}</dd>
          </div>
        )}
        {largestWallet && (
          <div className="rounded-field bg-plate px-4 py-4">
            <dt className="text-small text-muted-foreground">Largest wallet</dt>
            <dd className="m-0 mt-1 text-title font-semibold tabular-nums">{percent(largestWallet.share)}</dd>
          </div>
        )}
      </dl>

      <h3 className="label-caps mt-8">The largest {holders.top.length}</h3>
      <ol className="m-0 mt-3 list-none border-b border-frame p-0">
        {holders.top.map((holder) => (
          <li key={holder.owner} className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-x-3 border-t border-frame py-3 sm:grid-cols-[32px_minmax(0,1fr)_96px_minmax(0,160px)] sm:gap-x-5">
            <span className="text-small tabular-nums text-muted-foreground">{holder.rank}</span>
            <span className="min-w-0">
              <span className="block truncate text-body font-medium">{holder.name ?? HOLDER_LABELS[holder.kind]}</span>
              <a
                href={solscanAccount(holder.owner)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-small tabular-nums text-muted-foreground underline decoration-hairline underline-offset-2 transition-colors duration-150 hover:text-foreground"
              >
                {shortAddress(holder.owner)}
                <span className="sr-only"> on Solscan</span>
              </a>
            </span>
            <span className="hidden text-right text-small tabular-nums text-muted-foreground sm:block">{tokens(holder.amount)}</span>
            <span className="flex items-center justify-end gap-3">
              <span className="hidden h-1.5 w-full max-w-[96px] overflow-hidden rounded-full bg-plate sm:block" aria-hidden="true">
                <span className="block h-full rounded-full bg-gilt" style={{ width: `${Math.max(2, holder.share * 100)}%` }} />
              </span>
              <span className="w-14 text-right text-body font-semibold tabular-nums">{percent(holder.share)}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-small text-muted-foreground">Read from the chain {readTime(holders.readAt)}. Shares are of the whole supply.</p>
    </Split>
  )
}

// Burns, only once the burn wallet has burned $HERMES: each with its transaction, as Gloam lists every round
function Burns({ burns }: { burns: NonNullable<HermesToken["burns"]> }) {
  return (
    <Split id="burns" eyebrow="Burns" title="Burned for good" intro={<p className="m-0">Every burn from Hermes&apos;s burn wallet, read from the chain.</p>}>
      <div className="border-t border-frame pt-5">
        <p className="text-small text-muted-foreground">Burned so far</p>
        <p className="mt-1 text-heading font-semibold tabular-nums">
          {burns.total.toLocaleString("en-US", { maximumFractionDigits: 9 })} {SYMBOL}
        </p>
      </div>
      <h3 className="label-caps mt-8">Burn wallet</h3>
      <AddressBox address={burns.wallet} label="the burn wallet's address" className="mt-3" />
      <ul className="m-0 mt-6 list-none border-b border-frame p-0">
        {burns.records.map((burn) => (
          <li key={burn.signature} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-frame py-3">
            <span className="text-body font-medium tabular-nums">
              {burn.amount.toLocaleString("en-US", { maximumFractionDigits: 9 })} {SYMBOL}
            </span>
            <span className="flex items-center gap-4 text-small text-muted-foreground">
              {burn.at && <span>{new Date(burn.at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}</span>}
              <a href={solscanTx(burn.signature)} target="_blank" rel="noopener noreferrer" className="font-medium text-foreground underline underline-offset-2">
                Transaction ↗
              </a>
            </span>
          </li>
        ))}
      </ul>
    </Split>
  )
}

function HowToGet() {
  const steps = [
    {
      n: "01",
      title: "Have SOL in a Solana wallet",
      body: "Phantom, Solflare, Backpack or any Solana wallet. You pay for $HERMES in SOL, plus a small network fee.",
    },
    {
      n: "02",
      title: "Buy it on Bags",
      body: `${SYMBOL} launched on Bags, and its pool is there. Jupiter and other Solana swaps route to the same pool.`,
    },
    {
      n: "03",
      title: "Check the address",
      body: (
        <>
          Copy it from{" "}
          <a href="#contract" className="font-medium text-foreground underline underline-offset-2">
            below
          </a>{" "}
          or from @Hermes_agg on X. Anything else calling itself {SYMBOL} is not Hermes&apos;s.
        </>
      ),
    },
  ]
  const links = [
    { href: TOKEN_LINKS.bags, label: "Bags" },
    { href: TOKEN_LINKS.jupiter, label: "Jupiter" },
    { href: TOKEN_LINKS.dexscreener, label: "DEX Screener" },
    { href: TOKEN_LINKS.solscan, label: "Solscan" },
  ]
  return (
    <Split id="get" eyebrow="How to get it" title={<>How to get {SYMBOL}</>}>
      <ol className="m-0 list-none border-b border-frame p-0">
        {steps.map((step) => (
          <li key={step.n} className="grid grid-cols-[36px_minmax(0,1fr)] gap-x-4 border-t border-frame py-6 md:grid-cols-[44px_minmax(0,1fr)]">
            <span className="pt-0.5 text-small tabular-nums text-muted-foreground">{step.n}</span>
            <span className="min-w-0">
              <span className="block text-lead font-semibold">{step.title}</span>
              <span className="mt-2 block max-w-[620px] text-body text-muted-foreground">{step.body}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-body font-medium">
        {links.map((link) => (
          <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 py-1 underline-offset-4 hover:underline">
            {link.label}
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </a>
        ))}
      </p>
    </Split>
  )
}

// Gloam's dark "Check it yourself" panel: a Night plaque whatever the theme (framed in gilt, so it stands apart on the
// Night page too), the address to copy and the mint's facts
function Contract({ token }: { token: HermesToken | null }) {
  const chain = token?.chain
  const rows: [string, string][] = [
    ["Network", "Solana mainnet"],
    ["Standard", chain ? `SPL Token${chain.program === "token-2022" ? " 2022" : ""}, ${chain.decimals} decimals` : "SPL Token"],
  ]
  if (chain) {
    rows.push(["Supply", exactSupply(chain.supplyRaw, chain.decimals)])
    rows.push(["Mint authority", chain.mintAuthority ?? "None"])
    rows.push(["Freeze authority", chain.freezeAuthority ?? "None"])
  }
  rows.push(["Launched", `${LAUNCH_DAY}, on Bags`])
  return (
    <section id="contract" aria-labelledby="contract-title" className="reveal site-frame scroll-mt-24 pt-20 md:pt-28">
      <div className="dark plaque text-foreground">
        <div className="plaque-inner grid grid-cols-1 gap-x-16 gap-y-8 px-5 py-10 md:px-10 md:py-14 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.6fr)] lg:px-16">
          <div className="min-w-0">
            <span className="eyebrow">Contract</span>
            <h2 id="contract-title" className="mt-3 text-balance font-display text-display-sm font-semibold md:text-display">
              Check it yourself
            </h2>
            <p className="mt-4 max-w-[420px] text-body text-muted-foreground">
              Always copy the address from here or from @Hermes_agg on X. Anything else calling itself {SYMBOL} is not Hermes&apos;s.
            </p>
          </div>
          <div className="min-w-0">
            <AddressBox address={HERMES_TOKEN.mint} label={`the ${SYMBOL} token address`} />
            <dl className="m-0 mt-6 border-b border-hairline">
              {rows.map(([label, value]) => (
                <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-t border-hairline py-4">
                  <dt className="text-body font-medium">{label}</dt>
                  <dd className="m-0 min-w-0 text-right text-body tabular-nums text-muted-foreground [overflow-wrap:anywhere]">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-body font-medium">
              <a href={TOKEN_LINKS.solscan} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 py-1 underline-offset-4 hover:underline">
                View on Solscan
                <ArrowUpRight className="size-4" aria-hidden="true" />
              </a>
              <a href={TOKEN_LINKS.launchTx} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 py-1 underline-offset-4 hover:underline">
                The launch transaction
                <ArrowUpRight className="size-4" aria-hidden="true" />
              </a>
              <a href={TOKEN_LINKS.bags} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 py-1 underline-offset-4 hover:underline">
                Trade on Bags
                <ArrowUpRight className="size-4" aria-hidden="true" />
              </a>
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}

function Questions() {
  return (
    <section id="questions" aria-labelledby="questions-title" className="reveal site-frame grid scroll-mt-24 grid-cols-1 gap-x-16 gap-y-6 pt-20 md:pt-28 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,2fr)]">
      <div className="min-w-0">
        <span className="eyebrow">Questions</span>
        <h2 id="questions-title" className="mt-3 font-display text-display-sm font-semibold md:text-display">
          What holders ask
        </h2>
        <p className="mt-4 text-body text-muted-foreground">
          About Hermes itself, see{" "}
          <Link href="/docs" className="font-medium text-foreground underline underline-offset-2">
            Docs
          </Link>
          .
        </p>
      </div>
      <Accordion type="single" collapsible defaultValue="item-0" className="min-w-0 border-b border-frame">
        {FAQS.map((faq, index) => (
          <AccordionItem key={faq.question} value={`item-${index}`} className="border-b-0 border-t border-frame">
            <AccordionTrigger className="py-4 font-display text-title font-bold text-foreground md:py-5 md:text-heading">{faq.question}</AccordionTrigger>
            <AccordionContent className="max-w-[760px] pb-6 pr-10 text-body text-muted-foreground [overflow-wrap:anywhere]">{faq.answer}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  )
}

