"use client"

import { useEffect, useRef, useState } from "react"
import { useConnection, useWallet } from "@solana/wallet-adapter-react"
import { VersionedTransaction } from "@solana/web3.js"
import { AlertCircle, AlertTriangle, ArrowDown, Check, CheckCircle2, ExternalLink, Loader2 } from "lucide-react"

import { cn } from "@/lib/utils"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { NoAnswer } from "@/lib/api/ask"
import { DepositAPI, type DepositQuote } from "@/lib/api/deposit-api"
import type { YieldRoute } from "@/lib/api/yield-api"
import { formatPercent } from "@/lib/helpers/formatters"
import { IS_DEVNET, explorerTxUrl } from "@/lib/network"
import { HIGH_UTILIZATION, Medallion, exitTight, typeLabel, withdrawablePercent } from "./rate-board"
import { incidentNote, largeShareNote, tightExitNote } from "@/lib/route-copy"
import { RouteAlertToggle, useAlerts } from "./alerts"
import { isDeclined, jitoOn, notSentText, sendAndWatch, sendSigned, sendsThroughJito, signAllReported, useSlowWallet } from "@/lib/send-transaction"
import { markPortfolioChanged } from "@/lib/portfolio-changed"
import { markStep } from "@/lib/onboarding"
import { reportUsage } from "@/lib/api/usage"
import { QuoteStatus, ReviewTerms, STALE_DIRECT_QUOTE_MS, STALE_SWAP_QUOTE_MS, useQuoteAge, type QuoteState } from "./review-terms"
import { MarketDataAPI, type StablePeg } from "@/lib/api/market-data-api"
import { stableWarningText } from "./coingecko-market"
import { PriceCheck } from "./price-check"
import { useQuoteTracking } from "./use-quote-tracking"
import { Spoken } from "./spoken"
import { routerLabel } from "@/lib/router-label"

type DepositStatus = "quoting" | "ready" | "signing" | "confirming" | "success" | "unconfirmed" | "error"

interface DepositDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  route: YieldRoute
  amount: number
  onDeposited?: () => void
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

// LST amounts need more precision than the 2 decimals formatNumber gives
function formatTokenAmount(value: string | number): string {
  return Number(value).toLocaleString(undefined, { maximumFractionDigits: 6 })
}

function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

function getErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  if (isDeclined(err)) return "You declined in your wallet. Nothing was sent."
  return message || "Deposit failed"
}

