"use client"

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react"
import Image from "next/image"
import { Check, ChevronDown } from "lucide-react"

import { cn } from "@/lib/utils"
import { formatTokenAmount, type Token } from "./tokens"

export type TokenChoice = Token & { count: number }

// The deposit panel's token pill opens a dropdown of the tokens with a route (owner's ask, 6 Dec 2026: "chose tokens
// with a drawdown in the deposit section"), in place of the token tabs over the routes. Phones keep the bottom sheet
// (mobile-deposit.tsx). The menu spans the amount field under it, a menu card like the header's: the plaque frame,
// one fill per row, the picked token on the secondary fill. Escape or a click outside closes it and focus returns to
// the pill; the arrow keys, Home and End move between tokens.
export function TokenPicker({
  tokens,
  token,
  onToken,
  showBalances,
}: {
  tokens: TokenChoice[]
  token: Token
  onToken: (symbol: string) => void
  showBalances: boolean
}) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const focusOnOpen = useRef<"selected" | "first" | "last">("selected")
  const menuId = useId()

  const items = () => [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])]

  // A click or tap anywhere outside the pill and the menu closes it
  useEffect(() => {
    if (!open) return
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
    }
    document.addEventListener("pointerdown", onDown)
    return () => document.removeEventListener("pointerdown", onDown)
  }, [open])

  // Opening moves focus into the menu: the picked token, or the first or last for an arrow key on the pill
  useEffect(() => {
    if (!open) return
    const list = items()
    const where = focusOnOpen.current
    const target =
      where === "first" ? list[0] : where === "last" ? list[list.length - 1] : (list.find((item) => item.getAttribute("aria-checked") === "true") ?? list[0])
    target?.focus()
  }, [open])

  // One token: the pill only names it
  if (tokens.length < 2) {
    return (
      <span className="pill pill-40 shrink-0 bg-card text-body font-semibold">
        <Image src={token.icon} alt="" width={24} height={24} className="pill-icon" />
        <span>{token.symbol}</span>
      </span>
    )
  }

  const close = (refocus: boolean) => {
    setOpen(false)
    if (refocus) triggerRef.current?.focus()
  }

  const onTriggerKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
    event.preventDefault()
    focusOnOpen.current = event.key === "ArrowDown" ? "first" : "last"
    setOpen(true)
  }

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const list = items()
    const at = list.indexOf(document.activeElement as HTMLButtonElement)
    const move = (index: number) => list[(index + list.length) % list.length]?.focus()
    if (event.key === "ArrowDown") move(at + 1)
    else if (event.key === "ArrowUp") move(at - 1)
    else if (event.key === "Home") move(0)
    else if (event.key === "End") move(list.length - 1)
    else if (event.key === "Escape") close(true)
    else if (event.key === "Tab") return close(false)
    else return
    event.preventDefault()
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`${token.symbol}. Change token`}
        onClick={() => {
          focusOnOpen.current = "selected"
          setOpen((value) => !value)
        }}
        onKeyDown={onTriggerKey}
        className={cn(
          "pill pill-40 shrink-0 text-body font-semibold transition-colors duration-150",
          open ? "bg-secondary" : "bg-card hover:bg-secondary"
        )}
      >
        <Image src={token.icon} alt="" width={24} height={24} className="pill-icon" />
        <span>{token.symbol}</span>
        <ChevronDown
          aria-hidden="true"
          className={cn("size-4 text-muted-foreground transition-transform duration-150", open && "rotate-180")}
        />
      </button>

      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label="Token"
          onKeyDown={onMenuKey}
          className="animate-in fade-in-0 slide-in-from-top-1 absolute -inset-x-px top-[calc(100%+1px)] z-30 mt-2 rounded-card border border-gilt bg-card p-1 shadow-menu"
        >
          <div className="plaque-inner flex flex-col gap-0.5 p-1.5">
            {tokens.map((t) => {
              const picked = t.symbol === token.symbol
              return (
                <button
                  key={t.symbol}
                  type="button"
                  role="menuitemradio"
                  aria-checked={picked}
                  onClick={() => {
                    onToken(t.symbol)
                    close(true)
                  }}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-row px-2.5 py-2 text-left outline-none transition-colors duration-150 focus-visible:bg-plate",
                    picked ? "bg-secondary" : "hover:bg-plate"
                  )}
                >
                  <Image src={t.icon} alt="" width={32} height={32} className="size-8 shrink-0 rounded-full" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-body font-semibold">{t.symbol}</span>
                    <span className="truncate text-small text-muted-foreground">
                      {t.count} {t.count === 1 ? "route" : "routes"}
                    </span>
                  </span>
                  {showBalances && (
                    <span className="shrink-0 text-small font-medium text-muted-foreground">{formatTokenAmount(t.balance, t.symbol)}</span>
                  )}
                  <Check aria-hidden="true" className={cn("size-4 shrink-0 text-foreground", !picked && "invisible")} />
                </button>
              )
            })}
          </div>
        </div>
      )}
    </>
  )
}
