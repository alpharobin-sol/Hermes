"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useConnection, useWallet } from "@solana/wallet-adapter-react"
import { VersionedTransaction, type Keypair } from "@solana/web3.js"
import { Gift, Loader2, Wallet } from "lucide-react"

import { RouteLogo } from "@/components/route-logo"
import { ClaimAPI, type LinkContents } from "@/lib/api/claim-api"
import { reportUsage } from "@/lib/api/usage"
import { ClaimError, claimErrorText, readLocked, sendFromLink, walletFromSecret, type LockedLink } from "@/lib/claim-links"
import { base64ToBytes, Notice } from "./deposit-dialog"
import { ConnectWalletDialog } from "./wallet-connect/CustomConnectKit"

// The page a claim link opens (lib/claim-links.ts). The key after the # is read once, then wiped from the address bar,
// so it isn't left in the browser's history or copied with the address; it stays in this page's memory only. Nothing
// is claimed until the visitor connects a wallet and taps Claim. The link wallet pays the claim's fee, so the wallet
// that receives approves the claim and pays its network fee; the link wallet signs for its tokens.

type View =
  | { kind: "reading" }
  | { kind: "question"; locked: LockedLink }
  | { kind: "invalid" }
  | { kind: "error"; message: string }
  | { kind: "ready"; contents: LinkContents }
  | { kind: "empty" }
  | { kind: "done"; signature: string; symbol: string; amount: string }

const amountText = (value: string | number) => Number(value).toLocaleString(undefined, { maximumFractionDigits: 6 })
const usdText = (usd: number | null) => (usd === null ? null : usd.toLocaleString(undefined, { style: "currency", currency: "USD" }))

