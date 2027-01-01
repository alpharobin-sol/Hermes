"use client"

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react"
import Link from "next/link"
import { AlertTriangle, ArrowUpRight, CheckCircle2, Info, XCircle } from "lucide-react"

import { cn } from "@/lib/utils"
import { adminFetch, AdminApiError, RANK, type Role } from "@/lib/admin/api"
import { shortAddress } from "@/lib/admin/format"
import { RouteLogo } from "@/components/route-logo"
import { StatusChip, type StatusIconName } from "@/components/ui/status-chip"
import { useAdminSession } from "./session"

// The admin's building blocks, after a payments dashboard the owner shared (15 Dec 2026): cards straight on the page's
// ground, parted by a hairline, 20px inside every card so titles, tables and figures share one keyline, a round ↗ in a
// card's corner to its page, one 16px gutter between cards, and cards in a row stretched to the same height. Onest
// throughout, every number in tabular figures. Motion stays under 300ms: hovers change colour only, at Tailwind's 150ms.

export const GUTTER = "gap-4" // the one gap between cards, across and down

// The page's title, large, with a muted tail ("Overview · Tuesday 15 Dec"), its note under it, and the page's own
// controls on the right
export function PageHeader({ title, muted, note, children }: { title: string; muted?: ReactNode; note?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0">
        <h1 className="text-balance text-display-sm font-semibold">
          {title}
          {muted && <span className="text-muted-foreground"> {muted}</span>}
        </h1>
        {note && <p className="mt-1 text-body text-muted-foreground">{note}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  )
}

// A round ↗ to the page that holds the full story, in a card's corner. inverse: on a card filled in the text colour.
export function OpenLink({ href, label, inverse, className }: { href: string; label: string; inverse?: boolean; className?: string }) {
  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-full transition-colors duration-150",
        inverse ? "bg-background/10 text-background hover:bg-background/20" : "bg-plate text-muted-foreground hover:bg-secondary hover:text-foreground",
        className
      )}
    >
      <ArrowUpRight className="size-4" aria-hidden="true" />
    </Link>
  )
}

// A change on a tint of its colour: ▲ 12.8% in green, ▼ in red, flat in grey. inverse: on a card filled in the text
// colour.
export function Delta({ value, suffix, inverse, className }: { value: number; suffix?: ReactNode; inverse?: boolean; className?: string }) {
  const up = value > 0.0005
  const down = value < -0.0005
  const text = `${up ? "▲" : down ? "▼" : "▬"} ${Math.abs(value * 100).toFixed(1)}%`
  return (
    <span
      className={cn(
        "pill pill-28 text-small font-semibold tabular-nums",
        inverse ? "bg-background/10 text-background" : up ? "bg-success/10 text-success" : down ? "bg-destructive-surface text-destructive" : "bg-plate text-muted-foreground",
        className
      )}
    >
      <span>
        {text}
        {suffix && <span className={cn("font-normal", inverse ? "opacity-70" : "text-muted-foreground")}> {suffix}</span>}
      </span>
    </span>
  )
}

// A card. Title and its one-line note on the left, the card's own controls and its round ↗ on the right, then the
// body. flush: the body runs to the card's edges (a table that scrolls).
export function Panel({
  title,
  note,
  action,
  to,
  toLabel,
  children,
  className,
  bodyClassName,
  id,
}: {
  title?: ReactNode
  note?: ReactNode
  action?: ReactNode
  to?: string // a page with the full story: a round ↗ in the corner
  toLabel?: string
  children: ReactNode
  className?: string
  bodyClassName?: string
  id?: string
}) {
  const head = title || action || to
  return (
    <section id={id} className={cn("flex min-w-0 flex-col rounded-card border border-hairline bg-card dark:border-transparent", className)}>
      {head && (
        // The ↗ keeps the top right corner at every width; the card's own controls wrap under the title when narrow
        <div className="flex items-start gap-3 px-5 pt-5">
          <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div className="min-w-0 flex-[1_1_16rem]">
              {title && <h2 className="text-lead font-semibold">{title}</h2>}
              {note && <div className="mt-0.5 text-small text-muted-foreground">{note}</div>}
            </div>
            {action && <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{action}</div>}
          </div>
          {to && <OpenLink href={to} label={toLabel ?? (typeof title === "string" ? `Open ${title}` : "Open")} />}
        </div>
      )}
      <div className={cn("min-w-0 flex-1 p-5", head && "pt-4", bodyClassName)}>{children}</div>
    </section>
  )
}

