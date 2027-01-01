"use client"

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import { Check, Copy, ExternalLink, KeyRound, Loader2, RefreshCw } from "lucide-react"

import { getFullUrl } from "@/lib/api/yield-api"
import { copyText } from "@/components/site/token-address"
import { LINK } from "@/components/docs/docs-ui"

// Buy a paid API key, or renew one, on the Docs page (backend/src/services/key-orders.ts): name the app, pay in USDC or
// $HERMES (the same price in dollars, held while the order waits) on Solana by a Solana Pay QR code or link from any wallet, and Hermes finds the payment on chain by its reference and
// shows the key once. Nothing here connects a wallet: the payer signs a plain USDC transfer in their own wallet. The
// order waits in this browser (hermes.apiOrder) until the key shows, so a reload while paying never loses it.

interface Terms {
  on: boolean
  payTo: string | null
  key: { priceUsdc: number; days: number; perMinute: number }
  perCall: { priceUsdc: number }
  hermes?: { mint: string; priceUsd: number; key: number; perCall: number | null } | null
}

type Asset = "USDC" | "HERMES"
const assetName = (asset: Asset) => (asset === "HERMES" ? "$HERMES" : "USDC")
const amountOf = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 6 })

interface Order {
  id: string
  kind: "new" | "renew"
  status: "waiting" | "paid" | "delivered" | "expired"
  app: string
  asset?: Asset
  amount?: number
  amountUsdc: number
  payTo: string
  reference: string
  url: string
  payBy: string
  signature: string | null
  key?: string
  keyPrefix?: string
  expiresAt?: string | null
  perMinute: number
}

type Step =
  | { name: "form" }
  | { name: "pay"; order: Order; token: string }
  | { name: "done"; order: Order; key: string | null }

const STORE = "hermes.apiOrder"
const FIELD =
  "h-12 w-full rounded-row border border-input bg-background px-3.5 text-lead text-foreground outline-none placeholder:text-muted-foreground focus:border-teal"
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(getFullUrl(path), { ...init, signal: AbortSignal.timeout(20_000), cache: "no-store" })
  } catch {
    throw new Error("Hermes didn't answer. Check your connection and try again.")
  }
  const answer = (await res.json().catch(() => null)) as { success?: boolean; data?: T; error?: string } | null
  if (!res.ok || !answer?.success) throw new Error(answer?.error || `Something failed on Hermes (${res.status}). Try again shortly.`)
  return answer.data as T
}

const dateOf = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      onClick={async () => {
        if (await copyText(value)) {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }
      }}
      aria-label={copied ? `${label} copied` : `Copy ${label}`}
      className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-foreground transition-colors duration-150 hover:bg-hairline"
    >
      {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
    </button>
  )
}

