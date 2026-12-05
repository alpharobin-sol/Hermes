"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import Image from "next/image"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useTheme } from "next-themes"
import {
  Activity,
  BarChart3,
  Bell,
  ChevronRight,
  CornerDownLeft,
  Flame,
  KeyRound,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Route,
  ScrollText,
  Search,
  ShieldCheck,
  Siren,
  Sun,
  X,
  type LucideIcon,
} from "lucide-react"

import { cn } from "@/lib/utils"
import { adminFetch, ROLE_LABEL } from "@/lib/admin/api"
import { ago, shortAddress } from "@/lib/admin/format"
import { attentionItems, type Overview } from "@/lib/admin/summary"
import WalletAdapterProvider from "@/components/app/providers/WalletAdapterProvider"
import { AdminSessionProvider, useAdminSession } from "./session"
import { SignIn } from "./sign-in"
import { Dot, type Tone } from "./ui"

// The admin's frame, after a crypto dashboard's bento and a payments dashboard cleaned up step by step: the sidebar
// on the page's own ground, the pages on a raised plate, one keyline for the top bar and the page (24px in), and the
// state users see always in the sidebar's foot. Every motion here is 150 to 200ms.

type Key = "overview" | "data" | "usage" | "alerts" | "routes" | "controls" | "safety" | "burn" | "vault" | "audit" | "access"
interface NavItem {
  key: Key
  href: string
  label: string
  icon: LucideIcon
}

const GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Monitor",
    items: [
      { key: "overview", href: "/", label: "Overview", icon: LayoutDashboard },
      { key: "data", href: "/data", label: "Data health", icon: Activity },
      { key: "usage", href: "/usage", label: "Usage", icon: BarChart3 },
      { key: "alerts", href: "/alerts", label: "Alerts", icon: Bell },
    ],
  },
  {
    label: "Manage",
    items: [
      { key: "routes", href: "/routes", label: "Routes", icon: Route },
      { key: "controls", href: "/controls", label: "Controls", icon: Siren },
      { key: "safety", href: "/safety", label: "Safety Score", icon: ShieldCheck },
      { key: "burn", href: "/burn", label: "Burns", icon: Flame },
      { key: "vault", href: "/vault", label: "Vault", icon: Landmark },
    ],
  },
  {
    label: "Security",
    items: [
      { key: "audit", href: "/audit", label: "Audit log", icon: ScrollText },
      { key: "access", href: "/access", label: "Access", icon: KeyRound },
    ],
  },
]
const ITEMS = GROUPS.flatMap((g) => g.items.map((item) => ({ ...item, group: g.label })))

// On admin.hermesagg.xyz the pages sit at the root (the host is rewritten to /admin). Opened at /admin (local work,
// preview deployments), links keep the prefix.
export function useAdminHref() {
  const pathname = usePathname() || "/"
  const base = pathname === "/admin" || pathname.startsWith("/admin/") ? "/admin" : ""
  return useCallback((href: string) => (base ? (href === "/" ? base : `${base}${href}`) : href), [base])
}

function useActiveItem() {
  const pathname = usePathname() || "/"
  const path = pathname.replace(/^\/admin(?=\/|$)/, "") || "/"
  return ITEMS.find((item) => (item.href === "/" ? path === "/" : path === item.href || path.startsWith(`${item.href}/`))) ?? ITEMS[0]
}

// ---------- The summary every page shares ----------

interface Summary {
  data: Overview | null
  error: unknown
  readAt: number | null
  reload: () => Promise<void>
}
const SummaryContext = createContext<Summary>({ data: null, error: null, readAt: null, reload: async () => undefined })
export const useAdminSummary = () => useContext(SummaryContext)

function SummaryProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Overview | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [readAt, setReadAt] = useState<number | null>(null)
  const reload = useCallback(async () => {
    try {
      setData(await adminFetch<Overview>("/overview"))
      setError(null)
      setReadAt(Date.now())
    } catch (err) {
      setError(err)
    }
  }, [])
  useEffect(() => {
    void reload()
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void reload()
    }, 30_000)
    const onChange = () => void reload()
    window.addEventListener("hermes-admin-controls", onChange)
    return () => {
      clearInterval(timer)
      window.removeEventListener("hermes-admin-controls", onChange)
    }
  }, [reload])
  const value = useMemo(() => ({ data, error, readAt, reload }), [data, error, readAt, reload])
  return <SummaryContext.Provider value={value}>{children}</SummaryContext.Provider>
}

