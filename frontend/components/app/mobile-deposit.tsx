"use client"

import { forwardRef, useState } from "react"
import Image from "next/image"
import { Check, ChevronDown } from "lucide-react"

import { cn } from "@/lib/utils"
import { IS_DEVNET } from "@/lib/network"
import type { YieldRoute } from "@/lib/api/yield-api"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { Medallion, RouteRows, formatApy } from "./rate-board"
import { RouteDetail } from "./route-detail"
import { AmountMessages, PrimaryAction, QUICK_AMOUNTS, RouteNotes, isOverCap, type BalanceIssue } from "./deposit-panel"
import { formatTokenAmount, type Token } from "./tokens"
import {
  SafetyBreakdown,
  SortToggle,
  ViewToggle,
  bestApyRoute,
  listedRoutes,
  showAllLabel,
  type SortBy,
  type View,
} from "./safety"
import { RouteAlertToggle } from "./alerts"
import { RouteTypeButton, RouteTypeExplainer } from "./route-type"
import { HorizonToggle, LiveBadge, bestQuoteRoute, type Horizon, type LiveQuotes } from "./live-quotes"
import { SplitAction, SplitCard, SplitMessages, type SplitState } from "./split"
import { PayMessages, PayWithPicker, type PayWithState } from "./pay-with"
import { MatchChip, type MatchPrefs } from "./match"
import { track } from "@/lib/analytics"

interface MobileDepositProps {
  tokens: Token[]
  token: Token
  onToken: (symbol: string) => void
  amount: string
  onAmount: (value: string) => void
  numericAmount: number
  isConnected: boolean
  balanceKnown: boolean
  spendable: number
  balanceIssue: BalanceIssue
  solShort: number | null // the wallet's SOL, when a USDC or USDT deposit needs more for fees and rent
  onQuickAmount: (pct: string) => void
  isQuickActive: (pct: string) => boolean
  routes: YieldRoute[] // for the token, in the view, in sortBy order
  totalForToken: number
  sameToken: YieldRoute[] // every route for the token, for the APY's rank in the route's details
  view: View
  onView: (view: View) => void
  expanded: boolean // all routes in the view, not just the top three
  onExpandedChange: (expanded: boolean) => void
  sortBy: SortBy
  onSort: (sort: SortBy) => void
  match: MatchPrefs | null // the answers while Match sorts the list, in place of the view
  onChangeMatch: () => void
  route: YieldRoute | null
  onSelectRoute: (id: string) => void
  ratesStatus: "loading" | "error" | "ready"
  onConnect: () => void
  onReview: () => void
  live: LiveQuotes
  horizon: Horizon // what the figures count over once an amount is typed
  onHorizon: (horizon: Horizon) => void
  split?: SplitState // the Top rated split, when the token has two or more top rated routes
  payWith?: PayWithState // pay with another token than the route's own, when the route can
}

