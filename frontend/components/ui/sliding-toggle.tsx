"use client"

import type { CSSProperties, ReactNode } from "react"

import { cn } from "@/lib/utils"

export type SlidingOption<T extends string> = {
  value: T
  label: ReactNode
  ariaLabel?: string
  title?: string
}

// Pills in a pill whose selected pill slides to the one you pick (Andreas Kruszaki's tip, 2 Dec 2026). The segments
// are equal, so the pill's place is worked out in CSS (.glide in globals.css) and renders right on the server. Over
// the segments lies a copy of the labels in the selected colours on the selected fill, cut to the pill's shape with
// clip-path. The cut moves, so a label turns colour exactly where the pill's edge passes, never all at once.
export function SlidingToggle<T extends string>({
  options,
  value,
  onChange,
  label,
  kind = "pressed",
  size = "pill-36",
  fill,
  labelClassName = "text-small font-medium",
  className,
}: {
  options: SlidingOption<T>[]
  value: T
  onChange: (value: T) => void
  label: string
  // "pressed": a group of toggle buttons (the app's toggles). "radio": a choice of answer (Match's questions).
  kind?: "pressed" | "radio"
  size?: string
  // The selected pill's fill and text, e.g. "bg-secondary text-foreground"
  fill: string
  // The labels' type, the same on both layers so they line up
  labelClassName?: string
  className?: string
}) {
  const index = Math.max(
    0,
    options.findIndex((option) => option.value === value)
  )
  const radio = kind === "radio"

  return (
    <div
      role={radio ? "radiogroup" : "group"}
      aria-label={label}
      className={cn("segmented relative inline-grid auto-cols-fr grid-flow-col", size, className)}
      style={{ "--glide-n": options.length, "--glide-i": index } as CSSProperties}
    >
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role={radio ? "radio" : undefined}
            aria-checked={radio ? selected : undefined}
            aria-pressed={radio ? undefined : selected}
            aria-label={option.ariaLabel}
            title={option.title}
            onClick={() => onChange(option.value)}
            className={cn("pill whitespace-nowrap text-muted-foreground transition-colors duration-150 hover:text-foreground", labelClassName)}
          >
            {option.label}
          </button>
        )
      })}
      <div aria-hidden="true" className={cn("glide", fill)}>
        {options.map((option) => (
          <span key={option.value} className={cn("pill whitespace-nowrap", labelClassName)}>
            {option.label}
          </span>
        ))}
      </div>
    </div>
  )
}
