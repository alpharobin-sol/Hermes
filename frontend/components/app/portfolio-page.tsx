"use client"

import { PortfolioHistory } from "./portfolio-history"
import { useEffect, useRef, useState } from "react"
import Image from "next/image"
import { useWallet } from "@solana/wallet-adapter-react"
import { ArrowDownToLine, Check, Copy, Gift, QrCode, Wallet } from "lucide-react"

import { useTokenBalances } from "@/hooks/use-token-balances"
import { Notice } from "./deposit-dialog"
import { GiftDialog } from "./gift-dialog"
import { ReceiveDialog } from "./receive-dialog"
import { ClaimAPI } from "@/lib/api/claim-api"
import { PortfolioSection, formatUsd, usePortfolio, type Portfolio, type Position } from "./portfolio"
import { BASE_TOKENS, formatTokenAmount } from "./tokens"
import { ConnectWalletDialog } from "./wallet-connect/CustomConnectKit"
import { useWalletName } from "./wallet-connect/use-wallet-name"
import { track } from "@/lib/analytics"

// The portfolio page, like Titan's profile and Gloam's portfolio: the wallet and what it holds, what it is earning in
// Hermes's routes and each position, then Disconnect
export function PortfolioPage() {
  const { connected, publicKey, wallet, disconnect } = useWallet()
  const address = connected && publicKey ? publicKey.toBase58() : null
  const name = useWalletName(connected ? publicKey : null)
  const { status, portfolio, refresh } = usePortfolio(address, true)
  const [connectOpen, setConnectOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [receiveOpen, setReceiveOpen] = useState(false)
  // Bumped after a withdrawal, so the wallet's balances read again
  const [balancesKey, setBalancesKey] = useState(0)
  const short = address ? `${address.slice(0, 4)}...${address.slice(-4)}` : ""

  // In-app events (lib/analytics.ts, after Accept All): the page once per visit, and what the wallet holds once its
  // positions first load, once per wallet
  useEffect(() => track("page_viewed", { page: "portfolio" }), [])
  const viewedFor = useRef<string | null>(null)
  useEffect(() => {
    if (status !== "ready" || !portfolio || !address || viewedFor.current === address) return
    viewedFor.current = address
    track("portfolio_viewed", { positions: portfolio.positions.length })
  }, [status, portfolio, address])

  const copy = async () => {
    if (!address) return
    try {
      await navigator.clipboard.writeText(address)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard blocked: the address stays on screen to copy by hand
    }
  }

  // No wallet yet: one card in the middle, the way Titan's profile asks for a wallet, never an empty table stretched
  // across the screen
  if (!address) {
    return (
      <div className="app-frame py-10 md:py-20">
        <h1 className="sr-only">Portfolio</h1>
        <section aria-label="Wallet" className="panel mx-auto max-w-[440px]">
          <div className="flex flex-col items-center gap-4 p-6 text-center md:p-8">
            <span aria-hidden="true" className="grid size-14 place-items-center rounded-full bg-secondary">
              <Wallet className="size-6 text-muted-foreground" />
            </span>
            <div className="flex flex-col gap-2">
              <h2 className="text-heading font-semibold">Your portfolio</h2>
              <p className="text-small text-muted-foreground">
                Connect a wallet to see each route it holds, what it is worth and what it has earned. Hermes never sees
                your keys.
              </p>
            </div>
            <button type="button" onClick={() => setConnectOpen(true)} className="btn-primary pill-40 mt-2 w-full text-body">
              <Wallet className="size-4" strokeWidth={2} />
              Connect wallet
            </button>
          </div>
        </section>
        <ConnectWalletDialog open={connectOpen} onOpenChange={setConnectOpen} />
      </div>
    )
  }

  return (
    // Phones and tablets: one column, the wallet then its positions then Disconnect. From 1024px the wallet on the
    // left and its positions beside it as a table, filling the screen the way Gloam's portfolio and Titan's profile do.
    <div className="app-frame py-6 md:py-10">
      <h1 className="sr-only">Portfolio</h1>
      <div className="mx-auto grid grid-cols-1 max-w-[640px] items-start gap-5 md:gap-6 lg:max-w-none lg:grid-cols-[400px_minmax(0,1fr)] lg:grid-rows-[auto_1fr_auto] lg:gap-x-8 xl:grid-cols-[420px_minmax(0,1fr)] 2xl:grid-cols-[460px_minmax(0,1fr)] min-[112.5rem]:grid-cols-[480px_minmax(0,1fr)]">
        <section aria-label="Wallet" className="panel lg:col-start-1 lg:row-start-1">
          <div className="flex flex-col gap-6 p-5 md:p-6">
            <div className="flex items-center gap-3">
                <span aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-full bg-secondary">
                  {wallet?.adapter.icon ? (
                    <img src={wallet.adapter.icon} alt="" className="size-8 rounded-full" />
                  ) : (
                    <Wallet className="size-5 text-muted-foreground" />
                  )}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-heading font-semibold">{name ?? short}</span>
                  <button
                    type="button"
                    onClick={copy}
                    title={address}
                    className="inline-flex w-fit items-center gap-1.5 text-small text-muted-foreground hover:text-foreground"
                  >
                    {/* With no name, the address is the title already */}
                    {name ? short : copied ? "Copied" : "Copy address"}
                    {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
                    {name && <span className="sr-only">{copied ? "Address copied" : "Copy address"}</span>}
                  </button>
                </span>
              </div>

            <WalletBalances
              key={balancesKey}
              prices={portfolio?.prices ?? null}
              holds={(portfolio?.positions.length ?? 0) > 0}
              onGifted={() => {
                setBalancesKey((key) => key + 1)
                refresh()
              }}
            />

            {/* Fund this wallet from an exchange or another wallet: its address as a QR code and to copy */}
            <button
              type="button"
              onClick={() => setReceiveOpen(true)}
              className="btn-soft pill-44 w-full justify-center text-body"
            >
              <ArrowDownToLine className="size-4" aria-hidden />
              <span>Deposit</span>
              <QrCode className="size-4 text-muted-foreground" aria-hidden />
            </button>
          </div>
        </section>
        <ReceiveDialog
          address={address}
          open={receiveOpen}
          onOpenChange={setReceiveOpen}
          onArrived={() => setBalancesKey((key) => key + 1)}
        />

        <section aria-label="Positions" className="panel lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <div className="flex flex-col gap-6 p-5 md:p-6">
            <PortfolioSection
              status={status}
              portfolio={portfolio}
              onRefresh={refresh}
              onWithdrawn={() => setBalancesKey((key) => key + 1)}
            />
          </div>
        </section>

        <section aria-label="History" className="panel lg:col-start-2 lg:row-start-3">
          <div className="p-5 md:p-6">
            <PortfolioHistory key={`${address}-${balancesKey}`} address={address} />
          </div>
        </section>

        <button
          type="button"
          onClick={() => disconnect()}
          className="btn-frame pill-40 w-full border-destructive-line text-body text-destructive hover:bg-destructive-surface lg:col-start-1 lg:row-start-2"
        >
          Disconnect
        </button>
      </div>
    </div>
  )
}

// Solana takes every fee in SOL from the wallet that signs. Selling a staking token back to SOL needs about 0.0008
// SOL at the start (the fee and a wrapped SOL account it closes again), so a wallet below this can't withdraw.
const SOL_TO_WITHDRAW = 0.001

// The SOL and USDC in the wallet itself, ready to deposit. Read in the browser from the wallet's accounts. A wallet
// with positions and almost no SOL is told before Withdraw, not after (13 Dec 2026: a tester's wallet held JitoSOL
// and 0 SOL, and its withdrawal failed with a message about the amount).
function WalletBalances({ prices, holds, onGifted }: { prices: Portfolio["prices"] | null; holds: boolean; onGifted: () => void }) {
  const { balances } = useTokenBalances()
  // Gift the wallet's own SOL, USDC or JupUSD as a claim link, like a position (owner's ask, 19 Dec 2026)
  const [terms, setTerms] = useState<{ capUsd: number | null; routes: { routeId: string }[] } | null>(null)
  const [gifting, setGifting] = useState<Position | null>(null)
  const [giftOpen, setGiftOpen] = useState(false)
  useEffect(() => {
    ClaimAPI.terms()
      .then(setTerms)
      .catch(() => {})
  }, [])
  const canGift = (symbol: string) => (balances[symbol] ?? 0) > 0 && !!terms?.routes.some((r) => r.routeId === `token-${symbol}`)
  const openGift = (symbol: string, name: string) => {
    setGifting({
      routeId: `token-${symbol}`,
      name,
      category: "lending",
      token: symbol,
      holding: { amount: balances[symbol], symbol },
      value: null,
      valueUsd: null,
      earned: null,
      earnedUsd: null,
      earnedNote: null,
      since: null,
      apy: null,
      safety: null,
      website: "",
      source: "",
      note: null,
    })
    setGiftOpen(true)
  }
  const known = BASE_TOKENS.filter((token) => typeof balances[token.symbol] === "number")
  // No total unless every token held has a price: a short total would read as less money
  const priced = (symbol: string) => prices?.[symbol as keyof Portfolio["prices"]]
  const totalUsd =
    prices && known.every((token) => !balances[token.symbol] || priced(token.symbol))
      ? known.reduce((sum, token) => sum + balances[token.symbol] * (priced(token.symbol) ?? 0), 0)
      : null

  return (
    <section aria-label="In your wallet" className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="label-caps">In your wallet</h2>
        {totalUsd !== null && known.length > 0 && <span className="text-small font-medium">{formatUsd(totalUsd)}</span>}
      </div>
      {known.length === 0 ? (
        <span aria-hidden="true" className="h-[52px] animate-pulse motion-reduce:animate-none rounded-row bg-hairline" />
      ) : (
        // One cell per token, sharing the card's width
        <ul className="m-0 grid list-none gap-2 p-0" style={{ gridTemplateColumns: `repeat(${known.length}, minmax(0, 1fr))` }}>
          {known.map((token) => (
            <li key={token.symbol} className="flex flex-col gap-1 rounded-row bg-background px-3 py-2.5">
              <span className="flex items-center justify-between gap-1.5">
                <span className="flex min-w-0 items-center gap-1.5 text-micro font-medium text-muted-foreground">
                  <Image src={token.icon} alt="" width={14} height={14} className="size-3.5" />
                  {token.symbol}
                </span>
                {canGift(token.symbol) && (
                  <button
                    type="button"
                    onClick={() => openGift(token.symbol, token.name)}
                    aria-label={`Gift ${token.symbol}`}
                    title={`Gift ${token.symbol}`}
                    className="grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground"
                  >
                    <Gift className="size-3.5" aria-hidden />
                  </button>
                )}
              </span>
              <span className="truncate text-body font-semibold">{formatTokenAmount(balances[token.symbol], token.symbol)}</span>
            </li>
          ))}
        </ul>
      )}
      {holds && typeof balances.SOL === "number" && balances.SOL < SOL_TO_WITHDRAW && (
        <Notice tone="warning">
          {balances.SOL > 0 ? "This wallet has almost no SOL." : "This wallet has no SOL."} Solana takes a small fee in SOL for
          every transaction, so withdrawing needs about {SOL_TO_WITHDRAW} SOL here. Send a little SOL to this wallet first.
        </Notice>
      )}
      {gifting && (
        <GiftDialog
          position={gifting}
          capUsd={terms?.capUsd ?? null}
          open={giftOpen}
          onOpenChange={setGiftOpen}
          onDone={onGifted}
        />
      )}
    </section>
  )
}
