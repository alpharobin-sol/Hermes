"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useTheme } from "next-themes"
import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  Bell,
  Braces,
  ChevronRight,
  CircleUserRound,
  CornerDownLeft,
  Flame,
  Gauge,
  Handshake,
  KeyRound,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  MousePointerClick,
  Network,
  Radar,
  Route,
  ScrollText,
  Search,
  ShieldCheck,
  Siren,
  Sun,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react"

import { cn } from "@/lib/utils"
import { AdminApiError, adminFetch, ROLE_LABEL } from "@/lib/admin/api"
import { ago } from "@/lib/admin/format"
import { attentionItems, type Overview } from "@/lib/admin/summary"
import { Mark } from "@/components/app/layout/mark"
import WalletAdapterProvider from "@/components/app/providers/WalletAdapterProvider"
import { ConfirmProvider } from "./confirm"
import { AdminSessionProvider, useAdminSession } from "./session"
import { SignIn } from "./sign-in"
import {
  Sidebar,
  SidebarDrawer,
  SidebarDrawerClose,
  SidebarRailToggle,
  SidebarRow,
  SidebarScroll,
  SidebarSection,
  useSidebarState,
} from "@/components/sidebar/sidebar"
import { Dot, toneDot, toneText, type Tone } from "./ui"

// The admin's frame, after a crypto dashboard's bento and a payments dashboard cleaned up step by step: the sidebar
// on the page's own ground (folding to a rail of icons), the pages on a raised plate, one keyline for the top bar and
// the page (24px in), and the state users see always in the sidebar's foot. Every motion here is 150 to 200ms.

type Key =
  | "overview"
  | "intelligence"
  | "data"
  | "users"
  | "usage"
  | "alerts"
  | "insights"
  | "wallets"
  | "activity"
  | "transactions"
  | "protocols"
  | "routes"
  | "controls"
  | "safety"
  | "api"
  | "partners"
  | "burn"
  | "vault"
  | "audit"
  | "access"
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
      { key: "intelligence", href: "/intelligence", label: "Intelligence", icon: Radar },
      { key: "data", href: "/data", label: "Data health", icon: Activity },
      { key: "users", href: "/users", label: "Users", icon: Users },
      { key: "usage", href: "/usage", label: "Usage", icon: BarChart3 },
      { key: "alerts", href: "/alerts", label: "Alerts", icon: Bell },
    ],
  },
  {
    label: "Insights",
    items: [
      { key: "insights", href: "/insights", label: "Summary", icon: Gauge },
      { key: "wallets", href: "/wallets", label: "Wallets", icon: Wallet },
      { key: "activity", href: "/activity", label: "Activity", icon: MousePointerClick },
      { key: "transactions", href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
      { key: "protocols", href: "/protocols", label: "Protocols", icon: Network },
    ],
  },
  {
    label: "Manage",
    items: [
      { key: "routes", href: "/routes", label: "Routes", icon: Route },
      { key: "controls", href: "/controls", label: "Controls", icon: Siren },
      { key: "safety", href: "/safety", label: "Safety Score", icon: ShieldCheck },
      { key: "api", href: "/api", label: "API", icon: Braces },
      { key: "partners", href: "/partners", label: "Partners", icon: Handshake },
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
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null)
  const reload = useCallback(async () => {
    try {
      setData(await adminFetch<Overview>("/overview"))
      setError(null)
      setReadAt(Date.now())
    } catch (err) {
      setError(err)
      // A missed read is tried again in 5 seconds, not at the next 30-second round: a deploy or a dropped connection
      // clears in seconds, and the top bar shouldn't say the API is down for half a minute after it is back
      if (!retry.current)
        retry.current = setTimeout(() => {
          retry.current = null
          if (document.visibilityState === "visible") void reload()
        }, 5_000)
    }
  }, [])
  useEffect(() => () => {
    if (retry.current) clearTimeout(retry.current)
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
      intelligence: data.watch?.signs.length
        ? {
            count: data.watch.signs.length,
            tone: data.watch.holds.length ? "critical" : "warning",
            label: data.watch.holds.length ? `${data.watch.holds.length} paused by the watch` : `${data.watch.signs.length} open signs`,
          }
        : undefined,
      data: failing ? { count: failing, tone: "warning", label: `${failing} failing` } : undefined,
      routes: { count: listed.length, tone: paused ? "warning" : undefined, label: paused ? `${paused} paused or hidden` : `${listed.length} listed` },
      controls: c.maintenance || c.depositsPaused ? { tone: "critical", label: "Deposits stopped" } : c.banner ? { tone: "info", label: "Banner live" } : undefined,
      safety: incidents ? { count: incidents, tone: "warning", label: `${incidents} incident flags` } : undefined,
    }
  }, [data])
}

