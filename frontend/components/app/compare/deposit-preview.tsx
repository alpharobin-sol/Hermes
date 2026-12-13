"use client"

import type React from "react"
import { useState } from "react"
import Image from "next/image"
import { ArrowLeft } from "lucide-react"

import { cn } from "@/lib/utils"
import { IS_DEVNET } from "@/lib/network"
import type { YieldRoute } from "@/lib/api/yield-api"
import { exitStat } from "@/lib/route-copy"
import { HORIZONS, type Horizon, type LiveQuotes } from "../live-quotes"
import { Medallion, formatApy } from "../rate-board"
import { AmountMessages, PrimaryAction, RouteNotes, isOverCap, type BalanceIssue } from "../deposit-panel"
import { RouteAlertToggle } from "../alerts"
import { RouteTypeButton, RouteTypeExplainer } from "../route-type"
import { SplitAction, SplitCard, SplitMessages, type SplitState } from "../split"
import { PayMessages, PayWithPicker, type PayWithState } from "../pay-with"
import { formatTokenAmount, type Token } from "../tokens"
import { AmountField } from "./query-bar"
import { NetText, formatShare, projectedNet } from "./figures"

// The picked route as a deposit: what goes in, what comes back, every cost by name, how many times the wallet asks,
// then the one button. On a laptop it sits beside the list and stays in view; on a phone it is the route step, with
// the amount box of its own so nobody has to go back to change it. Nothing here signs: the review does that.

export function DepositPreview({
  token,
  route,
  ratesStatus,
  amount,
  onAmount,
  numericAmount,
  isConnected,
  balanceKnown,
  spendable,
  balanceIssue,
  solShort,
  onQuickAmount,
  isQuickActive,
  live,
  horizon,
  split,
  payWith,
  onConnect,
  onReview,
  onBack,
  className,
}: {
  token: Token
  route: YieldRoute | null
  ratesStatus: "loading" | "error" | "ready"
  amount: string
  onAmount: (value: string) => void
  numericAmount: number
  isConnected: boolean
  balanceKnown: boolean
  spendable: number
  balanceIssue: BalanceIssue
  solShort: number | null
  onQuickAmount: (pct: string) => void
  isQuickActive: (pct: string) => boolean
  live: LiveQuotes
  horizon: Horizon
  split: SplitState
  payWith?: PayWithState
  onConnect: () => void
  onReview: () => void
  onBack: () => void // phones: back to the list
  className?: string
}) {
  const splitting = split.on
  const paying = !splitting && !!payWith?.pay
  const balanceOf = paying ? payWith!.pay! : token
  const overCap = splitting ? split.overCap : isOverCap(route, numericAmount)
  const [explainType, setExplainType] = useState(false)

  return (
    <aside aria-label="Deposit preview" className={cn("panel min-w-0", className)}>
      <div className="flex flex-col gap-5 p-4 md:p-5">
        {/* Phones: the way back to the list, which Back in the browser also takes */}
        <button
          type="button"
          onClick={onBack}
          className="-ms-1.5 -mt-1 inline-flex w-fit items-center gap-1.5 rounded-row px-1.5 py-1 text-small font-medium text-muted-foreground transition-colors hover:text-foreground lg:hidden"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          All {token.symbol} routes
        </button>

        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-title font-semibold">{splitting ? "Split preview" : "Deposit preview"}</h2>
          {route && !splitting && (
            <a href="#route-details" className="hidden text-small font-medium text-teal underline-offset-2 hover:underline lg:inline">
              Route details
            </a>
          )}
        </div>

        {IS_DEVNET && (
          <p className="rounded-row bg-secondary px-3 py-2 text-small">
            Devnet: deposits use test SOL (faucet.solana.com). APYs shown are mainnet rates for reference.
          </p>
        )}

        {/* The route: what it is and what it pays today */}
        {splitting ? (
          <SplitCard split={split} token={token.symbol} />
        ) : route ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <Medallion route={route} className="size-11" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-lead font-semibold">{route.name}</span>
                <span className="text-small text-muted-foreground">
                  <RouteTypeButton route={route} open={explainType} onToggle={() => setExplainType((open) => !open)} />
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end">
                <span className="figure text-title font-semibold">{formatApy(route)}</span>
                <span className="text-micro text-muted-foreground">current APY</span>
              </span>
            </div>
            {explainType && <RouteTypeExplainer route={route} className="bg-plate" />}
          </div>
        ) : (
          <p className="rounded-field bg-plate px-4 py-6 text-center text-body text-muted-foreground">
            {ratesStatus === "loading" ? "Reading live rates" : ratesStatus === "error" ? "Rates unavailable" : "Pick a route to preview it."}
          </p>
        )}

        {/* Phones: the amount box comes along, the token fixed to the route's */}
        <AmountField
          id="preview-amount"
          label="You deposit"
          amount={amount}
          onAmount={onAmount}
          invalid={!!balanceIssue || overCap}
          tokenSlot={
            <span className="pill pill-40 shrink-0 bg-card text-body font-semibold">
              <Image src={token.icon} alt="" width={24} height={24} className="pill-icon" />
              <span>{token.symbol}</span>
            </span>
          }
          balanceOf={balanceOf}
          isConnected={isConnected}
          balanceKnown={balanceKnown}
          onQuickAmount={onQuickAmount}
          isQuickActive={isQuickActive}
          className="lg:hidden"
        />

        {payWith && route && !splitting && <PayWithPicker state={payWith} token={token.symbol} route={route} />}

        {splitting ? (
          <SplitMessages split={split} token={token} spendable={spendable} balanceIssue={balanceIssue} solShort={solShort} />
        ) : paying ? (
          <>
            <PayMessages state={payWith!} balanceIssue={balanceIssue} solShort={solShort} />
            <AmountMessages token={token} spendable={spendable} balanceIssue={null} solShort={null} route={route} overCap={overCap} />
          </>
        ) : (
          <AmountMessages
            token={token}
            spendable={spendable}
            balanceIssue={balanceIssue}
            solShort={solShort}
            route={route}
            overCap={overCap}
            atMax={isQuickActive("Max")}
          />
        )}

        {route && !splitting && (
          <PreviewFacts route={route} amount={numericAmount} live={live} horizon={horizon} payWith={paying ? payWith! : undefined} />
        )}
        {splitting && <SplitFacts split={split} />}

        {route && !splitting && <RouteNotes route={route} />}

        {splitting ? (
          <SplitAction
            split={split}
            token={token.symbol}
            isConnected={isConnected}
            numericAmount={numericAmount}
            balanceIssue={balanceIssue}
            onConnect={onConnect}
            onReview={onReview}
          />
        ) : (
          <PrimaryAction
            route={route}
            ratesStatus={ratesStatus}
            token={token.symbol}
            isConnected={isConnected}
            numericAmount={numericAmount}
            balanceIssue={balanceIssue}
            overCap={overCap}
            onConnect={onConnect}
            onReview={onReview}
          />
        )}

        <p className="-mt-2 text-center text-small text-muted-foreground">
          {isConnected ? "Nothing is sent until you approve it in your wallet." : "Comparing needs no wallet. Depositing does."}
        </p>

        {route?.deposit && !splitting && <RouteAlertToggle route={route} />}
      </div>
    </aside>
  )
}

