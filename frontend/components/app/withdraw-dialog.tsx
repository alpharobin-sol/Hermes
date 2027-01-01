"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useConnection, useWallet } from "@solana/wallet-adapter-react"
import { VersionedTransaction } from "@solana/web3.js"
import { ExternalLink, Loader2 } from "lucide-react"

import { cn } from "@/lib/utils"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { NoAnswer } from "@/lib/api/ask"
import { WithdrawAPI, type WithdrawFinish, type WithdrawQuote } from "@/lib/api/withdraw-api"
import { formatPercent } from "@/lib/helpers/formatters"
import { explorerTxUrl } from "@/lib/network"
import { AmountInput } from "./amount-input"
import { JitoRow, Notice, Row, SeamArrow, base64ToBytes } from "./deposit-dialog"
import type { Position } from "./portfolio"
import { isDeclined, notSentText, sendAndWatch, useSlowWallet } from "@/lib/send-transaction"
import { RouteLogo } from "@/components/route-logo"
import { reportUsage } from "@/lib/api/usage"
import { TokenToggle, tokenChoices } from "./token-toggle"
import { ApprovalSteps, ChangeNote, LaterText, PartWay, stepStates, type Leg, type Phase } from "./approval-steps"
import { PriceCheck } from "./price-check"
import { useQuoteTracking } from "./use-quote-tracking"
import { Spoken } from "./spoken"
import { edgeText, routerLabel } from "@/lib/router-label"

// Withdraw from a position in the wallet, the way a deposit works in reverse: Hermes builds the transaction and the
// wallet signs it. Staking tokens swap back to SOL on Jupiter. Kamino Lend and Jupiter Lend pay the token back.
// Paid out in another token (USDC from a SOL route, SOL from a USDC route): a token in the wallet (a staking token, a
// jl token) is one Jupiter swap into it; a position (Kamino, Project 0) is the protocol's withdrawal, then once it lands
// the swap of what it paid in. If step 2 fails, what step 1 paid out waits in the wallet.

type Status =
  | "idle"
  | "quoting"
  | "ready"
  | "count-ready" // the build takes another number of signatures than the quote: shown before step 1 is signed
  | "signing" // step 1, or the only step
  | "confirming"
  | "finishing" // building step 2 from what step 1 paid in
  | "step2-signing"
  | "step2-confirming"
  | "step2-error"
  | "success"
  | "unconfirmed"
  | "error"

const DEBOUNCE_MS = 400

function amountText(value: string | number, digits = 6): string {
  return Number(value).toLocaleString(undefined, { maximumFractionDigits: digits })
}

function errorText(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  if (isDeclined(err)) return "You declined in your wallet. Nothing was sent."
  return message || "Withdrawal failed"
}

const swapLabel = (labels: string[]) => routerLabel(labels)

// The legs each signature carries: the protocol's withdrawal, a swap out of a token in the wallet, or both, together when
// they fit one transaction
const withdrawGroups = (method: WithdrawQuote["method"], steps: number): Leg[][] =>
  method === "direct" ? [["withdraw"]] : method === "jupiter-swap" ? [["swap"]] : steps === 2 ? [["withdraw"], ["swap"]] : [["withdraw", "swap"]]

