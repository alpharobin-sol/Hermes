"use client"
import { useState } from "react"
import { useWallet } from "@solana/wallet-adapter-react"
import { Check, Wallet } from "lucide-react"

import { cn } from "@/lib/utils"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useWalletName } from "./use-wallet-name"

// Pick a wallet to connect
export function ConnectWalletDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { wallet, select, connect, wallets } = useWallet()

  // The provider's autoConnect connects once the selection lands. Calling connect() here would race it.
  const handleSelectWallet = (walletName: string) => {
    if (wallet?.adapter.name === walletName) {
      // Already selected (e.g. the user rejected the first popup), so select() would be a no-op
      connect().catch((err) => console.warn("Wallet connection failed", err))
    } else {
      select(walletName as any)
    }
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm gap-0 rounded-card border-gilt bg-card p-1 sm:max-w-sm [&>[data-slot=dialog-close]]:right-5 [&>[data-slot=dialog-close]]:top-5">
        <div className="plaque-inner">
          <DialogHeader className="border-b border-hairline p-5 pb-3.5 pr-12 text-left">
            <DialogTitle className="text-heading font-semibold">Connect your wallet</DialogTitle>
            <DialogDescription className="text-small text-muted-foreground">
              Hermes never sees your keys. You sign every deposit in your wallet.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2 p-5">
            {wallets.map((w) => (
              <button
                key={w.adapter.name}
                type="button"
                onClick={() => handleSelectWallet(w.adapter.name)}
                className="btn-frame pill-40 w-full justify-start text-body"
              >
                {w.adapter.icon && <img src={w.adapter.icon} alt="" className="pill-icon" />}
                <span>{w.adapter.name}</span>
                {w.readyState === "Installed" && (
                  <span className="ml-auto inline-flex items-center gap-1 text-small font-medium text-muted-foreground">
                    <Check className="size-3" />
                    Installed
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// The header's wallet button: connects a wallet, or once connected shows its name and opens the portfolio. Framed
// (btn-frame), so the page's own main button (Connect wallet to deposit, on the routes and in Portfolio) stays the one
// primary on screen.
// Connected, the wallet's own icon (Phantom, Solflare, Backpack) sits in the pill's round end beside its name, the way
// Titan shows it, so you see at a glance which wallet signs.
export function CustomConnectButton({ className, onOpenPortfolio }: { className?: string; onOpenPortfolio: () => void }) {
  const { connected, publicKey, wallet } = useWallet()
  const [open, setOpen] = useState(false)

  const short = publicKey ? `${publicKey.toBase58().slice(0, 4)}...${publicKey.toBase58().slice(-4)}` : ""
  // The wallet's SNS or AllDomains name when it has one, the short address otherwise
  const name = useWalletName(connected ? publicKey : null)

  return (
    <>
      <button
        type="button"
        onClick={() => (connected ? onOpenPortfolio() : setOpen(true))}
        title={connected ? publicKey?.toBase58() : undefined}
        className={cn("btn-frame pill-40 whitespace-nowrap text-body", className)}
      >
        {connected && wallet?.adapter.icon ? (
          <img src={wallet.adapter.icon} alt="" className="pill-icon object-cover" />
        ) : (
          <Wallet className="size-4 shrink-0" strokeWidth={2} />
        )}
        {connected ? (
          <span className="max-w-[9rem] truncate md:max-w-[14rem]">{name ?? short}</span>
        ) : (
          // One label, so its text reads "Connect wallet" and not "ConnectConnect wallet"
          <span>
            Connect<span className="hidden lg:inline"> wallet</span>
          </span>
        )}
      </button>
      <ConnectWalletDialog open={open} onOpenChange={setOpen} />
    </>
  )
}
