"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowRight, ArrowUpRight, CalendarPlus } from "lucide-react"

import { SITE_URL } from "@/lib/site"
import { LiveDot } from "@/components/site/live-dot"
import {
  googleCalendarUrl,
  MAINNET_DAY,
  MAINNET_ICS,
  MAINNET_MS,
  MAINNET_TIME,
  MAINNET_YEAR,
  shareUrl,
  TELEGRAM_URL,
  X_URL,
} from "@/lib/mainnet"

// The words on /mainnet that change at the launch: a countdown to Monday 14 December, 14:00 UTC, then "is live" with
// the way into the app. The server renders it at its own time (the page is kept a minute); the browser takes over with
// its clock, ticking on each second, and switches by itself at zero.
const UNITS = [
  { key: "days", long: "Days", short: "Days" },
  { key: "hours", long: "Hours", short: "Hours" },
  { key: "minutes", long: "Minutes", short: "Mins" },
  { key: "seconds", long: "Seconds", short: "Secs" },
] as const

type Left = Record<(typeof UNITS)[number]["key"], number>

function split(ms: number): Left {
  const s = Math.max(0, Math.floor(ms / 1000))
  return { days: Math.floor(s / 86400), hours: Math.floor((s % 86400) / 3600), minutes: Math.floor((s % 3600) / 60), seconds: s % 60 }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

// The launch in the visitor's own time zone ("Monday 9:00 AM EST"), worked out in the browser only
function useLocalTime(): string | null {
  const [local, setLocal] = useState<string | null>(null)
  useEffect(() => {
    try {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
      if (!zone || /^(Etc\/)?(UTC|GMT|Universal|Zulu)$/.test(zone)) return
      const text = new Intl.DateTimeFormat(undefined, {
        weekday: "long",
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
      }).format(new Date(MAINNET_MS))
      setLocal(text)
    } catch {
      // an old browser without time zones keeps the UTC line alone
    }
  }, [])
  return local
}

const external = { target: "_blank", rel: "noopener noreferrer" } as const

export function MainnetCountdown({ initialNow }: { initialNow: number }) {
  const [now, setNow] = useState(initialNow)
  const local = useLocalTime()

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = () => {
      const t = Date.now()
      setNow(t)
      // the next whole second, so every unit turns together
      if (t < MAINNET_MS) timer = setTimeout(tick, 1000 - (t % 1000) + 8)
    }
    tick()
    return () => clearTimeout(timer)
  }, [])

  const live = now >= MAINNET_MS
  const left = split(MAINNET_MS - now)

  return (
    <div className="flex flex-col items-center text-center lg:items-start lg:text-left">
      <span className="eyebrow-pill">
        <span className="diamond" aria-hidden="true" />
        Mainnet
      </span>
      <h1 className="mt-4 text-balance font-display text-display font-semibold sm:text-display-lg 2xl:text-hero">
        {live ? "Hermes mainnet is live" : "Hermes mainnet goes live"}
      </h1>

      {live ? (
        <p className="mt-4 text-lead font-semibold">
          <span className="whitespace-nowrap">
            <LiveDot className="mr-2.5 inline-flex -translate-y-px align-middle" />
            Live since {MAINNET_DAY},
          </span>{" "}
          <span className="whitespace-nowrap">{MAINNET_TIME}</span>
        </p>
      ) : (
        <>
          <p className="mt-4 text-lead font-semibold">
            <time dateTime={new Date(MAINNET_MS).toISOString()}>
              <span className="whitespace-nowrap">
                {MAINNET_DAY} {MAINNET_YEAR}
              </span>{" "}
              · <span className="whitespace-nowrap">{MAINNET_TIME}</span>
            </time>
          </p>
          {/* One line kept for the local time, so nothing moves when it arrives */}
          <p className="mt-1 min-h-[1lh] text-small text-muted-foreground">{local ? `That's ${local} where you are` : ""}</p>

          <div
            role="timer"
            aria-label={`${plural(left.days, "day")}, ${plural(left.hours, "hour")} and ${plural(left.minutes, "minute")} to go`}
            className="mt-6 grid w-full max-w-[520px] grid-cols-4 gap-2 sm:gap-3"
          >
            {UNITS.map((unit) => (
              <div key={unit.key} aria-hidden="true" className="flex flex-col items-center rounded-field bg-card px-1 py-3 sm:py-4">
                <span
                  key={left[unit.key]}
                  className="font-sans text-display-sm font-semibold animate-in fade-in-0 slide-in-from-top-1 duration-150 motion-reduce:animate-none sm:text-display lg:text-display-lg"
                >
                  {String(left[unit.key]).padStart(2, "0")}
                </span>
                <span className="label-caps mt-1.5">
                  <span className="sm:hidden">{unit.short}</span>
                  <span className="hidden sm:inline">{unit.long}</span>
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="mt-7 flex w-full max-w-[460px] flex-wrap justify-center gap-3 lg:justify-start">
        {live ? (
          <Link href="/app" className="btn-primary pill-48 flex-1 whitespace-nowrap text-body max-sm:[--pill-px:4px] sm:flex-none">
            Launch app
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        ) : (
          <a
            href={MAINNET_ICS}
            className="btn-primary pill-48 flex-1 whitespace-nowrap text-body max-sm:[--pill-px:4px] sm:flex-none"
          >
            <CalendarPlus className="size-4" aria-hidden="true" />
            Add to calendar
          </a>
        )}
        <Link href="/routes" className="btn-frame pill-48 flex-1 whitespace-nowrap text-body max-sm:[--pill-px:4px] sm:flex-none">
          See today&apos;s routes
        </Link>
      </div>
      {!live && (
        <p className="mt-4 text-small text-muted-foreground">
          On Google Calendar?{" "}
          <a href={googleCalendarUrl(SITE_URL)} {...external} className="font-semibold text-foreground underline-offset-4 hover:underline">
            Add it there
            <ArrowUpRight className="ml-0.5 inline size-3.5 align-[-2px]" aria-hidden="true" />
          </a>
        </p>
      )}

      <ul className="m-0 mt-7 flex list-none flex-wrap justify-center gap-x-5 gap-y-2 p-0 text-small font-medium lg:justify-start">
        {[
          { href: X_URL, label: "Follow on X" },
          { href: TELEGRAM_URL, label: "Join the Telegram group" },
          ...(live ? [] : [{ href: shareUrl(SITE_URL), label: "Share the countdown" }]),
        ].map((link) => (
          <li key={link.label} className="flex items-center gap-2">
            <span className="diamond" aria-hidden="true" />
            <a href={link.href} {...external} className="underline-offset-4 hover:underline">
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}