export function DepositDialog({
  open,
  onOpenChange,
  route,
  amount,
  onDeposited,
}: DepositDialogProps) {
  const { connection } = useConnection()
  const { publicKey, sendTransaction, signAllTransactions, signTransaction, wallet: connected } = useWallet()

  const { addHeld } = useAlerts()
  const [status, setStatus] = useState<DepositStatus>("quoting")
  useQuoteTracking(open, "deposit", route.id, status)
  const [quote, setQuote] = useState<DepositQuote | null>(null)
  const [error, setError] = useState<string | null>(null)
  // A quote Hermes never answered can be asked for again
  const [attempt, setAttempt] = useState(0)
  const [unanswered, setUnanswered] = useState(false)
  const [signature, setSignature] = useState<string | null>(null)
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null)
  // When the quote on screen was taken, and a counter that asks for a new one
  const [quotedAt, setQuotedAt] = useState<number | null>(null)
  const [requote, setRequote] = useState(0)
  // The deposit in flight, stopped when the dialog closes
  const inFlight = useRef<AbortController | null>(null)

  const wallet = publicKey?.toBase58()

  // Fresh quote every time the dialog opens. With a wallet, lending quotes include one-time account rent.
  useEffect(() => {
    if (!open) return

    const controller = new AbortController()
    setStatus("quoting")
    setQuote(null)
    setError(null)
    setSignature(null)
    setProgress(null)

    DepositAPI.getQuote({ routeId: route.id, amount, userPublicKey: wallet }, { signal: controller.signal })
      .then((q) => {
        setQuote(q)
        setQuotedAt(Date.now())
        setStatus("ready")
      })
      .catch((err) => {
        if (err?.name === "AbortError") return
        setUnanswered(err instanceof NoAnswer)
        setError(getErrorMessage(err))
        setStatus("error")
      })

    return () => controller.abort()
  }, [open, route.id, amount, wallet, requote, attempt])

  // Closing the dialog stops following the deposit. One that lands shows in Portfolio.
  useEffect(() => {
    if (!open) inFlight.current?.abort()
  }, [open])

  const slow = useSlowWallet(status === "signing")

  const handleConfirm = async () => {
    if (!publicKey) return
    inFlight.current?.abort()
    const controller = new AbortController()
    inFlight.current = controller
    // How each send goes is reported for this deposit and route (Engine IV)
    const report = { kind: "deposit" as const, routeId: route.id, wallet: connected?.adapter.name }

    try {
      setStatus("signing")
      setError(null)

      const built = await DepositAPI.buildTransaction({
        routeId: route.id,
        amount,
        userPublicKey: publicKey.toBase58(),
      })
      if (controller.signal.aborted) return
      setQuote(built.quote)

      const transactions = (built.transactions?.length ? built.transactions : [built.transaction]).map((tx) =>
        VersionedTransaction.deserialize(base64ToBytes(tx))
      )

      let signed: VersionedTransaction[] | null = null
      if (IS_DEVNET || transactions.length > 1) {
        // Sign everything up front, then send through the app's own connection. That keeps multi-step
        // deposits in order and lands devnet transactions on devnet whatever network the wallet is set to.
        if (!signAllTransactions) throw new Error("Your wallet can't sign this deposit. Try Phantom, Solflare or Backpack.")
        signed = await signAllReported(signAllTransactions, transactions, report)
      }

      for (let i = 0; i < transactions.length; i++) {
        const isDeposit = i === transactions.length - 1
        if (transactions.length > 1) setProgress({ current: i + 1, total: transactions.length })

        if (!signed) {
          // The wallet signs and sends it. Hermes follows the wallet's answer and the chain, whichever comes first.
          const outcome = await sendAndWatch({
            connection,
            sendTransaction,
            transaction: transactions[i],
            user: publicKey,
            lastValidBlockHeight: built.lastValidBlockHeight,
            signal: controller.signal,
            usageId: isDeposit ? built.usageId : null,
            report,
            onSigned: (sig) => {
              setSignature(sig)
              setStatus("confirming")
              if (isDeposit) reportUsage(built.usageId, sig)
            },
            // A wallet whose own send failed signs only, and Hermes sends
            signTransaction,
            walletName: connected?.adapter.name,
          })
          if (outcome.kind === "stopped") return
          if (outcome.kind === "declined") throw new Error("You declined in your wallet. Nothing was sent.")
          if (outcome.kind === "expired") {
            throw new Error(
              // A known reason: nothing went out, so nothing left the wallet. No reason and no answer from the wallet:
              // Hermes saw nothing land but can't promise nothing was sent (a wallet that refreshes the blockhash
              // could still land it). Don't invite a blind retry.
              notSentText(outcome, "the deposit", "Nothing left your wallet") ??
                "Your wallet didn't answer, and Hermes didn't see the deposit land. If your wallet shows it was sent, check it on Solscan before trying again, so you don't deposit twice."
            )
          }
          setSignature(outcome.signature)
          if (isDeposit) reportUsage(built.usageId, outcome.signature)
          if (outcome.failed) {
            throw new Error(
              isDeposit
                ? "Transaction failed on-chain. Your funds were not moved."
                : "A pool update step failed on-chain. Your SOL was not deposited."
            )
          }
          continue
        }

        // Sent through the app's connection, then followed on the chain like a wallet's send
        const raw = signed[i].serialize()
        const sig = await sendSigned(connection, signed[i], isDeposit ? built.usageId : null, report)
        setSignature(sig)
        if (isDeposit) reportUsage(built.usageId, sig)
        setStatus("confirming")
        const outcome = await sendAndWatch({
          connection,
          sendTransaction: async () => sig,
          transaction: signed[i],
          user: publicKey,
          lastValidBlockHeight: built.lastValidBlockHeight,
          signal: controller.signal,
          rebroadcast: raw,
          usageId: isDeposit ? built.usageId : null,
          report,
        })
        if (outcome.kind === "stopped") return
        if (outcome.kind !== "landed") {
          throw new Error(
            isDeposit
              ? "The deposit didn't land, so nothing left your wallet. Try again."
              : "A pool update step didn't land. Your SOL was not deposited. Try again."
          )
        }
        if (outcome.failed) {
          throw new Error(
            isDeposit
              ? "Transaction failed on-chain. Your funds were not moved."
              : "A pool update step failed on-chain. Your SOL was not deposited."
          )
        }
      }

      if (controller.signal.aborted) return
      setStatus("success")
      markPortfolioChanged()
      markStep("deposit")
      // Alerts that follow the wallet take in the new route
      addHeld(route.id)
      onDeposited?.()
    } catch (err) {
      if (controller.signal.aborted) return
      setError(getErrorMessage(err))
      setStatus("error")
    }
  }

  const sending = status === "signing" || status === "confirming"
  const quoteState: QuoteState =
    status === "quoting"
      ? { kind: "quoting" }
      : quote && quotedAt
        ? { kind: "ready", at: quotedAt, staleAfter: quote.method === "jupiter-swap" ? STALE_SWAP_QUOTE_MS : STALE_DIRECT_QUOTE_MS }
        : { kind: "failed", reason: error ?? "No quote right now." }
  const { seconds: quoteSeconds, stale } = useQuoteAge(quoteState)
  // Before anything is signed, a stale quote is refreshed rather than confirmed. Confirming builds a new transaction
  // either way; this keeps the figures on screen honest.
  const beforeSigning = status === "quoting" || status === "ready" || (status === "error" && !signature)

  // The path Hermes built, and the ones it quoted and passed over, so the choice can be checked
  const pickedLabel = quote
    ? quote.method === "jupiter-swap"
      ? routerLabel(quote.routeLabels)
      : quote.routeLabels.length > 0
        ? quote.routeLabels.join(" → ")
        : `${route.name}, direct`
    : ""
  const compared = quote?.compared ?? []

  // Said to screen readers as it goes. Errors speak for themselves (Notice).
  const spoken =
    status === "quoting"
      ? "Getting a quote."
      : status === "ready" && quote
        ? `You receive about ${formatTokenAmount(quote.outAmount)} ${quote.outputToken.symbol}.`
        : status === "signing"
          ? "Approve in your wallet."
          : status === "confirming"
            ? "Sent. Confirming."
            : status === "success"
              ? "Deposit confirmed."
              : status === "unconfirmed"
                ? "Sent, but not confirmed yet. Check Solscan before depositing again."
                : ""
  const askAgain = status === "error" && !quote && unanswered
  const working = sending || (status === "quoting" && attempt + requote > 0)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[452px] gap-0 rounded-card border-gilt bg-card p-1 shadow-dialog sm:max-w-[452px] [&>[data-slot=dialog-close]]:right-5 [&>[data-slot=dialog-close]]:top-5">
        <div className="plaque-inner max-h-[calc(100dvh-4rem)] overflow-y-auto">
          <Spoken>{spoken ?? ""}</Spoken>
          <DialogHeader className="flex-row items-start gap-3 border-b border-hairline p-5 pb-3.5 pr-12 text-left">
            <Medallion route={route} className="size-11 text-lead" />
            <div className="flex min-w-0 flex-col gap-0.5">
              <DialogTitle className="text-heading font-semibold">Deposit into {route.name}</DialogTitle>
              <DialogDescription className="text-small text-muted-foreground">
                {typeLabel(route)}
              </DialogDescription>
            </div>
          </DialogHeader>

          <div className="flex flex-col gap-4 p-5">
            {/* You deposit, you receive */}
            <div className="flex flex-col">
              <div className="flex flex-col gap-1 rounded-field border border-border bg-background px-4 py-3.5">
                <span className="label-caps text-micro">You deposit</span>
                <span className="text-heading font-semibold">
                  {formatTokenAmount(amount)} {route.token}
                </span>
              </div>
              <SeamArrow />
              <div className="flex flex-col gap-1 rounded-field border border-gilt bg-accent px-4 py-3.5">
                <span className="label-caps text-micro">You receive</span>
                {quote?.position ? (
                  <>
                    <span className="text-heading font-semibold text-teal">
                      {formatTokenAmount(quote.outAmount)} {quote.outputToken.symbol} in {quote.position}
                    </span>
                    <span className="text-small text-muted-foreground">
                      {route.curator
                        ? "Vault shares, staked in Kamino for your wallet rather than held in it."
                        : `A position in your own ${quote.position} account, not a token in your wallet.`}{" "}
                      Withdraw it from your Portfolio, or at {hostOf(route.website)}.
                    </span>
                  </>
                ) : quote ? (
                  <>
                    <span className="text-heading font-semibold text-teal">
                      ≈ {formatTokenAmount(quote.outAmount)} {quote.outputToken.symbol}
                    </span>
                    {route.category === "liquid-staking" ? (
                      <span className="text-small text-muted-foreground">Sits in your own wallet and earns staking yield.</span>
                    ) : (
                      <span className="text-small text-muted-foreground">
                        Sits in your own wallet and grows in value as interest accrues. Withdraw it from your Portfolio.
                      </span>
                    )}
                  </>
                ) : status === "quoting" ? (
                  <span className="flex items-center gap-2 text-body text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" /> Getting a quote
                  </span>
                ) : (
                  <span className="text-body font-medium text-destructive">No quote</span>
                )}
              </div>
            </div>

            {beforeSigning && (
              <QuoteStatus state={quoteState} stale={stale} seconds={quoteSeconds} onRefresh={() => setRequote((n) => n + 1)} />
            )}

            {/* Paths Hermes compared */}
            {quote && compared.length > 0 && (
              <div className="flex flex-col gap-2">
                <p className="label-caps">Hermes checked {compared.length + 1} paths</p>
                <div className="overflow-hidden rounded-field border border-border">
                  <div className="flex items-center gap-2.5 bg-teal-surface px-3.5 py-2.5">
                    <Check className="size-4 shrink-0 text-teal" strokeWidth={2.25} />
                    <span className="min-w-0 flex-1 text-small font-medium">{pickedLabel}</span>
                    <span className="text-small font-semibold text-teal">{formatTokenAmount(quote.outAmount)}</span>
                  </div>
                  {compared.map((other) => (
                    <div key={other.method} className="flex items-center gap-2.5 border-t border-border px-3.5 py-2.5">
                      <span className="w-4 shrink-0" aria-hidden="true" />
                      <span className="min-w-0 flex-1 text-small text-muted-foreground">
                        {other.label ?? (other.method === "jupiter-swap" ? "Jupiter" : route.name)}
                      </span>
                      <span className="text-small text-muted-foreground">{formatTokenAmount(other.outAmount)}</span>
                    </div>
                  ))}
                </div>
                <p className="text-small text-muted-foreground">
                  Hermes builds the path that gives you more {quote.outputToken.symbol}.
                </p>
              </div>
            )}

            {/* Quote details */}
            {quote && (
              <dl className="m-0 flex flex-col gap-2 text-small">
                {quote.method === "jupiter-swap" ? (
                  <>
                    <Row label="Minimum received">
                      {formatTokenAmount(quote.minOutAmount)} {quote.outputToken.symbol}
                    </Row>
                    <Row label="Price impact" className={cn(quote.priceImpactPct > 0.5 && "text-warning")}>
                      {quote.priceImpactPct < 0.01 ? "<0.01%" : formatPercent(quote.priceImpactPct)}
                    </Row>
                    <Row label="Slippage">{formatPercent(quote.slippageBps / 100)}</Row>
                    <JitoRow tipSol={quote.jitoTipSol} />
                  </>
                ) : quote.position ? (
                  <>
                    <Row label="Rate">Variable, set by borrowing demand</Row>
                    {quote.setupCostSol && Number(quote.setupCostSol) > 0 && (
                      <Row label="Account setup" className="text-warning">
                        {formatTokenAmount(quote.setupCostSol)} SOL one-time rent
                      </Row>
                    )}
                  </>
                ) : (
                  // Direct deposits mint at the protocol's rate. It can shift slightly if an epoch update runs first.
                  <Row label="Rate">{route.name} rate, no slippage</Row>
                )}
                {/* What lands against what leaves, at CoinGecko's prices. A lending position is no token to price */}
                {!quote.position && (
                  <PriceCheck
                    from={{ mint: quote.inputToken.mint, symbol: quote.inputToken.symbol, amount: Number(quote.inAmount) }}
                    to={{ mint: quote.outputToken.mint, symbol: quote.outputToken.symbol, amount: Number(quote.outAmount) }}
                  />
                )}
                {compared.length === 0 && quote.routeLabels.length > 0 && <Row label="Route">{pickedLabel}</Row>}
              </dl>
            )}

            <ReviewTerms
              route={route}
              approvals={1}
              approvalsNote="One approval in your wallet signs every transaction this deposit needs."
              networkNote={
                quote?.setupCostSol && Number(quote.setupCostSol) > 0
                  ? "Solana's fee and a priority fee, plus the one-time account rent above."
                  : quote?.jitoTipSol
                    ? "Solana's fee and a priority fee, plus the Jito tip above."
                    : undefined
              }
            />

            {status !== "success" && <RouteWarnings route={route} amount={amount} />}

            {IS_DEVNET && status !== "success" && (
              <Notice tone="plain">
                Devnet: uses test SOL only. If your wallet warns about this transaction, switch it to Devnet (Phantom:
                Settings → Developer Settings → Testnet Mode).
              </Notice>
            )}

            {/* Status */}
            {status === "signing" && slow && (
              <Notice tone="plain">
                Waiting for your wallet. If you approved it, the deposit shows here as soon as it lands. You can close
                this: a deposit that lands shows in your Portfolio.
              </Notice>
            )}
            {status === "error" && error && <Notice tone="error">{error}</Notice>}

            {status === "success" && (
              <Notice tone="success">
                {quote?.position
                  ? `Deposit confirmed. Your ${quote.outputToken.symbol} is supplied to ${quote.position} and earning yield. Withdraw it any time from your Portfolio.`
                  : `Deposit confirmed. Your ${quote?.outputToken.symbol} is in your wallet and earning yield.`}
              </Notice>
            )}

            {/* Right after a deposit is when a user most wants to hear if the route changes */}
            {status === "success" && <RouteAlertToggle route={route} />}

            {status === "unconfirmed" && (
              <Notice tone="warning">
                Transaction sent, but Hermes could not confirm it yet. Check Solscan before depositing again.
              </Notice>
            )}

            {signature && (
              <a
                href={explorerTxUrl(signature)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1 text-small text-muted-foreground hover:text-teal"
              >
                View on Solscan <ExternalLink className="size-3" />
              </a>
            )}

            {/* Action */}
            {status === "success" || status === "unconfirmed" ? (
              <button type="button" onClick={() => onOpenChange(false)} className="btn-frame pill-44 w-full text-body">
                Done
              </button>
            ) : stale && status === "ready" ? (
              <button type="button" onClick={() => setRequote((n) => n + 1)} className="btn-primary pill-44 w-full text-body">
                Get a new quote
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (working) return
                  if (askAgain) setAttempt((n) => n + 1)
                  else void handleConfirm()
                }}
                // Working on it: the button stays focused but does nothing, since turning it off would drop the keyboard out
                // of the dialog. A failed build keeps its quote, so it can be tried again.
                disabled={!working && ((!quote && !askAgain) || !publicKey)}
                aria-disabled={working}
                className="btn-primary pill-44 w-full text-body"
              >
                {(status === "signing" || status === "confirming") && <Loader2 className="size-4 animate-spin" />}
                {status === "signing"
                  ? "Approve in wallet..."
                  : status === "confirming"
                    ? progress
                      ? `Sending ${progress.current} of ${progress.total}...`
                      : "Confirming..."
                    : status === "error" && (quote || askAgain)
                      ? "Try again"
                      : status === "error"
                        ? "No quote to confirm"
                        : "Confirm deposit"}
              </button>
            )}
            <p className="-mt-1 text-center text-small text-muted-foreground">
              Hermes builds the transaction. You sign it in your wallet. Funds never pass through Hermes.
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// Only what is true of the route right now (owner's call, 6 Dec 2026: kept short for signing): a reserve nearly all
// borrowed, little that can leave, a deposit that is large beside the route, and a recent incident. The rest of what can go wrong is on the route page and in Docs.
export function RouteWarnings({ route, amount }: { route: YieldRoute; amount: number }) {
  const large = largeShareNote(route, amount)
  return (
    <>
      {large && <Notice tone="warning">{large}</Notice>}
      {typeof route.utilization === "number" && route.utilization >= HIGH_UTILIZATION && (
        <Notice tone="warning">
          {Math.min(100, Math.round(route.utilization * 100))}% of this {route.token} reserve is borrowed. Withdrawals may have
          to wait until borrowers repay or new deposits arrive.
        </Notice>
      )}
      {withdrawablePercent(route) !== null && exitTight(route) && (
        <Notice tone="warning">
          {route.protocol === "perena" ? (
            tightExitNote(route)
          ) : (
            <>
              Only {withdrawablePercent(route)}% of this {route.token} reserve can be withdrawn right now. Withdrawals may have
              to wait until borrowers repay or {route.name}&apos;s withdrawal limit widens.
            </>
          )}
        </Notice>
      )}
      {incidentNote(route) && <Notice tone="warning">{incidentNote(route)}</Notice>}
      {route.watch?.events
        .filter((event) => !event.hold)
        .map((event) => (
          <Notice key={event.kind} tone="warning">
            {event.title}. Hermes is watching it.
          </Notice>
        ))}
      <StableWarning route={route} />
    </>
  )
}