export function BuyApiKey({ api }: { api: string }) {
  const [terms, setTerms] = useState<Terms | null | undefined>(undefined)
  const [step, setStep] = useState<Step>({ name: "form" })
  const [mode, setMode] = useState<"new" | "renew">("new")
  const [app, setApp] = useState("")
  const [email, setEmail] = useState("")
  const [renewKey, setRenewKey] = useState("")
  const [asset, setAsset] = useState<Asset>("USDC")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const polling = useRef(false)

  useEffect(() => {
    call<{ paid?: Terms }>("/api/keys")
      .then((data) => setTerms(data.paid ?? null))
      .catch(() => setTerms(null))
    // An order still waiting in this browser comes back after a reload
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) || "null") as { id: string; token: string } | null
      if (saved?.id && saved.token)
        call<Order>(`/api/keys/orders/${saved.id}`, { headers: { "x-order-token": saved.token } })
          .then((order) => setStep(order.status === "delivered" && !order.key ? { name: "done", order, key: null } : { name: "pay", order, token: saved.token }))
          .catch(() => localStorage.removeItem(STORE))
    } catch {
      localStorage.removeItem(STORE)
    }
  }, [])

  // The QR code for the payment, drawn in the browser
  useEffect(() => {
    if (step.name !== "pay") return
    let live = true
    import("qrcode")
      .then((QRCode) => QRCode.toString(step.order.url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#23110b", light: "#ffffff" } }))
      .then((svg) => live && setQr(svg))
      .catch(() => live && setQr(null))
    return () => {
      live = false
    }
  }, [step])

  const check = useCallback(async () => {
    if (step.name !== "pay" || polling.current) return
    polling.current = true
    try {
      const order = await call<Order>(`/api/keys/orders/${step.order.id}`, { headers: { "x-order-token": step.token } })
      if (order.status === "delivered") {
        localStorage.removeItem(STORE)
        setStep({ name: "done", order, key: order.key ?? null })
      } else setStep((current) => (current.name === "pay" ? { ...current, order } : current))
    } catch {
      // A missed read is tried again on the next round
    } finally {
      polling.current = false
    }
  }, [step])

  // While waiting, Hermes reads the chain for the payment every 3 seconds
  useEffect(() => {
    if (step.name !== "pay" || step.order.status === "expired") return
    const timer = setInterval(() => void check(), 3000)
    return () => clearInterval(timer)
  }, [step, check])

  const ready = mode === "new" ? app.trim().length >= 2 && (!email.trim() || EMAIL_SHAPE.test(email.trim())) : renewKey.trim().length >= 16

  async function start(event: FormEvent) {
    event.preventDefault()
    if (busy || !ready) return
    setBusy(true)
    setError(null)
    try {
      const body = mode === "new" ? { app: app.trim(), email: email.trim() || undefined, asset } : { key: renewKey.trim(), asset }
      const { token, order } = await call<{ token: string; order: Order }>("/api/keys/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      localStorage.setItem(STORE, JSON.stringify({ id: order.id, token }))
      setQr(null)
      setStep({ name: "pay", order, token })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Something failed. Try again.")
    } finally {
      setBusy(false)
    }
  }

  const restart = () => {
    localStorage.removeItem(STORE)
    setStep({ name: "form" })
    setError(null)
    setRenewKey("")
  }

  if (terms === undefined) {
    return (
      <div className="flex items-center gap-2 rounded-card border border-border bg-card p-4 text-body text-muted-foreground sm:p-5">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Reading the plans
      </div>
    )
  }

  if (!terms?.on) {
    return (
      <div className="rounded-card border border-border bg-card p-4 text-body sm:p-5">
        Paid keys open soon. Until then, write to{" "}
        <a href="mailto:team@hermesagg.xyz" className={LINK}>
          team@hermesagg.xyz
        </a>{" "}
        if you need more than the free limit.
      </div>
    )
  }

  return (
    <div className="rounded-card border border-border bg-card p-4 sm:p-5">
      {step.name === "form" && (
        <form onSubmit={start} className="flex flex-col gap-4" noValidate>
          <div role="group" aria-label="Key" className="segmented pill-36 w-fit">
            {(["new", "renew"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => {
                  setMode(value)
                  setError(null)
                }}
                className={`pill text-body font-medium transition-colors duration-150 ${
                  mode === value ? "bg-card text-foreground dark:bg-secondary" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {value === "new" ? "New key" : "Renew a key"}
              </button>
            ))}
          </div>
          {terms.hermes && (
            <div className="flex flex-col gap-1.5">
              <span className="label-caps">Pay with</span>
              <div role="group" aria-label="Pay with" className="segmented pill-36 w-fit">
                {(["USDC", "HERMES"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={asset === value}
                    onClick={() => setAsset(value)}
                    className={`pill text-body font-medium transition-colors duration-150 ${
                      asset === value ? "bg-card text-foreground dark:bg-secondary" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {assetName(value)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {mode === "new" ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="flex min-w-0 flex-col gap-1.5">
                <span className="label-caps">App or team</span>
                <input
                  value={app}
                  onChange={(event) => setApp(event.target.value)}
                  maxLength={60}
                  autoComplete="organization"
                  placeholder="Acme Wallet"
                  className={FIELD}
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5">
                <span className="label-caps">
                  Email <span className="font-normal normal-case tracking-normal text-muted-foreground">(optional)</span>
                </span>
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  maxLength={254}
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="you@acme.xyz"
                  className={FIELD}
                />
              </label>
            </div>
          ) : (
            <label className="flex min-w-0 flex-col gap-1.5">
              <span className="label-caps">Your paid key</span>
              <input
                value={renewKey}
                onChange={(event) => setRenewKey(event.target.value)}
                maxLength={200}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="hk_…"
                className={`${FIELD} font-mono`}
              />
            </label>
          )}
          {error && (
            <p role="alert" className="text-small text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-small text-muted-foreground">
              {asset === "HERMES" && terms.hermes
                ? `About ${amountOf(terms.hermes.key)} $HERMES, worth ${terms.key.priceUsdc} USDC at $HERMES's price, held for the order.`
                : `${terms.key.priceUsdc} USDC on Solana.`}{" "}
              For {terms.key.days} days at {terms.key.perMinute} requests a minute. One
              payment: it doesn&apos;t renew automatically.{" "}
              {mode === "renew" ? "Paying moves your key's date on." : ""}
            </p>
            <button type="submit" disabled={!ready || busy} className="btn-primary pill-44 shrink-0">
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <KeyRound className="size-4" aria-hidden />}
              <span>
                {asset === "HERMES" && terms.hermes
                  ? mode === "new"
                    ? "Pay with $HERMES"
                    : "Renew with $HERMES"
                  : mode === "new"
                    ? `Pay ${terms.key.priceUsdc} USDC`
                    : `Renew for ${terms.key.priceUsdc} USDC`}
              </span>
            </button>
          </div>
        </form>
      )}

      {step.name === "pay" && (
        <div className="flex flex-col gap-4">
          <p className="text-body">
            Pay{" "}
            <span className="font-semibold tabular-nums">
              {amountOf(step.order.amount ?? step.order.amountUsdc)} {assetName(step.order.asset ?? "USDC")}
            </span>{" "}
            {step.order.kind === "renew" ? "to renew the key for" : "for a key for"} <span className="font-semibold">{step.order.app}</span>. Scan
            the code with your wallet or open the link on this device. Send it in one payment: the code carries a reference
            Hermes looks for.
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
            <div className="mx-auto size-48 overflow-hidden rounded-row bg-white p-2 sm:mx-0">
              {qr ? (
                <span className="block size-full [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: qr }} />
              ) : (
                <span className="flex size-full items-center justify-center">
                  <Loader2 className="size-5 animate-spin text-[#23110b]" aria-hidden />
                </span>
              )}
            </div>
            <div className="flex min-w-0 flex-col gap-3">
              <a href={step.order.url} className="btn-frame pill-40 w-fit">
                <span>Open in wallet</span>
                <ExternalLink className="size-4" aria-hidden />
              </a>
              <div className="flex flex-col gap-1">
                <span className="label-caps text-muted-foreground">To</span>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 font-mono text-small break-all">{step.order.payTo}</code>
                  <CopyButton value={step.order.payTo} label="address" />
                </div>
              </div>
              <p className="text-small text-muted-foreground">
                {assetName(step.order.asset ?? "USDC")} on Solana only, the exact amount. A wallet that can&apos;t read the code can&apos;t add the reference, so pay from one
                that does: Phantom, Solflare and most Solana wallets do.
              </p>
            </div>
          </div>
          <div role="status" className="flex items-center gap-2 rounded-row bg-background px-3.5 py-3 text-body">
            {step.order.status === "expired" ? (
              <span>This order is over a day old. Start a new one.</span>
            ) : step.order.status === "paid" ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden /> Payment found. Making your key
              </>
            ) : (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden /> Waiting for your payment. Pay by {new Date(step.order.payBy).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void check()} className="btn-soft pill-36">
              <RefreshCw className="size-4" aria-hidden />
              <span>I&apos;ve paid</span>
            </button>
            <button type="button" onClick={restart} className="btn-soft pill-36">
              Start again
            </button>
          </div>
        </div>
      )}

      {step.name === "done" && (
        <div className="flex flex-col gap-4">
          {step.order.kind === "renew" ? (
            <p className="text-body">
              Paid. Your key for <span className="font-semibold">{step.order.app}</span> works until{" "}
              <span className="font-semibold">{step.order.expiresAt ? dateOf(step.order.expiresAt) : "its new date"}</span>.
            </p>
          ) : step.key ? (
            <>
              <p className="text-body">
                Paid. Your key for <span className="font-semibold">{step.order.app}</span>, with {step.order.perMinute} requests a
                minute and webhooks{step.order.expiresAt ? `, until ${dateOf(step.order.expiresAt)}` : ""}. Copy it now: Hermes
                keeps only a hash, so this page can&apos;t show it again.
              </p>
              <div className="flex items-center gap-2 rounded-row bg-background py-2 pr-2 pl-3.5">
                <code className="min-w-0 flex-1 font-mono text-small break-all text-foreground">{step.key}</code>
                <CopyButton value={step.key} label="key" />
              </div>
              <figure className="m-0 overflow-hidden rounded-row bg-background">
                <figcaption className="label-caps px-4 pt-3 text-muted-foreground">Try it</figcaption>
                <pre className="m-0 overflow-x-auto px-4 py-3 font-mono text-small text-foreground">
                  <code>{`curl -H "x-api-key: ${step.key}" \\\n  "${api}/v1/routes?token=SOL&topRated=true"`}</code>
                </pre>
              </figure>
            </>
          ) : (
            <p className="text-body">
              This order&apos;s key ({step.order.keyPrefix ? `${step.order.keyPrefix}…` : "made"}) was already shown. Lost it? Write to{" "}
              <a href="mailto:team@hermesagg.xyz" className={LINK}>
                team@hermesagg.xyz
              </a>{" "}
              with the payment&apos;s transaction.
            </p>
          )}
          {step.order.signature && (
            <p className="text-small text-muted-foreground">
              Payment:{" "}
              <a href={`https://solscan.io/tx/${step.order.signature}`} target="_blank" rel="noreferrer" className={LINK}>
                {short(step.order.signature)} on Solscan
              </a>
            </p>
          )}
          <div>
            <button type="button" onClick={restart} className="btn-soft pill-36">
              {step.order.kind === "renew" ? "Renew another key" : "Buy another key"}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
