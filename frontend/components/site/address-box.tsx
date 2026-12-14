"use client"

import { useEffect, useRef, useState } from "react"
import { Check, Copy } from "lucide-react"

import { cn } from "@/lib/utils"
import { copyText } from "./token-address"

// An address in full in a field-like box with Copy at its end, the way Gloam's /token shows its contract: the whole
// address, so anyone can check it character by character, wrapping on a phone rather than cut short. The box is
// concentric with its Copy pill (pill-field).
export function AddressBox({ address, label, className }: { address: string; label: string; className?: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  async function copy() {
    if (!(await copyText(address))) return
    setCopied(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(false), 1600)
  }

  const Icon = copied ? Check : Copy
  return (
    <div className={cn("pill-field pill-36 flex items-center gap-3 border border-transparent bg-plate", className)}>
      <span className="min-w-0 flex-1 select-all text-body font-medium tabular-nums [overflow-wrap:anywhere]">{address}</span>
      <button type="button" onClick={copy} aria-label={`Copy ${label}, ${address}`} className="btn-soft pill-36 shrink-0 text-small">
        <Icon className="size-4" aria-hidden="true" />
        <span>{copied ? "Copied" : "Copy"}</span>
      </button>
      <span className="sr-only" aria-live="polite">
        {copied ? "Address copied" : ""}
      </span>
    </div>
  )
}
