"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useConnection, useWallet } from "@solana/wallet-adapter-react"
import { VersionedTransaction } from "@solana/web3.js"
import { Check, Copy, Gift, Loader2 } from "lucide-react"

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { RouteLogo } from "@/components/route-logo"
import { ClaimAPI } from "@/lib/api/claim-api"
import { cn } from "@/lib/utils"
import { reportUsage } from "@/lib/api/usage"
import { claimUrl, lockSecret, newLinkWallet, rememberLink, secretOf, updateLink } from "@/lib/claim-links"
import { isDeclined, notSentText, sendAndWatch } from "@/lib/send-transaction"
import { Notice, Row, base64ToBytes } from "./deposit-dialog"
import type { Position } from "./portfolio"

// Gift part of a position through a link (lib/claim-links.ts). The browser makes a one-time wallet, Hermes builds the
// transaction moving the tokens into it, the sender's wallet signs, and the link carries the one-time wallet's key.
// The link is kept in this browser before anything is signed, so a closed tab never strands a gift.

type Status = "idle" | "building" | "signing" | "confirming" | "done" | "error"

const amountText = (value: string | number, digits = 6) => Number(value).toLocaleString(undefined, { maximumFractionDigits: digits })

export function GiftDialog({
  position,
  capUsd,
  open,
  onOpenChange,
  onDone,
}: {
  position: Position
  capUsd: number | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone: () => void
}) {
  const { connection } = useConnection()
  const { publicKey, sendTransaction, signTransaction, wallet } = useWallet()
  const [amount, setAmount] = useState("")
  const [all, setAll] = useState(false)
  const [status, setStatus] = useState<Status>("idle")
  const [error, setError] = useState<string | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  // An optional question the person must answer before the link opens (lib/claim-links.ts)
  const [asking, setAsking] = useState(false)
  const [question, setQuestion] = useState("")
  const [answer, setAnswer] = useState("")
  const abort = useRef<AbortController | null>(null)
  const held = position.holding.amount

  useEffect(() => {
    if (!open) {
      abort.current?.abort()
      return
    }
    setAmount("")
    setAll(false)
    setStatus("idle")
    setError(null)
    setUrl(null)
    setCopied(false)
    setAsking(false)
    setQuestion("")
    setAnswer("")
  }, [open])

  const onAmount = (value: string) => {
    if (!/^\d*\.?\d*$/.test(value)) return
    setAmount(value)
    setAll(false)
  }

  const typed = Number(amount)
  const questionReady = !asking || (question.trim().length >= 3 && answer.trim().length >= 1)
  const valid = (all || (typed > 0 && typed <= held)) && questionReady
  const busy = status === "building" || status === "signing" || status === "confirming"

  const create = async () => {
    if (!publicKey || !valid) return
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    const signal = controller.signal
    try {
      setStatus("building")
      setError(null)
      const linkWallet = newLinkWallet()
      const secret = secretOf(linkWallet)
      const link = linkWallet.publicKey.toBase58()
      // A question link carries the secret locked with the answer: the sender keeps the plain secret to take it back
      const asked = asking ? question.trim() : null
      const shared = asked ? claimUrl(await lockSecret(secret, asked, answer)) : claimUrl(secret)
      const built = await ClaimAPI.gift({ sender: publicKey.toBase58(), link, routeId: position.routeId, ...(all ? { all: true } : { amount }) })
      if (signal.aborted) return
      // Kept before signing: if the tab closes mid-send, the link is still in Portfolio
      rememberLink({
        link,
        secret,
        routeId: position.routeId,
        name: position.name,
        symbol: built.symbol,
        amount: built.amount,
        createdAt: Date.now(),
        signature: null,
        ...(asked ? { question: asked, url: shared } : {}),
      })
      setStatus("signing")
      const outcome = await sendAndWatch({
        connection,
        sendTransaction,
        transaction: VersionedTransaction.deserialize(base64ToBytes(built.transaction)),
        user: publicKey,
        lastValidBlockHeight: built.lastValidBlockHeight,
        signal,
        usageId: built.usageId,
        onSigned: (sig) => {
          setStatus("confirming")
          reportUsage(built.usageId, sig)
        },
        signTransaction,
        walletName: wallet?.adapter.name,
      })
      if (outcome.kind === "stopped") return
      if (outcome.kind === "declined") throw new Error("You declined in your wallet. Nothing was sent.")
      if (outcome.kind === "expired") {
        throw new Error(
          notSentText(outcome, "the gift", "Nothing left your wallet") ??
            "Your wallet didn't answer, and Hermes didn't see the gift land. Check Sent links in Portfolio before trying again."
        )
      }
      reportUsage(built.usageId, outcome.signature)
      if (outcome.failed) throw new Error("The gift failed on-chain. Nothing left your wallet.")
      updateLink(link, { signature: outcome.signature })
      setUrl(shared)
      setStatus("done")
      onDone()
    } catch (err) {
      if (signal.aborted) return
      setError(isDeclined(err) ? "You declined in your wallet. Nothing was sent." : err instanceof Error ? err.message : String(err))
      setStatus("error")
    }
  }

  const copy = async () => {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[452px] gap-0 rounded-card border-gilt bg-card p-1 shadow-dialog sm:max-w-[452px] [&>[data-slot=dialog-close]]:right-5 [&>[data-slot=dialog-close]]:top-5">
        <div className="plaque-inner max-h-[calc(100dvh-4rem)] overflow-y-auto">
          <DialogHeader className="flex-row items-start gap-3 border-b border-hairline p-5 pb-3.5 pr-12 text-left">
            <RouteLogo routeId={position.routeId} name={position.name} className="size-11 text-lead" />
            <div className="flex min-w-0 flex-col gap-0.5">
              <DialogTitle className="font-display text-heading font-bold">Gift {position.holding.symbol}</DialogTitle>
              <DialogDescription className="text-small text-muted-foreground">
                {amountText(held)} {position.holding.symbol} in your wallet
              </DialogDescription>
            </div>
          </DialogHeader>

          {status === "done" && url ? (
            <div className="flex flex-col gap-4 p-5">
              <Notice tone="success">Your claim link is ready. It keeps earning until someone claims it.</Notice>
              <div className="flex flex-col gap-2 rounded-field bg-background p-4">
                <span className="label-caps text-micro">Claim link</span>
                {/* The link selects and copies as one piece */}
                <code className="select-all break-all font-mono text-small text-foreground">{url}</code>
              </div>
              <button type="button" onClick={copy} className="btn-teal pill-44 w-full justify-center">
                {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                <span>{copied ? "Copied" : "Copy link"}</span>
              </button>
              <p className="text-small text-muted-foreground">
                Anyone with this link can claim it. Send it only to the person it&apos;s for, and never post it in public.
                Until it&apos;s claimed, you can take it back from Sent links in Portfolio.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-4 p-5">
              <div className="flex flex-col gap-1.5 rounded-field border border-border bg-background px-4 py-3.5 focus-within:border-ink">
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor="gift-amount" className="label-caps text-micro">
                    You gift
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setAmount(String(held))
                      setAll(true)
                    }}
                    disabled={busy}
                    className="text-small font-medium text-ink underline underline-offset-2 disabled:opacity-50"
                  >
                    Max
                  </button>
                </div>
                <div className="flex items-center gap-3">
                  <input
                    id="gift-amount"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0"
                    value={amount}
                    onChange={(e) => onAmount(e.target.value)}
                    disabled={busy}
                    className="min-w-0 flex-1 bg-transparent p-0 text-heading font-semibold text-foreground outline-none"
                  />
                  <span className="shrink-0 text-body font-semibold">{position.holding.symbol}</span>
                </div>
              </div>

              <div className="flex flex-col gap-3 rounded-field bg-background px-4 py-3.5">
                <div className="flex items-center justify-between gap-3">
                  <span id="gift-question" className="label-caps text-micro">
                    Ask a question first
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={asking}
                    aria-labelledby="gift-question"
                    onClick={() => setAsking((on) => !on)}
                    disabled={busy}
                    className={cn("relative h-6 w-10 shrink-0 rounded-full transition-colors duration-200", asking ? "bg-primary" : "bg-secondary")}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "absolute left-0 top-1 size-4 rounded-full transition-transform duration-250",
                        asking ? "translate-x-5 bg-primary-foreground" : "translate-x-1 bg-frame"
                      )}
                    />
                  </button>
                </div>
                {asking && (
                  <>
                    <label className="flex flex-col gap-1.5">
                      <span className="text-small text-muted-foreground">Question</span>
                      <input
                        type="text"
                        maxLength={140}
                        value={question}
                        onChange={(e) => setQuestion(e.target.value)}
                        disabled={busy}
                        placeholder="What was $HERMES's all-time high market cap?"
                        className="rounded-row border border-hairline bg-card px-3 py-2.5 text-lead outline-none focus:border-ink md:text-body"
                      />
                    </label>
                    <label className="flex flex-col gap-1.5">
                      <span className="text-small text-muted-foreground">Answer</span>
                      <input
                        type="text"
                        maxLength={60}
                        autoComplete="off"
                        value={answer}
                        onChange={(e) => setAnswer(e.target.value)}
                        disabled={busy}
                        placeholder="Your answer"
                        className="rounded-row border border-hairline bg-card px-3 py-2.5 text-lead outline-none focus:border-ink md:text-body"
                      />
                    </label>
                    <p className="text-micro text-muted-foreground">
                      Case and spaces don&apos;t count, and a number counts to two figures, so 1.5k, 1,500 and $1,540 all match. The link
                      only opens with the right answer.
                    </p>
                  </>
                )}
              </div>

              <dl className="m-0 flex flex-col gap-2 text-small">
                <Row label="What they get">{position.holding.symbol}, still earning in {position.name}</Row>
                <Row label="Claim fee">Paid by whoever claims it</Row>
                {capUsd !== null && <Row label="Most per link">${capUsd} in beta</Row>}
                <Row label="Hermes fee">None</Row>
              </dl>

              {typed > held && !all && <Notice tone="warning">You hold {amountText(held)} {position.holding.symbol}.</Notice>}
              {error && <Notice tone="error">{error}</Notice>}

              <p className="text-small text-muted-foreground">
                Hermes makes a one-time wallet for the link. Its key lives only in the link, never on Hermes&apos;s servers.{" "}
                <Link href="/docs/claim-links" className="underline underline-offset-2 transition-colors duration-150 hover:text-foreground">
                  How it works
                </Link>
              </p>

              <button type="button" onClick={create} disabled={!publicKey || !valid || busy} className="btn-teal pill-44 w-full justify-center">
                {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Gift className="size-4" aria-hidden />}
                <span>
                  {status === "building"
                    ? "Preparing"
                    : status === "signing"
                      ? "Approve in wallet"
                      : status === "confirming"
                        ? "Confirming"
                        : "Create claim link"}
                </span>
              </button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
