"use client"

import { useEffect, useState, type ReactNode } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  Activity,
  BarChart3,
  Bell,
  Flame,
  KeyRound,
  LayoutDashboard,
  Landmark,
  Route,
  ScrollText,
  ShieldCheck,
  Siren,
  type LucideIcon,
} from "lucide-react"

import { cn } from "@/lib/utils"
import { getFullUrl } from "@/lib/api/yield-api"
import { ROLE_LABEL } from "@/lib/admin/api"
import { shortAddress } from "@/lib/admin/format"
import WalletAdapterProvider from "@/components/app/providers/WalletAdapterProvider"
import { Wordmark } from "@/components/app/layout/wordmark"
import { AdminSessionProvider, useAdminSession } from "./session"
import { SignIn } from "./sign-in"
import { Badge } from "./ui"

const NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/routes", label: "Routes", icon: Route },
  { href: "/controls", label: "Controls", icon: Siren },
  { href: "/safety", label: "Safety Score", icon: ShieldCheck },
  { href: "/data", label: "Data health", icon: Activity },
  { href: "/alerts", label: "Alerts", icon: Bell },
  { href: "/usage", label: "Usage", icon: BarChart3 },
  { href: "/vault", label: "Vault", icon: Landmark },
  { href: "/burn", label: "Burns", icon: Flame },
  { href: "/audit", label: "Audit log", icon: ScrollText },
  { href: "/access", label: "Access", icon: KeyRound },
]

// On admin.hermesagg.xyz the pages sit at the root (the host is rewritten to /admin). Opened at /admin (local work,
// preview deployments), links keep the prefix.
export function useAdminHref() {
  const pathname = usePathname() || "/"
  const base = pathname === "/admin" || pathname.startsWith("/admin/") ? "/admin" : ""
  return (href: string) => (base ? (href === "/" ? base : `${base}${href}`) : href)
}

function useActive() {
  const pathname = usePathname() || "/"
  const path = pathname.replace(/^\/admin(?=\/|$)/, "") || "/"
  return (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`))
}

// What users see right now, from the public status: always in view while deposits are paused or maintenance is on
function LiveState() {
  const [state, setState] = useState<{ deposits: { open: boolean }; maintenance: { on: boolean }; banner: unknown } | null>(null)
  useEffect(() => {
    let alive = true
    const load = () =>
      fetch(getFullUrl("/api/status"), { cache: "no-store" })
        .then((res) => res.json())
        .then((json) => alive && json?.success && setState(json.data))
        .catch(() => undefined)
    void load()
    const timer = setInterval(load, 20_000)
    const onChange = () => void load()
    window.addEventListener("hermes-admin-controls", onChange)
    return () => {
      alive = false
      clearInterval(timer)
      window.removeEventListener("hermes-admin-controls", onChange)
    }
  }, [])
  if (!state) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {state.maintenance.on ? (
        <Badge tone="critical">Maintenance on</Badge>
      ) : state.deposits.open ? (
        <Badge tone="good">Deposits open</Badge>
      ) : (
        <Badge tone="critical">Deposits paused</Badge>
      )}
      {!!state.banner && <Badge tone="warning">Banner live</Badge>}
    </div>
  )
}

function Shell({ children }: { children: ReactNode }) {
  const { session, ready, signOut } = useAdminSession()
  const href = useAdminHref()
  const active = useActive()

  if (!ready) return <div className="min-h-screen bg-background" />
  if (!session) return <SignIn />

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-30 border-b border-hairline bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-3 px-4 md:px-6">
          <Link href={href("/")} className="flex shrink-0 items-center gap-2.5" aria-label="Hermes admin, overview">
            <Wordmark className="h-6" />
            <span className="label-caps">Admin</span>
          </Link>
          <div className="ml-2 hidden sm:block">
            <LiveState />
          </div>
          <div className="ml-auto flex items-center gap-2.5">
            <span className="hidden text-right md:block">
              <span className="block text-small font-semibold">{shortAddress(session.wallet)}</span>
              <span className="block text-micro text-muted-foreground">{ROLE_LABEL[session.role]}</span>
            </span>
            <button type="button" onClick={() => void signOut()} className="btn-frame h-9 px-3 text-small">
              Sign out
            </button>
          </div>
        </div>
        {/* Phones and tablets: the pages in one row that scrolls on its own */}
        <nav aria-label="Admin pages" className="border-t border-hairline lg:hidden">
          <div className="mx-auto flex max-w-[1400px] gap-1 overflow-x-auto px-3 py-2">
            <div className="flex shrink-0 items-center pr-1 sm:hidden">
              <LiveState />
            </div>
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={href(item.href)}
                aria-current={active(item.href) ? "page" : undefined}
                className={cn(
                  "flex h-8 shrink-0 items-center gap-1.5 rounded-[4px] px-2.5 text-small font-medium transition-colors",
                  active(item.href) ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"
                )}
              >
                <item.icon className="size-3.5" aria-hidden="true" />
                {item.label}
              </Link>
            ))}
          </div>
        </nav>
      </header>

      <div className="mx-auto flex max-w-[1400px] gap-8 px-4 py-6 md:px-6 md:py-8">
        <nav aria-label="Admin pages" className="sticky top-24 hidden h-fit w-52 shrink-0 lg:block">
          <ul className="flex flex-col gap-0.5">
            {NAV.map((item) => (
              <li key={item.href}>
                <Link
                  href={href(item.href)}
                  aria-current={active(item.href) ? "page" : undefined}
                  className={cn(
                    "flex h-9 items-center gap-2.5 rounded-[4px] px-3 text-body font-medium transition-colors",
                    active(item.href) ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                  )}
                >
                  <item.icon className="size-4" aria-hidden="true" />
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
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

// After a change to controls, the header's live state reads again at once
export const controlsChanged = () => window.dispatchEvent(new Event("hermes-admin-controls"))