// ---------- Sidebar ----------
// On the shared sidebar kit (components/sidebar): icons on the left spine, names on the text edge, counts and
// chevrons on the right spine. Sections fold, and the whole sidebar folds to a rail of icons where a count that
// needs a look becomes a dot and a name becomes a tooltip. Kept on this device.

function isMac() {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
}

const sectionId = (label: string) => label.toLowerCase()

function Nav({ rail, isClosed, onToggle, onNavigate }: { rail: boolean; isClosed: (id: string) => boolean; onToggle: (id: string) => void; onNavigate?: () => void }) {
  const href = useAdminHref()
  const active = useActiveItem()
  const marks = useNavMarks()
  return (
    <>
      {GROUPS.map((group) => {
        const id = sectionId(group.label)
        return (
          <SidebarSection key={id} id={id} label={group.label} closed={isClosed(id)} rail={rail} onToggle={() => onToggle(id)}>
            {group.items.map((item) => {
              const mark = marks[item.key]
              const end =
                mark?.count !== undefined ? (
                  <span className={mark.tone ? toneText(mark.tone) : undefined}>{mark.count}</span>
                ) : mark?.tone ? (
                  <Dot tone={mark.tone} />
                ) : undefined
              return (
                <li key={item.key}>
                  <SidebarRow
                    href={href(item.href)}
                    onClick={onNavigate}
                    current={item.key === active.key}
                    icon={<item.icon />}
                    label={
                      <>
                        {item.label}
                        {mark?.label && <span className="sr-only">, {mark.label}</span>}
                      </>
                    }
                    tip={mark?.label ? `${item.label} · ${mark.label}` : item.label}
                    end={end}
                    dot={mark?.tone ? toneDot(mark.tone) : undefined}
                  />
                </li>
              )
            })}
          </SidebarSection>
        )
      })}
    </>
  )
}

// What every visitor of hermesagg.xyz is seeing right now, always in view: a card on the full sidebar, a dot on the
// rail. The card's lines are the rows' lines. The kit's show and hide sit under Tailwind's utilities, so the card's
// own display stays on the link inside.
function StatusBlock({ onNavigate }: { onNavigate?: () => void }) {
  const { data } = useAdminSummary()
  const href = useAdminHref()
  if (!data) return <div className="sb-wide h-[150px] rounded-field bg-card [@media(max-height:839px)]:hidden" aria-hidden="true" />
  const c = data.controls.value
  const listed = data.routes.filter((r) => r.stage && r.status !== "delisted")
  const paused = listed.filter((r) => r.status === "paused").length
  const state: { tone: Tone; title: string; note: string } = c.maintenance
    ? { tone: "critical", title: "Maintenance", note: c.maintenanceMessage || "Quotes and deposits are off" }
    : c.depositsPaused
      ? { tone: "critical", title: "Deposits paused", note: c.pauseReason || "No deposit is built" }
      : { tone: "good", title: "Deposits open", note: "Withdrawals are always open" }
  const onText = "pl-[calc(var(--sb-inset)+var(--sb-icon)+var(--sb-gap))] pr-(--sb-inset)"
  return (
    <>
      <div className="sb-wide [@media(max-height:839px)]:hidden">
        <Link
          href={href("/controls")}
          onClick={onNavigate}
          aria-label={`What users see: ${state.title}. Open controls`}
          className="group block rounded-field bg-card py-2 transition-colors duration-150 hover:bg-secondary"
        >
          <span className="flex h-(--sb-heading) items-center px-(--sb-inset) text-small text-muted-foreground">
            <span className="flex-1">What users see</span>
            <span className="flex w-(--sb-icon) justify-center">
              <ChevronRight className="size-3.5 transition-colors duration-150 group-hover:text-foreground" aria-hidden="true" />
            </span>
          </span>
          <span className="flex h-(--sb-row) items-center gap-(--sb-gap) px-(--sb-inset) text-lead font-semibold">
            <span className="grid w-(--sb-icon) place-items-center">
              <Dot tone={state.tone} className="size-2" />
            </span>
            {state.title}
          </span>
          <span className={cn("line-clamp-2 text-small text-muted-foreground", onText)}>{state.note}</span>
          <dl className={cn("mt-2 flex flex-col gap-1 text-small", onText)}>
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
      </div>
      <div className="sb-narrow">
        <SidebarRow href={href("/controls")} onClick={onNavigate} icon={<Dot tone={state.tone} className="size-2" />} label={`What users see: ${state.title}`} />
      </div>
    </>
  )
}

