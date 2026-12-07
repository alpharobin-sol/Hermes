"use client"

import type React from "react"

import type { YieldRoute } from "@/lib/api/yield-api"
import { Medallion, typeLabel } from "./rate-board"
import { Notice, Row, SeamArrow } from "./deposit-dialog"
import { QuoteStatus, ReviewTerms, type QuoteState } from "./review-terms"

// Made-up routes and quotes, labelled as such on screen. Nothing here reaches a wallet or the API.
const NOW = Date.now()

const STAKING: YieldRoute = {
  id: "fixture-staking",
  protocol: "fixture",
  name: "Example Stake Pool",
  category: "liquid-staking",
  token: "SOL",
  receipt: "exSOL",
  apy: 0.0712,
  tvl: 410_000_000,
  risk: "low",
  safety: { score: 91, parts: [] },
  website: "https://example.com",
  source: "Fixture",
  updatedAt: new Date(NOW).toISOString(),
  deposit: "beta",
  depositCap: 50,
  exitCost: 0.0011,
  payWith: { steps: 1, solReserve: 0.01 },
}

const LENDING: YieldRoute = {
  ...STAKING,
  id: "fixture-lending",
  name: "Example Lending Reserve",
  category: "lending",
  token: "USDC",
  receipt: null,
  apy: 0.0644,
  safety: { score: 84, parts: [] },
  depositCap: 5_000,
  exitCost: 0,
  utilization: 0.71,
  withdrawable: 0.29,
  payWith: { steps: 2, solReserve: 0.012 },
}

function Frame({ title, caption, route, children }: { title: string; caption: string; route: YieldRoute; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <div>
        <h2 className="text-title font-semibold">{title}</h2>
        <p className="text-small text-muted-foreground">{caption}</p>
      </div>
      <div className="rounded-card border border-gilt bg-card p-1 shadow-dialog">
        <div className="plaque-inner">
          <div className="flex items-start gap-3 border-b border-hairline p-5 pb-3.5">
            <Medallion route={route} className="size-11 text-lead" />
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="text-heading font-semibold">Deposit into {route.name}</p>
              <p className="text-small text-muted-foreground">{typeLabel(route)}</p>
            </div>
          </div>
          <div className="flex flex-col gap-4 p-5">{children}</div>
        </div>
      </div>
    </section>
  )
}

function Amounts({ pay, receive, failed }: { pay: string; receive: string | null; failed?: boolean }) {
  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-1 rounded-field border border-border bg-background px-4 py-3.5">
        <span className="label-caps text-micro">You pay</span>
        <span className="text-heading font-semibold">{pay}</span>
      </div>
      <SeamArrow />
      <div className="flex flex-col gap-1 rounded-field border border-gilt bg-accent px-4 py-3.5">
        <span className="label-caps text-micro">You receive</span>
        {receive ? (
          <span className="text-heading font-semibold text-teal">{receive}</span>
        ) : (
          <span className={failed ? "text-body font-medium text-destructive" : "text-body text-muted-foreground"}>{failed ? "No quote" : "Getting a quote"}</span>
        )}
      </div>
    </div>
  )
}

const ready = (secondsOld: number, staleAfter: number): QuoteState => ({ kind: "ready", at: NOW - secondsOld * 1000, staleAfter })

export function ReviewFixtures() {
  const noop = () => {}
  return (
    <div className="app-frame flex flex-col gap-8 pb-16 pt-8">
      <div className="flex max-w-2xl flex-col gap-2">
        <span className="eyebrow">Fixtures · made-up data</span>
        <h1 className="text-display-sm font-semibold">Review states</h1>
        <p className="text-body text-muted-foreground">
          The deposit review with invented routes and quotes, built from the same parts as the live dialogs. Nothing here
          connects to a wallet or the API. Production builds don&apos;t serve this page.
        </p>
      </div>

      <div className="grid max-w-[952px] gap-8 md:grid-cols-2">
        <Frame title="One approval" caption="A direct deposit: one wallet approval signs it." route={STAKING}>
          <Amounts pay="10 SOL" receive="≈ 9.2481 exSOL" />
          <QuoteStatus state={ready(4, 120_000)} stale={false} seconds={4} onRefresh={noop} />
          <dl className="m-0 flex flex-col gap-2 text-small">
            <Row label="Rate">Example Stake Pool rate, no slippage</Row>
          </dl>
          <ReviewTerms route={STAKING} approvals={1} approvalsNote="One approval in your wallet signs every transaction this deposit needs." />
          <button type="button" className="btn-primary pill-52 w-full text-body">
            Confirm deposit
          </button>
        </Frame>

        <Frame title="Two approvals" caption="Paid with SOL into a USDC reserve: the swap, then the deposit." route={LENDING}>
          <Amounts pay="6.42 SOL" receive="≈ 1,000 USDC in Example Lending" />
          <QuoteStatus state={ready(9, 30_000)} stale={false} seconds={9} onRefresh={noop} />
          <dl className="m-0 flex flex-col gap-2 text-small">
            <Row label="Swap">Jupiter via Example AMM</Row>
            <Row label="Swap minimum">995.12 USDC</Row>
            <Row label="Price impact">0.04%</Row>
            <Row label="Slippage">0.50%</Row>
            <Row label="Rate">Variable, set by borrowing demand</Row>
          </dl>
          <ReviewTerms
            route={LENDING}
            approvals={2}
            approvalsNote="The swap first. Once it lands, Hermes builds the deposit and your wallet asks again."
            networkNote="Solana's fee and a priority fee for each step, shown in your wallet."
          />
          <button type="button" className="btn-primary pill-52 w-full text-body">
            Swap and deposit
          </button>
        </Frame>

        <Frame title="Stale quote" caption="A swap quote past 30 seconds: refreshed before it can be confirmed." route={STAKING}>
          <Amounts pay="10 SOL" receive="≈ 9.2481 exSOL" />
          <QuoteStatus state={ready(47, 30_000)} stale seconds={47} onRefresh={noop} />
          <ReviewTerms route={STAKING} approvals={1} />
          <button type="button" className="btn-primary pill-52 w-full text-body">
            Get a new quote
          </button>
        </Frame>

        <Frame title="Failed quote" caption="No quote: the figures say so and nothing can be confirmed." route={STAKING}>
          <Amounts pay="10 SOL" receive={null} failed />
          <QuoteStatus state={{ kind: "failed", reason: "Price impact is 1.42% for exSOL. Try a smaller amount or another route." }} stale={false} seconds={null} onRefresh={noop} />
          <ReviewTerms route={STAKING} approvals={1} />
          <Notice tone="plain">Nothing was sent. Your wallet hasn&apos;t been asked for anything.</Notice>
          <button type="button" disabled className="btn-primary pill-52 w-full text-body">
            No quote to confirm
          </button>
        </Frame>
      </div>
    </div>
  )
}
