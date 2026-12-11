"use client"

import { useWallet } from "@solana/wallet-adapter-react"

import type { SolReservePart, YieldRoute } from "@/lib/api/yield-api"

// A SOL amount part of a hold-back: two significant figures, so 0.000754 reads 0.00075 and 0.000305 reads 0.0003
const formatPart = (sol: number) => sol.toLocaleString(undefined, { maximumSignificantDigits: 2 })

// Each part in plain words: what it pays for, and what happens to it
function describe(part: SolReservePart, route: YieldRoute): { label: string; value: string; note: string } {
  const sol = `${formatPart(part.sol)} SOL`
  switch (part.kind) {
    case "token-account":
      return part.opened
        ? { label: `Your ${route.receipt ?? route.token} account`, value: "Already open", note: "Your wallet holds it, so nothing to pay." }
        : {
            label: `Your ${route.receipt ?? route.token} account`,
            value: sol,
            note: "Once, on a first deposit. Comes back when you withdraw everything.",
          }
    case "protocol-accounts":
      return part.opened
        ? { label: `Your ${route.name} account`, value: "Already open", note: "Your wallet has one, so nothing to pay." }
        : {
            label: `Your ${route.name} account`,
            value: sol,
            note: "Once, on a first deposit. Comes back when you withdraw everything.",
          }
    case "swap-account":
      return { label: "Wrapped SOL account", value: sol, note: "Opened and closed in the same transaction, so it comes straight back." }
    case "wallet-minimum":
      return { label: "Your wallet's minimum", value: sol, note: "The least SOL the network lets a wallet hold. It stays yours." }
    case "fees":
      return { label: "Network fee", value: `Up to ${sol}`, note: "The most one transaction pays. It usually pays a small share of it." }
  }
}

/**
 * What a deposit into the route costs and keeps back, part by part, in the route's details: the picked route's column on
 * a laptop, Details on the phone and tablet card. The deposit panel says only the total, at Max.
 * Counted for the connected wallet when it is known (an account it already holds costs nothing), else for a first deposit.
 */
export function DepositCosts({ route }: { route: YieldRoute }) {
  const { connected } = useWallet()
  const parts = route.solReserveParts ?? []
  if (!route.deposit || parts.length === 0 || route.solReserve == null) return null
  const sol = route.token === "SOL"
  const tiles = [{ label: "Hermes fee", value: "None", note: "Hermes charges nothing today." }, ...parts.map((part) => describe(part, route))]

  return (
    <div className="px-4 pb-6 pt-3 @md:px-5 @2xl:px-6">
      <h3 className="text-lead font-semibold">What a deposit costs</h3>
      <dl className="m-0 mt-4 grid grid-cols-1 gap-2 @md:grid-cols-2 @3xl:grid-cols-3">
        {tiles.map((tile) => (
          <div key={tile.label} className="flex min-w-0 flex-col gap-1 rounded-field bg-plate px-4 py-3">
            <dt className="label-caps text-micro">{tile.label}</dt>
            <dd className="m-0 text-lead font-semibold tabular-nums">{tile.value}</dd>
            <dd className="m-0 text-small text-muted-foreground">{tile.note}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-small text-muted-foreground">
        {sol
          ? `Max keeps ${route.solReserve} SOL back for these. What isn't spent stays in your wallet.`
          : `A deposit needs ${route.solReserve} SOL in your wallet beside the ${route.token}. What isn't spent stays in it.`}
        {!connected && " Counted for a first deposit: connect a wallet to see yours."}
      </p>
    </div>
  )
}
