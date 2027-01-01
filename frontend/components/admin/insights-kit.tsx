"use client"

import { useCallback, useMemo, useState, type ReactNode } from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Check, Copy, Download, ExternalLink } from "lucide-react"

import { cn } from "@/lib/utils"
import { protocolName } from "@/lib/protocol-logos"
import { adminDownload, type AdminRoute } from "@/lib/admin/api"
import { saveCsv, today } from "@/lib/admin/csv"
import { ago, dateTime, exactTime, shortAddress, shortDay } from "@/lib/admin/format"
import {
  query,
  TX_STATUS_ICON,
  TX_STATUS_LABEL,
  TX_STATUS_TONE,
  type Definitions,
  type Include,
  type InsightsHistory,
  type Token,
  type TxStatus,
} from "@/lib/admin/insights"
import { RouteLogo } from "@/components/route-logo"
import { useAdminHref } from "./admin-shell"
import { Badge, inputClass, Notice, Segmented, Switch, useAdminData } from "./ui"

// The pieces every insights page shares: filters kept in the page's address (so a view can be shared), the wallet,
// route and protocol labels, status badges, copy buttons and the metric definitions.

export type Range = "1" | "7" | "30" | "90" | "custom"

export interface InsightFilters {
  range: Range
  from: string
  to: string
  token: Token | ""
  protocol: string
  include: Include
}

const RANGES: { value: Range; label: string; title: string }[] = [
  { value: "1", label: "Today", title: "Today, UTC" },
  { value: "7", label: "7D", title: "Last 7 days" },
  { value: "30", label: "30D", title: "Last 30 days" },
  { value: "90", label: "90D", title: "Last 90 days" },
  { value: "custom", label: "Dates", title: "Pick the dates" },
]

/**
 * The page's own query parameters as state. set() writes them back to the address with replace, so the back button
 * leaves the page rather than stepping through every filter.
 */
export function useQueryState() {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const get = useCallback((key: string) => params.get(key) ?? "", [params])
  const set = useCallback(
    (patch: Record<string, string | number | null | undefined | false>) => {
      const next: Record<string, string> = {}
      params.forEach((value, key) => (next[key] = value))
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === undefined || value === "" || value === false) delete next[key]
        else next[key] = String(value)
      }
      router.replace(`${pathname}${query(next)}`, { scroll: false })
    },
    [params, router, pathname]
  )
  return { get, set, params }
}

export function useInsightFilters(defaultRange: Range = "30") {
  const { get, set } = useQueryState()
  const raw = get("range") as Range
  const range: Range = RANGES.some((r) => r.value === raw) ? raw : defaultRange
  const filters: InsightFilters = {
    range,
    from: get("from"),
    to: get("to"),
    token: (["SOL", "USDC", "USDT", "JupUSD"].includes(get("token")) ? get("token") : "") as Token | "",
    protocol: get("protocol"),
    include: get("include") === "all" ? "all" : "users",
  }
  const customReady = range === "custom" && /^\d{4}-\d{2}-\d{2}$/.test(filters.from) && /^\d{4}-\d{2}-\d{2}$/.test(filters.to)
  // The API's own parameters for these filters
  const api = {
    days: range === "custom" ? (customReady ? undefined : Number(defaultRange)) : Number(range),
    from: customReady ? filters.from : undefined,
    to: customReady ? filters.to : undefined,
    token: filters.token || undefined,
    protocol: filters.protocol || undefined,
    include: filters.include === "all" ? "all" : undefined,
  }
  return { filters, set, api, customReady }
}

// The routes and protocols Hermes knows, for labels and the protocol filter. Read once a minute from the admin API.
export function useRouteBook() {
  const { data } = useAdminData<{ routes: AdminRoute[] }>("/routes", 60_000)
  return useMemo(() => {
    const routes = new Map<string, { name: string; token: string; protocol: string; offered: boolean }>()
    for (const route of data?.routes ?? []) {
      routes.set(route.id, { name: route.name, token: route.token, protocol: route.protocol, offered: route.control.value.status !== "delisted" })
    }
    const protocols = [...new Set((data?.routes ?? []).map((route) => route.protocol))].sort((a, b) => protocolName(a).localeCompare(protocolName(b)))
    return { routes, protocols, ready: !!data }
  }, [data])
}

