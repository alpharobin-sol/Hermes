"use client"

import { useCallback, useEffect, useState } from "react"
import { useConnection, useWallet } from "@solana/wallet-adapter-react"
import { VersionedTransaction } from "@solana/web3.js"
import { Check, Copy, Loader2 } from "lucide-react"

import { RouteLogo } from "@/components/route-logo"
import { ClaimAPI } from "@/lib/api/claim-api"
import { reportUsage } from "@/lib/api/usage"
import { ClaimError, claimErrorText, claimUrl, forgetLink, sendFromLink, sentLinks, updateLink, walletFromSecret, type SentLink } from "@/lib/claim-links"
import { base64ToBytes } from "./deposit-dialog"

// The claim links this browser made (lib/claim-links.ts), with what each still holds, read from the chain. A link
// nobody has claimed can be copied again or taken back into the connected wallet: the same claim, to the sender.

type State = "waiting" | "claimed" | "unsent" | "unknown"

const amountText = (value: string | number) => Number(value).toLocaleString(undefined, { maximumFractionDigits: 6 })

export function SentLinks({ onChanged }: { onChanged?: () => void }) {
  const { connection } = useConnection()
  const { publicKey, signTransaction } = useWallet()
  const [links, setLinks] = useState<SentLink[]>([])
  const [states, setStates] = useState<Record<string, State>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const all = sentLinks()
    setLinks(all)
    const next: Record<string, State> = {}
    await Promise.all(
      all.map(async (l) => {
        if (l.settledAt) {
          next[l.link] = "claimed"
          return
        }
        try {
          const contents = await ClaimAPI.contents(l.link)
          // A link sent in the last 2 minutes may not show on the RPC yet: Checking, read again, never Claimed
          const fresh = Date.now() - l.createdAt < 120_000
          next[l.link] = contents.status === "ready" ? "waiting" : fresh ? "unknown" : l.signature ? "claimed" : "unsent"
          if (contents.status === "empty" && l.signature && !fresh) updateLink(l.link, { settledAt: Date.now() })
        } catch {
          next[l.link] = "unknown"
        }
      })
    )
    setStates(next)
  }, [])

  useEffect(() => {
    void load()
    const onChange = () => void load()
    window.addEventListener("hermes-gifts", onChange)
    return () => window.removeEventListener("hermes-gifts", onChange)
  }, [load])

  // While any link reads Checking, read again every 5 seconds
  const checking = links.some((l) => !l.settledAt && (states[l.link] ?? "unknown") === "unknown")
  useEffect(() => {
    if (!checking) return
    const id = window.setInterval(() => void load(), 5000)
    return () => window.clearInterval(id)
  }, [checking, load])

  if (links.length === 0) return null

  const copy = async (l: SentLink) => {
    try {
      await navigator.clipboard.writeText(l.url ?? claimUrl(l.secret))
      setCopied(l.link)
      setTimeout(() => setCopied(null), 2000)
    } catch {
      setCopied(null)
    }
  }

  const takeBack = async (l: SentLink) => {
    const wallet = walletFromSecret(l.secret)
    if (!wallet || !publicKey) return
    setBusy(l.link)
    setError(null)
    try {
      const built = await ClaimAPI.claim({ link: l.link, recipient: publicKey.toBase58(), reclaim: true })
      const sent = await sendFromLink(connection, VersionedTransaction.deserialize(base64ToBytes(built.transaction)), wallet, signTransaction)
      if (!sent) return
      reportUsage(built.usageId, sent.signature)
      if (sent.failed) throw new ClaimError("Taking it back failed on-chain. It is still in the link.")
      updateLink(l.link, { settledAt: Date.now() })
      setStates((s) => ({ ...s, [l.link]: "claimed" }))
      onChanged?.()
    } catch (err) {
      setError(claimErrorText(err, "Nothing moved, and the gift is still in the link."))
    } finally {
      setBusy(null)
    }
  }

  return (
    <section aria-labelledby="sent-links" className="flex flex-col gap-3">
      <h2 id="sent-links" className="label-caps">
        Sent links
      </h2>
      <ul className="flex flex-col gap-2">
        {links.map((l) => {
          const state = states[l.link] ?? "unknown"
          return (
            <li key={l.link} className="flex flex-wrap items-center gap-3 rounded-row bg-background p-3">
              <RouteLogo routeId={l.routeId} name={l.name} className="size-9 text-small" />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="text-body font-semibold">
                  {amountText(l.amount)} {l.symbol}
                </span>
                <span className="text-micro text-muted-foreground">
                  {state === "waiting" ? "Waiting to be claimed" : state === "claimed" ? "Claimed" : state === "unsent" ? "Not sent" : "Checking"} ·{" "}
                  {new Date(l.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                </span>
              </div>
              {state === "waiting" && (
                <div className="flex shrink-0 gap-2">
                  <button type="button" onClick={() => copy(l)} className="btn-soft pill-36 text-small">
                    {copied === l.link ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                    <span>{copied === l.link ? "Copied" : "Copy link"}</span>
                  </button>
                  <button type="button" onClick={() => takeBack(l)} disabled={!publicKey || busy !== null} className="btn-soft pill-36 text-small">
                    {busy === l.link && <Loader2 className="size-4 animate-spin" aria-hidden />}
                    <span>Take back</span>
                  </button>
                </div>
              )}
              {(state === "claimed" || state === "unsent") && (
                <button type="button" onClick={() => forgetLink(l.link)} className="btn-soft pill-36 shrink-0 text-small">
                  Remove
                </button>
              )}
            </li>
          )
        })}
      </ul>
      {error && <p role="alert" className="text-small text-destructive">{error}</p>}
      <p className="text-micro text-muted-foreground">Kept in this browser only. Clearing its data deletes these links, and a link no one has can then never be claimed: copy each one somewhere safe or take it back first.</p>
    </section>
  )
}
