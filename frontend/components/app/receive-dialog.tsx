"use client"

import { useEffect, useRef, useState } from "react"
import Image from "next/image"
import QRCode from "qrcode"
import { Check, Copy } from "lucide-react"

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { TOKEN_MINTS, useTokenBalances } from "@/hooks/use-token-balances"
import { cn } from "@/lib/utils"
import { Notice } from "./deposit-dialog"
import { radioKeys, radioTab } from "./spoken"
import { BASE_TOKENS, formatTokenAmount } from "./tokens"

// Fund the wallet from an exchange or another wallet (owner's ask, 1 Jan 2027: "a deposit button in the portfolio
// section with a QR scan"). The QR is a Solana Pay link to this wallet, with the token's mint for USDC and JupUSD, so a
// wallet app that scans it fills in the address and the token. Nothing passes through Hermes: it only shows the address.
function payLink(address: string, symbol: string): string {
  const mint = TOKEN_MINTS[symbol]
  return symbol === "SOL" || !mint ? `solana:${address}` : `solana:${address}?spl-token=${mint}`
}

export function ReceiveDialog({
  address,
  open,
  onOpenChange,
  onArrived,
}: {
  address: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onArrived: () => void
}) {
  const [symbol, setSymbol] = useState("SOL")
  const [qr, setQr] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const { balances, refresh } = useTokenBalances()
  // What the wallet held when the dialog opened, to say when something lands
  const start = useRef<Record<string, number> | null>(null)
  const [arrived, setArrived] = useState<{ symbol: string; amount: number } | null>(null)

  useEffect(() => {
    let live = true
    QRCode.toDataURL(payLink(address, symbol), {
      margin: 2,
      width: 480,
      errorCorrectionLevel: "M",
      color: { dark: "#15171B", light: "#FFFFFF" },
    })
      .then((url) => live && setQr(url))
      .catch(() => live && setQr(null))
    return () => {
      live = false
    }
  }, [address, symbol])

  // While open, read the wallet every 5 seconds so a transfer shows as soon as it lands
  useEffect(() => {
    if (!open) {
      start.current = null
      setArrived(null)
      return
    }
    const timer = setInterval(() => refresh(), 5000)
    return () => clearInterval(timer)
  }, [open, refresh])

  useEffect(() => {
    if (!open || Object.keys(balances).length === 0) return
    if (!start.current) {
      start.current = { ...balances }
      return
    }
    for (const token of BASE_TOKENS) {
      const before = start.current[token.symbol] ?? 0
      const now = balances[token.symbol] ?? 0
      if (now - before > 1e-9) {
        setArrived({ symbol: token.symbol, amount: now - before })
        start.current = { ...balances }
        onArrived()
        break
      }
    }
  }, [balances, open, onArrived])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard blocked: the address stays on screen to copy by hand
    }
  }

  const token = BASE_TOKENS.find((t) => t.symbol === symbol) ?? BASE_TOKENS[0]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[420px] gap-0 rounded-card border-gilt bg-card p-1 shadow-dialog sm:max-w-[420px] [&>[data-slot=dialog-close]]:right-5 [&>[data-slot=dialog-close]]:top-5">
        <div className="plaque-inner max-h-[calc(100dvh-4rem)] overflow-y-auto">
          <DialogHeader className="border-b border-hairline p-5 pb-3.5 pr-12 text-left">
            <DialogTitle className="text-heading font-semibold">Deposit</DialogTitle>
            <DialogDescription className="text-small text-muted-foreground">
              Scan or copy your address to send {symbol} to this wallet from an exchange or another wallet.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4 p-5">
            <div role="radiogroup" onKeyDown={radioKeys} aria-label="Token" className="segmented pill-36 self-center">
              {BASE_TOKENS.map((option, index) => {
                const active = option.symbol === symbol
                return (
                  <button
                    key={option.symbol}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    tabIndex={radioTab(active, index)}
                    onClick={() => setSymbol(option.symbol)}
                    className={cn(
                      "pill text-small font-medium transition-colors",
                      active ? "bg-card text-foreground dark:bg-secondary" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Image src={option.icon} alt="" width={24} height={24} className="pill-icon" />
                    <span>{option.symbol}</span>
                  </button>
                )
              })}
            </div>

            <div className="mx-auto grid size-[232px] place-items-center rounded-field border border-border bg-white p-2">
              {qr ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={qr} alt={`QR code of this wallet's address for ${symbol}`} className="size-[216px] rounded-tile [image-rendering:pixelated]" />
              ) : (
                <span aria-hidden="true" className="size-[216px] animate-pulse rounded-tile bg-hairline" />
              )}
            </div>

            <div className="flex flex-col gap-2 rounded-field bg-background p-4">
              <span className="label-caps text-micro">Your {token.symbol} address on Solana</span>
              <code className="select-all break-all font-mono text-small text-foreground">{address}</code>
            </div>

            <button type="button" onClick={copy} className="btn-primary pill-44 w-full justify-center text-body">
              {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
              <span>{copied ? "Copied" : "Copy address"}</span>
            </button>

            {arrived ? (
              <Notice tone="success">
                {formatTokenAmount(arrived.amount, arrived.symbol)} {arrived.symbol} arrived. It shows under In your wallet.
              </Notice>
            ) : (
              <p className="m-0 text-center text-small text-muted-foreground" aria-live="polite">
                Send only on the Solana network. Funds sent on another network can be lost.
              </p>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
