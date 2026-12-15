import type { Metadata } from "next"
import Link from "next/link"

import { readHealth, type Health } from "@/lib/api/health"
import { LiveDot } from "@/components/site/live-dot"
import { StatusChip, StatusIcon, type StatusIconName, type StatusTone } from "@/components/ui/status-chip"
import { UptimePanel } from "@/components/site/uptime-bars"
import { cn } from "@/lib/utils"

// Whether Hermes is working right now, and 90 days of uptime from its own record (GET /v1/health). Read on the server,
// refreshed at most once a minute. When the API doesn't answer the page says so: the record lives in the API.
export const revalidate = 60

export const metadata: Metadata = {
  title: "Status · Hermes",
  description:
    "Whether Hermes is working right now: the API, live rates, rate history and deposits, with 90 days of uptime from Hermes's own record.",
  alternates: { canonical: "/status" },
}

type Tone = "good" | "warning" | "bad" | "off"

const CHIP: Record<Tone, StatusTone> = { good: "good", warning: "warning", bad: "critical", off: "info" }
const ICON: Record<Tone, StatusIconName> = { good: "done", warning: "alert", bad: "failed", off: "off" }
const TEXT: Record<Tone, string> = { good: "text-success", warning: "text-warning", bad: "text-destructive", off: "text-muted-foreground" }

// A state is an icon and a word, never colour alone: the headline as its icon beside large type, each part as a chip
function State({ tone, children, large }: { tone: Tone; children: React.ReactNode; large?: boolean }) {
  if (!large)
    return (
      <StatusChip tone={CHIP[tone]} icon={ICON[tone]}>
        {children}
      </StatusChip>
    )
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap text-title font-semibold">
      <StatusIcon name={ICON[tone]} className={cn("size-6", TEXT[tone])} />
      {children}
    </span>
  )
}

const time = (iso: string) => `${new Date(iso).toISOString().slice(11, 16)} UTC`
const dayTime = (iso: string) =>
  `${new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}, ${time(iso)}`

interface Part {
  name: string
  tone: Tone
  word: string
  detail: string
}

function parts(h: Health): Part[] {
  const missing = h.rates.missing
  return [
    { name: "API", tone: "good", word: "Answering", detail: `Running since ${dayTime(h.api.startedAt)}.` },
    {
      name: "Live rates",
      tone: h.rates.live < h.rates.listed ? "warning" : "good",
      word: h.rates.live < h.rates.listed ? "Partial" : "Live",
      detail:
        h.rates.live < h.rates.listed
          ? `${h.rates.live} of ${h.rates.listed} routes. No live rate right now: ${missing.join(", ")}. A route without one leaves the site until its source answers.`
          : `${h.rates.live} of ${h.rates.listed} routes have a live rate, read every minute.`,
    },
    !h.history.recording
      ? { name: "Rate history", tone: "off", word: "Off", detail: "Not recording, so charts and alerts wait." }
      : h.history.behind
        ? {
            name: "Rate history",
            tone: "warning",
            word: "Behind",
            detail: `Last recorded ${h.history.lastRecorded ? dayTime(h.history.lastRecorded) : "a while ago"}. Charts and alerts wait for it.`,
          }
        : {
            name: "Rate history",
            tone: "good",
            word: "Recording",
            detail: h.history.lastRecorded ? `Recorded every 10 minutes, last at ${time(h.history.lastRecorded)}.` : "Recorded every 10 minutes.",
          },
    h.deposits.maintenance
      ? { name: "Deposits", tone: "warning", word: "Maintenance", detail: "Deposits and live quotes are off for now. Withdrawals stay open." }
      : !h.deposits.open
        ? { name: "Deposits", tone: "warning", word: "Paused", detail: `${h.deposits.reason ?? "Paused for now."} Withdrawals stay open.` }
        : { name: "Deposits", tone: "good", word: "Open", detail: "Built in the API, signed in your wallet, within the beta caps." },
  ]
}

const HEADLINE: Record<Health["status"], { tone: Tone; word: string; line: string }> = {
  normal: { tone: "good", word: "Everything is working", line: "Rates are live, history is recording and deposits are open." },
  degraded: { tone: "warning", word: "Working, with gaps", line: "Hermes is up. Part of it needs a look: the details are below." },
  paused: { tone: "warning", word: "Deposits paused", line: "Rates stay live and withdrawals stay open." },
}

