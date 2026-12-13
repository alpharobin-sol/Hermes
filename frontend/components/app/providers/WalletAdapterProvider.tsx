"use client"

import { ReactNode, useMemo } from "react"
import { WalletAdapterNetwork } from "@solana/wallet-adapter-base"
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react"
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui"
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom"
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare"
import { BackpackWalletAdapter } from "@solana/wallet-adapter-backpack"
import { clusterApiUrl } from "@solana/web3.js"
import {
  createDefaultAuthorizationCache,
  createDefaultChainSelector,
  createDefaultWalletNotFoundHandler,
  registerMwa,
} from "@solana-mobile/wallet-standard-mobile"
import { IS_DEVNET } from "@/lib/network"

// The adapter's modal styles, kept here without its Google Fonts import (see the file's header)
import "@/vendor/wallet-adapter-react-ui.css"

// api.mainnet-beta.solana.com rejects browser requests (403), so default to an RPC that allows them.
// Set NEXT_PUBLIC_SOLANA_RPC_URL to a Helius/Triton URL in production.
const BROWSER_MAINNET_RPC = "https://solana-rpc.publicnode.com"

// Hermes on the Solana dApp Store runs in Solana Mobile's web shell, an Android WebView. The wallet adapter adds
// Mobile Wallet Adapter only in a phone's own browser, never in a WebView, so the shell would offer no wallet that
// works. Solana Mobile's registerMwa knows the shell by the marker it adds to the user agent, and in the shell Mobile
// Wallet Adapter is the only wallet listed: Seed Vault, Phantom, Solflare and Backpack all answer through it, while
// their browser extensions don't exist there. Everywhere else nothing changes.
const IN_WEB_SHELL = typeof navigator !== "undefined" && navigator.userAgent.includes("Solana Mobile Web Shell")

if (IN_WEB_SHELL && typeof window !== "undefined") {
  registerMwa({
    appIdentity: { name: "Hermes", uri: window.location.origin, icon: "brand/icon-192.png" },
    authorizationCache: createDefaultAuthorizationCache(),
    chains: [IS_DEVNET ? "solana:devnet" : "solana:mainnet"],
    chainSelector: createDefaultChainSelector(),
    onWalletNotFound: createDefaultWalletNotFoundHandler(),
  })
}

export default function WalletAdapterProvider({
  children,
  network = IS_DEVNET ? WalletAdapterNetwork.Devnet : WalletAdapterNetwork.Mainnet,
}: {
  children: ReactNode
  network?: WalletAdapterNetwork
}) {
  // Separate devnet variable so a mainnet RPC set for production never leaks into devnet mode
  const endpoint =
    network === WalletAdapterNetwork.Mainnet
      ? process.env.NEXT_PUBLIC_SOLANA_RPC_URL || BROWSER_MAINNET_RPC
      : process.env.NEXT_PUBLIC_SOLANA_DEVNET_RPC_URL || clusterApiUrl(network)

  const wallets = useMemo(
    () =>
      IN_WEB_SHELL
        ? []
        : [new PhantomWalletAdapter(), new SolflareWalletAdapter({ network }), new BackpackWalletAdapter()],
    [network]
  )

  return (
    <ConnectionProvider endpoint={endpoint}>
      {/* autoConnect lets select() connect the chosen wallet, and restores it on reload */}
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  )
}