export function ClaimPage() {
  const { connection } = useConnection()
  const { connected, publicKey, signTransaction } = useWallet()
  const wallet = useRef<Keypair | null>(null)
  const [view, setView] = useState<View>({ kind: "reading" })
  const [claiming, setClaiming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [connectOpen, setConnectOpen] = useState(false)
  const [answer, setAnswer] = useState("")
  const [checking, setChecking] = useState(false)
  const [wrong, setWrong] = useState(false)

  // Opens the link wallet, reads what it holds and shows it
  const open = (opened: Keypair) => {
    wallet.current = opened
    setView({ kind: "reading" })
    ClaimAPI.contents(opened.publicKey.toBase58())
      .then((contents) => setView(contents.status === "ready" ? { kind: "ready", contents } : { kind: "empty" }))
      .catch((err) => setView({ kind: "error", message: claimErrorText(err, "Nothing has moved.") }))
  }

  // A question link opens only with the right answer: it unlocks the link wallet's key
  const tryAnswer = async (event: React.FormEvent) => {
    event.preventDefault()
    if (view.kind !== "question" || !answer.trim() || checking) return
    setChecking(true)
    setWrong(false)
    const secret = await view.locked.unlock(answer)
    setChecking(false)
    const opened = secret ? walletFromSecret(secret) : null
    if (!opened) {
      setWrong(true)
      return
    }
    open(opened)
  }

  useEffect(() => {
    const secret = decodeURIComponent(window.location.hash.slice(1))
    if (secret) window.history.replaceState(null, "", window.location.pathname)
    const locked = secret ? readLocked(secret) : null
    if (locked) {
      setView({ kind: "question", locked })
      return
    }
    const opened = secret ? walletFromSecret(secret) : null
    if (!opened) {
      // A reload after the key was wiped lands here too: the link itself still works
      setView({ kind: "invalid" })
      return
    }
    open(opened)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const claim = async () => {
    if (!wallet.current || !publicKey || view.kind !== "ready") return
    setClaiming(true)
    setError(null)
    try {
      const built = await ClaimAPI.claim({ link: wallet.current.publicKey.toBase58(), recipient: publicKey.toBase58() })
      const sent = await sendFromLink(connection, VersionedTransaction.deserialize(base64ToBytes(built.transaction)), wallet.current, signTransaction)
      if (!sent) return
      reportUsage(built.usageId, sent.signature)
      if (sent.failed) throw new ClaimError("The claim failed on-chain. Nothing moved, and the gift is still in the link. Try again.")
      setView({ kind: "done", signature: sent.signature, symbol: built.symbol, amount: built.amount })
    } catch (err) {
      setError(claimErrorText(err, "Nothing moved, and the gift is still in the link."))
    } finally {
      setClaiming(false)
    }
  }

  const holding = view.kind === "ready" ? view.contents.holdings[0] : null

  return (
    <div className="app-frame py-10 md:py-20">
      <h1 className="sr-only">Claim a gift</h1>
      <section aria-label="Your gift" className="panel mx-auto max-w-[460px]">
        <div className="flex flex-col items-center gap-4 p-6 text-center md:p-8">
          {view.kind === "reading" && (
            <>
              <Loader2 aria-hidden="true" className="size-6 animate-spin text-muted-foreground" />
              <p className="text-small text-muted-foreground">Opening your gift…</p>
            </>
          )}

          {view.kind === "question" && (
            <form onSubmit={tryAnswer} className="flex w-full flex-col items-center gap-4">
              <span aria-hidden="true" className="grid size-14 place-items-center rounded-full bg-secondary">
                <Gift className="size-6 text-muted-foreground" />
              </span>
              <div className="flex flex-col gap-1">
                <p className="label-caps text-micro text-muted-foreground">Answer to open your gift</p>
                <h2 className="font-display text-heading font-bold">{view.locked.question}</h2>
              </div>
              <label htmlFor="claim-answer" className="sr-only">
                Your answer
              </label>
              <input
                id="claim-answer"
                type="text"
                autoComplete="off"
                autoFocus
                value={answer}
                onChange={(e) => {
                  setAnswer(e.target.value)
                  setWrong(false)
                }}
                placeholder="Your answer"
                className="w-full rounded-row border border-hairline bg-background px-4 py-3 text-center text-lead outline-none focus:border-ink"
              />
              {wrong && <Notice tone="warning">Not quite. Try again.</Notice>}
              <button type="submit" disabled={!answer.trim() || checking} className="btn-teal pill-48 w-full text-body">
                {checking ? <Loader2 className="size-4 animate-spin" /> : <Gift className="size-4" strokeWidth={2} />}
                {checking ? "Checking" : "Open my gift"}
              </button>
              <p className="text-micro text-muted-foreground">Case and spaces don&apos;t count. A number counts to two figures, so 1.5k and 1,500 match.</p>
            </form>
          )}

          {view.kind === "invalid" && (
            <Message title="Open the link again" icon>
              This page needs the whole claim link, including everything after the #. Open the link you were sent once
              more. If it was cut short, ask the sender for it again.
            </Message>
          )}

          {view.kind === "error" && (
            <Message title="Hermes couldn't read this link" icon>
              {view.message}
            </Message>
          )}

          {view.kind === "empty" && (
            <Message title="Nothing left to claim" icon>
              This link has already been claimed, or the sender took it back. A link can be claimed once.
            </Message>
          )}

          {holding && (
            <>
              <RouteLogo routeId={holding.routeId} name={holding.routeName} className="size-14 text-lead" />
              <div className="flex flex-col gap-1">
                <p className="label-caps text-micro text-muted-foreground">Someone sent you</p>
                <h2 className="font-display text-display-sm font-bold">
                  {amountText(holding.amount)} {holding.symbol}
                </h2>
                <p className="text-small text-muted-foreground">
                  {plainToken(holding.routeId)
                    ? usdText(holding.usd)
                      ? `About ${usdText(holding.usd)}.`
                      : holding.routeName
                    : <>
                        {usdText(holding.usd) ? `About ${usdText(holding.usd)}, ` : ""}earning in {holding.routeName}
                        {holding.apy !== null ? ` at ${(holding.apy * 100).toFixed(2)}% APY today` : ""}.
                      </>}
                </p>
              </div>
              <p className="text-small text-muted-foreground">
                {view.kind === "ready" && view.contents.sponsored
                  ? "Claim it into your own wallet. The sender covered the network fee, so you need no SOL. It lands as "
                  : "Claim it into your own wallet: your wallet approves it and pays the network fee, a tiny amount of SOL. It lands as "}
                {plainToken(holding.routeId)
                  ? `${holding.symbol}, yours to keep, spend or put to work.`
                  : `${holding.symbol}, which keeps earning, and you can withdraw it from Portfolio any time.`}
              </p>
              {error && <Notice tone="error">{error}</Notice>}
              {connected && publicKey ? (
                <button type="button" onClick={claim} disabled={claiming} className="btn-teal pill-48 mt-2 w-full text-body">
                  {claiming ? <Loader2 className="size-4 animate-spin" /> : <Gift className="size-4" strokeWidth={2} />}
                  {claiming ? "Claiming" : `Claim to ${publicKey.toBase58().slice(0, 4)}...${publicKey.toBase58().slice(-4)}`}
                </button>
              ) : (
                <button type="button" onClick={() => setConnectOpen(true)} className="btn-teal pill-48 mt-2 w-full text-body">
                  <Wallet className="size-4" strokeWidth={2} />
                  Connect wallet to claim
                </button>
              )}
              <p className="text-micro text-muted-foreground">
                The claim is one transaction on Solana, built by Hermes. Hermes charges no fee and never holds the gift.{" "}
                <Link href="/docs/claim-links" className="underline underline-offset-2">
                  How claim links work
                </Link>
              </p>
            </>
          )}

          {view.kind === "done" && (
            <>
              <span aria-hidden="true" className="grid size-14 place-items-center rounded-full bg-secondary">
                <Gift className="size-6 text-muted-foreground" />
              </span>
              <div className="flex flex-col gap-2">
                <h2 className="font-display text-heading font-bold">It&apos;s yours</h2>
                <p className="text-small text-muted-foreground">
                  {amountText(view.amount)} {view.symbol} is in your wallet{plainSymbol(view.symbol) ? "." : " and keeps earning."}{" "}
                  <a
                    href={`https://solscan.io/tx/${view.signature}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-2"
                  >
                    See it on Solscan
                  </a>
                </p>
              </div>
              <Link href="/app/portfolio" className="btn-teal pill-48 mt-2 w-full text-body">
                Open Portfolio
              </Link>
            </>
          )}
        </div>
      </section>
      <ConnectWalletDialog open={connectOpen} onOpenChange={setConnectOpen} />
    </div>
  )
}

function Message({ title, icon, children }: { title: string; icon?: boolean; children: React.ReactNode }) {
  return (
    <>
      {icon && (
        <span aria-hidden="true" className="grid size-14 place-items-center rounded-full bg-secondary">
          <Gift className="size-6 text-muted-foreground" />
        </span>
      )}
      <div className="flex flex-col gap-2">
        <h2 className="font-display text-heading font-bold">{title}</h2>
        <p className="text-small text-muted-foreground">{children}</p>
      </div>
      <Link href="/app" className="btn-soft pill-44 mt-2 w-full text-body">
        Explore Hermes
      </Link>
    </>
  )
}

// A gift of the wallet's own SOL, USDC or JupUSD, rather than a position: it lands as plain tokens and earns nothing
function plainToken(routeId: string) {
  return routeId.startsWith("token-")
}
function plainSymbol(symbol: string) {
  return symbol === "SOL" || symbol === "USDC" || symbol === "JupUSD"
}
