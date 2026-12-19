"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Download, Loader2, Share2 } from "lucide-react"

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { Notice } from "./deposit-dialog"
import type { Position } from "./portfolio"

// Portfolio's share card (app/share-card/route.tsx): a picture of what this wallet earns, on the owner's card template,
// to download or share. The card is drawn on Hermes's site from the live APY and Safety Score; the browser sends only
// which routes and, when shown, the amounts Portfolio already shows. No wallet address leaves this page for it.

const ALL = "all"

export function ShareCardDialog({ positions, open, onOpenChange }: { positions: Position[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [pick, setPick] = useState<string>(ALL)
  const [showAmounts, setShowAmounts] = useState(true)
  const [image, setImage] = useState<{ url: string; blob: Blob } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hint, setHint] = useState(false)

  const chosen = useMemo(() => (pick === ALL ? positions : positions.filter((p) => p.routeId === pick)), [pick, positions])

  useEffect(() => {
    if (open) setPick(positions.length > 1 ? ALL : (positions[0]?.routeId ?? ALL))
  }, [open, positions])

  // Draw the card again whenever what it shows changes
  useEffect(() => {
    if (!open || chosen.length === 0) return
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    fetch("/share-card", {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        showAmounts,
        positions: chosen.map((p) => ({
          routeId: p.routeId,
          ...(showAmounts ? { amount: p.holding.amount, symbol: p.holding.symbol, valueUsd: p.valueUsd } : { valueUsd: p.valueUsd }),
        })),
      }),
    })
      .then(async (response) => {
        if (!response.ok) {
          const body = await response.json().catch(() => null)
          throw new Error(body?.error ?? "Hermes couldn't draw the card. Try again.")
        }
        const blob = await response.blob()
        setImage((old) => {
          if (old) URL.revokeObjectURL(old.url)
          return { url: URL.createObjectURL(blob), blob }
        })
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Hermes couldn't draw the card. Try again.")
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [open, chosen, showAmounts])

  // Frees the last picture when the dialog leaves the page
  const last = useRef<string | null>(null)
  last.current = image?.url ?? null
  useEffect(
    () => () => {
      if (last.current) URL.revokeObjectURL(last.current)
    },
    []
  )

  const fileName = `hermes-${pick === ALL ? "portfolio" : pick}.jpg`
  const file = image ? new File([image.blob], fileName, { type: "image/jpeg" }) : null
  const canShare = typeof navigator !== "undefined" && !!file && !!navigator.canShare?.({ files: [file] })

  const share = async () => {
    if (!file) return
    try {
      await navigator.share({ files: [file], text: "Earning on Solana with Hermes · hermesagg.xyz" })
    } catch {
      // Closed the share sheet: nothing to do
    }
  }

  // A download link does nothing in wallet browsers (Phantom, Solflare) and some phone browsers: on a touch screen that
  // can share files, the share sheet saves it (Save Image); elsewhere a link is clicked, and if that's refused the
  // picture opens on its own, to save from there
  const download = async () => {
    if (!image || !file) return
    const touch = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches
    if (touch && canShare) {
      try {
        await navigator.share({ files: [file] })
        return
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return
      }
    }
    // Wallet browsers ignore a download link without an error, so a touch screen also gets the way to save by hand
    if (touch) setHint(true)
    try {
      const a = document.createElement("a")
      a.href = image.url
      a.download = fileName
      a.rel = "noopener"
      document.body.appendChild(a)
      a.click()
      a.remove()
    } catch {
      window.open(image.url, "_blank", "noopener")
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[560px] gap-0 rounded-card border-gilt bg-card p-1 shadow-dialog sm:max-w-[560px] [&>[data-slot=dialog-close]]:right-5 [&>[data-slot=dialog-close]]:top-5">
        <div className="plaque-inner max-h-[calc(100dvh-4rem)] overflow-y-auto">
          <DialogHeader className="border-b border-hairline p-5 pb-3.5 pr-12 text-left">
            <DialogTitle className="font-display text-heading font-bold">Share card</DialogTitle>
            <DialogDescription className="text-small text-muted-foreground">
              A picture of what you earn, with today&apos;s live APY and Safety Score. It never shows your wallet&apos;s address.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4 p-5">
            {positions.length > 1 && (
              <label className="flex flex-col gap-1.5">
                <span className="label-caps text-micro">Card for</span>
                <select
                  value={pick}
                  onChange={(e) => setPick(e.target.value)}
                  className="rounded-row border border-hairline bg-background px-3 py-2.5 text-body"
                >
                  <option value={ALL}>All positions</option>
                  {positions.map((p) => (
                    <option key={p.routeId} value={p.routeId}>
                      {p.name} · {p.holding.symbol}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span id="share-amounts" className="label-caps text-micro">
                Amounts
              </span>
              <div role="radiogroup" aria-labelledby="share-amounts" className="segmented pill-32">
                {[
                  { value: true, label: "Show" },
                  { value: false, label: "Hide" },
                ].map((o) => (
                  <button
                    key={o.label}
                    type="button"
                    role="radio"
                    aria-checked={showAmounts === o.value}
                    onClick={() => setShowAmounts(o.value)}
                    className={cn(
                      "pill text-small font-medium transition-colors",
                      showAmounts === o.value ? "bg-card text-foreground" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <span>{o.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="relative aspect-[1200/630] w-full overflow-hidden rounded-field bg-[#331318]">
              {image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={image.url} alt="Your Hermes share card" className={cn("size-full select-auto object-cover transition-opacity duration-200 [-webkit-touch-callout:default]", loading && "opacity-60")} />
              )}
              {loading && (
                <div className="absolute inset-0 grid place-items-center">
                  <Loader2 className="size-6 animate-spin text-[#fffaf2]" aria-label="Drawing the card" />
                </div>
              )}
            </div>

            {error && <Notice tone="warning">{error}</Notice>}
            {hint && <p className="text-small text-muted-foreground">Didn&apos;t save? Press and hold the card, then choose Save image.</p>}

            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => void download()}
                disabled={!image || loading}
                className="btn-teal pill-44 w-full justify-center disabled:opacity-60 sm:flex-1"
              >
                <Download className="size-4" aria-hidden />
                <span>Download</span>
              </button>
              {canShare && (
                <button type="button" onClick={share} disabled={loading} className="btn-frame pill-44 w-full justify-center sm:flex-1">
                  <Share2 className="size-4" aria-hidden />
                  <span>Share</span>
                </button>
              )}
            </div>
            <p className="text-micro text-muted-foreground">APY is today&apos;s rate and changes. It isn&apos;t a promise of what you&apos;ll earn.</p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