// A figure the way the reference sets its money: the whole part in full strength, the decimals and any unit after it
// muted ("$32,678" then ".90"; "87" then ".3%"; "15" then " of 15"). Anything that isn't a plain figure shows as it is.
const FIGURE = /^([+\-−]?[^\d\s]{0,2}\d[\d,]*)([^\d,].*)$/

export function Figure({ value, inverse }: { value: ReactNode; inverse?: boolean }) {
  if (typeof value !== "string" && typeof value !== "number") return <>{value}</>
  const m = FIGURE.exec(String(value))
  if (!m) return <>{value}</>
  return (
    <>
      {m[1]}
      <span className={inverse ? "opacity-60" : "text-muted-foreground"}>{m[2]}</span>
    </>
  )
}

// Key figures as small cards side by side, the way the reference opens its page: a label, the figure, a note or a
// meter. inset: inside another card, the figures sit on plates instead.
const StatInset = createContext(false)

export function StatStrip({ children, className, label, inset }: { children: ReactNode; className?: string; label?: string; inset?: boolean }) {
  return (
    <section aria-label={label} className={cn("grid min-w-0 grid-cols-2", inset ? "gap-3" : "gap-4", className)}>
      <StatInset.Provider value={!!inset}>{children}</StatInset.Provider>
    </section>
  )
}

export function Stat({
  label,
  value,
  sub,
  meter,
  tone,
  delta,
  className,
}: {
  label: ReactNode
  value: ReactNode
  sub?: ReactNode
  meter?: { value: number; of: number }
  tone?: Tone
  delta?: ReactNode // a <Delta>, beside the figure
  className?: string
}) {
  const inset = useContext(StatInset)
  return (
    <div className={cn("flex min-w-0 flex-col", inset ? "rounded-field bg-plate p-4" : "rounded-card border border-hairline bg-card p-5 dark:border-transparent", className)}>
      <div className="flex items-center gap-1.5 text-small text-muted-foreground">
        {tone && <Dot tone={tone} />}
        {label}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-heading font-semibold tabular-nums">
          <Figure value={value} />
        </span>
        {delta}
      </div>
      {meter && <SegmentMeter value={meter.value} of={meter.of} className="mt-3" />}
      {sub && <div className="mt-1.5 text-small text-muted-foreground">{sub}</div>}
    </div>
  )
}

