"use client"

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react"

import { cn } from "@/lib/utils"
import { adminFetch, AdminApiError, RANK, type Role } from "@/lib/admin/api"
import { useAdminSession } from "./session"

// The admin's building blocks, in the site's own look: plaques, Roman capitals over sections, Inter for every number.

export function PageHeader({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1 className="mt-1 font-display text-display-sm font-bold">{title}</h1>
      </div>
      {children}
    </header>
  )
}

export function Panel({ title, note, action, children, className, bodyClassName }: { title?: string; note?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <section className={cn("plaque", className)}>
      <div className="plaque-inner">
        {(title || action) && (
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline px-5 py-4 md:px-6">
            <div className="min-w-0">
              {title && <h2 className="font-display text-title font-bold">{title}</h2>}
              {note && <div className="mt-0.5 text-small text-muted-foreground">{note}</div>}
            </div>
            {action}
          </div>
        )}
        <div className={cn("p-5 md:p-6", bodyClassName)}>{children}</div>
      </div>
    </section>
  )
}

export function Stat({ label, value, sub, className }: { label: string; value: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="label-caps">{label}</div>
      <div className="mt-1.5 text-heading font-semibold proportional-nums">{value}</div>
      {sub && <div className="mt-0.5 text-small text-muted-foreground">{sub}</div>}
    </div>
  )
}

const TONES = {
  good: { icon: CheckCircle2, className: "border-success/40 text-success" },
  warning: { icon: AlertTriangle, className: "border-warning-line bg-warning-surface text-warning" },
  critical: { icon: XCircle, className: "border-destructive-line bg-destructive-surface text-destructive" },
  info: { icon: Info, className: "border-border text-muted-foreground" },
} as const
export type Tone = keyof typeof TONES

// A state with its icon and word, never colour alone
export function Badge({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  const { icon: Icon, className: toneClass } = TONES[tone]
  return (
    <span className={cn("inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full border px-2 text-micro font-semibold", toneClass, className)}>
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      {children}
    </span>
  )
}

export function Notice({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  const { icon: Icon, className: toneClass } = TONES[tone]
  return (
    <div className={cn("flex items-start gap-2.5 rounded-[4px] border px-3.5 py-3 text-small", toneClass, tone === "info" && "bg-plate", className)}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 text-foreground">{children}</div>
    </div>
  )
}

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
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "border-foreground bg-foreground" : "border-input bg-secondary"
      )}
    >
      <span className={cn("absolute left-0.5 size-[18px] rounded-full bg-card shadow-sm transition-transform", checked && "translate-x-5")} />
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
  "h-10 w-full rounded-[4px] border border-input bg-card px-3 text-body text-foreground outline-none transition-colors focus:border-ink disabled:opacity-60"

export function Segmented<T extends string>({ value, options, onChange, label, disabled }: { value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; label: string; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex gap-0.5 rounded-[4px] border border-border p-[3px]">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
          className={cn(
            "h-8 rounded-[2px] px-3 text-small font-medium transition-colors disabled:cursor-not-allowed",
            value === option.value ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return <p className="text-small text-muted-foreground">{children}</p>
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null
  return <Notice tone="critical">{error instanceof Error ? error.message : String(error)}</Notice>
}

// A table that scrolls sideways on its own on a phone, never the page
export function Table({ head, children, className }: { head: ReactNode[]; children: ReactNode; className?: string }) {
  return (
    <div className={cn("-mx-5 overflow-x-auto md:-mx-6", className)}>
      <table className="w-full min-w-max border-collapse text-small">
        <thead>
          <tr className="border-b border-hairline">
            {head.map((cell, i) => (
              <th key={i} className="label-caps whitespace-nowrap px-3 py-2 text-left font-semibold first:pl-5 last:pr-5 md:first:pl-6 md:last:pr-6">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

export function Td({ children, className, colSpan }: { children?: ReactNode; className?: string; colSpan?: number }) {
  return (
    <td colSpan={colSpan} className={cn("whitespace-nowrap border-b border-row-line px-3 py-2.5 align-top first:pl-5 last:pr-5 md:first:pl-6 md:last:pr-6", className)}>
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
 * A change sent to the admin API, with its own busy and error state. Calls onDone with the answer.
 */
export function useAdminAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = useCallback(async <T,>(path: string, method: string, body?: unknown): Promise<T | null> => {
    setBusy(true)
    setError(null)
    try {
      return await adminFetch<T>(path, { method, body })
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
      {by ? ` by ${by.slice(0, 4)}…${by.slice(-4)}` : ""}
    </span>
  )
}
