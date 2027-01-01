"use client"

// The deposit's shared pieces: the amount's messages, the route's notes and the main button with every state that
// blocks it. The deposit preview (compare/deposit-preview.tsx) puts them together.

import { AlertTriangle, ExternalLink } from "lucide-react"

import { cn } from "@/lib/utils"
import { IS_DEVNET } from "@/lib/network"
import type { YieldRoute } from "@/lib/api/yield-api"
import { SOL_FEE_RESERVE } from "@/hooks/use-token-balances"
import { HIGH_UTILIZATION, borrowedPercent, exitTight, withdrawablePercent } from "./rate-board"
import { tightExitNote } from "@/lib/route-copy"
import { formatTokenAmount, type Token } from "./tokens"
import { depositsClosed, useHermesStatus } from "@/components/status-banner"
import { routePaused } from "@/lib/top-rated"

// Why the connected wallet can't cover the amount: more than it holds, or into the SOL kept for fees
export type BalanceIssue = "insufficient" | "fee-reserve" | null

export const QUICK_AMOUNTS = ["25%", "50%", "75%", "Max"]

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
  // One line at Max. What makes it up is in the route's details (the picked route's column, or Details on the card).
  const atMaxNote = token.symbol === "SOL" && route?.solReserve != null && atMax && !balanceIssue
  return (
    <div role="status" className="contents">
      {balanceIssue && (
        <p className="text-small text-destructive">
          {balanceIssue === "insufficient"
            ? `Insufficient ${token.symbol} balance. You have ${formatTokenAmount(token.balance, token.symbol)} ${token.symbol}.`
            : `Keep ${reserve} SOL for fees and accounts. You can deposit up to ${formatTokenAmount(spendable, "SOL")} SOL.`}
        </p>
      )}
      {atMaxNote && <p className="text-small text-muted-foreground">Max keeps {reserve} SOL for fees and accounts.</p>}
      {solShort !== null && route && (
        <p className="text-small text-warning">
          This deposit needs about {reserve} SOL for fees and accounts. You have {formatTokenAmount(solShort, "SOL")} SOL.
        </p>
      )}
      {overCap && route?.depositCap != null && (
        <p className="text-small text-destructive">
          While in beta, {route.name} deposits are limited to {route.depositCap.toLocaleString()} {route.token} each.
        </p>
      )}
    </div>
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
          {route.protocol === "perena" ? (
            tightExitNote(route)
          ) : (
            <>
              Only {withdrawablePercent(route)}% of this {route.token} reserve can be withdrawn right now. Withdrawals may have
              to wait until borrowers repay or {route.name}&apos;s withdrawal limit widens.
            </>
          )}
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
  const size = "pill-44 w-full text-body"
  const status = useHermesStatus()

  if (!route) {
    return (
      <button type="button" disabled className={cn("btn-primary", size)}>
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
      <button type="button" disabled className={cn("btn-primary", size)}>
        {status.maintenance.on ? "Under maintenance" : "Deposits paused"}
      </button>
    )
  }

  if (!isConnected) {
    return (
      <button type="button" onClick={onConnect} className={cn("btn-primary", size)}>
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
    <button type="button" disabled={!!blocked} onClick={onReview} className={cn("btn-primary", size)}>
      {blocked ?? `Review deposit${route.deposit === "beta" && !IS_DEVNET ? " · beta" : ""}`}
    </button>
  )
}