// After a change to controls, the sidebar and the Overview read again at once
export const controlsChanged = () => window.dispatchEvent(new Event("hermes-admin-controls"))

// What each page's row in the sidebar carries: a count, and a dot when something there needs a look
function useNavMarks(): Partial<Record<Key, { count?: number; tone?: Tone; label?: string }>> {
  const { data } = useAdminSummary()
  return useMemo(() => {
    if (!data) return {}
    const listed = data.routes.filter((r) => r.stage && r.status !== "delisted")
    const attention = attentionItems(data)
    const failing = data.health.failing.length + data.health.rpc.filter((p) => !p.ok && p.error !== "Not set").length
    const paused = listed.filter((r) => r.status === "paused" || r.suspect).length
    const incidents = data.routes.filter((r) => r.incident).length
    const c = data.controls.value
    return {
      overview: attention.length
        ? { count: attention.length, tone: attention.some((a) => a.tone === "critical") ? "critical" : "warning", label: `${attention.length} to look at` }
        : undefined,
      data: failing ? { count: failing, tone: "warning", label: `${failing} failing` } : undefined,
      routes: { count: listed.length, tone: paused ? "warning" : undefined, label: paused ? `${paused} paused or hidden` : `${listed.length} listed` },
      controls: c.maintenance || c.depositsPaused ? { tone: "critical", label: "Deposits stopped" } : c.banner ? { tone: "info", label: "Banner live" } : undefined,
      safety: incidents ? { count: incidents, tone: "warning", label: `${incidents} incident flags` } : undefined,
    }
  }, [data])
}

// ---------- Sidebar ----------

function Brand() {
  const href = useAdminHref()
  return (
    <Link href={href("/")} className="flex items-center gap-3 rounded-[8px] border border-hairline bg-card p-2 shadow-card transition-colors duration-150 hover:border-frame">
      <span className="grid size-8 shrink-0 place-items-center rounded-[6px] bg-secondary">
        <Image src="/brand/hermes-mark.png" alt="" width={64} height={64} className="size-5 object-contain" />
      </span>
      <span className="min-w-0">
        <span className="block text-body font-semibold leading-tight">Hermes admin</span>
        <span className="block text-small text-muted-foreground">hermesagg.xyz</span>
      </span>
    </Link>
  )
}

function isMac() {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
}

function SearchButton({ onOpen }: { onOpen: () => void }) {
  const [mac, setMac] = useState(false)
  useEffect(() => setMac(isMac()), [])
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-keyshortcuts={mac ? "Meta+K" : "Control+K"}
      className="flex h-9 w-full items-center gap-2 rounded-[6px] border border-hairline bg-card/50 px-2.5 text-small text-muted-foreground transition-colors duration-150 hover:text-foreground"
    >
      <Search className="size-4" aria-hidden="true" />
      Search
      <kbd className="ml-auto rounded-[4px] border border-hairline px-1.5 font-sans text-micro">{mac ? "⌘K" : "Ctrl K"}</kbd>
    </button>
  )
}

