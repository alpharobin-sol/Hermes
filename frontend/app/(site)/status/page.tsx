import type { Metadata } from "next"
import Link from "next/link"

import { readHealth, type Health } from "@/lib/api/health"
import { PageField } from "@/components/site/page-field"
import { PageHead } from "@/components/site/page-head"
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
        : { name: "Deposits", tone: "good", word: "Open", detail: "Built in the API, signed in your wallet." },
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
    <div>
      <PageField compact labelledBy="status-title">
        <PageHead id="status-title" eyebrow="Status" title="Hermes status" intro={head.line}>
          <div className="flex flex-col gap-2">
            <p role="status">
              <State tone={head.tone} large>
                {head.word}
              </State>
            </p>
            <p className="flex items-center gap-2 text-small text-muted-foreground">
              {read.state === "ok" && <LiveDot />}
              Read {time(read.asOf)}, refreshed every minute
            </p>
          </div>
        </PageHead>
      </PageField>

      <div className="site-frame pb-20 md:pb-28">
        {health && (
          <section aria-labelledby="now-title" className="mt-10">
            <h2 id="now-title" className="text-title font-semibold">
              Right now
            </h2>
            <ul className="panel m-0 mt-4 list-none overflow-hidden p-0">
              {parts(health).map((part) => (
                <li
                  key={part.name}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b border-row-line px-4 py-4 last:border-b-0 md:grid-cols-[180px_minmax(0,1fr)_auto] md:px-6"
                >
                  <h3 className="text-body font-semibold">{part.name}</h3>
                  <p className="text-small text-muted-foreground max-md:col-span-2 max-md:row-start-2 md:text-body">{part.detail}</p>
                  <State tone={part.tone}>{part.word}</State>
                </li>
              ))}
            </ul>
          </section>
        )}

        {health?.uptime && (
          <section aria-labelledby="uptime-title" className="panel mt-6 p-4 md:p-6">
            <UptimePanel uptime={health.uptime} asOf={read.state === "ok" ? read.asOf : new Date().toISOString()} />
          </section>
        )}

        <section aria-labelledby="method-title" className="mt-16 grid grid-cols-1 gap-12 md:mt-24 lg:grid-cols-2 lg:gap-16">
          <div>
            <h2 id="method-title" className="font-display text-display-sm font-medium">
              How it&apos;s measured
            </h2>
            <ul className="m-0 mt-6 flex list-none flex-col border-b border-hairline p-0 text-body [&>li]:border-t [&>li]:border-hairline [&>li]:py-3.5">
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
            <h2 className="font-display text-display-sm font-medium">For apps and agents</h2>
            <p className="mt-6 border-t border-hairline pt-4 text-body">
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
    </div>
  )
}
