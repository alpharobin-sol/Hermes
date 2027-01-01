import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

// A state as an icon and a word on a tint of its colour, never colour alone (the owner's reference, 15 Dec 2026: a
// dashed circle for Draft, a half for In progress, three quarters for In review, a check for Completed). The icon
// says where a thing stands, the colour how it went: good, warning, critical, or info for neither.
// Every chip is a pill (Brand: pill buttons), its icon a circle in the round end; with no word it is a circle.

export type StatusTone = "good" | "warning" | "critical" | "info"
export type StatusIconName = "pending" | "progress" | "review" | "done" | "failed" | "alert" | "paused" | "off" | "expired"

const DEFAULT_ICON: Record<StatusTone, StatusIconName> = { good: "done", warning: "alert", critical: "failed", info: "pending" }

const CHIP: Record<StatusTone, string> = {
  good: "bg-success/12 text-success",
  warning: "bg-warning/14 text-warning",
  critical: "bg-destructive/12 text-destructive",
  info: "bg-secondary text-foreground",
}
// Info's word reads in the text colour, its icon a step back
const ICON_TONE: Record<StatusTone, string> = { good: "", warning: "", critical: "", info: "text-muted-foreground" }

// Drawn on a 20px square: an outline of r 8.25 for a state still open, a filled circle for one that ended. The marks
// inside a filled circle take the card's colour, the ground the chip sits on.
export function StatusIcon({ name, className }: { name: StatusIconName; className?: string }) {
  const ring = <circle cx={10} cy={10} r={8.25} fill="none" stroke="currentColor" strokeWidth={1.5} />
  const disc = <circle cx={10} cy={10} r={9} fill="currentColor" />
  const mark = { fill: "none", stroke: "var(--card)", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" } as const
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className={cn("shrink-0", className)}>
      {name === "pending" && (
        <circle cx={10} cy={10} r={8.25} fill="none" stroke="currentColor" strokeWidth={1.5} strokeDasharray="3.05 2.13" strokeLinecap="round" transform="rotate(-80 10 10)" />
      )}
      {name === "progress" && (
        <>
          {ring}
          <path d="M10,5.25A4.75,4.75 0 0 1 10,14.75Z" fill="currentColor" />
        </>
      )}
      {name === "review" && (
        <>
          {ring}
          <path d="M10,10L10,5.25A4.75,4.75 0 1 1 5.25,10Z" fill="currentColor" />
        </>
      )}
      {name === "done" && (
        <>
          {disc}
          <path d="M6.3,10.3L8.8,12.7L13.8,7.6" {...mark} />
        </>
      )}
      {name === "failed" && (
        <>
          {disc}
          <path d="M7.3,7.3L12.7,12.7M12.7,7.3L7.3,12.7" {...mark} />
        </>
      )}
      {name === "alert" && (
        <>
          {disc}
          <path d="M10,5.9V10.6" {...mark} />
          <circle cx={10} cy={13.7} r={1.1} fill="var(--card)" />
        </>
      )}
      {name === "paused" && (
        <>
          {ring}
          <path d="M8.2,7.2V12.8M11.8,7.2V12.8" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" />
        </>
      )}
      {name === "off" && (
        <>
          {ring}
          <path d="M6.6,10H13.4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" />
        </>
      )}
      {name === "expired" && (
        <>
          {ring}
          <path d="M10,6.2V10L12.6,11.6" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  )
}

// size: 28 in tables and lists, 32 for the state of a whole panel, 36 for a page's headline
export function StatusChip({
  tone,
  icon,
  children,
  size = 28,
  className,
}: {
  tone: StatusTone
  icon?: StatusIconName
  children: ReactNode
  size?: 28 | 32 | 36
  className?: string
}) {
  return (
    <span
      className={cn(
        "pill whitespace-nowrap font-medium",
        size === 28 ? "pill-28 text-small" : size === 32 ? "pill-32 text-small" : "pill-36 text-body",
        CHIP[tone],
        className
      )}
    >
      <StatusIcon name={icon ?? DEFAULT_ICON[tone]} className={cn("pill-icon", ICON_TONE[tone])} />
      <span className="min-w-0 truncate">{children}</span>
    </span>
  )
}

// The icon alone, in a circle of the same tint, for a cell too narrow for the word. The word stays for screen readers
// and as the tooltip.
export function StatusDot({ tone, icon, label, className }: { tone: StatusTone; icon?: StatusIconName; label: string; className?: string }) {
  return (
    <span title={label} className={cn("inline-grid size-7 shrink-0 place-items-center rounded-full", CHIP[tone], className)}>
      <StatusIcon name={icon ?? DEFAULT_ICON[tone]} className={cn("size-5", ICON_TONE[tone])} />
      <span className="sr-only">{label}</span>
    </span>
  )
}