// Phones and tablets: one card, the way a swap app works. With an amount typed, every route shows in the card,
// by Safety Score or by what it earns, with its score and what it earns in a year. The rest is in the Why panel.
export const MobileDeposit = forwardRef<HTMLElement, MobileDepositProps>(function MobileDeposit(
  {
    tokens,
    token,
    onToken,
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
    routes,
    totalForToken,
    sameToken,
    view,
    onView,
    expanded,
    onExpandedChange,
    sortBy,
    onSort,
    match,
    onChangeMatch,
    route,
    onSelectRoute,
    ratesStatus,
    onConnect,
    onReview,
    live,
    horizon,
    onHorizon,
    split,
    payWith,
  },
  ref
) {
  const [tokenSheet, setTokenSheet] = useState(false)
  // The picked route in detail, the way a laptop shows it beside the list (a reader's ask, 9 Dec 2026: on a phone
  // there was no way to see a route's history, score parts or market). Opened from the Details arrow, kept open while
  // the amount changes or another route is picked.
  const [details, setDetails] = useState(false)
  const toggleDetails = () => {
    if (!details && route) track("protocol_detail_viewed", { route: route.id, part: "details" })
    setDetails(!details)
  }
  const splitting = !!split?.on
  // Paid with another token, the balance shown is that token's
  const paying = !splitting && !!payWith?.pay
  const balanceOf = paying ? payWith!.pay! : token
  const overCap = splitting ? split!.overCap : isOverCap(route, numericAmount)
  const showRoutes = numericAmount > 0 && ratesStatus === "ready"

  return (
    <section ref={ref} aria-label="Deposit" className="panel min-w-0 basis-full scroll-mt-20 lg:hidden">
      <div className="flex flex-col gap-2.5 p-3">
        {IS_DEVNET && (
          <p className="rounded-row bg-secondary px-3 py-2 text-small">
            Devnet: deposits use test SOL. APYs shown are mainnet rates for reference.
          </p>
        )}

        {/* What you deposit */}
        <div className="pill-field pill-44 border border-transparent bg-background [--field-gap:12px] focus-within:border-ink">
          {/* The token pill holds the corner below, so this line keeps the optical end on both sides */}
          <div className="flex items-center justify-between gap-3 pe-[var(--field-optical)]">
            <label htmlFor="mobile-amount" className="label-caps">
              You deposit
            </label>
            {isConnected && balanceKnown ? (
              <button type="button" onClick={() => onQuickAmount("Max")} className="text-small text-muted-foreground">
                Balance: <span className="font-medium text-foreground">{formatTokenAmount(balanceOf.balance, balanceOf.symbol)}</span>
                {paying && ` ${balanceOf.symbol}`}
              </button>
            ) : (
              <span className="text-small text-muted-foreground">{isConnected ? "Balance: loading" : "Balance: —"}</span>
            )}
          </div>
          <div className="mt-1.5 flex items-center gap-3">
            <input
              id="mobile-amount"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={amount}
              onChange={(e) => onAmount(e.target.value)}
              aria-invalid={!!balanceIssue || overCap}
              className="min-w-0 flex-1 bg-transparent p-0 text-display-sm font-semibold text-foreground outline-none"
            />
            <button
              type="button"
              onClick={() => tokens.length > 1 && setTokenSheet(true)}
              aria-label={tokens.length > 1 ? `${token.symbol}. Change token` : token.symbol}
              className="pill pill-44 shrink-0 bg-card text-body font-semibold"
            >
              <Image src={token.icon} alt="" width={28} height={28} className="pill-icon" />
              <span>{token.symbol}</span>
              {tokens.length > 1 && <ChevronDown className="size-4 text-muted-foreground" />}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {QUICK_AMOUNTS.map((pct) => (
            <button
              key={pct}
              type="button"
              disabled={!balanceKnown}
              onClick={() => onQuickAmount(pct)}
              className={cn(
                "pill pill-36 text-small font-medium disabled:text-placeholder",
                isQuickActive(pct) ? "bg-hairline text-foreground" : "bg-secondary text-muted-foreground"
              )}
            >
              {pct}
            </button>
          ))}
        </div>
        {payWith && route && !splitting && <PayWithPicker state={payWith} token={token.symbol} route={route} />}
        {splitting ? (
          <SplitMessages split={split!} token={token} spendable={spendable} balanceIssue={balanceIssue} solShort={solShort} />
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

        {splitting ? (
          <SplitCard split={split!} token={token.symbol} showHorizon />
        ) : showRoutes ? (
          <RouteChoices
            live={live}
            routes={routes}
            totalForToken={totalForToken}
            token={token.symbol}
            amount={numericAmount}
            selectedId={route?.id ?? null}
            onSelect={onSelectRoute}
            view={view}
            onView={onView}
            expanded={expanded}
            onExpandedChange={onExpandedChange}
            sortBy={sortBy}
            onSort={onSort}
            match={match}
            onChangeMatch={onChangeMatch}
            horizon={horizon}
            onHorizon={onHorizon}
          />
        ) : (
          <BestRoute
            route={route}
            routes={routes}
            totalForToken={totalForToken}
            token={token.symbol}
            ratesStatus={ratesStatus}
            onView={onView}
            match={match}
            onChangeMatch={onChangeMatch}
            details={details}
            onDetails={toggleDetails}
          />
        )}

        {/* With an amount the list takes the Into tile's place, so the picked route's Details arrow moves under it */}
        {route && !splitting && showRoutes && (
          <button
            type="button"
            onClick={toggleDetails}
            aria-expanded={details}
            aria-controls={DETAILS_ID}
            aria-label={`${details ? "Hide" : "Show"} ${route.name} in detail`}
            className="flex items-center gap-3 rounded-field bg-accent px-3.5 py-2.5 text-left"
          >
            <Medallion route={route} className="size-8 bg-card" />
            <span className="min-w-0 flex-1 truncate text-body font-semibold">{route.name}</span>
            <DetailsArrow open={details} />
          </button>
        )}

        {route && !splitting && details && (
          <RouteDetail id={DETAILS_ID} inCard route={route} sameToken={sameToken} split={null} loading={false} />
        )}

        {route && !splitting && <SafetyBreakdown route={route} />}

        {route?.deposit && !splitting && <RouteAlertToggle route={route} />}

        {route && !splitting && <RouteNotes route={route} />}

        {/* The button stays at the foot of the screen while the card is in view, so it is in reach with every route
            listed or the route's details open, and settles at the card's foot */}
        <div className="sticky bottom-0 z-10 -mx-3 -mb-3 flex flex-col gap-2.5 rounded-b-card bg-card px-3 pb-3 pt-2 before:pointer-events-none before:absolute before:inset-x-0 before:-top-3 before:h-3 before:bg-linear-to-t before:from-card before:to-transparent">
          {splitting ? (
            <SplitAction
              split={split!}
              token={token.symbol}
              isConnected={isConnected}
              numericAmount={numericAmount}
              balanceIssue={balanceIssue}
              onConnect={onConnect}
              onReview={onReview}
            />
          ) : (
            <>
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
              {/* The toolbar's Mainnet beta pill already says real funds. Only the cap needs saying here. */}
              {route?.deposit === "beta" && !IS_DEVNET && route.depositCap != null && (
                <p className="-mt-0.5 text-center text-small text-muted-foreground">
                  Max {route.depositCap.toLocaleString()} {route.token} per deposit
                </p>
              )}
            </>
          )}
        </div>
      </div>

      <TokenSheet
        open={tokenSheet}
        onOpenChange={setTokenSheet}
        tokens={tokens}
        selected={token.symbol}
        showBalances={isConnected}
        onPick={(symbol) => {
          onToken(symbol)
          setTokenSheet(false)
        }}
      />
    </section>
  )
})

const BEST_TAG =
  "pill pill-20 bg-ink-surface text-micro font-semibold text-ink"

const DETAILS_ID = "picked-route-details"

// The Details arrow: a word and a chevron that turns when the route's details open under it
function DetailsArrow({ open }: { open: boolean }) {
  return (
    <span className="pill pill-28 shrink-0 gap-1 bg-card text-small font-medium text-foreground">
      <span>Details</span>
      <ChevronDown className={cn("size-3.5 transition-transform duration-200", open && "rotate-180")} aria-hidden="true" />
    </span>
  )
}

// Before an amount: the best route, and a prompt to type one to compare them all
function BestRoute({
  route,
  routes,
  totalForToken,
  token,
  ratesStatus,
  onView,
  match,
  onChangeMatch,
  details,
  onDetails,
}: {
  route: YieldRoute | null
  routes: YieldRoute[]
  totalForToken: number
  token: string
  ratesStatus: "loading" | "error" | "ready"
  onView: (view: View) => void
  match: MatchPrefs | null
  onChangeMatch: () => void
  details: boolean
  onDetails: () => void
}) {
  const [explainType, setExplainType] = useState(false)
  // Teal marks the best route only, the way the list below does
  const best = route != null && (match ? routes[0]?.id === route.id : bestApyRoute(routes)?.id === route.id)
  return (
    <div className="flex flex-col gap-2 rounded-field bg-accent px-3.5 py-3">
      <span className="flex min-h-7 items-center justify-between gap-3">
        <span className="label-caps">Into</span>
        {route && (
          <button
            type="button"
            onClick={onDetails}
            aria-expanded={details}
            aria-controls={DETAILS_ID}
            aria-label={`${details ? "Hide" : "Show"} ${route.name} in detail`}
            className="-my-1 rounded-full"
          >
            <DetailsArrow open={details} />
          </button>
        )}
      </span>
      {route ? (
        <>
          <span className="flex items-center gap-3">
            <Medallion route={route} className="bg-card" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-lead font-semibold">{route.name}</span>
                {best && <span className={BEST_TAG}>{match ? "Best match" : "Best APY"}</span>}
              </span>
              <span className="text-small text-muted-foreground">
                <RouteTypeButton route={route} open={explainType} onToggle={() => setExplainType((open) => !open)} />
              </span>
            </span>
            <span className="flex shrink-0 flex-col items-end">
              <span className={cn("text-title font-semibold", best ? "text-ink" : "text-foreground")}>
                {formatApy(route)}
              </span>
              <span className="text-micro text-muted-foreground">APY</span>
            </span>
          </span>
          {explainType && <RouteTypeExplainer route={route} />}
          {routes.length > 1 && (
            <span className="pt-1 text-small text-muted-foreground">
              Type an amount to compare all {routes.length} routes.
            </span>
          )}
        </>
      ) : (
        <span className="text-body text-muted-foreground">
          {ratesStatus === "loading" ? (
            "Checking live rates..."
          ) : ratesStatus === "error" ? (
            "Rates unavailable"
          ) : match ? (
            <>
              No {token} route fits your answers right now.{" "}
              <button type="button" onClick={onChangeMatch} className="font-medium text-ink underline underline-offset-2">
                Change answers
              </button>
            </>
          ) : (
            <>
              No {token} route is top rated right now.{" "}
              <button type="button" onClick={() => onView("all")} className="font-medium text-ink underline underline-offset-2">
                {showAllLabel(totalForToken, token)}
              </button>
            </>
          )}
        </span>
      )}
    </div>
  )
}

// With an amount: every route in sortBy order with its Safety Score and what it leaves over the horizon once entry
// and exit costs are taken off. What lands, the entry cost and the APY show in the dialog before signing.
function RouteChoices({
  live,
  routes,
  totalForToken,
  token,
  amount,
  selectedId,
  onSelect,
  view,
  onView,
  expanded,
  onExpandedChange,
  sortBy,
  onSort,
  match,
  onChangeMatch,
  horizon,
  onHorizon,
}: {
  routes: YieldRoute[]
  totalForToken: number
  token: string
  amount: number
  selectedId: string | null
  onSelect: (id: string) => void
  view: View
  onView: (view: View) => void
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  sortBy: SortBy
  onSort: (sort: SortBy) => void
  match: MatchPrefs | null
  onChangeMatch: () => void
  live: LiveQuotes
  horizon: Horizon
  onHorizon: (horizon: Horizon) => void
}) {
  // The best quote once quotes are in. Until then the best APY, or under Match the top match.
  const quoted = bestQuoteRoute(routes, amount, live, horizon)
  const best = quoted ?? (match ? (routes[0] ?? null) : bestApyRoute(routes))
  const listed = listedRoutes(routes, expanded, selectedId, best?.id)
  const hidden = totalForToken - routes.length

  return (
    <div className="flex flex-col overflow-hidden rounded-field bg-background">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-accent px-3 py-2.5">
        <span className="flex items-center gap-2.5">
          <span className="label-caps text-foreground">
            {routes.length} {routes.length === 1 ? "route" : "routes"}
          </span>
          <LiveBadge live={live} />
        </span>
        <SortToggle value={sortBy} onChange={onSort} compact />
        {match ? <MatchChip prefs={match} onChange={onChangeMatch} compact /> : <ViewToggle value={view} onChange={onView} compact />}
      </div>
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <span className="text-small text-muted-foreground">{match ? "Ranked after costs, over" : "After costs, over"}</span>
        <HorizonToggle value={horizon} onChange={onHorizon} compact />
      </div>

      {routes.length === 0 ? (
        <p className="px-3 py-6 text-center text-body text-muted-foreground">
          {match ? (
            <>
              No {token} route fits your answers right now.{" "}
              <button type="button" onClick={onChangeMatch} className="font-medium text-ink underline underline-offset-2">
                Change answers
              </button>
            </>
          ) : (
            <>
              No {token} route is top rated right now.{" "}
              <button type="button" onClick={() => onView("all")} className="font-medium text-ink underline underline-offset-2">
                {showAllLabel(totalForToken, token)}
              </button>
            </>
          )}
        </p>
      ) : (
        <RouteRows
          token={token}
          routes={routes}
          listed={listed}
          best={best}
          bestLabel={quoted ? "Best quote" : match ? "Best match" : "Best APY"}
          live={live}
          selectedId={selectedId}
          onSelect={onSelect}
          amount={amount}
          horizon={horizon}
          expanded={expanded}
          onExpandedChange={onExpandedChange}
          hidden={hidden}
          match={match}
          onChangeMatch={onChangeMatch}
          view={view}
          onView={onView}
        />
      )}
    </div>
  )
}

function TokenSheet({
  open,
  onOpenChange,
  tokens,
  selected,
  showBalances,
  onPick,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  tokens: Token[]
  selected: string
  showBalances: boolean
  onPick: (symbol: string) => void
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <div className="px-4 pb-3 pr-14 pt-3">
          <SheetTitle className="font-display text-heading font-bold">Choose a token</SheetTitle>
          <SheetDescription className="mt-1 text-small text-muted-foreground">Tokens with at least one route.</SheetDescription>
        </div>
        <div role="radiogroup" aria-label="Token" className="overflow-y-auto border-t border-hairline">
          {tokens.map((t) => (
            <button
              key={t.symbol}
              type="button"
              role="radio"
              aria-checked={t.symbol === selected}
              onClick={() => onPick(t.symbol)}
              className={cn("flex w-full items-center gap-3 border-b border-row-line px-4 py-3.5 text-left", t.symbol === selected && "bg-accent")}
            >
              <Image src={t.icon} alt="" width={36} height={36} className="size-9" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-body font-semibold">{t.symbol}</span>
                <span className="text-small text-muted-foreground">
                  {t.name}
                </span>
              </span>
              {showBalances && <span className="text-body font-medium">{formatTokenAmount(t.balance, t.symbol)}</span>}
              {t.symbol === selected && <Check className="size-4 text-ink" />}
            </button>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  )
}