/**
 * The filter row: range (or two dates), token, protocol and whether internal and test wallets count, as pills on the
 * page's ground the way the reference sets its date range by the title, with no card around them. The note says days
 * are UTC.
 */
export function FilterBar({
  filters,
  set,
  protocols,
  showToken = true,
  showProtocol = true,
  showInclude = true,
  extra,
}: {
  filters: InsightFilters
  set: (patch: Record<string, string | number | null | undefined | false>) => void
  protocols: string[]
  showToken?: boolean
  showProtocol?: boolean
  showInclude?: boolean
  extra?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2.5">
        <Segmented
          label="Range"
          size="sm"
          value={filters.range}
          onChange={(range) => set({ range, ...(range === "custom" ? {} : { from: null, to: null }) })}
          options={RANGES}
        />
        {filters.range === "custom" && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="insights-from">
              From
            </label>
            <input
              id="insights-from"
              type="date"
              value={filters.from}
              max={filters.to || undefined}
              onChange={(e) => set({ from: e.target.value })}
              className={cn(inputClass, "h-8 w-[9.5rem] px-2.5 text-small")}
            />
            <span className="text-small text-muted-foreground">to</span>
            <label className="sr-only" htmlFor="insights-to">
              To
            </label>
            <input
              id="insights-to"
              type="date"
              value={filters.to}
              min={filters.from || undefined}
              onChange={(e) => set({ to: e.target.value })}
              className={cn(inputClass, "h-8 w-[9.5rem] px-2.5 text-small")}
            />
          </div>
        )}
        {showToken && (
          <Select
            label="Token"
            value={filters.token}
            onChange={(token) => set({ token })}
            options={[
              { value: "", label: "Every token" },
              { value: "SOL", label: "SOL" },
              { value: "USDC", label: "USDC" },
              { value: "USDT", label: "USDT" },
              { value: "JupUSD", label: "JupUSD" },
            ]}
          />
        )}
        {showProtocol && (
          <Select
            label="Protocol"
            value={filters.protocol}
            onChange={(protocol) => set({ protocol })}
            options={[{ value: "", label: "Every protocol" }, ...protocols.map((id) => ({ value: id, label: protocolName(id) }))]}
          />
        )}
        {extra}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {showInclude && (
          <label className="flex items-center gap-2.5 text-small text-muted-foreground">
            <Switch checked={filters.include === "all"} onChange={(on) => set({ include: on ? "all" : null })} label="Count internal and test wallets" />
            Count internal and test wallets
          </label>
        )}
        <span className="text-micro text-muted-foreground">Days run on UTC</span>
      </div>
    </div>
  )
}

export function Select({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
  className?: string
}) {
  return (
    <label className={cn("relative inline-flex items-center", className)}>
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-auto min-w-[8.5rem] cursor-pointer appearance-none rounded-full border border-hairline bg-card py-0 pl-3 pr-8 text-small font-medium text-foreground outline-none transition-colors duration-150 hover:bg-secondary focus-visible:border-teal dark:border-transparent dark:bg-secondary dark:hover:bg-plate"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <svg aria-hidden="true" viewBox="0 0 16 16" className="pointer-events-none absolute right-3 size-3 text-muted-foreground">
        <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </label>
  )
}

