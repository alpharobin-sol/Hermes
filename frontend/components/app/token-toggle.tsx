"use client"

import Image from "next/image"

import { cn } from "@/lib/utils"
import { BASE_TOKENS } from "./tokens"
import { radioKeys, radioTab } from "./spoken"

// The tokens a position can leave in, or reroute into: the app's tokens (SOL, USDC), the position's own first. A USDT
// position keeps USDT as its own while USDT routes are off the site.
const TOKEN_ICONS: Record<string, string> = {
  ...Object.fromEntries(BASE_TOKENS.map((token) => [token.symbol, token.icon])),
  USDT: "/brand-logos/tetherLogoMark.svg",
}

export function tokenChoices(own: string): string[] {
  return [own, ...BASE_TOKENS.map((token) => token.symbol).filter((symbol) => symbol !== own)]
}

// A caps label, then a toggle of token pills: Pay with's look, for what a withdrawal pays out in or a Reroute goes into
export function TokenToggle({
  id,
  label,
  options,
  value,
  onChange,
  disabled,
}: {
  id: string
  label: string
  options: string[]
  value: string
  onChange: (symbol: string) => void
  disabled?: boolean
}) {
  return (
    <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
      <span id={id} className="label-caps text-micro">
        {label}
      </span>
      <div role="radiogroup" onKeyDown={radioKeys} aria-labelledby={id} className="segmented pill-32">
        {options.map((symbol, index) => {
          const active = symbol === value
          return (
            <button
              key={symbol}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={radioTab(active, index, !options.includes(value))}
              disabled={disabled}
              onClick={() => onChange(symbol)}
              className={cn(
                "pill text-small font-medium transition-colors disabled:opacity-60",
                active ? "bg-card text-foreground dark:bg-secondary" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {TOKEN_ICONS[symbol] && <Image src={TOKEN_ICONS[symbol]} alt="" width={20} height={20} className="pill-icon" />}
              <span>{symbol}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