function Nav({ onNavigate }: { onNavigate?: () => void }) {
  const href = useAdminHref()
  const active = useActiveItem()
  const marks = useNavMarks()
  return (
    <nav aria-label="Admin pages" className="flex flex-col gap-4">
      {GROUPS.map((group) => (
        <div key={group.label}>
          <div className="label-caps px-2.5 pb-1">{group.label}</div>
          <ul className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const current = item.key === active.key
              const mark = marks[item.key]
              return (
                <li key={item.key}>
                  <Link
                    href={href(item.href)}
                    onClick={onNavigate}
                    aria-current={current ? "page" : undefined}
                    title={mark?.label}
                    className={cn(
                      "flex h-8 items-center gap-2.5 rounded-[6px] px-2.5 text-body transition-colors duration-150",
                      current ? "bg-card font-medium text-foreground shadow-[0_0_0_1px_var(--hairline)]" : "text-muted-foreground hover:bg-card/50 hover:text-foreground"
                    )}
                  >
                    <item.icon className="size-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {mark?.count !== undefined && (
                      <span className={cn("text-small tabular-nums", mark.tone === "critical" ? "text-destructive" : mark.tone === "warning" ? "text-warning" : "text-muted-foreground")}>
                        {mark.count}
                      </span>
                    )}
                    {mark?.tone && <Dot tone={mark.tone} />}
                    {mark?.label && <span className="sr-only">{mark.label}</span>}
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </nav>
  )
}

// What every visitor of hermesagg.xyz is seeing right now, always in view
function StatusCard({ onNavigate }: { onNavigate?: () => void }) {
  const { data } = useAdminSummary()
  const href = useAdminHref()
  if (!data) return <div className="h-[150px] rounded-[8px] border border-hairline bg-card shadow-card [@media(max-height:839px)]:hidden" aria-hidden="true" />
  const c = data.controls.value
  const listed = data.routes.filter((r) => r.stage && r.status !== "delisted")
  const paused = listed.filter((r) => r.status === "paused").length
  const state: { tone: Tone; title: string; note: string } = c.maintenance
    ? { tone: "critical", title: "Maintenance", note: c.maintenanceMessage || "Quotes and deposits are off" }
    : c.depositsPaused
      ? { tone: "critical", title: "Deposits paused", note: c.pauseReason || "No deposit is built" }
      : { tone: "good", title: "Deposits open", note: "Withdrawals are always open" }
  return (
    <Link
      href={href("/controls")}
      onClick={onNavigate}
      aria-label={`What users see: ${state.title}. Open controls`}
      className="group block rounded-[8px] border border-hairline bg-card p-4 shadow-card transition-colors duration-150 hover:border-frame [@media(max-height:839px)]:hidden"
    >
      <div className="flex items-center justify-between text-small text-muted-foreground">
        What users see
        <ChevronRight className="size-4 transition-colors duration-150 group-hover:text-foreground" aria-hidden="true" />
      </div>
      <div className="mt-1.5 flex items-center gap-2 text-lead font-semibold">
        <Dot tone={state.tone} className="size-2" />
        {state.title}
      </div>
      <p className="mt-0.5 line-clamp-2 text-small text-muted-foreground">{state.note}</p>
      <dl className="mt-3 flex flex-col gap-1.5 border-t border-row-line pt-3 text-small">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Banner</dt>
          <dd className="font-medium">{c.banner ? `Live, ${c.banner.level}` : "Off"}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Routes paused</dt>
          <dd className="font-medium tabular-nums">{paused}</dd>
        </div>
      </dl>
    </Link>
  )
}

function UserCard() {
  const { session, signOut } = useAdminSession()
  if (!session) return null
  return (
    <div className="flex items-center gap-3 px-1">
      <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full border border-hairline bg-secondary text-micro font-semibold uppercase">
        {session.wallet.slice(0, 2)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-small font-semibold" title={session.wallet}>
          {shortAddress(session.wallet)}
        </span>
        <span className="block text-micro text-muted-foreground">{ROLE_LABEL[session.role]}</span>
      </span>
      <button
        type="button"
        onClick={() => void signOut()}
        aria-label="Sign out"
        title="Sign out"
        className="grid size-9 shrink-0 place-items-center rounded-[6px] text-muted-foreground transition-colors duration-150 hover:bg-card hover:text-foreground"
      >
        <LogOut className="size-4" aria-hidden="true" />
      </button>
    </div>
  )
}

function SidebarContent({ onSearch, onNavigate }: { onSearch: () => void; onNavigate?: () => void }) {
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <Brand />
      <SearchButton onOpen={onSearch} />
      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pt-1">
        <Nav onNavigate={onNavigate} />
      </div>
      <StatusCard onNavigate={onNavigate} />
      <UserCard />
    </div>
  )
}

// ---------- Top bar ----------

function SyncState() {
  const { readAt, error } = useAdminSummary()
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 5_000)
    return () => clearInterval(timer)
  }, [])
  if (error)
    return (
      <span className="inline-flex items-center gap-1.5 text-small font-medium text-destructive">
        <Dot tone="critical" />
        API not answering
      </span>
    )
  if (!readAt) return null
  return (
    <span className="inline-flex items-center gap-1.5 text-small text-muted-foreground">
      <Dot tone="good" />
      <span>
        <span className="font-medium text-foreground">Live</span> · read {ago(new Date(readAt).toISOString())}
      </span>
    </span>
  )
}

