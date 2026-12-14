"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { Check, Copy } from "lucide-react"

import { HERMES_TOKEN, TOKEN_PATH } from "@/lib/token"
import { cn } from "@/lib/utils"

// The browser's clipboard, or the old way where a browser refuses it (some wallets' in-app browsers)
export async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value)
    return true
  } catch {
    const field = document.createElement("textarea")
    field.value = value
    field.setAttribute("readonly", "")
    field.style.position = "fixed"
    field.style.opacity = "0"
    document.body.appendChild(field)
    field.select()
    let done = false
    try {
      done = document.execCommand("copy")
    } catch {
      done = false
    }
    field.remove()
    return done
  }
}

// $HERMES's address, the way Gloam's footer shows $GLOAM's: the token and its chain, then the whole address, so anyone
// can check it character by character. A click or a tap copies it, and the icon turns to a check for a moment. Both
// footers use it: the landing page's in Night ink on its light glow, the app's in its muted text. "$HERMES on Solana"
// opens the token's page (/token), as Gloam's footer opens /token.
export function TokenAddress({ className, addressClassName }: { className?: string; addressClassName?: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  async function copy() {
    if (!(await copyText(HERMES_TOKEN.mint))) return
    setCopied(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(false), 1600)
  }

  const Icon = copied ? Check : Copy
  return (
    <p className={cn("m-0 flex flex-wrap items-center gap-x-2", className)}>
      <Link href={TOKEN_PATH} className={cn("whitespace-nowrap py-1 underline-offset-2 transition-colors duration-150 hover:underline", addressClassName)}>
        ${HERMES_TOKEN.symbol} on {HERMES_TOKEN.chain}
      </Link>
      <button
        type="button"
        onClick={copy}
        aria-label={`Copy the $${HERMES_TOKEN.symbol} token address, ${HERMES_TOKEN.mint}`}
        className={cn("flex min-w-0 max-w-full items-center gap-1.5 py-1 text-left tabular-nums transition-colors duration-150", addressClassName)}
      >
        <span className="min-w-0 [overflow-wrap:anywhere]">{HERMES_TOKEN.mint}</span>
        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      </button>
      <span className="sr-only" aria-live="polite">
        {copied ? "Address copied" : ""}
      </span>
    </p>
  )
}