// Facts on an inset plate inside a card: a token's mint, balance and decimals, a wallet and what it received
export function Facts({ items, className }: { items: { label: ReactNode; value: ReactNode; sub?: ReactNode }[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-2 gap-x-6 gap-y-4 rounded-field bg-plate p-4", className)}>
      {items.map((item, i) => (
        <div key={i} className="min-w-0">
          <dt className="text-small text-muted-foreground">{item.label}</dt>
          <dd className="mt-1 truncate text-body font-semibold tabular-nums">{item.value}</dd>
          {item.sub && <dd className="mt-0.5 text-small text-muted-foreground">{item.sub}</dd>}
        </div>
      ))}
    </dl>
  )
}

// A ratio in twelve segments, each filling in turn: 9 of 19 routes reads at a glance
export function SegmentMeter({ value, of, className }: { value: number; of: number; className?: string }) {
  const filled = of > 0 ? Math.max(0, Math.min(1, value / of)) * 12 : 0
  return (
    <div className={cn("flex gap-[3px]", className)} aria-hidden="true">
      {Array.from({ length: 12 }, (_, i) => (
        <span key={i} className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
          <span className="block h-full rounded-full bg-[var(--chart-1)]" style={{ width: `${Math.max(0, Math.min(1, filled - i)) * 100}%` }} />
        </span>
      ))}
    </div>
  )
}

const TONES = {
  good: { icon: CheckCircle2, dot: "bg-success", text: "text-success", surface: "border-success/30 bg-success/10" },
  warning: { icon: AlertTriangle, dot: "bg-warning", text: "text-warning", surface: "border-warning-line bg-warning-surface" },
  critical: { icon: XCircle, dot: "bg-destructive", text: "text-destructive", surface: "border-destructive-line bg-destructive-surface" },
  info: { icon: Info, dot: "bg-muted-foreground/60", text: "text-muted-foreground", surface: "border-transparent bg-plate" },
} as const
export type Tone = keyof typeof TONES

// A tone's dot and text colours, for pieces drawn elsewhere (the sidebar's counts and the rail's dots)
export const toneDot = (tone: Tone) => TONES[tone].dot
export const toneText = (tone: Tone) => TONES[tone].text

export function Dot({ tone, className }: { tone: Tone; className?: string }) {
  return <span aria-hidden="true" className={cn("inline-block size-1.5 shrink-0 rounded-full", TONES[tone].dot, className)} />
}

// A state as an icon and a word on a tint of its colour, never colour alone (StatusChip, after the owner's reference
// of 15 Dec 2026). icon: where the thing stands, when the tone's own icon doesn't say it (a pause, a check still
// running). pill: the state of a whole panel, a step larger.
export function Badge({ tone, children, className, pill, icon }: { tone: Tone; children: ReactNode; className?: string; pill?: boolean; icon?: StatusIconName }) {
  return (
    <StatusChip tone={tone} icon={icon} size={pill ? 32 : 28} className={className}>
      {children}
    </StatusChip>
  )
}

export function Notice({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  const { icon: Icon, text, surface } = TONES[tone]
  return (
    <div className={cn("flex items-start gap-2.5 rounded-row border px-3.5 py-3 text-small", surface, className)}>
      <Icon className={cn("mt-0.5 size-4 shrink-0", text)} aria-hidden="true" />
      <div className="min-w-0 text-foreground">{children}</div>
    </div>
  )
}

// On is teal (owner's call, 15 Dec 2026: "the buttons like toggle be actually teal when turned on"), with the night
// thumb Hermes puts on teal, 7.8:1 in both themes. Off is a mid grey with a white thumb, so it shows on any surface.
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (value: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "border-transparent bg-teal-fill" : "border-transparent bg-muted-foreground/70 dark:bg-muted-foreground/50"
      )}
    >
      <span
        className={cn(
          "absolute left-0.5 size-[18px] rounded-full shadow-sm transition-[translate,background-color] duration-150 ease-out",
          checked ? "translate-x-5 bg-hero-night" : "bg-white"
        )}
      />
    </button>
  )
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block min-w-0", className)}>
      <span className="label-caps">{label}</span>
      <div className="mt-1.5">{children}</div>
      {hint && <span className="mt-1 block text-small text-muted-foreground">{hint}</span>}
    </label>
  )
}

export const inputClass =
  "h-10 w-full rounded-row border border-input bg-background/40 px-3 text-body text-foreground outline-none transition-colors duration-150 focus:border-teal disabled:opacity-60"

