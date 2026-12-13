"use client"

import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import Link from "next/link"
import { AlertTriangle, Info, OctagonAlert } from "lucide-react"

import { cn } from "@/lib/utils"
import { getFullUrl } from "@/lib/api/yield-api"
import { applySendPlan } from "@/lib/send-plan"

// What the admin set for everyone: a banner (an incident, news), a pause on deposits, maintenance. Read from
// GET /api/status every minute, with the send plan Hermes learned from how sends went (lib/send-plan.ts). Withdrawals
// never stop, so every message says so.

export interface BannerData {
  level: "info" | "warning" | "critical"
  message: string
  link: string | null
  linkLabel: string | null
}

export interface HermesStatus {
  deposits: { open: boolean; reason: string | null }
  maintenance: { on: boolean; message: string | null }
  banner: BannerData | null
  topRatedMin: number
}

const OPEN: HermesStatus = { deposits: { open: true, reason: null }, maintenance: { on: false, message: null }, banner: null, topRatedMin: 80 }
const StatusContext = createContext<HermesStatus>(OPEN)

export function StatusProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<HermesStatus>(OPEN)
  useEffect(() => {
    let alive = true
    const load = () =>
      fetch(getFullUrl("/api/status"), { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((json) => {
          if (!alive || !json?.success) return
          setStatus(json.data)
          // How to send, learned from how sends went: used by every send that follows
          applySendPlan(json.data.sendPlan)
        })
        .catch(() => undefined) // The API down: the app already says so where rates fail
    void load()
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load()
    }, 60_000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])
  return <StatusContext.Provider value={status}>{children}</StatusContext.Provider>
}

export const useHermesStatus = () => useContext(StatusContext)

// Why a deposit can't start right now, for every route at once, or null
export function depositsClosed(status: HermesStatus): string | null {
  if (status.maintenance.on) return status.maintenance.message || "Hermes is down for maintenance"
  if (!status.deposits.open) return status.deposits.reason || "Deposits are paused"
  return null
}

const LEVELS = {
  info: { icon: Info, className: "border-teal-line bg-teal-surface" },
  warning: { icon: AlertTriangle, className: "border-warning-line bg-warning-surface" },
  critical: { icon: OctagonAlert, className: "border-destructive-line bg-destructive-surface" },
} as const

// `frame` lines the text up with the header above it: the app's wide frame by default, the landing page's 1200px
export function BannerView({ level, children, link, linkLabel, className, frame = "app-frame" }: { level: BannerData["level"]; children: ReactNode; link?: string | null; linkLabel?: string | null; className?: string; frame?: string }) {
  const { icon: Icon, className: tone } = LEVELS[level]
  const external = !!link && /^https:\/\//.test(link)
  return (
    <div role={level === "critical" ? "alert" : "status"} className={cn("border-b", tone, className)}>
      <div className={cn(frame, "flex items-start gap-2.5 py-2.5 text-small")}>
        <Icon className={cn("mt-0.5 size-4 shrink-0", level === "critical" ? "text-destructive" : level === "warning" ? "text-warning" : "text-teal")} aria-hidden="true" />
        <p className="min-w-0 text-foreground">
          {children}
          {link && (
            <>
              {" "}
              {external ? (
                <a href={link} target="_blank" rel="noopener noreferrer" className="font-semibold text-teal underline underline-offset-2">
                  {linkLabel || "Read more"}
                </a>
              ) : (
                <Link href={link} className="font-semibold text-teal underline underline-offset-2">
                  {linkLabel || "Read more"}
                </Link>
              )}
            </>
          )}
        </p>
      </div>
    </div>
  )
}

// Under the header on the landing page (site: its frame, up to 1440px) and in the app and Docs (the wide frame)
export function StatusBanner({ site = false }: { site?: boolean }) {
  const frame = site ? "site-frame" : "app-frame"
  const status = useHermesStatus()
  const closed = depositsClosed(status)
  return (
    <>
      {closed && (
        <BannerView level="critical" frame={frame}>
          {status.maintenance.on ? "Maintenance" : "Deposits paused"}: {closed.replace(/\.$/, "")}. You can still withdraw from Portfolio.
        </BannerView>
      )}
      {status.banner && (
        <BannerView level={status.banner.level} link={status.banner.link} linkLabel={status.banner.linkLabel} frame={frame}>
          {status.banner.message}
        </BannerView>
      )}
    </>
  )
}