// Who is signed in, with sign out on the right spine. On the rail the icon stays and the tooltip names them.
function UserRow() {
  const { session, signOut } = useAdminSession()
  if (!session) return null
  return (
    <div className="flex h-(--sb-band) w-full items-center gap-(--sb-gap) overflow-hidden px-(--sb-inset)" data-sb-tip={`${session.email} · ${ROLE_LABEL[session.role]}`}>
      <span className="sb-icon text-muted-foreground" aria-hidden="true">
        <CircleUserRound />
      </span>
      <span className="sb-text">
        <span className="block truncate text-small font-semibold text-foreground" title={session.email}>
          {session.email}
        </span>
        <span className="block text-micro text-muted-foreground">{ROLE_LABEL[session.role]}</span>
      </span>
      <span className="sb-end">
        <button
          type="button"
          onClick={() => void signOut()}
          aria-label="Sign out"
          title="Sign out"
          className="-mr-(--sb-inset) grid size-(--sb-row) shrink-0 place-items-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground"
        >
          <LogOut className="size-4" aria-hidden="true" />
        </button>
      </span>
    </div>
  )
}

function AdminSidebar({
  id,
  rail = false,
  onToggleRail,
  isClosed,
  onToggleSection,
  onSearch,
  onNavigate,
  bandEnd,
  className,
  style,
}: {
  id?: string
  rail?: boolean
  onToggleRail?: () => void
  isClosed: (id: string) => boolean
  onToggleSection: (id: string) => void
  onSearch: () => void
  onNavigate?: () => void
  bandEnd?: ReactNode
  className?: string
  style?: CSSProperties
}) {
  const href = useAdminHref()
  const [mac, setMac] = useState(false)
  useEffect(() => setMac(isMac()), [])
  return (
    <Sidebar id={id} label="Admin" rail={rail} className={cn("flex h-full flex-col", className)} style={style}>
      {/* The band lines up with the top bar beside it: both 56px, their middles on one line */}
      <div className="flex h-14 shrink-0 items-center gap-2">
        <SidebarRow
          href={href("/")}
          onClick={onNavigate}
          icon={
            <span className="grid size-6 place-items-center">
              <Mark className="h-5" />
            </span>
          }
          label={<span className="text-body font-semibold text-foreground">Hermes admin</span>}
          tip="Hermes admin"
          className="min-w-0 flex-1"
        />
        {bandEnd}
      </div>
      <div className="shrink-0 pb-(--sb-section) pt-1">
        <SidebarRow
          className="sb-search"
          icon={<Search />}
          label="Search"
          tip={`Search · ${mac ? "⌘K" : "Ctrl K"}`}
          onClick={onSearch}
          aria-keyshortcuts={mac ? "Meta+K" : "Control+K"}
          end={<kbd className="rounded-tile bg-background px-1.5 font-sans text-micro">{mac ? "⌘K" : "Ctrl K"}</kbd>}
        />
      </div>
      <SidebarScroll>
        <Nav rail={rail} isClosed={isClosed} onToggle={onToggleSection} onNavigate={onNavigate} />
      </SidebarScroll>
      <div className="flex shrink-0 flex-col pt-(--sb-section)">
        <StatusBlock onNavigate={onNavigate} />
        <UserRow />
        {onToggleRail && <SidebarRailToggle rail={rail} onToggle={onToggleRail} controls={id} />}
      </div>
    </Sidebar>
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
  if (error) {
    // Say what happened: no answer at all (a deploy, a restart, the network), too many requests, or an answer that
    // carried an error. The message is the API's own, in the tooltip.
    const status = error instanceof AdminApiError ? error.status : 0
    const label = status === 0 ? "API not answering" : status === 429 ? "Too many requests" : `API error ${status}`
    const detail = error instanceof Error ? error.message : String(error)
    return (
      <span title={`${detail} Trying again in a few seconds.`} className="inline-flex min-w-0 items-center gap-1.5 text-small font-medium text-destructive">
        <Dot tone="critical" />
        <span className="truncate">{label}</span>
        <span className="hidden font-normal text-muted-foreground sm:inline">· retrying</span>
      </span>
    )
  }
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
      className="grid size-9 place-items-center rounded-full border border-hairline bg-card text-muted-foreground transition-colors duration-150 hover:text-foreground"
    >
      {night ? <Sun className="size-4" aria-hidden="true" /> : <Moon className="size-4" aria-hidden="true" />}
    </button>
  )
}