function ThemeButton() {
  const { resolvedTheme, setTheme } = useTheme()
  const night = resolvedTheme !== "light"
  return (
    <button
      type="button"
      onClick={() => setTheme(night ? "light" : "dark")}
      aria-label={night ? "Switch to Aurora" : "Switch to Night"}
      title={night ? "Aurora" : "Night"}
      className="grid size-9 place-items-center rounded-[6px] border border-hairline bg-card text-muted-foreground transition-colors duration-150 hover:text-foreground"
    >
      {night ? <Sun className="size-4" aria-hidden="true" /> : <Moon className="size-4" aria-hidden="true" />}
    </button>
  )
}

function TopBar({ onMenu }: { onMenu: () => void }) {
  const active = useActiveItem()
  return (
    <div className="sticky top-0 z-30 border-b border-hairline bg-background/90 backdrop-blur lg:top-3 lg:rounded-t-[12px] lg:bg-plate/90">
      <div className="mx-auto flex h-14 max-w-[1520px] items-center gap-3 px-4 md:px-6">
        <button
          type="button"
          onClick={onMenu}
          aria-label="Open the menu"
          className="-ml-1.5 grid size-9 place-items-center rounded-[6px] text-muted-foreground transition-colors duration-150 hover:text-foreground lg:hidden"
        >
          <Menu className="size-5" aria-hidden="true" />
        </button>
        <nav aria-label="Breadcrumb" className="min-w-0 text-small">
          <ol className="flex items-center gap-2">
            <li className="hidden text-muted-foreground sm:block">{active.group}</li>
            <li aria-hidden="true" className="hidden text-muted-foreground/60 sm:block">
              /
            </li>
            <li aria-current="page" className="truncate font-medium">
              {active.label}
            </li>
          </ol>
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <SyncState />
          <ThemeButton />
        </div>
      </div>
    </div>
  )
}

// ---------- Search (Ctrl K or ⌘K) ----------

interface Hit {
  id: string
  label: string
  sub: string
  group: "Pages" | "Routes"
  to: string
  icon?: LucideIcon
}

