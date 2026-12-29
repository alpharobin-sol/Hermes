"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useConnection, useWallet } from "@solana/wallet-adapter-react"
import { VersionedTransaction } from "@solana/web3.js"
import { ExternalLink, Loader2 } from "lucide-react"

import { cn } from "@/lib/utils"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { NoAnswer } from "@/lib/api/ask"
import { MoveAPI, type MoveFinish, type MoveLeg, type MoveQuote } from "@/lib/api/move-api"
import type { YieldRoute } from "@/lib/api/yield-api"
import { isTopRated, routePaused } from "@/lib/top-rated"
import { formatPercent } from "@/lib/helpers/formatters"
import { explorerTxUrl } from "@/lib/network"
import { AmountInput } from "./amount-input"
import { JitoRow, Notice, Row, base64ToBytes } from "./deposit-dialog"
import { formatTokenAmount } from "./tokens"
import type { Position } from "./portfolio"
import { isDeclined, notSentText, sendAndWatch, sendSigned, signAllReported, useSlowWallet } from "@/lib/send-transaction"
import { RouteLogo } from "@/components/route-logo"
import { reportUsage } from "@/lib/api/usage"
import { TokenToggle, tokenChoices } from "./token-toggle"
import { PriceCheck } from "./price-check"
import { useQuoteTracking } from "./use-quote-tracking"
import { Spoken, radioKeys, radioTab } from "./spoken"
import { edgeText } from "@/lib/router-label"
import { largeShareNote } from "@/lib/route-copy"

// Reroute: move a position into another route. Hermes proposes, the wallet signs. For the same token, a staking token to
// a staking token is one Jupiter swap, and anything with lending in it is a withdrawal and a deposit. Into another token
// (Kamino Lend USDC to JitoSOL): a withdrawal first out of a position, one swap, a deposit last into a position. Legs
// share a signature when they fit one transaction (the quote's groups), so one to three signatures. Each step after the
// first is built from what the step before paid into the wallet. If a step fails, the funds wait in the wallet.

type Status =
  | "idle"
  | "quoting"
  | "ready"
  | "rent-ready" // a first signature that opens an account: its one-time rent is shown before it is signed
  | "signing" // step 1, or the only step
  | "confirming"
  | "finishing" // building the next step from what the step before paid in
  | "next-ready" // the next step carries a one-time rent: shown before it is signed
  | "next-signing"
  | "next-confirming"
  | "next-error"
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
  return message || "Reroute failed"
}

const apyText = (apy: number) => `${(apy * 100).toFixed(2)}%`

// A position's size as typed in the amount box: cut, never rounded up, to the token's decimals
const amountInput = (value: number, decimals: number) => {
  const factor = 10 ** decimals
  return String(Math.floor(value * factor) / factor)
}

// Routes a position can move into for one token (its own by default): deposits open, top rated first, then by APY
export function moveTargets(routes: YieldRoute[], position: Position, token = position.token): YieldRoute[] {
  return routes
    .filter((route) => route.token === token && route.deposit && !routePaused(route) && route.id !== position.routeId)
    .sort((a, b) => Number(isTopRated(b)) - Number(isTopRated(a)) || b.apy - a.apy)
}

// The tokens a position can reroute into: its own first, then the app's other tokens, each with a route open for deposits
export function moveTokens(routes: YieldRoute[], position: Position): string[] {
  return tokenChoices(position.token).filter((token) => moveTargets(routes, position, token).length > 0)
}

const LEG_NAMES: Record<MoveLeg, string> = { withdraw: "withdraw", swap: "swap", deposit: "deposit" }
const COUNTS = ["", "one", "two", "three"]

