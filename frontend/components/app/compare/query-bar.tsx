"use client"

import type React from "react"
import { RefreshCw } from "lucide-react"

import { cn } from "@/lib/utils"
import { HorizonToggle, type Horizon } from "../live-quotes"
import { QUICK_AMOUNTS } from "../deposit-panel"
import { TokenPicker, type TokenChoice } from "../token-picker"
import { formatTokenAmount, type Token } from "../tokens"

// Amounts to try without a wallet, so the comparison works before anyone connects
const EXAMPLES: Record<string, string[]> = {
  SOL: ["1", "10", "100"],
  USDC: ["100", "1000", "10000"],
  USDT: ["100", "1000", "10000"],
}

// The amount box: the field with the token at its end, the wallet's balance and shares of it once a wallet is in,
// example amounts before. The query bar and, on phones, the deposit preview use it; both edit the same amount.
export function AmountField({
  id,
  label,
  amount,
  onAmount,
  invalid,
  tokenSlot,
  balanceOf,
  isConnected,
  balanceKnown,
  onQuickAmount,
  isQuickActive,
  className,
}: {
  id: string
  label: string
  amount: string
  onAmount: (value: string) => void
  invalid: boolean
  tokenSlot: React.ReactNode
  balanceOf: Token // the token paid with: the route's own, or the one Pay with picked
  isConnected: boolean
  balanceKnown: boolean
  onQuickAmount: (pct: string) => void
  isQuickActive: (pct: string) => boolean
  className?: string
}) {
  const examples = EXAMPLES[balanceOf.symbol] ?? EXAMPLES.USDC
  return (
    <div className={cn("flex min-w-0 flex-col gap-2", className)}>
      <div className="flex min-h-6 items-baseline justify-between gap-3">
        <label htmlFor={id} className="label-caps">
          {label}
        </label>
        {isConnected ? (
          balanceKnown ? (
            <button
              type="button"
              onClick={() => onQuickAmount("Max")}
              title="Use the most you can deposit"
              className="text-small text-muted-foreground transition-colors hover:text-foreground"
            >
              Balance <span className="figure font-medium text-foreground">{formatTokenAmount(balanceOf.balance, balanceOf.symbol)}</span>{" "}
              {balanceOf.symbol}
            </button>
          ) : (
            <span className="text-small text-muted-foreground">Reading balance</span>
          )
        ) : (
          <span className="text-small text-muted-foreground">No wallet needed</span>
        )}
      </div>
      <div className="pill-field pill-40 relative flex items-center gap-3 border border-border bg-background transition-colors has-[input:focus]:border-teal">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          value={amount}
          onChange={(event) => onAmount(event.target.value)}
          aria-invalid={invalid}
          className="figure min-w-0 flex-1 bg-transparent p-0 text-heading font-semibold text-foreground outline-none placeholder:font-medium"
        />
        {tokenSlot}
      </div>
      {isConnected ? (
        <div className="flex gap-1.5">
          {QUICK_AMOUNTS.map((pct) => (
            <button
              key={pct}
              type="button"
              disabled={!balanceKnown}
              onClick={() => onQuickAmount(pct)}
              className={cn(
                "pill pill-28 flex-1 text-small font-medium transition-colors [--pill-px:6px] disabled:cursor-not-allowed disabled:text-placeholder",
                isQuickActive(pct)
                  ? "bg-hairline text-foreground"
                  : "bg-secondary text-muted-foreground enabled:hover:bg-hairline enabled:hover:text-foreground"
              )}
            >
              {pct}
            </button>
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-small text-muted-foreground">Try</span>
          {examples.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => onAmount(example)}
              aria-pressed={amount === example}
              className={cn(
                "pill pill-28 text-small font-medium transition-colors",
                amount === example ? "bg-hairline text-foreground" : "bg-secondary text-muted-foreground hover:bg-hairline hover:text-foreground"
              )}
            >
              <span className="figure">{Number(example).toLocaleString("en-US")}</span>
            </button>
          ))}
          <span className="text-small text-muted-foreground">{balanceOf.symbol}</span>
        </div>
      )}
    </div>
  )
}

// Above the results: what to compare (the token and an amount) and for how long. The rates' age and a refresh close it.
export function QueryBar({
  tokens,
  token,
  onToken,
  amount,
  onAmount,
  invalid,
  horizon,
  onHorizon,
  isConnected,
  balanceKnown,
  balanceOf,
  onQuickAmount,
  isQuickActive,
  ratesAt,
  refreshing,
  loading,
  onRefresh,
  className,
}: {
  tokens: TokenChoice[]
  token: Token
  onToken: (symbol: string) => void
  amount: string
  onAmount: (value: string) => void
  invalid: boolean
  horizon: Horizon
  onHorizon: (horizon: Horizon) => void
  isConnected: boolean
  balanceKnown: boolean
  balanceOf: Token
  onQuickAmount: (pct: string) => void
  isQuickActive: (pct: string) => boolean
  ratesAt: string | null // the oldest reading among the routes shown, "14:20 UTC"
  refreshing: boolean
  loading: boolean
  onRefresh: () => void
  className?: string
}) {
  return (
    <section aria-label="What to compare" className={cn("panel @container min-w-0", className)}>
      <div className="grid gap-4 p-4 md:p-5 @2xl:grid-cols-[minmax(0,1fr)_auto] @2xl:items-start @2xl:gap-6">
        <AmountField
          id="compare-amount"
          label="Amount"
          amount={amount}
          onAmount={onAmount}
          invalid={invalid}
          tokenSlot={<TokenPicker tokens={tokens} token={token} onToken={onToken} showBalances={isConnected && balanceKnown} />}
          balanceOf={balanceOf}
          isConnected={isConnected}
          balanceKnown={balanceKnown}
          onQuickAmount={onQuickAmount}
          isQuickActive={isQuickActive}
        />
        <div className="flex flex-col gap-2">
          <span className="label-caps flex min-h-6 items-baseline">Held for</span>
          <HorizonToggle value={horizon} onChange={onHorizon} />
          <span className="text-small text-muted-foreground">At today&apos;s rates. Rates move.</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-hairline px-4 py-2.5 md:px-5">
        <p className="text-small text-muted-foreground">
          {loading ? (
            "Reading live rates"
          ) : ratesAt ? (
            <>
              Rates read by {ratesAt}
              <span className="max-md:hidden">. Quotes for an amount refresh every 15 seconds.</span>
            </>
          ) : (
            "Live rates, read every 10 minutes"
          )}
        </p>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading || refreshing}
          className="pill pill-28 gap-1.5 text-small font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-60"
        >
          <RefreshCw className={cn("size-3.5", (loading || refreshing) && "animate-spin")} aria-hidden="true" />
          <span>{refreshing ? "Refreshing" : "Refresh"}</span>
        </button>
      </div>
    </section>
  )
}