// A route that pays back in a stablecoin trading 0.5% or more under $1 (CoinGecko, read by the API every minute)
let stableRead: { at: number; stables: StablePeg[] } | null = null

function StableWarning({ route }: { route: YieldRoute }) {
  const stablecoin = route.category !== "liquid-staking" && (route.token === "USDC" || route.token === "USDT" || route.token === "JupUSD")
  const [stables, setStables] = useState<StablePeg[] | null>(() => stableRead?.stables ?? null)
  useEffect(() => {
    if (!stablecoin) return
    if (stableRead && Date.now() - stableRead.at < 60_000) {
      setStables(stableRead.stables)
      return
    }
    const controller = new AbortController()
    MarketDataAPI.stable({ signal: controller.signal })
      .then((list) => {
        stableRead = { at: Date.now(), stables: list.stables }
        setStables(list.stables)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [stablecoin])
  const text = stablecoin ? stableWarningText(stables?.find((s) => s.symbol === route.token) ?? null) : null
  return text ? <Notice tone="warning">{text}</Notice> : null
}

/**
 * A swap's Jito tip. Where the browser sends the swap through Jito (lib/send-transaction.ts) it reads as the MEV
 * protection it buys. Through Mobile Wallet Adapter the wallet app sends it, so only the tip shows. `viaJito` decides
 * for a dialog that sends every part itself (the split).
 */
export function JitoRow({ tipSol, viaJito }: { tipSol: number | null | undefined; viaJito?: boolean }) {
  const { wallet, signTransaction } = useWallet()
  if (!tipSol) return null
  const tip = `${tipSol.toLocaleString(undefined, { maximumSignificantDigits: 2 })} SOL`
  // While Jito keeps failing for everyone (the send plan), most swaps go the usual way: no promise of Jito then
  return (viaJito ?? sendsThroughJito(wallet?.adapter.name, Boolean(signTransaction))) && jitoOn() ? (
    <Row label="MEV protection">Jito · {tip} tip</Row>
  ) : (
    <Row label="Jito tip">{tip}</Row>
  )
}

export function Row({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      {/* The label keeps its line: a long value wraps instead */}
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className={cn("m-0 text-right font-medium", className)}>{children}</dd>
    </div>
  )
}

const NOTICE_TONES = {
  warning: "border-warning-line bg-warning-surface text-warning",
  error: "border-destructive-line bg-destructive-surface text-destructive",
  success: "border-teal-line bg-teal-surface text-teal",
  plain: "border-frame bg-secondary text-foreground",
}

// The arrow between what leaves and what lands, a circle on the seam like the wing's round ends (owner's call, 6 Dec
// 2026: the brand's shapes, never a diamond). A 4px ring in the dialog's fill cuts it out of both boxes.
export function SeamArrow() {
  return (
    <div aria-hidden="true" className="relative z-10 h-1.5">
      <span className="absolute left-1/2 top-1/2 grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-4 border-card bg-secondary">
        <ArrowDown className="size-3.5 text-muted-foreground" strokeWidth={2.25} />
      </span>
    </div>
  )
}

export function Notice({ tone, children }: { tone: keyof typeof NOTICE_TONES; children: React.ReactNode }) {
  const Icon = tone === "success" ? CheckCircle2 : tone === "error" ? AlertCircle : AlertTriangle
  return (
    // An error stays selectable, so it can be copied into a message to the team
    <div role={tone === "error" ? "alert" : undefined} className={cn("flex items-start gap-2.5 rounded-row border px-3.5 py-3 text-small", NOTICE_TONES[tone], tone === "error" && "select-text")}>
      <Icon className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </div>
  )
}