// The signatures a move takes and what each carries: "Withdraw and swap, then deposit: two signatures"
export function stepsText(groups: MoveLeg[][]): string {
  if (groups.length === 1 && groups[0].length === 1 && groups[0][0] === "swap") return "One swap, one signature"
  const text = groups
    .map((group) => (group.length === 1 ? LEG_NAMES[group[0]] : `${group.slice(0, -1).map((leg) => LEG_NAMES[leg]).join(", ")} and ${LEG_NAMES[group[group.length - 1]]}`))
    .join(", then ")
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}: ${COUNTS[groups.length] ?? groups.length} signature${groups.length > 1 ? "s" : ""}`
}

// A quote from an API without `groups` carries one leg a signature
const groupsOf = (quote: { legs: MoveLeg[]; groups?: MoveLeg[][] }) => quote.groups ?? quote.legs.map((leg) => [leg])

export function MoveDialog({
  position,
  routes,
  initialTo,
  open,
  onOpenChange,
  onDone,
}: {
  position: Position
  routes: YieldRoute[]
  initialTo: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone: () => void
}) {
  const { connection } = useConnection()
  const { publicKey, sendTransaction, signAllTransactions, signTransaction, wallet: connected } = useWallet()
  const lending = position.category === "lending"
  const unit = lending ? position.token : position.holding.symbol
  const heldStart = lending ? (position.value ?? 0) : position.holding.amount
  const decimals = position.token === "SOL" ? 9 : 6

  const tokens = useMemo(() => moveTokens(routes, position), [routes, position])
  const [toToken, setToToken] = useState(position.token)
  const targets = useMemo(() => moveTargets(routes, position, toToken), [routes, position, toToken])
  const topRated = targets.filter(isTopRated)

  const [to, setTo] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [amount, setAmount] = useState("")
  const [all, setAll] = useState(true)
  const [status, setStatus] = useState<Status>("idle")
  useQuoteTracking(open, "reroute", position.routeId, status)
  const [quote, setQuote] = useState<MoveQuote | null>(null)
  const [error, setError] = useState<string | null>(null)
  // A quote Hermes never answered can be asked for again
  const [attempt, setAttempt] = useState(0)
  const [unanswered, setUnanswered] = useState(false)
  const [signature, setSignature] = useState<string | null>(null)
  // The reroute step in flight, stopped when the dialog closes
  const inFlight = useRef<AbortController | null>(null)
  const follow = () => {
    inFlight.current?.abort()
    inFlight.current = new AbortController()
    return inFlight.current.signal
  }
  useEffect(() => {
    if (!open) inFlight.current?.abort()
  }, [open])
  // The last step confirmed, and the next one built from what it paid in
  // `through`: the legs done once that step landed, which the next step starts after
  const [done, setDone] = useState<{ step: number; signature: string; through: number } | null>(null)
  const [finish, setFinish] = useState<MoveFinish | null>(null)
  const next = (done?.step ?? 0) + 1

  // A fresh start every time the dialog opens: the whole position, into the proposed route, or the position's own token
  useEffect(() => {
    if (!open) return
    const startToken = routes.find((route) => route.id === initialTo)?.token ?? tokens[0] ?? position.token
    const choices = moveTargets(routes, position, startToken)
    const start = initialTo ?? choices[0]?.id ?? null
    setToToken(startToken)
    setTo(start)
    setShowAll(!!start && !choices.filter(isTopRated).some((route) => route.id === start))
    setAmount(amountInput(heldStart, decimals))
    setAll(true)
    setStatus("idle")
    setQuote(null)
    setError(null)
    setSignature(null)
    setDone(null)
    setFinish(null)
    // the routes are read once per opening
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const onToken = (token: string) => {
    if (token === toToken) return
    const choices = moveTargets(routes, position, token)
    setToToken(token)
    setTo(choices[0]?.id ?? null)
    setShowAll(choices.filter(isTopRated).length === 0)
    // The old quote names the old route: clear it until the new one arrives
    setQuote(null)
  }

  const wallet = publicKey?.toBase58()
  const wanted = all || Number(amount) > 0
  const locked = !["idle", "quoting", "ready", "error"].includes(status)
  const target = targets.find((route) => route.id === to) ?? null

  // Quote as the target or amount changes, a moment after typing stops
  useEffect(() => {
    if (!open || !wallet || !to || !wanted || locked) return
    const controller = new AbortController()
    setStatus("quoting")
    setError(null)
    const timer = setTimeout(() => {
      MoveAPI.quote({ from: position.routeId, to, amount: all ? undefined : amount, all, userPublicKey: wallet }, controller.signal)
        .then((q) => {
          setQuote(q)
          // The whole position, as the API counts it
          if (all && q.inAmount !== amount) setAmount(q.inAmount)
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
  }, [open, wallet, to, amount, all, position.routeId, attempt])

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

  // How each send goes is reported for this Reroute, under the route it moves into (Engine IV)
  const sendReport = { kind: "move" as const, routeId: to ?? position.routeId, wallet: connected?.adapter.name }

  // Send one built transaction through the wallet and follow it to the chain, from the wallet's answer or the chain,
  // whichever comes first. Null when the dialog closed first.
  const sendAndConfirm = async (
    encoded: string,
    lastValidBlockHeight: number,
    confirmingStatus: Status,
    signal: AbortSignal,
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
      report: sendReport,
      onSigned: (sig) => {
        setSignature(sig)
        setStatus(confirmingStatus)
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
        notSentText(outcome, "it", "Nothing moved") ??
          "Your wallet didn't answer, and Hermes didn't see it land. If your wallet shows it was sent, check it on Solscan before trying again."
      )
    }
    setSignature(outcome.signature)
    reportUsage(usageId, outcome.signature)
    if (outcome.failed) throw new Error("failed on-chain")
    return outcome.signature
  }

  // The next step: build it from what the step before paid in (a swap, or the deposit), then sign it, unless it carries a
  // one-time rent to show first. A step that doesn't land in the new route leads on to the one after.
  // `ready` is the step already built and shown (a one-time rent to confirm), passed in so a later step never reuses it
  const runNext = async (prev: { step: number; signature: string; through: number }, ready: MoveFinish | null) => {
    if (!publicKey || !to) return
    const signal = follow()
    const step = prev.step + 1
    try {
      let built = ready
      if (!built) {
        setStatus("finishing")
        setError(null)
        built = await MoveAPI.finish({
          from: position.routeId,
          to,
          amount: all ? undefined : amount,
          all,
          userPublicKey: publicKey.toBase58(),
          signature: prev.signature,
          step,
          done: prev.through,
        })
        if (signal.aborted) return
        setFinish(built)
        if (Number(built.quote.setupCostSol) > 0) {
          setStatus("next-ready")
          return
        }
      }
      const nothing = built.leg === "swap" ? "Nothing was swapped." : "Nothing was deposited."
      setStatus("next-signing")
      const encoded = built.transactions?.length ? built.transactions : [built.transaction]
      const transactions = encoded.map((tx) => VersionedTransaction.deserialize(base64ToBytes(tx)))
      // More than one transaction (a stake pool update first) is signed up front and sent in order
      const signed = transactions.length > 1 && signAllTransactions ? await signAllReported(signAllTransactions, transactions, sendReport) : null
      let last: string | null = null
      for (let i = 0; i < transactions.length; i++) {
        if (!signed) {
          let sig: string | null
          try {
            sig = await sendAndConfirm(encoded[i], built.lastValidBlockHeight, "next-confirming", signal, i === transactions.length - 1 ? built.usageId : null)
          } catch (err) {
            if (err instanceof Error && err.message === "failed on-chain") throw new Error(`Step ${step} failed on-chain. ${nothing}`)
            throw err
          }
          if (!sig) return
          last = sig
          continue
        }
        // Sent through the app's connection, then followed on the chain like a wallet's send
        const raw = signed[i].serialize()
        const sig = await sendSigned(connection, signed[i], i === transactions.length - 1 ? built.usageId : null, sendReport)
        last = sig
        setSignature(sig)
        setStatus("next-confirming")
        if (i === transactions.length - 1) reportUsage(built.usageId, sig)
        const outcome = await sendAndWatch({
          connection,
          sendTransaction: async () => sig,
          transaction: signed[i],
          user: publicKey,
          lastValidBlockHeight: built.lastValidBlockHeight,
          signal,
          rebroadcast: raw,
          usageId: i === transactions.length - 1 ? built.usageId : null,
          report: sendReport,
        })
        if (outcome.kind === "stopped") return
        if (outcome.kind !== "landed") throw new Error(`Step ${step} didn't land. ${nothing}`)
        if (outcome.failed) throw new Error(`Step ${step} failed on-chain. ${nothing}`)
      }
      if (signal.aborted || !last) return
      onDone()
      if (built.final) {
        setStatus("success")
        return
      }
      // Landed, and the move goes on: the next step is built from what this one paid in
      const landed = { step, signature: last, through: built.through ?? prev.through + (built.legs?.length ?? 1) }
      setDone(landed)
      setFinish(null)
      await runNext(landed, null)
    } catch (err) {
      if (signal.aborted) return
      // A failed build or a rejected signature starts the step over with a fresh transaction
      setFinish(null)
      setError(errorText(err))
      setStatus("next-error")
    }
  }

  // `rentSeen`: the one-time rent of a first signature that deposits was shown, so this build is signed straight away
  const handleMove = async (rentSeen = false) => {
    if (!publicKey || !to) return
    const signal = follow()
    try {
      setStatus("signing")
      setError(null)
      const built = await MoveAPI.build({ from: position.routeId, to, amount: all ? undefined : amount, all, userPublicKey: publicKey.toBase58() })
      if (signal.aborted) return
      setQuote(built.quote)
      // The deposit rides in the first signature and opens the new route's accounts: show their rent before signing
      if (Number(built.quote.setupCostSol) > 0 && !rentSeen) {
        setStatus("rent-ready")
        return
      }
      let sig: string | null
      try {
        sig = await sendAndConfirm(built.transaction, built.lastValidBlockHeight, "confirming", signal, built.usageId)
      } catch (err) {
        if (err instanceof Error && err.message === "failed on-chain") {
          throw new Error(
            built.quote.legs[0] === "withdraw" ? "The withdrawal failed on-chain. Nothing left your position." : "The swap failed on-chain. Nothing was rerouted."
          )
        }
        throw err
      }
      // The dialog closed while it was in flight
      if (!sig) return
      if (built.steps === 1) {
        setStatus("success")
        onDone()
        return
      }
      const landed = { step: 1, signature: sig, through: built.through ?? 1 }
      setDone(landed)
      onDone()
      await runNext(landed, null)
    } catch (err) {
      if (signal.aborted) return
      setError(errorText(err))
      setStatus("error")
    }
  }

  const busy = ["signing", "confirming", "finishing", "next-signing", "next-confirming"].includes(status)
  const slow = useSlowWallet(status === "signing" || status === "next-signing")
  const cost = quote ? Number(quote.cost) : 0
  const costShare = quote && Number(quote.valueIn) > 0 ? cost / Number(quote.valueIn) : 0
  const extra = quote ? Number(quote.extraPerYear) : 0
  const limited = quote?.available !== null && quote?.available !== undefined && Number(quote.available) < held
  const lowerScore = target?.safety && position.safety !== null && target.safety.score < position.safety
  const shown = showAll ? targets : topRated.length > 0 ? topRated : targets
  const cross = quote?.kind === "cross"
  // Route names repeat across tokens (Kamino Lend SOL and USDC): across tokens, each name carries its token
  const across = target !== null && target.token !== position.token
  const named = (name: string, token: string) => (across && !name.includes(token) ? `${name} ${token}` : name)
  const targetName = target ? named(target.name, target.token) : ""
  const fromName = named(position.name, position.token)
  const lastLeg = quote?.legs[quote.legs.length - 1]
  // What waits in the wallet after a confirmed step: the old route's token before a swap, the new one's before a deposit
  const nextLeg = quote?.legs[done?.through ?? 0]
  // Signatures in all: the next step, once built, may carry more legs than expected
  const totalSteps = finish?.steps ?? quote?.steps ?? 1
  const waiting = nextLeg === "swap" ? quote?.token : (quote?.toToken ?? position.token)
  const doneText =
    quote && target
      ? lastLeg === "swap"
        ? `Reroute confirmed. About ${amountText(finish?.quote.outAmount ?? quote.outAmount)} ${quote.outputToken.symbol} is in your wallet.`
        : `Reroute confirmed. ${amountText(finish?.value ?? quote.outAmount)} ${quote.toToken} went into ${targetName}.`
      : "Reroute confirmed."

  // Said to screen readers as it goes. Errors speak for themselves (Notice).
  const spoken =
    status === "quoting"
      ? "Getting a quote."
      : status === "ready" && quote
        ? `You get about ${amountText(quote.outAmount)} ${quote.outputToken.symbol}${targetName ? ` in ${targetName}` : ""}.`
        : status === "signing" || status === "next-signing"
          ? "Approve in your wallet."
          : status === "confirming" || status === "next-confirming"
            ? "Sent. Confirming."
            : status === "finishing"
              ? `Building step ${next}.`
              : status === "rent-ready" || status === "next-ready"
                ? "Ready to sign. Opening the account has a one-time cost, shown here."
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
              <DialogTitle className="font-display text-heading font-bold">Reroute from {position.name}</DialogTitle>
              <DialogDescription className="text-small text-muted-foreground">
                {amountText(held, 6)} {unit} {lending ? `in ${position.name}` : "in your wallet"}
                {position.apy !== null && ` · ${apyText(position.apy)} APY`}
              </DialogDescription>
            </div>
          </DialogHeader>

          <div className="flex flex-col gap-4 p-5">
            {targets.length === 0 ? (
              <Notice tone="plain">No other route takes deposits in Hermes right now.</Notice>
            ) : (
              <div className="flex flex-col gap-1.5">
                {/* Another token's routes too, the way Pay with offers another token in */}
                {tokens.length > 1 ? (
                  <TokenToggle id="move-token" label="Reroute to" options={tokens} value={toToken} onChange={onToken} disabled={locked} />
                ) : (
                  <span className="label-caps text-micro">Reroute to</span>
                )}
                <div role="radiogroup" onKeyDown={radioKeys} aria-label="Route to reroute to" className="flex flex-col gap-1">
                  {shown.map((route, index) => {
                    const selected = route.id === to
                    return (
                      <button
                        key={route.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        tabIndex={radioTab(selected, index, !shown.some((r) => r.id === to))}
                        disabled={locked}
                        onClick={() => setTo(route.id)}
                        className={cn(
                          "flex items-center gap-2.5 rounded-row border px-3 py-2 text-left transition-colors disabled:opacity-60",
                          selected ? "border-ink-line bg-accent" : "border-hairline hover:bg-secondary"
                        )}
                      >
                        <RouteLogo routeId={route.id} name={route.name} className="size-8 text-small" />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-body font-semibold">{route.name}</span>
                          <span className="text-micro text-muted-foreground">
                            {route.safety ? `Safety ${route.safety.score}` : "Not scored"}
                            {isTopRated(route) && " · Top rated"}
                          </span>
                        </span>
                        <span className={cn("text-body font-semibold", selected && "text-ink")}>{apyText(route.apy)}</span>
                      </button>
                    )
                  })}
                </div>
                {topRated.length > 0 && topRated.length < targets.length && (
                  <button
                    type="button"
                    onClick={() => setShowAll((value) => !value)}
                    disabled={locked}
                    className="self-start text-small font-medium text-ink underline underline-offset-2 disabled:opacity-50"
                  >
                    {showAll ? "Top rated only" : `Show all ${targets.length} routes`}
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-col gap-1.5 rounded-field border border-border bg-background px-4 py-3.5 focus-within:border-ink">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="move-amount" className="label-caps text-micro">
                  Amount
                </label>
                <button
                  type="button"
                  onClick={useMax}
                  disabled={locked}
                  className="text-small font-medium text-ink underline underline-offset-2 disabled:opacity-50"
                >
                  Max
                </button>
              </div>
              <div className="flex items-center gap-3">
                <AmountInput
                  id="move-amount"
                  placeholder="0"
                  value={amount}
                  onValue={onAmount}
                  disabled={locked}
                  className="min-w-0 flex-1 bg-transparent p-0 text-heading font-semibold text-foreground outline-none"
                />
                <span className="shrink-0 text-body font-semibold">{unit}</span>
              </div>
            </div>

            {quote ? (
              <dl className="m-0 flex flex-col gap-2 text-small">
                <Row label="You get">
                  {quote.kind !== "two-step" || quote.outputToken.symbol !== quote.toToken ? "≈ " : ""}
                  {amountText(quote.outAmount)} {quote.outputToken.symbol}
                  {target && quote.outputToken.symbol === quote.toToken && ` in ${targetName}`}
                </Row>
                <Row label="APY">
                  {apyText(quote.fromApy)} → <span className={cn(quote.toApy > quote.fromApy && "text-ink")}>{apyText(quote.toApy)}</span>
                </Row>
                <Row label="Cost to reroute" className={cn(costShare > 0.005 && "text-warning")}>
                  {cost <= 0
                    ? "0%"
                    : costShare < 0.0001
                      ? "<0.01%"
                      : // The amount only when it shows: under 0.0001 SOL or 0.01 USDC, the share alone
                        cost < (quote.token === "SOL" ? 0.00005 : 0.005)
                        ? formatPercent(costShare * 100)
                        : `${formatPercent(costShare * 100)} (${formatTokenAmount(cost, quote.token)} ${quote.token})`}
                </Row>
                {/* What lands against what leaves, at CoinGecko's prices: a move between positions in one token has nothing to price */}
                <PriceCheck
                  from={{ mint: quote.inputToken.mint, symbol: quote.inputToken.symbol, amount: Number(quote.inAmount) }}
                  to={{ mint: quote.outputToken.mint, symbol: quote.outputToken.symbol, amount: Number(quote.outAmount) }}
                />
                <Row label="A year at today's rates" className={cn(extra < 0 && "text-warning")}>
                  {formatTokenAmount(Math.abs(extra), quote.token)} {quote.token} {extra >= 0 ? "more" : "less"}
                </Row>
                {quote.breakEvenDays !== null && quote.breakEvenDays > 0 && (
                  <Row label="Makes the cost back in">About {quote.breakEvenDays} days</Row>
                )}
                <Row label="Steps">{stepsText(groupsOf(quote))}</Row>
                {edgeText(quote.beat) && <Row label="Next best route">{edgeText(quote.beat)}</Row>}
                {status === "rent-ready" && Number(quote.setupCostSol) > 0 && (
                  <Row label="One-time account rent">{amountText(quote.setupCostSol ?? 0)} SOL</Row>
                )}
                <JitoRow tipSol={quote.jitoTipSol} />
                {limited && quote.available !== null && (
                  <Row label="Can leave right now" className="text-warning">
                    {amountText(quote.available, 2)} {quote.inputToken.symbol}
                  </Row>
                )}
                {quote.rentBackSol && <Row label="Account rent back">{amountText(quote.rentBackSol)} SOL</Row>}
              </dl>
            ) : status === "quoting" ? (
              <span className="flex items-center gap-2 text-body text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" /> Fetching quote...
              </span>
            ) : null}

            {lowerScore && target?.safety && status !== "success" && (
              <Notice tone="plain">
                {targetName} scores {target.safety.score}, lower than {fromName}&apos;s {position.safety}.
              </Notice>
            )}
            {cross && quote && status !== "success" && (
              <Notice tone="plain">
                This swaps your {quote.token} for {quote.toToken}. From then on, what you hold moves with {quote.toToken}&apos;s price.{" "}
                <Link href="/docs/rerouting#other-token" className="whitespace-nowrap underline underline-offset-2 transition-colors duration-150 hover:text-ink">
                  How it works
                </Link>
              </Notice>
            )}
            {target && quote && status !== "success" && largeShareNote(target, Number(quote.valueOut)) && (
              <Notice tone="warning">{largeShareNote(target, Number(quote.valueOut))}</Notice>
            )}
            {quote?.firstKaminoDeposit && !(finish && finish.leg === "deposit") && status !== "success" && (
              <Notice tone="plain">
                A first Kamino deposit pays one-time account rent (about 0.03 SOL). Hermes shows it before you sign step {totalSteps}.
              </Notice>
            )}

            {done && quote && status !== "success" && (
              <Notice tone="success">
                Step {done.step} of {totalSteps} confirmed. {finish ? `${amountText(finish.received)} ${waiting}` : `The ${waiting}`} is in
                your wallet.
                {finish?.kept && ` ${amountText(finish.kept)} ${waiting} stays there.`}
              </Notice>
            )}
            {status === "rent-ready" && quote && (
              <Notice tone="plain">
                This reroute deposits into {targetName} in the same signature, and a first deposit opens your account there:{" "}
                {amountText(quote.setupCostSol ?? 0)} SOL of one-time account rent.
              </Notice>
            )}
            {status === "next-ready" && finish && (
              <Notice tone="plain">
                Step {next} {finish.legs?.includes("swap") ? "swaps and deposits about" : "deposits"} {amountText(finish.quote.inAmount)}{" "}
                {finish.quote.inputToken.symbol} into {targetName}. A first deposit pays {amountText(finish.quote.setupCostSol ?? 0)} SOL of
                one-time account rent.
              </Notice>
            )}
            {(status === "signing" || status === "next-signing") && slow && (
              <Notice tone="plain">
                Waiting for your wallet. If you approved it, it shows here as soon as it lands. You can close this:
                Portfolio updates when it lands.
              </Notice>
            )}
            {status === "error" && error && <Notice tone="error">{error}</Notice>}
            {status === "next-error" && done && (
              <Notice tone="error">
                Step {next} didn&apos;t go through: {error} The {waiting} from step {done.step} is safe in your wallet. Try step {next} again
                {nextLeg === "deposit" ? ", or deposit it from the app." : "."}
              </Notice>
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
                className="flex items-center justify-center gap-1 text-small text-muted-foreground hover:text-ink"
              >
                View on Solscan <ExternalLink className="size-3" />
              </a>
            )}

            {status === "success" || status === "unconfirmed" ? (
              <button type="button" onClick={() => onOpenChange(false)} className="btn-frame pill-52 w-full text-body">
                Done
              </button>
            ) : status === "rent-ready" ? (
              <button type="button" onClick={() => handleMove(true)} className="btn-teal pill-52 w-full text-body">
                Sign and reroute
              </button>
            ) : status === "next-ready" || status === "next-error" ? (
              <button type="button" onClick={() => done && runNext(done, status === "next-ready" ? finish : null)} className="btn-teal pill-52 w-full text-body">
                {status === "next-ready" ? `Sign step ${next}` : `Try step ${next} again`}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (working) return
                  if (askAgain) setAttempt((n) => n + 1)
                  else void handleMove()
                }}
                // Working on it: the button stays focused but does nothing, since turning it off would drop the keyboard out
                // of the dialog. A failed build keeps its quote, so it can be tried again.
                disabled={!working && ((!quote && !askAgain) || status === "quoting" || !publicKey || !to)}
                aria-disabled={working}
                className="btn-teal pill-52 w-full text-body"
              >
                {busy && <Loader2 className="size-4 animate-spin" />}
                {status === "signing"
                  ? (quote?.steps ?? 1) > 1
                    ? "Approve step 1 in wallet..."
                    : "Approve in wallet..."
                  : status === "confirming"
                    ? (quote?.steps ?? 1) > 1
                      ? "Confirming step 1..."
                      : "Confirming..."
                    : status === "finishing"
                      ? `Building step ${next}...`
                      : status === "next-signing"
                        ? `Approve step ${next} in wallet...`
                        : status === "next-confirming"
                          ? `Confirming step ${next}...`
                          : status === "error"
                            ? "Try again"
                            : target
                              ? `Reroute to ${targetName}`
                              : "Reroute"}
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