function Fact({
  label,
  children,
  tone,
  note,
  className,
}: {
  label: string
  children: React.ReactNode
  tone?: "warning" | "muted"
  note?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn("flex flex-col gap-0.5 py-2.5 first:pt-0 last:pb-0", className)}>
      <div className="flex items-baseline justify-between gap-4">
        <dt className="shrink-0 text-small text-muted-foreground">{label}</dt>
        <dd className={cn("m-0 text-right text-small font-medium", tone === "warning" && "text-warning", tone === "muted" && "text-muted-foreground")}>
          {children}
        </dd>
      </div>
      {note && <dd className="m-0 text-micro text-muted-foreground">{note}</dd>}
    </div>
  )
}

// One route's deposit, line by line. Every figure is today's: the review quotes again before anything is signed.
function PreviewFacts({
  route,
  amount,
  live,
  horizon,
  payWith,
}: {
  route: YieldRoute
  amount: number
  live: LiveQuotes
  horizon: Horizon
  payWith?: PayWithState // paying with another token
}) {
  const routeQuote = live.byRoute[route.id]
  const quote = routeQuote?.quote ?? null
  const exit = exitStat(route)
  const net = projectedNet(route, amount, routeQuote, horizon)
  const horizonLong = HORIZONS.find((h) => h.value === horizon)!.long
  const hasAmount = amount > 0
  const approvals = payWith?.steps === 2 ? 2 : 1
  const entry = routeQuote?.entryCost ?? null

  // What comes back: the live quote, or why there isn't one yet. Never a blank or a zero.
  const receive: { text: React.ReactNode; tone?: "warning" | "muted" } = !route.deposit
    ? { text: `In ${route.name}'s own app`, tone: "muted" }
    : !hasAmount
      ? { text: "Enter an amount", tone: "muted" }
      : quote
        ? { text: quote.position ? `${formatTokenAmount(Number(quote.outAmount), quote.outputToken.symbol)} ${quote.outputToken.symbol} in ${quote.position}` : `≈ ${Number(quote.outAmount).toLocaleString(undefined, { maximumFractionDigits: 6 })} ${quote.outputToken.symbol}` }
        : routeQuote?.error
          ? { text: "No quote right now", tone: "warning" }
          : { text: "Quoting", tone: "muted" }

  return (
    <div className="flex flex-col gap-3 rounded-field border border-border bg-plate p-4">
      <dl className="m-0 flex flex-col divide-y divide-row-line">
        {/* Phones have the amount box right above */}
        <Fact label="You deposit" className="max-lg:hidden">
          {hasAmount ? (
            <span className="figure">
              {formatTokenAmount(amount, route.token)} {route.token}
            </span>
          ) : (
            <span className="text-muted-foreground">Enter an amount</span>
          )}
        </Fact>
        {payWith?.pay && (
          <Fact
            label="You pay"
            note={payWith.estimate.status === "error" ? `No ${payWith.pay.symbol} price right now. The review prices it again.` : "An estimate from Jupiter, priced again in the review."}
          >
            {payWith.estimate.status === "ready" && payWith.estimate.amount !== null ? (
              <span className="figure">
                ≈ {formatTokenAmount(payWith.estimate.amount, payWith.pay.symbol)} {payWith.pay.symbol}
              </span>
            ) : payWith.estimate.status === "loading" ? (
              <span className="text-muted-foreground">Pricing</span>
            ) : (
              <span className="text-warning">No price</span>
            )}
          </Fact>
        )}
      </dl>
      <dl className="m-0 flex flex-col divide-y divide-row-line border-t border-hairline pt-3">
        <Fact label="You receive" tone={receive.tone} note={routeQuote?.error && !quote ? routeQuote.error : undefined}>
          {receive.text}
        </Fact>
        {route.deposit && hasAmount && quote && (
          <Fact label="Entry cost" note={quote.method === "jupiter-swap" ? `Price impact ${quote.priceImpactPct < 0.01 ? "under 0.01" : quote.priceImpactPct.toFixed(2)}%` : undefined}>
            {entry === null ? "Not known" : Math.abs(entry) < 0.00005 ? "None" : entry < 0 ? `${formatShare(-entry)} in your favour` : `${(entry * 100).toFixed(2)}%`}
          </Fact>
        )}
        <Fact
          label={`Projected net, ${horizonLong}`}
          note={net.kind === "rate" ? "On any amount, exit cost taken off. Enter an amount for the entry cost." : net.kind === "amount" && !net.entryKnown ? "Entry cost still quoting." : "At today's APY, after entry and exit costs. Not a promise."}
          tone={net.kind === "no-quote" ? "warning" : undefined}
        >
          <NetText figure={net} token={route.token} />
        </Fact>
        <Fact label="Exit" note={exit?.label}>
          {exit ? <span className="figure">{exit.value}</span> : <span className="text-muted-foreground">Not read yet</span>}
        </Fact>
        <Fact label="Hermes fee">None</Fact>
        <Fact
          label="Network costs"
          note={
            route.category === "lending"
              ? "A first deposit into a lending reserve also pays one-time account rent, shown in the review."
              : quote?.jitoTipSol
                ? `Includes a ${quote.jitoTipSol.toLocaleString(undefined, { maximumSignificantDigits: 2 })} SOL Jito tip for the swap.`
                : undefined
          }
        >
          Paid in SOL, shown in your wallet
        </Fact>
        <Fact label="Wallet approvals" note={approvals === 2 ? "The swap, then the deposit once the swap lands." : undefined}>
          {approvals}
        </Fact>
        {route.deposit === "beta" && !IS_DEVNET && route.depositCap != null && (
          <Fact label="Limit while in beta">
            <span className="figure">
              {route.depositCap.toLocaleString()} {route.token}
            </span>{" "}
            per deposit
          </Fact>
        )}
      </dl>
    </div>
  )
}

// A split's approvals and costs, under the parts the split card lists
function SplitFacts({ split }: { split: SplitState }) {
  return (
    <dl className="m-0 flex flex-col divide-y divide-row-line rounded-field border border-border bg-plate p-4">
      <Fact label="Hermes fee">None</Fact>
      <Fact label="Network costs">Paid in SOL, per part</Fact>
      <Fact label="Wallet approvals" note="Wallets that can't sign several transactions at once ask once per part.">
        1 for all {split.routes.length} parts
      </Fact>
      {split.cap != null && !IS_DEVNET && (
        <Fact label="Limit while in beta">
          <span className="figure">{split.cap.toLocaleString()}</span> in all
        </Fact>
      )}
    </dl>
  )
}
