"use client"

import { useCallback, useEffect, useState } from "react"
import { ArrowUpRight } from "lucide-react"
import bs58 from "bs58"
import { useWallet } from "@solana/wallet-adapter-react"
import { cn } from "@/lib/utils"
import { getFullUrl } from "@/lib/api/yield-api"
import { RouteLogo } from "@/components/route-logo"
import { formatTokenAmount } from "./tokens"
import { formatUsd } from "./portfolio"

// What the wallet did through Hermes (GET /api/portfolio/:address/history): deposits, splits, withdrawals, Reroutes,
// swaps, gifts and claims that reached the chain, newest first, each with what left and reached the wallet and a
// link to the transaction. Hermes's record began on 14 Dec 2026, so nothing before it shows.
//
// Only the wallet's owner sees it: the wallet signs a short text once (no transaction, no fee), Hermes checks it and
// hands back a pass for 7 days, kept in this browser (hermes.history.<address>). Without it the API shows nothing.

const passKey = (address: string) => `hermes.history.${address}`

function storedPass(address: string): string | null {
  try {
    const raw = localStorage.getItem(passKey(address))
    if (!raw) return null
    const { pass, expires } = JSON.parse(raw)
    return typeof pass === "string" && Date.parse(expires) > Date.now() ? pass : null
  } catch {
    return null
  }
}

interface Moved {
  symbol: string | null
  amount: number
  direction: "in" | "out"
}

interface HistoryRoute {
  id: string
  name: string
}

export interface HistoryItem {
  id: string
  action: string
  route: HistoryRoute | null
  from: HistoryRoute | null
  token: string
  amount: number
  usd: number | null
  moved: Moved[]
  state: "landed" | "failed"
  signature: string
  at: string
}

function when(at: string): string {
  const date = new Date(at)
  const today = new Date()
  const time = date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
  if (date.toDateString() === today.toDateString()) return `Today, ${time}`
  const sameYear = date.getFullYear() === today.getFullYear()
  return `${date.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) })}, ${time}`
}

const amountText = (amount: number, symbol: string) => `${formatTokenAmount(amount, symbol)} ${symbol}`

// What left and what arrived, from the chain; the amount Hermes built for when the chain's record has none
function movedText(item: HistoryItem): string {
  const out = item.moved.filter((entry) => entry.direction === "out" && entry.symbol)
  const into = item.moved.filter((entry) => entry.direction === "in" && entry.symbol)
  if (out.length || into.length) {
    const side = (list: Moved[], sign: string) => list.map((entry) => `${sign}${amountText(entry.amount, entry.symbol!)}`).join(", ")
    return [side(out, "−"), side(into, "+")].filter(Boolean).join(" → ")
  }
  return amountText(item.amount, item.token)
}

function title(item: HistoryItem): string {
  if (item.from && item.route) return `${item.action} · ${item.from.name} → ${item.route.name}`
  return item.route ? `${item.action} · ${item.route.name}` : item.action
}

class SignRequired extends Error {}