export function WithdrawDialog({
  position,
  open,
  onOpenChange,
  onDone,
}: {
  position: Position
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone: () => void
}) {
  const { connection } = useConnection()
  const { publicKey, sendTransaction, signTransaction, wallet: connected } = useWallet()
  const lending = position.category === "lending"
  const unit = lending ? position.token : position.holding.symbol
  const heldStart = lending ? (position.value ?? 0) : position.holding.amount
  const receiveOptions = tokenChoices(position.token)

  const [amount, setAmount] = useState("")
  const [all, setAll] = useState(false)
  const [receive, setReceive] = useState(position.token)
  const [status, setStatus] = useState<Status>("idle")
  useQuoteTracking(open, "withdraw", position.routeId, status)
  const [quote, setQuote] = useState<WithdrawQuote | null>(null)
  const [error, setError] = useState<string | null>(null)
  // A quote Hermes never answered can be asked for again
  const [attempt, setAttempt] = useState(0)
  const [unanswered, setUnanswered] = useState(false)
  const [signature, setSignature] = useState<string | null>(null)
  const [step1, setStep1] = useState<string | null>(null) // step 1's signature, once it is confirmed
  const [finish, setFinish] = useState<WithdrawFinish | null>(null)
  // What the review shows of the signatures, none of it read by the steps themselves: how many the review showed before
  // a build that changed them, and whether the last stop was a decline
  const [quoted, setQuoted] = useState<number | null>(null)
  const [declined, setDeclined] = useState(false)
  // The step in flight, stopped when the dialog closes
  const inFlight = useRef<AbortController | null>(null)
  const follow = () => {
    inFlight.current?.abort()
    inFlight.current = new AbortController()
    return inFlight.current.signal
  }
  const slow = useSlowWallet(status === "signing" || status === "step2-signing")
  useEffect(() => {
    if (!open) inFlight.current?.abort()
  }, [open])

  // A fresh start every time the dialog opens
  useEffect(() => {
    if (!open) return
    setAmount("")
    setAll(false)
    setReceive(position.token)
    setStatus("idle")
    setQuote(null)
    setError(null)
    setSignature(null)
    setStep1(null)
    setFinish(null)
    setQuoted(null)
    setDeclined(false)
  }, [open, position.token])

  const wallet = publicKey?.toBase58()
  const wanted = all || Number(amount) > 0
  const other = receive !== position.token
  const params = () => ({
    routeId: position.routeId,
    amount: all ? undefined : amount,
    all,
    receive: other ? receive : undefined,
    userPublicKey: publicKey!.toBase58(),
  })

  // Quote as the amount or the token changes, a moment after typing stops
  useEffect(() => {
    if (!open || !wallet || !wanted || !["idle", "quoting", "ready", "error"].includes(status)) return
    const controller = new AbortController()
    setStatus("quoting")
    setError(null)
    const timer = setTimeout(() => {
      WithdrawAPI.quote(
        { routeId: position.routeId, amount: all ? undefined : amount, all, receive: other ? receive : undefined, userPublicKey: wallet },
        controller.signal
      )
        .then((q) => {
          setQuote(q)
          setStatus("ready")
        })
        .catch((err) => {
          if (err?.name === "AbortError") return
          setQuote(null)
          setUnanswered(err instanceof NoAnswer)
          setError(errorText(err))
          setStatus("error")
        })
    }, DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
    // status is left out on purpose: a quote should not re-run when it finishes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, wallet, amount, all, receive, position.routeId, attempt])

  const held = quote ? Number(quote.held) : heldStart
  const onAmount = (value: string) => {
    setAmount(value)
    setAll(false)
    if (!value) {
      setQuote(null)
      setStatus("idle")
    }
  }
  const useMax = () => {
    setAmount(String(held))
    setAll(true)
  }
  const onReceive = (symbol: string) => {
    if (symbol === receive) return
    setReceive(symbol)
    // The old quote names the old token: clear it until the new one arrives
    setQuote(null)
    if (!wanted) setStatus("idle")
  }

  // Send one built transaction through the wallet and follow it to the chain, from the wallet's answer or the chain,
  // whichever comes first. Null when the dialog closed first.
  const sendAndConfirm = async (
    encoded: string,
    lastValidBlockHeight: number,
    confirming: Status,
    signal: AbortSignal,
    what: string,
    nothing: string,
    usageId?: string | null
  ): Promise<string | null> => {
    if (!publicKey) return null
    const outcome = await sendAndWatch({
      connection,
      sendTransaction,
      transaction: VersionedTransaction.deserialize(base64ToBytes(encoded)),
      user: publicKey,
      lastValidBlockHeight,
      signal,
      usageId,
      // How each send goes is reported for this withdrawal and route (Engine IV)
      report: { kind: "withdraw", routeId: position.routeId, wallet: connected?.adapter.name },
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
      // A known reason: nothing went out. No answer and nothing seen on chain: Hermes can't promise nothing was sent
      // (a refreshed blockhash could still land), so don't invite a blind retry.
      throw new Error(
        notSentText(outcome, what, nothing) ??
          `Your wallet didn't answer, and Hermes didn't see ${what} land. If your wallet shows it was sent, check it on Solscan before trying again.`
      )
    }
    setSignature(outcome.signature)
    reportUsage(usageId, outcome.signature)
    if (outcome.failed) throw new Error(`${what.charAt(0).toUpperCase() + what.slice(1)} failed on-chain. ${nothing}.`)
    return outcome.signature
  }

  // Step 2: the swap of what step 1 paid into the wallet, built from its confirmed transaction
  const runStep2 = async (step1Signature: string) => {
    if (!publicKey) return
    const signal = follow()
    try {
      setStatus("finishing")
      setError(null)
      const built = await WithdrawAPI.finish({ ...params(), signature: step1Signature })
      if (signal.aborted) return
      setFinish(built)
      setStatus("step2-signing")
      const sig = await sendAndConfirm(built.transaction, built.lastValidBlockHeight, "step2-confirming", signal, "the swap", "Nothing was swapped", built.usageId)
      if (!sig) return
      setStatus("success")
      onDone()
    } catch (err) {
      if (signal.aborted) return
      setDeclined(isDeclined(err))
      setError(errorText(err))
      setStatus("step2-error")
    }
  }

  // `seen`: the number of signatures the review showed of this build before the person signed again. A rebuild that
  // matches is signed straight away; one that doesn't is shown first.
  const handleWithdraw = async (seen: { steps: number } | null = null) => {
    if (!publicKey) return
    const signal = follow()
    // The signatures the review showed before this build: the quote's, or the build the person signed on
    const before = seen?.steps ?? quote?.steps ?? null
    try {
      setStatus("signing")
      setError(null)
      setDeclined(false)
      const built = await WithdrawAPI.build(params())
      if (signal.aborted) return
      setQuote(built.quote)
      // The build decides how many signatures: another number than the review showed is shown before the wallet opens,
      // with the tip it brings
      if (before !== null && (built.quote.steps ?? 1) !== before) {
        setQuoted(before)
        setStatus("count-ready")
        return
      }
      const sig = await sendAndConfirm(
        built.transaction,
        built.lastValidBlockHeight,
        "confirming",
        signal,
        "the withdrawal",
        "Nothing left your position",
        built.usageId
      )
      // The dialog closed while it was in flight
      if (!sig) return
      if ((built.quote.steps ?? 1) === 2) {
        setStep1(sig)
        onDone()
        await runStep2(sig)
        return
      }
      setStatus("success")
      onDone()
    } catch (err) {
      if (signal.aborted) return
      setDeclined(isDeclined(err))
      setError(errorText(err))
      setStatus("error")
    }
  }

  const busy = ["signing", "confirming", "finishing", "step2-signing", "step2-confirming"].includes(status)
  const locked = busy || step1 !== null || status === "success" || status === "count-ready"
  // The protocol's withdrawal and a swap: in one transaction when both fit, else two signatures
  const chained = quote?.method === "withdraw-swap"
  const twoStep = chained && quote?.steps === 2
  const swapped = quote?.method !== "direct"
  // Into another token, Hermes's own measure. Back to SOL, the sale against the pool value.
  const cost =
    quote?.cost ?? (quote?.value && Number(quote.value) > 0 ? 1 - Number(quote.outAmount) / Number(quote.value) : null)
  const limited = quote?.available !== null && quote?.available !== undefined && Number(quote.available) < held
  const landedAmount = finish?.outAmount ?? quote?.outAmount
  // The signatures as the review shows them: the quote's before a build, the build's after
  const groups = quote ? withdrawGroups(quote.method, quote.steps ?? 1) : []
  const phase: Phase =
    status === "success"
      ? "done"
      : status === "signing" || status === "step2-signing"
        ? "wallet"
        : status === "confirming" || status === "step2-confirming" || status === "unconfirmed"
          ? "confirming"
          : status === "finishing"
            ? "building"
            : status === "step2-error" || (status === "error" && quote)
              ? declined
                ? "declined"
                : "failed"
              : "ready"
  const approvals = stepStates(groups, { step: step1 ? 2 : 1, phase }, [step1 ?? signature, signature])
  const legDetails = quote
    ? {
        withdraw: `${position.token} out of ${quote.position ?? position.name}`,
        swap: `${quote.method === "jupiter-swap" ? quote.inputToken.symbol : position.token} to ${quote.outputToken.symbol} on Jupiter`,
      }
    : undefined
  const doneText = quote
    ? `Withdrawal confirmed. ${swapped ? "About " : ""}${amountText(landedAmount ?? 0)} ${quote.outputToken.symbol} is in your wallet${
        quote.rentBackSol ? `, plus ${amountText(quote.rentBackSol)} SOL of account rent back.` : "."
      }`
    : "Withdrawal confirmed."

  // Said to screen readers as it goes. Errors speak for themselves (Notice).
  const spoken =
    status === "quoting"
      ? "Getting a quote."
      : status === "ready" && quote
        ? `You get about ${amountText(quote.outAmount)} ${quote.outputToken.symbol}.`
        : status === "signing" || status === "step2-signing"
          ? "Approve in your wallet."
          : status === "confirming" || status === "step2-confirming"
            ? "Sent. Confirming."
            : status === "finishing"
              ? "Building step 2."
              : status === "success"
                ? doneText
                : status === "unconfirmed"
                  ? "Sent, but not confirmed yet. Check Solscan before trying again."
                  : ""
  const askAgain = status === "error" && !quote && unanswered
  const working = busy || (status === "quoting" && attempt > 0)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[452px] gap-0 rounded-card border-gilt bg-card p-1 shadow-dialog sm:max-w-[452px] [&>[data-slot=dialog-close]]:right-5 [&>[data-slot=dialog-close]]:top-5">
        <div className="plaque-inner max-h-[calc(100dvh-4rem)] overflow-y-auto">
          <Spoken>{spoken ?? ""}</Spoken>
          <DialogHeader className="flex-row items-start gap-3 border-b border-hairline p-5 pb-3.5 pr-12 text-left">
            <RouteLogo routeId={position.routeId} name={position.name} className="size-11 text-lead" />
            <div className="flex min-w-0 flex-col gap-0.5">
              <DialogTitle className="text-heading font-semibold">Withdraw from {position.name}</DialogTitle>
              <DialogDescription className="text-small text-muted-foreground">
                {lending
                  ? `${amountText(held, 6)} ${position.token} in ${position.name}`
                  : `${amountText(held, 6)} ${position.holding.symbol} in your wallet`}
              </DialogDescription>
            </div>
          </DialogHeader>

          <div className="flex flex-col gap-4 p-5">
            <div className="flex flex-col">
              <div className="flex flex-col gap-1.5 rounded-field border border-border bg-background px-4 py-3.5 focus-within:border-teal">
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor="withdraw-amount" className="label-caps text-micro">
                    You withdraw
                  </label>
                  <button
                    type="button"
                    onClick={useMax}
                    disabled={locked}
                    className="text-small font-medium text-teal underline underline-offset-2 disabled:opacity-50"
                  >
                    Max
                  </button>
                </div>
                <div className="flex items-center gap-3">
                  <AmountInput
                    id="withdraw-amount"
                    placeholder="0"
                    value={amount}
                    onValue={onAmount}
                    disabled={locked}
                    className="min-w-0 flex-1 bg-transparent p-0 text-heading font-semibold text-foreground outline-none"
                  />
                  <span className="shrink-0 text-body font-semibold">{unit}</span>
                </div>
              </div>
              <SeamArrow />
              <div className="flex flex-col gap-1.5 rounded-field border border-gilt bg-accent px-4 py-3.5">
                {/* The token to land, like a swap's output token: the route's own, or another the app holds */}
                <TokenToggle id="withdraw-receive" label="You get" options={receiveOptions} value={receive} onChange={onReceive} disabled={locked} />
                {quote ? (
                  <span className="text-heading font-semibold text-teal">
                    {swapped ? "≈ " : ""}
                    {amountText(quote.outAmount)} {quote.outputToken.symbol}
                  </span>
                ) : status === "quoting" ? (
                  <span className="flex items-center gap-2 text-body text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" /> Fetching quote...
                  </span>
                ) : (
                  <span className="text-body text-muted-foreground">—</span>
                )}
                {other && quote && (
                  <span className="text-small text-muted-foreground">
                    {chained && quote.withdrawn
                      ? twoStep
                        ? `Withdraws ${amountText(quote.withdrawn)} ${position.token} from ${quote.position}, then swaps it on Jupiter.`
                        : `Withdraws ${amountText(quote.withdrawn)} ${position.token} from ${quote.position} and swaps it on Jupiter, in one transaction.`
                      : `Sold for ${receive} on Jupiter in one swap.`}{" "}
                    <Link
                      href="/docs/withdrawing#other-token"
                      className="whitespace-nowrap underline underline-offset-2 transition-colors duration-150 hover:text-foreground"
                    >
                      How it works
                    </Link>
                  </span>
                )}
              </div>
            </div>

            {quote && (
              <dl className="m-0 flex flex-col gap-2 text-small">
                {/* Where the quote came from, the way Titan names the venue that won */}
                {chained ? (
                  <>
                    <Row label="Withdraw">{quote.position}</Row>
                    <Row label="Swap">{swapLabel(quote.routeLabels)}</Row>
                  </>
                ) : (
                  <Row label="Quote">{swapped ? swapLabel(quote.routeLabels) : quote.position}</Row>
                )}
                {edgeText(quote.beat) && <Row label="Next best route">{edgeText(quote.beat)}</Row>}
                {quote.method === "jupiter-swap" && quote.value && (
                  <Row label={lending ? "Worth" : "Worth in the pool"}>
                    {amountText(quote.value)} {position.token}
                  </Row>
                )}
                {swapped && cost !== null && (
                  <Row label={quote.method === "jupiter-swap" && !lending ? "Exit cost" : "Cost to swap"} className={cn(cost > 0.005 && "text-warning")}>
                    {cost <= 0.0001 ? (cost <= 0 ? "0%" : "<0.01%") : formatPercent(cost * 100)}
                  </Row>
                )}
                {swapped && (
                  <Row label="Minimum received">
                    {amountText(quote.minOutAmount)} {quote.outputToken.symbol}
                  </Row>
                )}
                {/* What lands against what leaves, at CoinGecko's prices */}
                {swapped && (
                  <PriceCheck
                    from={{ mint: quote.inputToken.mint, symbol: quote.inputToken.symbol, amount: Number(quote.inAmount) }}
                    to={{ mint: quote.outputToken.mint, symbol: quote.outputToken.symbol, amount: Number(quote.outAmount) }}
                  />
                )}
                {/* Back to SOL Jupiter's own figure reads true. Into another token the cost above is the measure: Jupiter
                    reads a jl token against a price that lags its share rate. */}
                {quote.method === "jupiter-swap" && !other && (
                  <Row label="Price impact" className={cn(quote.priceImpactPct > 0.5 && "text-warning")}>
                    {quote.priceImpactPct < 0.01 ? "<0.01%" : formatPercent(quote.priceImpactPct)}
                  </Row>
                )}
                {/* Only when it holds the withdrawal back: most of the reserve is lent out */}
                {quote.available !== null && limited && (
                  <Row label="Can leave right now" className="text-warning">
                    {amountText(quote.available, 2)} {position.token}
                  </Row>
                )}
                <JitoRow tipSol={quote.jitoTipSol} />
                {/* The swap sells all but a hair of what the withdrawal pays out, so rounding can't make it fail */}
                {chained && !twoStep && quote.leftover && Number(quote.leftover) > 0 && (
                  <Row label="Stays in your wallet">
                    {amountText(quote.leftover)} {position.token}
                  </Row>
                )}
                {quote.rentBackSol && <Row label="Account rent back">{amountText(quote.rentBackSol)} SOL</Row>}
              </dl>
            )}

            {quote && groups.length > 0 && <ApprovalSteps steps={approvals} details={legDetails} />}

            {step1 && status !== "success" && status !== "step2-error" && (
              <Notice tone="success">
                Step 1 of {groups.length} confirmed. {finish ? `${amountText(finish.received)} ${position.token}` : `The ${position.token}`} is in your
                wallet.
                {finish?.kept && ` ${amountText(finish.kept)} SOL stays there for fees.`}
              </Notice>
            )}
            {(status === "signing" || status === "step2-signing") && slow && (
              <Notice tone="plain">
                Waiting for your wallet. If you approved it, it shows here as soon as it lands. You can close this: Portfolio
                updates when it lands.
              </Notice>
            )}
            {status === "error" && error && <Notice tone="error">{error}</Notice>}
            {status === "count-ready" && quote && quoted !== null && (
              <ChangeNote since="the quote" from={withdrawGroups(quote.method, quoted)} to={groups} tipSol={quote.jitoTipSol} />
            )}
            {status === "step2-error" && (
              <PartWay
                step={2}
                total={groups.length}
                kind={declined ? "declined" : "failed"}
                reason={error}
                done={[{ legs: groups[0] ?? ["withdraw"], signature: step1 }]}
                // What step 1 paid in, as step 2 read it from the chain, else what the withdrawal was quoted to pay out
                wallet={
                  finish
                    ? { amount: finish.received, token: position.token, approx: false }
                    : { amount: quote?.withdrawn ?? quote?.inAmount ?? 0, token: position.token, approx: true }
                }
                later={<LaterText token={position.token} keep />}
              />
            )}
            {status === "success" && <Notice tone="success">{doneText}</Notice>}
            {status === "unconfirmed" && (
              <Notice tone="warning">Transaction sent, but Hermes could not confirm it yet. Check Solscan before trying again.</Notice>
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

            {status === "success" || status === "unconfirmed" ? (
              <button type="button" onClick={() => onOpenChange(false)} className="btn-frame pill-44 w-full text-body">
                Done
              </button>
            ) : status === "count-ready" ? (
              <button
                type="button"
                // What was shown is what gets signed: a rebuild with another count is shown again first
                onClick={() => handleWithdraw({ steps: quote?.steps ?? 1 })}
                className="btn-primary pill-44 w-full text-body"
              >
                Sign and withdraw
              </button>
            ) : status === "step2-error" ? (
              <div className="flex flex-col gap-2">
                <button type="button" onClick={() => step1 && runStep2(step1)} className="btn-primary pill-44 w-full text-body">
                  Try step 2 again
                </button>
                <button type="button" onClick={() => onOpenChange(false)} className="btn-frame pill-44 w-full text-body">
                  Keep it in my wallet
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (working) return
                  if (askAgain) setAttempt((n) => n + 1)
                  else void handleWithdraw()
                }}
                // Working on it: the button stays focused but does nothing, since turning it off would drop the keyboard out
                // of the dialog. A failed build keeps its quote, so it can be tried again.
                disabled={!working && ((!quote && !askAgain) || status === "quoting" || !publicKey)}
                aria-disabled={working}
                className="btn-primary pill-44 w-full text-body"
              >
                {busy && <Loader2 className="size-4 animate-spin" />}
                {status === "signing"
                  ? twoStep
                    ? "Approve the withdrawal in wallet..."
                    : "Approve in wallet..."
                  : status === "confirming"
                    ? twoStep
                      ? "Confirming step 1..."
                      : "Confirming..."
                    : status === "finishing"
                      ? "Building step 2..."
                      : status === "step2-signing"
                        ? "Approve the swap in wallet..."
                        : status === "step2-confirming"
                          ? "Confirming step 2..."
                          : status === "error" && (quote || askAgain)
                            ? "Try again"
                            : twoStep
                              ? "Withdraw and swap"
                              : "Withdraw"}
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