// A tray of options, the chosen one raised on a card
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  disabled,
  size = "md",
}: {
  value: T
  options: { value: T; label: ReactNode; title?: string }[]
  onChange: (value: T) => void
  label: string
  disabled?: boolean
  size?: "sm" | "md"
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("segmented border-hairline bg-plate", size === "sm" ? "pill-28" : "pill-32")}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          title={option.title}
          aria-checked={value === option.value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
          className={cn(
            "pill gap-1.5 text-small font-medium transition-colors duration-150 disabled:cursor-not-allowed",
            value === option.value ? "bg-card text-foreground dark:bg-secondary shadow-[0_0_0_1px_var(--hairline)]" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function EmptyNote({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-small text-muted-foreground", className)}>{children}</p>
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null
  return <Notice tone="critical">{error instanceof Error ? error.message : String(error)}</Notice>
}

// A table on the card's keyline, as the reference draws its history: the head in plain muted words, no band and no
// rules between rows. A row under the pointer (or picked: data-on) fills in a plate that starts on the card's keyline,
// so the text sits 12px inside it. Its ends round 24 and share a centre with what sits in them: a route's 24px logo 12px
// in (12 + 12), a 28px chip or button 10px in (14 + 10), so the last cell keeps 10px on its right. A row that opens what's under it (data-detail) joins the picked row in one
// plate. It scrolls sideways on its own on a phone, never the page.
export const TABLE_BODY =
  "[&>tr>td:first-child]:rounded-l-card [&>tr>td:last-child]:rounded-r-card [&>tr>td:last-child]:pr-2.5 [&>tr:hover>td]:bg-plate [&>tr[data-on=true]>td]:bg-plate [&>tr[data-detail]>td]:bg-plate [&>tr[data-on=true]:has(+tr[data-detail])>td]:rounded-b-none [&>tr[data-detail]>td]:rounded-t-none [&>tr>td]:transition-colors [&>tr>td]:duration-150"

// A list drawn the same way: no rules between items, each one a rounded plate under the pointer
export const LIST = "[&>*]:rounded-card [&>*]:px-3 [&>*]:transition-colors [&>*]:duration-150 [&>*:hover]:bg-plate"

export function Table({ head, children, className, align }: { head: ReactNode[]; children: ReactNode; className?: string; align?: ("left" | "right")[] }) {
  return (
    // relative: a screen reader's label (sr-only, absolute) stays inside the scroll box instead of widening the page
    <div className={cn("relative min-w-0 overflow-x-auto", className)}>
      <table className="w-full min-w-max border-separate border-spacing-0 text-small">
        <thead>
          <tr>
            {head.map((cell, i) => (
              <th
                key={i}
                scope="col"
                className={cn(
                  "whitespace-nowrap px-3 pb-2 text-small font-medium text-muted-foreground",
                  align?.[i] === "right" ? "text-right" : "text-left"
                )}
              >
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className={TABLE_BODY}>{children}</tbody>
      </table>
    </div>
  )
}

// A route in a table: its protocol's logo, the name with the token beside it, a note under
export function RouteName({ id, name, token, sub }: { id: string; name: string; token: string; sub?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <RouteLogo routeId={id} name={name} className="size-6 text-micro" />
      <div className="min-w-0">
        <div className="font-medium">
          {name} <span className="font-normal text-muted-foreground">{token}</span>
        </div>
        {sub && <div className="text-micro text-muted-foreground">{sub}</div>}
      </div>
    </div>
  )
}

export function Td({ children, className, colSpan }: { children?: ReactNode; className?: string; colSpan?: number }) {
  return (
    <td colSpan={colSpan} className={cn("whitespace-nowrap px-3 py-2.5 align-middle", className)}>
      {children}
    </td>
  )
}

export function useCan(min: Role): boolean {
  const { session } = useAdminSession()
  return !!session && RANK[session.role] >= RANK[min]
}

// What a role can't do, in one line under a control
export function RoleNote({ min }: { min: Role }) {
  const can = useCan(min)
  if (can) return null
  return <p className="mt-2 text-small text-muted-foreground">This needs the {min} role.</p>
}

/**
 * Data from the admin API. A refresh keeps what is on screen until the new answer lands, so nothing jumps.
 */
export function useAdminData<T>(path: string | null, refreshMs?: number) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)
  const current = useRef(path)
  current.current = path

  const load = useCallback(async () => {
    if (!path) return
    setLoading(true)
    try {
      const next = await adminFetch<T>(path)
      if (current.current === path) {
        setData(next)
        setError(null)
      }
    } catch (err) {
      if (current.current === path) setError(err)
    } finally {
      if (current.current === path) setLoading(false)
    }
  }, [path])

  useEffect(() => {
    void load()
    if (!refreshMs) return
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load()
    }, refreshMs)
    return () => clearInterval(timer)
  }, [load, refreshMs])

  return { data, error, loading, reload: load }
}

/**
 * A change sent to the admin API, with its own busy and error state. Answers what the API sent back, true when it
 * saved and sent nothing back, or null when it failed (the error is set). Many writes answer { success: true } alone:
 * until 15 Dec 2026 those came back undefined, read as a failure, and the page never reloaded, so a switch looked
 * stuck until the next minute's refresh and took several clicks.
 */
export function useAdminAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = useCallback(async <T = true,>(path: string, method: string, body?: unknown): Promise<T | null> => {
    setBusy(true)
    setError(null)
    try {
      const answer = await adminFetch<T | undefined>(path, { method, body })
      return answer === undefined || answer === null ? (true as T) : answer
    } catch (err) {
      setError(err instanceof AdminApiError || err instanceof Error ? err.message : String(err))
      return null
    } finally {
      setBusy(false)
    }
  }, [])
  return { busy, error, setError, run }
}

export function Updated({ at, by }: { at: string | null; by: string | null }) {
  if (!at) return null
  return (
    <span className="text-small text-muted-foreground">
      Changed {new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC
      {by ? ` by ${shortAddress(by)}` : ""}
    </span>
  )
}
