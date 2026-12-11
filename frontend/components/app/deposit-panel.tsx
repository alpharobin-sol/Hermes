"use client"

import { useState } from "react"
import { AlertTriangle, ExternalLink } from "lucide-react"

import { cn } from "@/lib/utils"
import { IS_DEVNET } from "@/lib/network"
import type { YieldRoute } from "@/lib/api/yield-api"
import { SOL_FEE_RESERVE } from "@/hooks/use-token-balances"
import { HIGH_UTILIZATION, Medallion, borrowedPercent, exitTight, formatApy, withdrawablePercent } from "./rate-board"
import { formatTokenAmount, type Token } from "./tokens"
import { TokenPicker, type TokenChoice } from "./token-picker"
import { RouteAlertToggle } from "./alerts"
import { RouteTypeButton, RouteTypeExplainer } from "./route-type"
import { SplitAction, SplitCard, SplitMessages, SplitToggle, type SplitState } from "./split"
import { PayMessages, PayWithPicker, type PayWithState } from "./pay-with"
import { HoldBack } from "./hold-back"
import { depositsClosed, useHermesStatus } from "@/components/status-banner"
import { routePaused } from "@/lib/top-rated"

// Why the connected wallet can't cover the amount: more than it holds, or into the SOL kept for fees
export type BalanceIssue = "insufficient" | "fee-reserve" | null

export const QUICK_AMOUNTS = ["25%", "50%", "75%", "Max"]

interface DepositPanelProps {
  token: Token
  tokens: TokenChoice[] // the tokens with a route, for the dropdown on the token pill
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
  route: YieldRoute | null
  ratesStatus: "loading" | "error" | "ready"
  onConnect: () => void
  onReview: () => void
  split?: SplitState // the Top rated split, when the token has two or more top rated routes
  payWith?: PayWithState // pay with another token than the route's own, when the route can
  className?: string
  best?: boolean // the route is the one the board marks best, so its APY shows in teal
}

