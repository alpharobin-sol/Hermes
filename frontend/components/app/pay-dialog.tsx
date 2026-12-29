"use client"

import { useEffect, useRef, useState } from "react"
import { useConnection, useWallet } from "@solana/wallet-adapter-react"
import { VersionedTransaction } from "@solana/web3.js"
import { ExternalLink, Loader2 } from "lucide-react"

import { cn } from "@/lib/utils"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { NoAnswer } from "@/lib/api/ask"
import { DepositAPI, type DepositFinish, type DepositQuote } from "@/lib/api/deposit-api"
import type { YieldRoute } from "@/lib/api/yield-api"
import { formatPercent } from "@/lib/helpers/formatters"
import { explorerTxUrl } from "@/lib/network"
import { Medallion, typeLabel } from "./rate-board"
import { JitoRow, Notice, Row, RouteWarnings, SeamArrow, base64ToBytes } from "./deposit-dialog"
import { RouteAlertToggle, useAlerts } from "./alerts"
import { isDeclined, notSentText, sendAndWatch, sendSigned, signAllReported, useSlowWallet } from "@/lib/send-transaction"
import { markPortfolioChanged } from "@/lib/portfolio-changed"
import { markStep } from "@/lib/onboarding"
import { reportUsage } from "@/lib/api/usage"
import { PriceCheck } from "./price-check"
import { useQuoteTracking } from "./use-quote-tracking"
import { Spoken } from "./spoken"
import { edgeText, routerLabel } from "@/lib/router-label"

// A deposit paid with another token than the route's own (Pay with). One swap when Jupiter reaches the token the route
// holds in the wallet (staking tokens, Jupiter Lend). Into a position, the swap and the deposit share one transaction
// when they fit (Project 0, Kamino vaults); otherwise two steps, like Reroute: the swap, then, once it lands, the deposit
// of what it paid into the wallet. If step 2 fails, what the swap bought waits in the wallet.

type Status =
  | "quoting"
  | "ready"
  | "rent-ready" // one signature that opens an account: its one-time rent is shown before it is signed
  | "signing" // the swap, or the only step
  | "confirming"
  | "finishing" // building step 2 from what the swap paid in
  | "step2-ready" // step 2 carries a one-time rent: shown before it is signed
  | "step2-signing"
  | "step2-confirming"
  | "step2-error"
  | "success"
  | "error"

const amountText = (value: string | number, digits = 6) => Number(value).toLocaleString(undefined, { maximumFractionDigits: digits })

function errorText(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  if (isDeclined(err)) return "You declined in your wallet. Nothing was sent."
  return message || "Deposit failed"
}