function TopBar({ onMenu }: { onMenu: () => void }) {
  const active = useActiveItem()
  return (
    <div className="sticky top-0 z-30 border-b border-hairline bg-background/90 backdrop-blur lg:top-3 lg:rounded-t-panel lg:bg-plate/90">
      <div className="mx-auto flex h-14 max-w-[1520px] items-center gap-3 px-4 md:px-6">
        <button
          type="button"
          onClick={onMenu}
          aria-label="Open the menu"
          className="-ml-1.5 grid size-9 place-items-center rounded-full text-muted-foreground transition-colors duration-150 hover:text-foreground lg:hidden"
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
        className="w-full max-w-[560px] overflow-hidden rounded-card border border-hairline bg-card shadow-2xl animate-in fade-in-0 zoom-in-[0.98] duration-150 motion-reduce:animate-none"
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
          <kbd className="rounded-tile border border-hairline px-1.5 font-sans text-micro text-muted-foreground">Esc</kbd>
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
                className={cn("flex h-10 cursor-pointer items-center gap-3 rounded-row px-3 text-body", i === index ? "bg-secondary text-foreground" : "text-foreground")}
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

// Phones and tablets: the same sidebar in the kit's drawer, sliding in from the left over the page
function Drawer({ open, onClose, onSearch }: { open: boolean; onClose: () => void; onSearch: () => void }) {
  const { isClosed, toggleSection } = useSidebarState("admin", { clientOnly: true })
  return (
    <SidebarDrawer open={open} onOpenChange={(next) => !next && onClose()} title="Menu">
      <AdminSidebar
        isClosed={isClosed}
        onToggleSection={toggleSection}
        onSearch={() => {
          onClose()
          onSearch()
        }}
        onNavigate={onClose}
        style={{ "--sb-width": "100%" } as CSSProperties}
        bandEnd={<SidebarDrawerClose />}
      />
    </SidebarDrawer>
  )
}

function Shell({ children }: { children: ReactNode }) {
  const { session, ready } = useAdminSession()
  const [search, setSearch] = useState(false)
  const [menu, setMenu] = useState(false)
  const { rail, toggleRail, isClosed, toggleSection } = useSidebarState("admin", { clientOnly: true })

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
      <ConfirmProvider>
        <div className="min-h-screen bg-background lg:flex lg:gap-3 lg:p-3">
          <aside className="hidden lg:sticky lg:top-3 lg:flex lg:h-[calc(100vh-24px)] lg:shrink-0 lg:flex-col">
            <AdminSidebar
              id="admin-sidebar"
              rail={rail}
              onToggleRail={toggleRail}
              isClosed={isClosed}
              onToggleSection={toggleSection}
              onSearch={() => setSearch(true)}
              className="-ml-(--sb-pad)"
            />
          </aside>
          <div className="min-w-0 flex-1 lg:rounded-panel lg:border lg:border-hairline lg:bg-plate">
            <TopBar onMenu={() => setMenu(true)} />
            <main className="mx-auto max-w-[1520px] px-4 pb-10 pt-6 md:px-6">{children}</main>
          </div>
        </div>
        <Drawer open={menu} onClose={() => setMenu(false)} onSearch={() => setSearch(true)} />
        <Palette open={search} onClose={() => setSearch(false)} />
      </ConfirmProvider>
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