export function PortfolioHistory({ address }: { address: string }) {
  const { signMessage } = useWallet()
  const [pass, setPass] = useState<string | null>(null)
  const [needsSign, setNeedsSign] = useState(false)
  const [signing, setSigning] = useState(false)
  const [signError, setSignError] = useState<string | null>(null)
  const [items, setItems] = useState<HistoryItem[] | null>(null)
  const [next, setNext] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)

  const load = useCallback(
    async (before?: string) => {
      const query = before ? `?before=${before}` : ""
      if (!pass) throw new SignRequired()
      const response = await fetch(getFullUrl(`/api/portfolio/${address}/history${query}`), {
        cache: "no-store",
        headers: { "x-history-pass": pass },
      })
      const body = await response.json()
      if (response.status === 401) {
        localStorage.removeItem(passKey(address))
        throw new SignRequired()
      }
      if (!response.ok || !body?.success) throw new Error(body?.error ?? "History didn't load")
      return body.history as { items: HistoryItem[]; next: string | null } | null
    },
    [address, pass]
  )

  // A pass kept from before opens History at once; without one it waits for the wallet's signature
  useEffect(() => {
    const kept = storedPass(address)
    setPass(kept)
    setNeedsSign(!kept)
  }, [address])

  const sign = async () => {
    if (!signMessage) {
      setSignError("This wallet can't sign a message. Your history shows in a wallet that can.")
      return
    }
    setSigning(true)
    setSignError(null)
    try {
      const message = `Hermes: show my history\nWallet: ${address}\nIssued: ${new Date().toISOString()}`
      const signature = await signMessage(new TextEncoder().encode(message))
      const response = await fetch(getFullUrl(`/api/portfolio/${address}/history/pass`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, signature: bs58.encode(signature) }),
      })
      const body = await response.json()
      if (!response.ok || !body?.pass) throw new Error(body?.error ?? "Hermes couldn't check the signature. Try again.")
      localStorage.setItem(passKey(address), JSON.stringify({ pass: body.pass, expires: body.expires }))
      setPass(body.pass)
      setNeedsSign(false)
    } catch (error) {
      const text = error instanceof Error ? error.message : ""
      setSignError(/reject|declin|denied|cancel/i.test(text) ? "You declined in your wallet. Nothing was shared." : text || "Signing didn't finish. Try again.")
    } finally {
      setSigning(false)
    }
  }

  useEffect(() => {
    if (!pass) return
    let live = true
    setItems(null)
    setFailed(false)
    load()
      .then((history) => {
        if (!live) return
        setItems(history?.items ?? [])
        setNext(history?.next ?? null)
      })
      .catch((error) => {
        if (!live) return
        if (error instanceof SignRequired) {
          setPass(null)
          setNeedsSign(true)
        } else setFailed(true)
      })
    return () => {
      live = false
    }
  }, [load])

  const more = async () => {
    if (!next) return
    setLoadingMore(true)
    try {
      const history = await load(next)
      setItems((current) => [...(current ?? []), ...(history?.items ?? [])])
      setNext(history?.next ?? null)
    } catch {
      setFailed(true)
    } finally {
      setLoadingMore(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-title font-semibold">History</h2>
        <span className="text-micro text-muted-foreground">Since 14 Dec 2026</span>
      </div>

      {needsSign ? (
        <div className="flex flex-col items-start gap-3">
          <p className="m-0 text-small text-muted-foreground">
            Only you can see your history. Sign a short message with your wallet to show it. It&apos;s not a
            transaction: nothing moves and there&apos;s no fee.
          </p>
          <button type="button" onClick={sign} disabled={signing} className="btn-soft pill-40 text-small">
            {signing ? "Waiting for your wallet…" : "Sign to see your history"}
          </button>
          {signError && (
            <p role="alert" className="m-0 select-text text-small text-destructive">
              {signError}
            </p>
          )}
        </div>
      ) : failed && items === null ? (
        <p className="m-0 text-small text-muted-foreground">Your history didn&apos;t load. Try again in a moment.</p>
      ) : items === null ? (
        <p className="m-0 text-small text-muted-foreground">Loading…</p>
      ) : items.length === 0 ? (
        <p className="m-0 text-small text-muted-foreground">
          Nothing yet. Every deposit, withdrawal, Reroute and swap you make through Hermes shows here.
        </p>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-1 p-0">
          {items.map((item) => (
            <li key={item.id}>
              <a
                href={`https://solscan.io/tx/${item.signature}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-3 rounded-row px-3 py-2.5 transition-colors duration-150 hover:bg-plate"
              >
                {item.route ? (
                  <RouteLogo routeId={item.route.id} name={item.route.name} className="size-9 shrink-0" />
                ) : (
                  <span aria-hidden="true" className="size-9 shrink-0 rounded-full bg-secondary" />
                )}
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-body font-medium">{title(item)}</span>
                  <span className="truncate text-small text-muted-foreground">{movedText(item)}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-0.5 text-right">
                  <span className={cn("text-small", item.state === "failed" ? "text-destructive" : "text-muted-foreground")}>
                    {item.state === "failed" ? "Failed" : item.usd !== null ? formatUsd(item.usd) : "Landed"}
                  </span>
                  <span className="inline-flex items-center gap-1 text-micro text-muted-foreground">
                    {when(item.at)}
                    <ArrowUpRight className="size-3" aria-hidden="true" />
                    <span className="sr-only">Open on Solscan</span>
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ol>
      )}

      {next && (
        <button type="button" onClick={more} disabled={loadingMore} className="btn-soft pill-40 self-center text-small">
          {loadingMore ? "Loading…" : "Show more"}
        </button>
      )}
    </div>
  )
}