export function PayDialog({
  open,
  onOpenChange,
  route,
  amount,
  pay,
  onDeposited,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  route: YieldRoute
  amount: number // in the route's token
  pay: string // the token paid with
  onDeposited?: () => void
}) {
  const { connection } = useConnection()
  const { publicKey, sendTransaction, signAllTransactions, signTransaction, wallet: connected } = useWallet()
  const { addHeld } = useAlerts()

  const [status, setStatus] = useState<Status>("quoting")
  useQuoteTracking(open, "pay", route.id, status)
  const [quote, setQuote] = useState<DepositQuote | null>(null)
  const [error, setError] = useState<string | null>(null)
  // A quote Hermes never answered can be asked for again
  const [attempt, setAttempt] = useState(0)
  const [unanswered, setUnanswered] = useState(false)
  const [signature, setSignature] = useState<string | null>(null)
  const [step1, setStep1] = useState<string | null>(null) // the swap's signature, once it is confirmed
  const [finish, setFinish] = useState<DepositFinish | null>(null)
  // The step in flight, stopped when the dialog closes
  const inFlight = useRef<AbortController | null>(null)
  const follow = () => {
    inFlight.current?.abort()
    inFlight.current = new AbortController()
    return inFlight.current.signal
  }
  useEffect(() => {
    if (!open) inFlight.current?.abort()
  }, [open])

  // A fresh quote every time the dialog opens
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    setStatus("quoting")
    setQuote(null)
    setError(null)
    setSignature(null)
    setStep1(null)
    setFinish(null)
    DepositAPI.getQuote({ routeId: route.id, amount, payWith: pay }, { signal: controller.signal })
      .then((q) => {
        setQuote(q)
        setStatus("ready")
      })
      .catch((err) => {
        if (err?.name === "AbortError") return
        setUnanswered(err instanceof NoAnswer)
        setError(errorText(err))
        setStatus("error")
      })
    return () => controller.abort()
  }, [open, route.id, amount, pay, attempt])

  const plan = quote?.pay ?? null
  const steps = plan?.steps ?? route.payWith?.steps ?? 1

  // Send one built transaction through the wallet and follow it to the chain. Null when the dialog closed first.
  // How each send goes is reported for this deposit paid in another token, and its route (Engine IV)
  const sendReport = { kind: "pay" as const, routeId: route.id, wallet: connected?.adapter.name }

  const sendAndConfirm = async (encoded: string, lastValidBlockHeight: number, confirming: Status, signal: AbortSignal, usageId?: string | null) => {
    if (!publicKey) return null
    const outcome = await sendAndWatch({
      connection,
      sendTransaction,
      transaction: VersionedTransaction.deserialize(base64ToBytes(encoded)),
      user: publicKey,
      lastValidBlockHeight,
      signal,
      usageId,
      report: sendReport,
      onSigned: (sig) => {
        setSignature(sig)
        setStatus(confirming)
        reportUsage(usageId, sig)
      },
      // A wallet whose own send failed signs only, and Hermes sends
      signTransaction,
      walletName: connected?.adapter.name,
    })
    if (outcome.kind === "stopped") return null
    if (outcome.kind === "declined") throw new Error("You declined in your wallet. Nothing was sent.")
    if (outcome.kind === "expired") {
      throw new Error(
        notSentText(outcome, "it", "Nothing left your wallet") ??
          "Your wallet didn't answer, and Hermes didn't see it land. If your wallet shows it was sent, check it on Solscan before trying again."
      )
    }
    setSignature(outcome.signature)
    reportUsage(usageId, outcome.signature)
    if (outcome.failed) throw new Error("failed on-chain")
    return outcome.signature
  }

  const landed = () => {
    setStatus("success")
    markPortfolioChanged()
    markStep("deposit")
    // Alerts that follow the wallet take in the new route
    addHeld(route.id)
    onDeposited?.()
  }

  // Step 2: build the deposit of what the swap paid in, then sign it, unless it carries a one-time rent to show first
  const runStep2 = async (swapSignature: string, signNow: boolean) => {
    if (!publicKey) return
    const signal = follow()
    try {
      let built = finish
      if (!built) {
        setStatus("finishing")
        built = await DepositAPI.finish({ routeId: route.id, amount, payWith: pay, userPublicKey: publicKey.toBase58(), signature: swapSignature })
        if (signal.aborted) return
        setFinish(built)
        if (Number(built.quote.setupCostSol) > 0 && !signNow) {
          setStatus("step2-ready")
          return
        }
      }
      setStatus("step2-signing")
      const encoded = built.transactions?.length ? built.transactions : [built.transaction]
      const transactions = encoded.map((tx) => VersionedTransaction.deserialize(base64ToBytes(tx)))
      // More than one transaction is signed up front and sent in order
      const signed = transactions.length > 1 && signAllTransactions ? await signAllReported(signAllTransactions, transactions, sendReport) : null
      for (let i = 0; i < transactions.length; i++) {
        const last = i === transactions.length - 1
        if (!signed) {
          let sig: string | null
          try {
            sig = await sendAndConfirm(encoded[i], built.lastValidBlockHeight, "step2-confirming", signal, last ? built.usageId : null)
          } catch (err) {
            if (err instanceof Error && err.message === "failed on-chain") throw new Error("Step 2 failed on-chain. Nothing was deposited.")
            throw err
          }
          if (!sig) return
          continue
        }
        const raw = signed[i].serialize()
        const sig = await sendSigned(connection, signed[i], last ? built.usageId : null, sendReport)
        setSignature(sig)
        setStatus("step2-confirming")
        if (last) reportUsage(built.usageId, sig)
        const outcome = await sendAndWatch({
          connection,
          sendTransaction: async () => sig,
          transaction: signed[i],
          user: publicKey,
          lastValidBlockHeight: built.lastValidBlockHeight,
          signal,
          rebroadcast: raw,
          usageId: last ? built.usageId : null,
          report: sendReport,
        })
        if (outcome.kind === "stopped") return
        if (outcome.kind !== "landed") throw new Error("Step 2 didn't land. Nothing was deposited.")
        if (outcome.failed) throw new Error("Step 2 failed on-chain. Nothing was deposited.")
      }
      if (signal.aborted) return
      landed()
    } catch (err) {
      if (signal.aborted) return
      // A failed build or a declined signature starts step 2 over with a fresh transaction
      setFinish(null)
      setError(errorText(err))
      setStatus("step2-error")
    }
  }

  // `rentSeen`: the one-time rent of a one-signature deposit was shown, so this build is signed straight away
  const handleConfirm = async (rentSeen = false) => {
    if (!publicKey) return
    const signal = follow()
    try {
      setStatus("signing")
      setError(null)
      const built = await DepositAPI.buildTransaction({ routeId: route.id, amount, payWith: pay, userPublicKey: publicKey.toBase58() })
      if (signal.aborted) return
      setQuote(built.quote)
      // A swap and a first deposit in one transaction open the position's accounts: show their rent before signing
      if ((built.steps ?? 1) === 1 && Number(built.quote.setupCostSol) > 0 && !rentSeen) {
        setStatus("rent-ready")
        return
      }
      let sig: string | null
      try {
        sig = await sendAndConfirm(built.transaction, built.lastValidBlockHeight, "confirming", signal, built.usageId)
      } catch (err) {
        if (err instanceof Error && err.message === "failed on-chain") throw new Error(`The swap failed on-chain. Nothing left your wallet.`)
        throw err
      }
      if (!sig) return
      if ((built.steps ?? 1) === 1) {
        landed()
        return
      }
      setStep1(sig)
      markPortfolioChanged()
      await runStep2(sig, false)
    } catch (err) {
      if (signal.aborted) return
      setError(errorText(err))
      setStatus("error")
    }
  }

  const busy = ["signing", "confirming", "finishing", "step2-signing", "step2-confirming"].includes(status)
  const slow = useSlowWallet(status === "signing" || status === "step2-signing")
  const position = quote?.position ?? null
  const swapLabel = plan ? routerLabel(plan.routeLabels) : ""
  const cost = plan?.cost ?? null
  const doneText =
    position
      ? `Deposit confirmed. ${amountText(finish?.quote.inAmount ?? quote?.inAmount ?? amount)} ${route.token} went into ${position ?? route.name} and is earning yield.`
      : `Deposit confirmed. Your ${quote?.outputToken.symbol ?? route.receipt} is in your wallet and earning yield.`

  // Said to screen readers as it goes. Errors speak for themselves (Notice).
  const spoken =
    status === "quoting"
      ? "Getting a quote."
      : status === "ready" && quote
        ? `You receive about ${amountText(quote.outAmount)} ${quote.outputToken.symbol}.`
        : status === "signing" || status === "step2-signing"
          ? "Approve in your wallet."
          : status === "confirming" || status === "step2-confirming"
            ? "Sent. Confirming."
            : status === "finishing"
              ? "Building step 2."
              : status === "rent-ready" || status === "step2-ready"
                ? "Ready to sign. Opening the account has a one-time cost, shown here."
                : status === "success"
                  ? doneText
                  : ""
  const askAgain = status === "error" && !quote && unanswered
  const working = busy || (status === "quoting" && attempt > 0)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[452px] gap-0 rounded-card border-gilt bg-card p-1 shadow-dialog sm:max-w-[452px] [&>[data-slot=dialog-close]]:right-5 [&>[data-slot=dialog-close]]:top-5">
        <div className="plaque-inner max-h-[calc(100dvh-4rem)] overflow-y-auto">
          <Spoken>{spoken ?? ""}</Spoken>
          <DialogHeader className="flex-row items-start gap-3 border-b border-hairline p-5 pb-3.5 pr-12 text-left">
            <Medallion route={route} className="size-11 text-lead" />
            <div className="flex min-w-0 flex-col gap-0.5">
              <DialogTitle className="font-display text-heading font-bold">Deposit into {route.name}</DialogTitle>
              <DialogDescription className="text-small text-muted-foreground">
                {typeLabel(route)} · paid with {pay}
              </DialogDescription>
            </div>
          </DialogHeader>

          <div className="flex flex-col gap-4 p-5">
            {/* You pay, you receive */}
            <div className="flex flex-col">
              <div className="flex flex-col gap-1 rounded-field border border-border bg-background px-4 py-3.5">
                <span className="label-caps text-micro">You pay</span>
                {plan ? (
                  <span className="text-heading font-semibold">
                    {amountText(plan.amount)} {plan.token.symbol}
                  </span>
                ) : status === "quoting" ? (
                  <span className="flex items-center gap-2 text-body text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" /> Fetching quote...
                  </span>
                ) : (
                  <span className="text-body text-muted-foreground">—</span>
                )}
              </div>
              <SeamArrow />
              <div className="flex flex-col gap-1 rounded-field border border-gilt bg-accent px-4 py-3.5">
                <span className="label-caps text-micro">You receive</span>
                {quote && position ? (
                  <>
                    <span className="text-heading font-semibold text-ink">
                      ≈ {amountText(quote.inAmount)} {quote.inputToken.symbol} in {position}
                    </span>
                    <span className="text-small text-muted-foreground">
                      What the swap buys goes into your own {position} {route.curator ? "vault position" : "account"}. Withdraw it from
                      your Portfolio.
                    </span>
                  </>
                ) : quote ? (
                  <>
                    <span className="text-heading font-semibold text-ink">
                      ≈ {amountText(quote.outAmount)} {quote.outputToken.symbol}
                    </span>
                    <span className="text-small text-muted-foreground">
                      {plan?.value
                        ? `Worth about ${amountText(plan.value, 4)} ${route.token}. Sits in your own wallet and earns yield.`
                        : "Sits in your own wallet and earns yield."}
                    </span>
                  </>
                ) : (
                  <span className="text-body text-muted-foreground">—</span>
                )}
              </div>
            </div>

            {plan && (
              <dl className="m-0 flex flex-col gap-2 text-small">
                <Row label="Swap">{swapLabel}</Row>
                {edgeText(plan.beat) && <Row label="Next best route">{edgeText(plan.beat)}</Row>}
                <Row label={position ? "Swap minimum" : "Minimum received"}>
                  {amountText(plan.swapMinOut)} {plan.swapTo.symbol}
                </Row>
                <Row label="Price impact" className={cn(plan.priceImpactPct > 0.5 && "text-warning")}>
                  {plan.priceImpactPct < 0.01 ? "<0.01%" : formatPercent(plan.priceImpactPct)}
                </Row>
                <Row label="Slippage">{formatPercent(plan.slippageBps / 100)}</Row>
                <PriceCheck
                  from={{ mint: plan.token.mint, symbol: plan.token.symbol, amount: Number(plan.amount) }}
                  to={{ mint: plan.swapTo.mint, symbol: plan.swapTo.symbol, amount: Number(plan.swapOut) }}
                />
                <JitoRow tipSol={plan.jitoTipSol} />
                {cost !== null && (
                  <Row label="Cost to swap" className={cn(cost > 0.005 && "text-warning")}>
                    {cost <= 0.0001 ? "<0.01%" : formatPercent(cost * 100)}
                  </Row>
                )}
                <Row label="Steps">
                  {steps === 2 ? "Swap, then deposit: two signatures" : position ? "Swap and deposit: one signature" : "One swap, one signature"}
                </Row>
                {/* In one transaction the deposit puts in the swap's minimum: what lands above it stays in the wallet */}
                {plan.leftover && Number(plan.leftover) > 0 && (
                  <Row label="Stays in your wallet">
                    ≈ {amountText(plan.leftover)} {route.token}
                  </Row>
                )}
                {status === "rent-ready" && Number(quote?.setupCostSol) > 0 && (
                  <Row label="One-time account rent">{amountText(quote?.setupCostSol ?? 0)} SOL</Row>
                )}
                {position && <Row label="Rate">Variable, set by borrowing demand</Row>}
                {route.safety && <Row label="Safety Score">{route.safety.score}/100</Row>}
                <Row label="Hermes fee">0%</Row>
              </dl>
            )}

            {status !== "success" && <RouteWarnings route={route} amount={amount} />}

            {step1 && status !== "success" && (
              <Notice tone="success">
                Step 1 of 2 confirmed. {finish ? `${amountText(finish.received)} ${route.token}` : `The ${route.token}`} is in your wallet.
                {finish?.kept && ` ${amountText(finish.kept)} ${route.token} stays there.`}
              </Notice>
            )}
            {status === "rent-ready" && (
              <Notice tone="plain">
                This deposit opens your {position ?? route.name} account: {amountText(quote?.setupCostSol ?? 0)} SOL of one-time account
                rent, in the same signature.
              </Notice>
            )}
            {status === "step2-ready" && finish && (
              <Notice tone="plain">
                Step 2 deposits {amountText(finish.quote.inAmount)} {finish.quote.inputToken.symbol} into {position ?? route.name}. A first
                deposit pays {amountText(finish.quote.setupCostSol ?? 0)} SOL of one-time account rent.
              </Notice>
            )}
            {(status === "signing" || status === "step2-signing") && slow && (
              <Notice tone="plain">
                Waiting for your wallet. If you approved it, it shows here as soon as it lands. You can close this: Portfolio
                updates when it lands.
              </Notice>
            )}
            {status === "error" && error && <Notice tone="error">{error}</Notice>}
            {status === "step2-error" && (
              <Notice tone="error">
                Step 2 didn&apos;t go through: {error} The {route.token} from the swap is safe in your wallet. Try step 2 again, or
                deposit it from the app.
              </Notice>
            )}
            {status === "success" && <Notice tone="success">{doneText}</Notice>}
            {status === "success" && <RouteAlertToggle route={route} />}
            {signature && (
              <a
                href={explorerTxUrl(signature)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1 text-small text-muted-foreground hover:text-ink"
              >
                View on Solscan <ExternalLink className="size-3" />
              </a>
            )}

            {status === "success" ? (
              <button type="button" onClick={() => onOpenChange(false)} className="btn-frame pill-52 w-full text-body">
                Done
              </button>
            ) : status === "rent-ready" ? (
              <button type="button" onClick={() => handleConfirm(true)} className="btn-teal pill-52 w-full text-body">
                Sign and deposit
              </button>
            ) : status === "step2-ready" || status === "step2-error" ? (
              <button type="button" onClick={() => step1 && runStep2(step1, true)} className="btn-teal pill-52 w-full text-body">
                {status === "step2-ready" ? "Sign step 2" : "Try step 2 again"}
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
                disabled={!working && ((!quote && !askAgain) || status === "quoting" || !publicKey)}
                aria-disabled={working}
                className="btn-teal pill-52 w-full text-body"
              >
                {busy && <Loader2 className="size-4 animate-spin" />}
                {status === "signing"
                  ? steps === 2
                    ? "Approve the swap in wallet..."
                    : "Approve in wallet..."
                  : status === "confirming"
                    ? steps === 2
                      ? "Confirming step 1..."
                      : "Confirming..."
                    : status === "finishing"
                      ? "Building step 2..."
                      : status === "step2-signing"
                        ? "Approve step 2 in wallet..."
                        : status === "step2-confirming"
                          ? "Confirming step 2..."
                          : status === "error" && (quote || askAgain)
                            ? "Try again"
                            : steps === 2
                              ? "Swap and deposit"
                              : "Confirm deposit"}
              </button>
            )}
            <p className="-mt-1 text-center text-small text-muted-foreground">
              Hermes builds each transaction. You sign it in your wallet. Funds never touch Hermes.
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
