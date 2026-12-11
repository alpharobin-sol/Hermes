"use client"

import { useId, useState } from "react"

import type { SolReservePart, YieldRoute } from "@/lib/api/yield-api"

// A SOL amount part of a hold-back: two significant figures, so 0.000754 reads 0.00075 and 0.0012 stays 0.0012
const formatPart = (sol: number) => sol.toLocaleString(undefined, { maximumSignificantDigits: 2 })

// Each part in plain words: what it pays for, and what happens to it
function describe(part: SolReservePart, route: YieldRoute): { label: string; detail: string } {
  switch (part.kind) {
    case "token-account":
      return {
        label: `Your ${route.receipt ?? route.token} account`,
        detail: "Opened on your first deposit only. Its rent stays in it, yours.",
      }
    case "protocol-accounts":
      return {
        label: `Your ${route.name} account`,
        detail: "Opened on your first deposit only. Its rent comes back when you take everything out.",
      }
    case "swap-account":
      return {
        label: "Wrapped SOL account",
        detail: "Opened and closed again in the same transaction, when the deposit needs one.",
      }
    case "wallet-minimum":
      return {
        label: "Your wallet's minimum",
        detail: "The least SOL the network lets a wallet hold.",
      }
    case "fees":
      return {
        label: "Network fee, at most",
        detail: "Usually a small share of this.",
      }
  }
}

/**
 * What Max keeps back from a SOL deposit, under the amount. One line, and the parts on a tap (no hover, so it works the
 * same on a phone, a phone in desktop mode and a computer). Counted for a first deposit, the most a route needs.
 */
export function HoldBack({
  route,
  reserve,
  toggleOnly = false,
}: {
  route: YieldRoute
  reserve: number
  toggleOnly?: boolean // a message above already says how much is kept back
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const parts = route.solReserveParts ?? []
  if (parts.length === 0) return null

  return (
    <div className="text-small text-muted-foreground">
      <p>
        {!toggleOnly && <>Max keeps {reserve} SOL back for fees and accounts. </>}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((value) => !value)}
          className="font-medium text-foreground underline decoration-hairline underline-offset-4 transition-colors duration-150 hover:decoration-current"
        >
          {open ? "Hide" : "What's in it"}
        </button>
      </p>
      {open && (
        <div id={id} className="mt-2 flex flex-col gap-3 rounded-field bg-background p-3">
          <ul className="flex flex-col gap-2.5">
            {parts.map((part) => {
              const { label, detail } = describe(part, route)
              return (
                <li key={part.kind} className="flex flex-col gap-0.5">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="font-medium text-foreground">{label}</span>
                    <span className="shrink-0 tabular-nums text-foreground">{formatPart(part.sol)} SOL</span>
                  </span>
                  <span className="text-micro">{detail}</span>
                </li>
              )
            })}
          </ul>
          <p className="text-micro">
            Added up and rounded up to {reserve} SOL. What isn&apos;t spent stays in your wallet, and pays the fee when you
            withdraw.
          </p>
        </div>
      )}
    </div>
  )
}