function Palette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter()
  const href = useAdminHref()
  const { data } = useAdminSummary()
  const [query, setQuery] = useState("")
  const [index, setIndex] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const returnTo = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!open) return
    returnTo.current = document.activeElement as HTMLElement | null
    setQuery("")
    setIndex(0)
    requestAnimationFrame(() => input.current?.focus())
    return () => returnTo.current?.focus?.()
  }, [open])

  const hits = useMemo<Hit[]>(() => {
    const pages: Hit[] = ITEMS.map((item) => ({ id: `p-${item.key}`, label: item.label, sub: item.group, group: "Pages", to: item.href, icon: item.icon }))
    const routes: Hit[] = (data?.routes ?? [])
      .filter((r) => r.stage)
      .map((r) => ({
        id: `r-${r.id}`,
        label: `${r.name} ${r.token}`,
        sub: r.status === "live" ? (r.score != null ? `Safety ${r.score}` : "Not scored") : r.status === "paused" ? "Paused" : "Delisted",
        group: "Routes",
        to: `/safety?route=${r.id}`,
      }))
    // Every word typed, anywhere: "kamino usdc" finds Kamino Lend USDC
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const all = [...pages, ...routes]
    if (!words.length) return all.slice(0, 11)
    return all.filter((hit) => words.every((word) => `${hit.label} ${hit.sub} ${hit.group}`.toLowerCase().includes(word))).slice(0, 12)
  }, [data, query])

  useEffect(() => setIndex(0), [query])
  if (!open) return null

  const go = (hit: Hit | undefined) => {
    if (!hit) return
    onClose()
    router.push(href(hit.to))
  }
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") setIndex((i) => Math.min(hits.length - 1, i + 1))
    else if (event.key === "ArrowUp") setIndex((i) => Math.max(0, i - 1))
    else if (event.key === "Enter") go(hits[index])
    else if (event.key === "Escape") onClose()
    else return
    event.preventDefault()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4 pt-[12vh] animate-in fade-in-0 duration-150 motion-reduce:animate-none"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search the admin"
        onMouseDown={(event) => event.stopPropagation()}
        className="w-full max-w-[560px] overflow-hidden rounded-[10px] border border-hairline bg-card shadow-2xl animate-in fade-in-0 zoom-in-[0.98] duration-150 motion-reduce:animate-none"
      >
        <div className="flex items-center gap-2.5 border-b border-hairline px-4">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            ref={input}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKey}
            role="combobox"
            aria-expanded="true"
            aria-controls="admin-search-results"
            aria-activedescendant={hits[index] ? `hit-${hits[index].id}` : undefined}
            aria-label="Search pages and routes"
            placeholder="Search pages and routes"
            className="h-12 min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-placeholder"
          />
          <kbd className="rounded-[4px] border border-hairline px-1.5 font-sans text-micro text-muted-foreground">Esc</kbd>
        </div>
        <ul id="admin-search-results" role="listbox" aria-label="Results" className="max-h-[360px] overflow-y-auto p-2">
          {hits.length === 0 && <li className="px-3 py-6 text-center text-small text-muted-foreground">Nothing matches “{query}”</li>}
          {hits.map((hit, i) => (
            <li key={hit.id}>
              {(i === 0 || hits[i - 1].group !== hit.group) && <div className="label-caps px-3 pb-1 pt-2">{hit.group}</div>}
              <div
                id={`hit-${hit.id}`}
                role="option"
                aria-selected={i === index}
                onMouseMove={() => setIndex(i)}
                onClick={() => go(hit)}
                className={cn("flex h-10 cursor-pointer items-center gap-3 rounded-[6px] px-3 text-body", i === index ? "bg-secondary text-foreground" : "text-foreground")}
              >
                {hit.icon ? <hit.icon className="size-4 text-muted-foreground" aria-hidden="true" /> : <Route className="size-4 text-muted-foreground" aria-hidden="true" />}
                <span className="min-w-0 flex-1 truncate">{hit.label}</span>
                <span className="text-small text-muted-foreground">{hit.sub}</span>
                {i === index && <CornerDownLeft className="size-3.5 text-muted-foreground" aria-hidden="true" />}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

// ---------- The frame ----------

function Drawer({ open, onClose, onSearch }: { open: boolean; onClose: () => void; onSearch: () => void }) {
  useEffect(() => {
    if (!open) return
    const onKey = (event: globalThis.KeyboardEvent) => event.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    document.body.style.overflow = "hidden"
    return () => {
      window.removeEventListener("keydown", onKey)
      document.body.style.overflow = ""
    }
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-40 lg:hidden">
      <div className="absolute inset-0 bg-black/45 animate-in fade-in-0 duration-150 motion-reduce:animate-none" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        className="absolute inset-y-0 left-0 flex w-[296px] max-w-[85vw] flex-col bg-background p-3 shadow-2xl animate-in slide-in-from-left-4 fade-in-0 duration-200 motion-reduce:animate-none"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close the menu"
          className="absolute right-3 top-3 z-10 grid size-9 place-items-center rounded-[6px] text-muted-foreground transition-colors duration-150 hover:text-foreground"
        >
          <X className="size-5" aria-hidden="true" />
        </button>
        <SidebarContent
          onSearch={() => {
            onClose()
            onSearch()
          }}
          onNavigate={onClose}
        />
      </div>
    </div>
  )
}

function Shell({ children }: { children: ReactNode }) {
  const { session, ready } = useAdminSession()
  const [search, setSearch] = useState(false)
  const [menu, setMenu] = useState(false)

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        setSearch((open) => !open)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  if (!ready) return <div className="min-h-screen bg-background" />
  if (!session) return <SignIn />

  return (
    <SummaryProvider>
      <div className="min-h-screen bg-background lg:flex lg:gap-3 lg:p-3">
        <aside className="hidden lg:sticky lg:top-3 lg:flex lg:h-[calc(100vh-24px)] lg:w-[248px] lg:shrink-0 lg:flex-col">
          <SidebarContent onSearch={() => setSearch(true)} />
        </aside>
        <div className="min-w-0 flex-1 lg:rounded-[12px] lg:border lg:border-hairline lg:bg-plate">
          <TopBar onMenu={() => setMenu(true)} />
          <main className="mx-auto max-w-[1520px] px-4 pb-10 pt-6 md:px-6">{children}</main>
        </div>
      </div>
      <Drawer open={menu} onClose={() => setMenu(false)} onSearch={() => setSearch(true)} />
      <Palette open={search} onClose={() => setSearch(false)} />
    </SummaryProvider>
  )
}

export function AdminShell({ children }: { children: ReactNode }) {
  return (
    <WalletAdapterProvider>
      <AdminSessionProvider>
        <Shell>{children}</Shell>
      </AdminSessionProvider>
    </WalletAdapterProvider>
  )
}