export function DepositPanel({
  token,
  tokens,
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
  route,
  ratesStatus,
  onConnect,
  onReview,
  split,
  payWith,
  className,
  best = false,
}: DepositPanelProps) {
  const splitting = !!split?.on
  // Paid with another token, the balance shown is that token's
  const balanceOf = payWith?.pay ?? token
  const overCap = splitting ? split!.overCap : isOverCap(route, numericAmount)
  const [explainType, setExplainType] = useState(false)

  return (
    <aside aria-label="Deposit" className={cn("panel min-w-0", className)}>
      <div className="flex flex-col gap-5 p-4 md:p-6">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-title font-semibold">Deposit</h2>
          {isConnected && balanceKnown ? (
            <button
              type="button"
              onClick={() => onQuickAmount("Max")}
              title="Use the most you can deposit"
              className="text-small text-muted-foreground hover:text-foreground"
            >
              Balance: <span className="font-medium text-foreground">{formatTokenAmount(balanceOf.balance, balanceOf.symbol)}</span>{" "}
              {balanceOf.symbol}
            </button>
          ) : (
            <span className="text-small text-muted-foreground">
              {isConnected ? "Balance: loading" : "Balance: —"}
            </span>
          )}
        </div>

        {IS_DEVNET && (
          <p className="rounded-row bg-secondary px-3 py-2 text-small">
            Devnet: deposits use test SOL (get some at faucet.solana.com). APYs shown are mainnet rates for reference.
          </p>
        )}

        <div className="flex flex-col gap-2.5">
          <div className="flex min-h-8 items-center justify-between gap-3">
            <label htmlFor="deposit-amount" className="label-caps">
              Amount
            </label>
            {split && <SplitToggle split={split} />}
          </div>
          <div className="pill-field pill-40 relative flex items-center gap-3 border border-transparent bg-background has-[input:focus]:border-ink">
            <input
              id="deposit-amount"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={amount}
              onChange={(e) => onAmount(e.target.value)}
              aria-invalid={!!balanceIssue || overCap}
              className="min-w-0 flex-1 bg-transparent p-0 text-heading font-semibold text-foreground outline-none md:text-display-sm"
            />
            <TokenPicker tokens={tokens} token={token} onToken={onToken} showBalances={isConnected && balanceKnown} />
          </div>
          <div className="flex gap-1.5">
            {QUICK_AMOUNTS.map((pct) => (
              <button
                key={pct}
                type="button"
                disabled={!balanceKnown}
                title={balanceKnown ? undefined : "Connect a wallet to use your balance"}
                onClick={() => onQuickAmount(pct)}
                className={cn(
                  // Four share the panel's width: a lighter base padding, the optical end still added
                  "pill pill-32 flex-1 text-small font-medium transition-colors [--pill-px:8px] disabled:cursor-not-allowed disabled:text-placeholder",
                  isQuickActive(pct)
                    ? "bg-hairline text-foreground"
                    : "bg-secondary text-muted-foreground enabled:hover:bg-hairline enabled:hover:text-foreground"
                )}
              >
                {pct}
              </button>
            ))}
          </div>
          {payWith && route && !splitting && (
            <div className="mt-1.5">
              <PayWithPicker state={payWith} token={token.symbol} route={route} />
            </div>
          )}
          {splitting ? (
            <SplitMessages split={split!} token={token} spendable={spendable} balanceIssue={balanceIssue} solShort={solShort} />
          ) : payWith?.pay ? (
            <>
              <PayMessages state={payWith} balanceIssue={balanceIssue} solShort={solShort} />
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
        </div>

        {splitting && <SplitCard split={split!} token={token.symbol} />}

        {/* The route, like the phone card: what it is and its APY. Its numbers, its APY over time and its Safety Score
            part by part sit beside the routes (route-detail.tsx); what can go wrong is in the dialog. */}
        {route && !splitting && (
          <div className="flex flex-col gap-3 rounded-field bg-accent p-4">
            <div className="flex items-center gap-3">
              <Medallion route={route} className="bg-card" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-lead font-semibold">{route.name}</span>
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
            </div>
            {explainType && <RouteTypeExplainer route={route} />}
          </div>
        )}

        {route?.deposit && !splitting && <RouteAlertToggle route={route} />}

        {route && !splitting && <RouteNotes route={route} />}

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
            {/* The header's Mainnet beta pill already says real funds. Only the cap needs saying here. */}
            {route?.deposit === "beta" && !IS_DEVNET && route.depositCap != null && (
              <p className="-mt-1.5 text-center text-small text-muted-foreground">
                Max {route.depositCap.toLocaleString()} {route.token} per deposit
              </p>
            )}
          </>
        )}
      </div>
    </aside>
  )
}

// Over the beta limit for one deposit into this route
export function isOverCap(route: YieldRoute | null, amount: number): boolean {
  return !!route?.deposit && route.depositCap != null && amount > route.depositCap
}

export function AmountMessages({
  token,
  spendable,
  balanceIssue,
  solShort,
  route,
  overCap,
  atMax = false,
}: {
  token: Token
  spendable: number
  balanceIssue: BalanceIssue
  solShort: number | null
  route: YieldRoute | null
  overCap: boolean
  atMax?: boolean // the amount is Max, so say what Max keeps back
}) {
  const reserve = route?.solReserve ?? SOL_FEE_RESERVE
  // A SOL deposit at Max, or one into the SOL kept back: what Max keeps back, part by part on a tap
  const holdBack =
    token.symbol === "SOL" && route?.solReserve != null && (balanceIssue === "fee-reserve" || (atMax && !balanceIssue))
  return (
    <>
      {balanceIssue && (
        <p className="text-small text-destructive">
          {balanceIssue === "insufficient"
            ? `Insufficient ${token.symbol} balance. You have ${formatTokenAmount(token.balance, token.symbol)} ${token.symbol}.`
            : `Keep ${reserve} SOL for fees and the accounts this deposit opens. You can deposit up to ${formatTokenAmount(spendable, "SOL")} SOL.`}
        </p>
      )}
      {holdBack && <HoldBack route={route} reserve={route.solReserve!} toggleOnly={balanceIssue === "fee-reserve"} />}
      {solShort !== null && route && (
        <p className="text-small text-warning">
          A first deposit here needs about {reserve} SOL for fees and account rent. You have{" "}
          {formatTokenAmount(solShort, "SOL")} SOL.
        </p>
      )}
      {overCap && route?.depositCap != null && (
        <p className="text-small text-destructive">
          While in beta, {route.name} deposits are limited to {route.depositCap.toLocaleString()} {route.token} each.
        </p>
      )}
    </>
  )
}