export function CopyButton({ value, label, className }: { value: string; label: string; className?: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      aria-label={done ? "Copied" : label}
      title={done ? "Copied" : label}
      onClick={async (e) => {
        e.stopPropagation()
        try {
          await navigator.clipboard.writeText(value)
          setDone(true)
          setTimeout(() => setDone(false), 1500)
        } catch {
          // The browser refused the clipboard: nothing to undo
        }
      }}
      className={cn(
        "inline-flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground",
        className
      )}
    >
      {done ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
    </button>
  )
}

// A wallet's short address, opening its profile, with a copy button for the full address
export function WalletLink({ address, walletClass, className }: { address: string | null; walletClass?: string | null; className?: string }) {
  const href = useAdminHref()
  if (!address) return <span className={cn("text-muted-foreground", className)}>Before connecting</span>
  return (
    <span className={cn("inline-flex min-w-0 flex-wrap items-center gap-x-0.5 gap-y-1", className)}>
      <Link href={href(`/wallets?address=${address}`)} className="truncate font-mono text-small font-medium underline-offset-4 hover:underline" title={address}>
        {shortAddress(address)}
      </Link>
      <CopyButton value={address} label="Copy wallet address" />
      {walletClass && walletClass !== "user" && <ClassTag value={walletClass} />}
    </span>
  )
}

export function ClassTag({ value }: { value: string }) {
  return <span className="ml-1 rounded-full bg-secondary px-2 py-0.5 text-micro font-medium text-muted-foreground">{value === "internal" ? "Internal" : value === "test" ? "Test" : value}</span>
}

// A signature, linking to the explorer, with a copy button
export function SignatureLink({ signature, explorer, className }: { signature: string | null; explorer: string | null; className?: string }) {
  if (!signature) return <span className={cn("text-muted-foreground", className)}>No signature</span>
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-0.5", className)}>
      {explorer ? (
        <a href={explorer} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-small underline-offset-4 hover:underline" title={signature}>
          {signature.slice(0, 6)}…{signature.slice(-4)}
          <ExternalLink className="size-3 text-muted-foreground" aria-hidden="true" />
          <span className="sr-only">(opens Solscan)</span>
        </a>
      ) : (
        <span className="font-mono text-small">{signature.slice(0, 6)}…</span>
      )}
      <CopyButton value={signature} label="Copy signature" />
    </span>
  )
}

export function StatusBadge({ status }: { status: TxStatus }) {
  return (
    <Badge tone={TX_STATUS_TONE[status] ?? "info"} icon={TX_STATUS_ICON[status]}>
      {TX_STATUS_LABEL[status] ?? status}
    </Badge>
  )
}

// A protocol's logo and name. A route id shows the route's own logo.
export function ProtocolLabel({ id, className, sub, label }: { id: string; className?: string; sub?: ReactNode; label?: string }) {
  return (
    <span className={cn("flex min-w-0 items-center gap-2.5", className)}>
      <RouteLogo routeId={id} name={protocolName(id)} className="size-6 text-micro" />
      <span className="min-w-0">
        <span className="block truncate font-medium">{label ?? protocolName(id)}</span>
        {sub && <span className="block truncate text-micro text-muted-foreground">{sub}</span>}
      </span>
    </span>
  )
}

export function RouteLabel({ id, book, className }: { id: string | null; book: ReturnType<typeof useRouteBook>; className?: string }) {
  if (!id) return <span className="text-muted-foreground">–</span>
  const route = book.routes.get(id)
  return (
    <span className={cn("flex min-w-0 items-center gap-2", className)}>
      <RouteLogo routeId={id} name={route?.name ?? id} className="size-5 text-micro" />
      <span className="truncate">
        {route?.name ?? id}
        {route && <span className="text-muted-foreground"> {route.token}</span>}
      </span>
    </span>
  )
}

// When the records last moved, so a stale page says so
export function Freshness({ items }: { items: { label: string; at: string | null }[] }) {
  return (
    <p className="text-micro text-muted-foreground">
      {items.map((item, i) => (
        <span key={item.label}>
          {i > 0 && " · "}
          {item.label} <span title={item.at ? `${dateTime(item.at)} UTC` : undefined}>{item.at ? ago(item.at) : "none yet"}</span>
        </span>
      ))}
    </p>
  )
}

// Days before the transaction records began read the daily counts Overview shows: say which, and what they lack
export function CountsNote({ history }: { history: InsightsHistory | undefined }) {
  if (!history?.countsTo) return null
  return (
    <Notice tone="info">
      Transactions through {shortDay(history.countsTo)} come from the daily counts Overview shows, kept before Hermes
      recorded each transaction. Those days have no wallets, so they can&apos;t leave out internal or test wallets, and the
      lists of wallets and transactions start {history.recordsFrom ? `on ${shortDay(history.recordsFrom)}` : "with the first record"}.
    </Notice>
  )
}

// How each number is counted, folded under the page
export function DefinitionsNote({ definitions, keys }: { definitions: Definitions | undefined; keys: (keyof Definitions)[] }) {
  if (!definitions) return null
  return (
    <details className="group max-w-[860px] text-small text-muted-foreground">
      <summary className="cursor-pointer list-none font-medium text-foreground underline-offset-4 hover:underline [&::-webkit-details-marker]:hidden">
        How these are counted
      </summary>
      <ul className="mt-2 flex flex-col gap-1.5">
        {keys.map((key) => (
          <li key={key}>{definitions[key]}</li>
        ))}
      </ul>
    </details>
  )
}

