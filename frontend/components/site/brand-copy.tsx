"use client"

import { useEffect, useRef, useState } from "react"
import { Check, Copy } from "lucide-react"

import { cn } from "@/lib/utils"

type Swatch = { name: string; label: string; role: string; night: string; aurora: string }
type Theme = "night" | "aurora"

// Copies a value and says so for a moment, for screen readers too
function useCopy() {
  const [copied, setCopied] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(value)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(null), 1600)
    } catch {
      setCopied(null)
    }
  }
  return { copied, copy }
}

// The brand page's colours: Night (the default) or Aurora, each swatch copying its hex on a click, the way Aave's do.
// A palette that stays the same in both themes (Tala's) leaves the toggle out.
export function BrandColors({ swatches, themed = true }: { swatches: Swatch[]; themed?: boolean }) {
  const [theme, setTheme] = useState<Theme>("night")
  const { copied, copy } = useCopy()
  return (
    <div>
      {themed && (
        <div role="group" aria-label="Theme" className="segmented pill-32 border-frame">
          {(["night", "aurora"] as const).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={theme === id}
              onClick={() => setTheme(id)}
              className={cn(
                "pill text-small font-semibold transition-colors duration-150",
                theme === id ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {id === "night" ? "Night" : "Aurora"}
            </button>
          ))}
        </div>
      )}
      <ul className={cn("m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3", themed ? "mt-6 lg:grid-cols-4" : "lg:grid-cols-5")}>
        {swatches.map((swatch) => {
          const hex = swatch[theme]
          return (
            <li key={swatch.name}>
              <button
                type="button"
                onClick={() => copy(hex)}
                aria-label={`Copy ${swatch.label}, ${hex}`}
                className="group flex w-full flex-col overflow-hidden rounded-field border border-border bg-card text-left transition-colors duration-150 hover:border-gilt"
              >
                <span className="relative block h-24 w-full border-b border-border" style={{ background: hex }}>
                  <span
                    className="absolute bottom-2 right-2 grid size-8 place-items-center rounded-full bg-card text-muted-foreground opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
                    aria-hidden="true"
                  >
                    {copied === hex ? <Check className="size-4" /> : <Copy className="size-4" />}
                  </span>
                </span>
                <span className="flex flex-col gap-1 p-3">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="text-small font-semibold text-foreground">{swatch.label}</span>
                    <span className="text-small tabular-nums text-muted-foreground">{copied === hex ? "Copied" : hex}</span>
                  </span>
                  <span className="text-micro text-muted-foreground">{swatch.role}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <p className="sr-only" aria-live="polite">
        {copied ? `Copied ${copied}` : ""}
      </p>
    </div>
  )
}

// A line to paste, with its own copy button
export function CopyLine({ text }: { text: string }) {
  const { copied, copy } = useCopy()
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-field border border-border bg-plate p-3 ps-4">
      <code className="font-sans text-small text-foreground">{text}</code>
      <button type="button" onClick={() => copy(text)} className="pill pill-32 border border-border text-small font-semibold transition-colors duration-150 hover:bg-secondary">
        {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
        <span>{copied ? "Copied" : "Copy"}</span>
      </button>
      <span className="sr-only" aria-live="polite">
        {copied ? "Copied" : ""}
      </span>
    </div>
  )
}