function Note({ children, tone = "warning" }: { children: React.ReactNode; tone?: "warning" | "muted" }) {
  return (
    <p className={cn("flex items-start gap-2.5 text-small", tone === "warning" ? "text-warning" : "text-muted-foreground")}>
      {tone === "warning" ? <AlertTriangle className="mt-0.5 size-4 shrink-0" /> : <span className="w-4 shrink-0" />}
      <span>{children}</span>
    </p>
  )
}

// compact: the dialog shows any rent before signing
// Only what the user must know right now. What can go wrong and the one-time rent show in the deposit dialog.
export function RouteNotes({ route }: { route: YieldRoute }) {
  const borrowed = borrowedPercent(route)
  return (
    <div className="flex flex-col gap-2 empty:hidden">
      {borrowed !== null && route.utilization! >= HIGH_UTILIZATION && (
        <Note>
          {borrowed}% of this {route.token} reserve is borrowed. Withdrawals may have to wait until borrowers repay or new
          deposits arrive.
        </Note>
      )}
      {withdrawablePercent(route) !== null && exitTight(route) && (
        <Note>
          Only {withdrawablePercent(route)}% of this {route.token} reserve can be withdrawn right now. Withdrawals may have to
          wait until borrowers repay or {route.name}&apos;s withdrawal limit widens.
        </Note>
      )}
      {routePaused(route) && (
        <Note>
          {route.name} deposits are paused{route.statusReason ? `: ${route.statusReason.replace(/\.$/, "")}` : ""}. You can still withdraw from
          Portfolio.
        </Note>
      )}
      {!route.deposit && !IS_DEVNET && (
        <Note tone="muted">Hermes does not deposit into {route.name} yet. You can deposit in its own app.</Note>
      )}
    </div>
  )
}

export function PrimaryAction({
  route,
  ratesStatus,
  token,
  isConnected,
  numericAmount,
  balanceIssue,
  overCap,
  onConnect,
  onReview,
}: {
  route: YieldRoute | null
  ratesStatus: "loading" | "error" | "ready"
  token: string
  isConnected: boolean
  numericAmount: number
  balanceIssue: BalanceIssue
  overCap: boolean
  onConnect: () => void
  onReview: () => void
}) {
  const size = "pill-52 w-full text-body"
  const status = useHermesStatus()

  if (!route) {
    return (
      <button type="button" disabled className={cn("btn-teal", size)}>
        {ratesStatus === "loading" ? "Checking live rates" : ratesStatus === "error" ? "Rates unavailable" : "Pick a route"}
      </button>
    )
  }

  // View-only routes deposit in the protocol's own app. Those apps run on mainnet, so devnet has nothing to open.
  if (!route.deposit) {
    if (IS_DEVNET) {
      return (
        <button type="button" disabled title="This route has no devnet deployment" className={cn("btn-frame", size)}>
          Mainnet only
        </button>
      )
    }
    return (
      <a href={route.website} target="_blank" rel="noopener noreferrer" title={`Opens ${route.name} in a new tab`} className={cn("btn-frame", size)}>
        Open {route.name}
        <ExternalLink className="size-4" />
      </a>
    )
  }

  // Paused in the admin, for this route or for every route: the banner and the note say why
  if (depositsClosed(status) || routePaused(route)) {
    return (
      <button type="button" disabled className={cn("btn-teal", size)}>
        {status.maintenance.on ? "Under maintenance" : "Deposits paused"}
      </button>
    )
  }

  if (!isConnected) {
    return (
      <button type="button" onClick={onConnect} className={cn("btn-teal", size)}>
        Connect wallet to deposit
      </button>
    )
  }

  const blocked =
    numericAmount <= 0
      ? "Enter an amount"
      : balanceIssue === "insufficient"
        ? "Insufficient balance"
        : balanceIssue === "fee-reserve"
          ? "Keep some SOL for fees"
          : overCap
            ? `Up to ${route.depositCap?.toLocaleString()} ${token} per deposit`
            : null

  return (
    <button type="button" disabled={!!blocked} onClick={onReview} className={cn("btn-teal", size)}>
      {blocked ?? `Review deposit${route.deposit === "beta" && !IS_DEVNET ? " · beta" : ""}`}
    </button>
  )
}