// An event's checked properties as short key=value text, for feeds and timelines
export function EventProps({ properties, className }: { properties: Record<string, unknown>; className?: string }) {
  const entries = Object.entries(properties ?? {}).filter(([, value]) => value !== null && value !== undefined && value !== "")
  if (entries.length === 0) return null
  return (
    <span className={cn("block truncate text-micro text-muted-foreground", className)} title={entries.map(([k, v]) => `${k}=${String(v)}`).join(" · ")}>
      {entries.map(([key, value]) => `${key}=${typeof value === "object" ? JSON.stringify(value) : String(value)}`).join(" · ")}
    </span>
  )
}

const MINTS: Record<string, string> = {
  So11111111111111111111111111111111111111112: "SOL",
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: "USDC",
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: "USDT",
  JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD: "JupUSD",
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: "JitoSOL",
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: "mSOL",
}

// A token mint as its symbol where Hermes knows it, else its short address
export const mintLabel = (mint: string) => MINTS[mint] ?? shortAddress(mint)

// ---------- Downloads ----------

type ExportKind = "transactions" | "wallets" | "activity" | "daily" | "protocols"
const FILE_TYPES = [
  { value: "csv", label: "CSV" },
  { value: "xlsx", label: "Excel" },
] as const

/**
 * Every row a list's filters match as a file, from the API (up to 100,000, each download in the audit log): CSV or
 * Excel, the same files the partner reports are.
 */
export function ExportButton({
  kind,
  query,
  label = "Download",
  endpoint,
}: {
  kind: ExportKind | string
  query: string
  label?: string
  // Another download than the Insights exports (a segment's wallets)
  endpoint?: string
}) {
  const [format, setFormat] = useState<"csv" | "xlsx">("csv")
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  async function download() {
    const params = new URLSearchParams(query.replace(/^\?/, ""))
    params.set("format", format)
    setBusy(true)
    setResult(null)
    try {
      const file = await adminDownload(`${endpoint ?? `/insights/export/${kind}`}?${params}`, `hermes-${kind}-${today()}.${format}`)
      setResult({ ok: true, text: `${file.name} · ${file.rows.toLocaleString("en-US")} ${file.rows === 1 ? "row" : "rows"}` })
    } catch (error) {
      setResult({ ok: false, text: error instanceof Error ? error.message : "Download failed" })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex max-w-full flex-col items-end gap-1.5">
      <div className="flex max-w-full flex-wrap items-center justify-end gap-2">
        <Segmented label="File type" size="sm" value={format} options={[...FILE_TYPES]} onChange={(v) => setFormat(v as "csv" | "xlsx")} disabled={busy} />
        <button type="button" disabled={busy} onClick={() => void download()} className="btn-frame pill-32 gap-1.5 text-small disabled:opacity-60">
          <Download aria-hidden className="size-3.5" />
          <span>{busy ? "Preparing" : label}</span>
        </button>
      </div>
      {result && (
        <p role="status" className={cn("max-w-full text-right text-micro [overflow-wrap:anywhere]", result.ok ? "text-muted-foreground" : "text-destructive")}>
          {result.ok ? `Downloaded ${result.text}` : result.text}
        </p>
      )}
    </div>
  )
}

/** A table already on screen as CSV, built in the browser */
export function CsvButton({
  name,
  head,
  rows,
  label = "CSV",
}: {
  name: string
  head: string[]
  rows: () => (string | number | boolean | null | undefined)[][]
  label?: string
}) {
  return (
    <button type="button" onClick={() => saveCsv(`hermes-${name}-${today()}.csv`, head, rows())} className="btn-frame pill-32 gap-1.5 text-small">
      <Download aria-hidden className="size-3.5" />
      <span>{label}</span>
    </button>
  )
}

/** When something happened: the exact time to the second in UTC, and for the last 24 hours how long ago too */
export function When({ at, id }: { at: string; id?: string }) {
  const recent = Date.now() - Date.parse(at) < 86_400_000
  return (
    <span className="flex flex-col whitespace-nowrap tabular-nums">
      <span>
        {exactTime(at)}
        {id && <span className="ml-1.5 font-mono text-micro text-muted-foreground">{id}</span>}
      </span>
      {recent && <span className="text-micro text-muted-foreground">{ago(at)}</span>}
    </span>
  )
}