export default async function StatusPage() {
  const read = await readHealth()
  const health = read.state === "ok" ? read.health : null
  const head =
    read.state === "ok"
      ? health!.deposits.maintenance
        ? { tone: "warning" as Tone, word: "Under maintenance", line: "Deposits and live quotes are off for now. Withdrawals stay open." }
        : HEADLINE[health!.status]
      : read.state === "partial"
        ? { tone: "warning" as Tone, word: "The API answers", line: "Its status record didn't load. This page reads it again within a minute." }
        : { tone: "bad" as Tone, word: "The API isn't answering", line: "Rates, deposits and alerts wait until it's back. This page reads it again within a minute." }

  return (
    <div className="site-frame pb-16 pt-6 md:pb-24 md:pt-10">
      <div className="plaque arch [--arch:44px] md:[--arch:80px]">
        <div className="plaque-inner px-5 pb-8 pt-10 text-center sm:px-8 md:px-12 md:pb-10 md:pt-14">
          <span className="eyebrow-pill">
            <span className="diamond" aria-hidden="true" />
            Status
          </span>
          <h1 className="mt-4 font-display text-display font-semibold sm:text-display-lg">Hermes status</h1>
          <p className="mt-5 flex justify-center" role="status">
            <State tone={head.tone} large>
              {head.word}
            </State>
          </p>
          <p className="mx-auto mt-3 max-w-[560px] text-body text-muted-foreground md:text-lead">{head.line}</p>
          <p className="mt-5 flex items-center justify-center gap-2 text-small text-muted-foreground">
            {read.state === "ok" && <LiveDot />}
            Read {time(read.asOf)}, refreshed every minute
          </p>
        </div>
      </div>

      {health && (
        <section aria-labelledby="now-title" className="mt-12 md:mt-16">
          <h2 id="now-title" className="px-1 font-display text-heading font-semibold">
            Right now
          </h2>
          <ul className="m-0 mt-4 grid grid-cols-1 list-none gap-4 p-0 md:grid-cols-2 xl:grid-cols-4">
            {parts(health).map((part) => (
              <li key={part.name} className="plaque">
                <div className="plaque-inner flex h-full flex-col gap-2 p-5 md:p-6">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-body font-semibold">{part.name}</h3>
                    <State tone={part.tone}>{part.word}</State>
                  </div>
                  <p className="text-small text-muted-foreground">{part.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {health?.uptime && (
        <section aria-labelledby="uptime-title" className="plaque mt-8">
          <div className="plaque-inner p-5 md:p-8">
            <UptimePanel uptime={health.uptime} asOf={read.state === "ok" ? read.asOf : new Date().toISOString()} />
          </div>
        </section>
      )}

      <section aria-labelledby="method-title" className="mt-12 grid grid-cols-1 gap-8 md:mt-16 lg:grid-cols-2 lg:gap-12">
        <div>
          <h2 id="method-title" className="font-display text-heading font-semibold">
            How it&apos;s measured
          </h2>
          <ul className="m-0 mt-4 flex list-none flex-col gap-3 p-0 text-body text-muted-foreground">
            <li>Every 5 minutes the running API marks the slot, with how many listed routes had a live rate and whether deposits were open.</li>
            <li>A slot with no mark counts as down, with no live rate and deposits closed. Days are UTC, and today counts up to the last full slot.</li>
            <li>
              Marks wait in memory while the database is away, so a database outage isn&apos;t counted as the API being down. An
              outside monitor also checks the API every 5 minutes.
            </li>
            <li>The record keeps counts only, 90 days. No request, IP or wallet.</li>
          </ul>
        </div>
        <div>
          <h2 className="font-display text-heading font-semibold">For apps and agents</h2>
          <p className="mt-4 text-body text-muted-foreground">
            The same numbers come from <code className="font-mono text-small text-foreground">GET /v1/health</code> on the public
            API and from the MCP tool <code className="font-mono text-small text-foreground">service_health</code>, so your app can
            pause its own flows while Hermes is degraded.{" "}
            <Link href="/docs/api" className="font-semibold text-foreground underline underline-offset-4">
              API docs
            </Link>
          </p>
        </div>
      </section>
    </div>
  )
}
