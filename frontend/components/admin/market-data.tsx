"use client"

import { useEffect, useState } from "react"
import { ago, dateTime, duration, num } from "@/lib/admin/format"
import { Badge, EmptyNote, ErrorNote, Field, inputClass, Notice, Panel, RoleNote, Stat, StatStrip, Switch, Table, Td, useAdminAction, useAdminData, useCan } from "./ui"

// The Solana activity page's data on Data health (15 Dec 2026): whether the tracked dataset is current, each read's
// schedule and last run, every ingestion run with what came back and why one failed, the tracking settings (owner) and
// a button to run a read now (operator). The schedule and the budget are infrastructure, so they live here and never
// on the public pages.

interface JobState {
  nextAt: number
  lastSuccessAt: number | null
  lastAttemptAt: number | null
  lastStatus: string | null
  failures: number
}

interface TrackingConfig {
  enabled: boolean
  maxPools: number | null
  minLiquidityUsd: number
  minRouteLiquidityUsd: number
  extraMints: string[]
  extraPools: string[]
  excludedPools: string[]
}

interface Run {
  job: string
  provider: string
  startedAt: number
  finishedAt: number | null
  status: "ok" | "partial" | "failed" | "skipped"
  requested: number
  received: number
  inserted: number
  updated: number
  rejected: number
  calls: number
  errorCategory: string | null
  error: string | null
  detail: Record<string, unknown>
}

interface ActivityHealth {
  meta: { status: "current" | "stale" | "partial" | "unavailable"; reason: string | null; plan: string; trackedPools: number; observedPools: number; lastObservedAt: number | null; lastDiscoveryAt: number | null; candlesThrough: number | null }
  config: TrackingConfig
  budget: { maxPools: number; planCap: number; observeMs: number; discoverMs: number; topPages: number; newPools: boolean; candlesPerTick: number; gapMs: number } | null
  enabled: boolean
  jobs: Record<"discovery" | "pools" | "assets" | "candles", JobState>
  counts: { tracked: number; observed: number; withCandles: number; tokens: number; assets: number; bySource: Record<string, number> }
  runs: Run[]
  stake: { readAt: number; epoch: number | null; validators: number; located: { share: number; validators: number }; countries: number; month: string } | null
}

const JOB_LABEL: Record<string, string> = {
  discovery: "Discovery",
  pools: "Pools",
  assets: "Tokens",
  candles: "Daily candles",
  validators: "Validators",
  countries: "Country database",
}

const SOURCE_LABEL: Record<string, string> = { admin: "Pools added here", "admin-token": "Tokens added here", "route-token": "Route tokens", top: "Top pools", new: "New pools" }

const STATUS_TONE = { ok: "good", partial: "warning", failed: "critical", skipped: "info" } as const
const STATUS_ICON = { ok: "done", partial: "progress", failed: "failed", skipped: "off" } as const
const META_TONE = { current: "good", partial: "warning", stale: "warning", unavailable: "critical" } as const

const lines = (text: string) =>
  text
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean)

export function MarketData() {
  const { data, error, reload } = useAdminData<ActivityHealth>("/solana-activity", 60_000)
  const { busy, error: actionError, run } = useAdminAction()
  const operator = useCan("operator")
  const owner = useCan("owner")
  const [draft, setDraft] = useState<TrackingConfig | null>(null)
  const [lists, setLists] = useState({ extraMints: "", extraPools: "", excludedPools: "" })

  useEffect(() => {
    if (!data) return
    setDraft(data.config)
    setLists({ extraMints: data.config.extraMints.join("\n"), extraPools: data.config.extraPools.join("\n"), excludedPools: data.config.excludedPools.join("\n") })
  }, [data])

  if (error) return <ErrorNote error={error} />
  if (!data || !draft) return null
  const m = data.meta

  async function runNow(job: string) {
    if (await run("/solana-activity/run", "POST", { job })) setTimeout(() => void reload(), 3000)
  }

  async function save() {
    if (!draft) return
    const body = { ...draft, extraMints: lines(lists.extraMints), extraPools: lines(lists.extraPools), excludedPools: lines(lists.excludedPools) }
    if (await run("/solana-activity/config", "PUT", body)) void reload()
  }

  return (
    <div className="flex flex-col gap-4">
      <Panel
        title="Solana activity"
        note="The tracked pools behind /intelligence and each route's globe, from CoinGecko's onchain data, and Solana's stake by country"
        action={
          <Badge tone={META_TONE[m.status]} pill>
            {m.status === "current" ? "Current" : m.status === "partial" ? "Partial" : m.status === "stale" ? "Stale" : "Unavailable"}
          </Badge>
        }
      >
        {m.reason && <Notice tone={META_TONE[m.status]} className="mb-4">{m.reason}</Notice>}
        <StatStrip inset label="Solana activity" className="grid-cols-2 md:grid-cols-4">
          <Stat label="Tracked pools" value={num(data.counts.tracked)} sub={data.budget ? `Cap ${num(data.budget.maxPools)} on the ${m.plan} plan` : `No key: ${m.plan}`} />
          <Stat label="Read now" value={num(data.counts.observed)} sub={`Last ${ago(m.lastObservedAt)}`} />
          <Stat label="With daily candles" value={num(data.counts.withCandles)} sub={m.candlesThrough ? `Through ${dateTime(m.candlesThrough)}` : "None yet"} />
          <Stat label="Tokens priced" value={num(data.counts.assets)} sub={`${num(data.counts.tokens)} tokens seen`} />
        </StatStrip>
        <p className="mt-4 text-small text-muted-foreground">
          {Object.entries(data.counts.bySource)
            .map(([source, n]) => `${SOURCE_LABEL[source] ?? source} ${n}`)
            .join(" · ") || "No pools tracked yet"}
          {data.budget &&
            ` · pools and tokens every ${duration(data.budget.observeMs)}, discovery every ${duration(data.budget.discoverMs)}, ${data.budget.topPages} pages of top pools${data.budget.newPools ? " and new pools" : ""}, ${data.budget.candlesPerTick} candle reads a minute, ${data.budget.gapMs >= 1000 ? `${data.budget.gapMs / 1000} s` : `${data.budget.gapMs} ms`} between calls`}
        </p>
        {data.stake && (
          <p className="mt-2 text-small text-muted-foreground">
            Stake: {num(data.stake.validators)} validators in epoch {data.stake.epoch ?? "–"}, {(data.stake.located.share * 100).toFixed(2)}% of stake placed in {data.stake.countries} countries, DB-IP {data.stake.month}, read {ago(data.stake.readAt)}
          </p>
        )}

        <Table className="mt-4" head={["Read", "Last run", "Last success", "Next", "Failures in a row", ""]} align={["left", "left", "left", "left", "right", "right"]}>
          {(Object.keys(data.jobs) as (keyof ActivityHealth["jobs"])[]).map((name) => {
            const job = data.jobs[name]
            return (
              <tr key={name}>
                <Td className="font-medium">{JOB_LABEL[name]}</Td>
                <Td>
                  {job.lastStatus ? (
                    <Badge tone={STATUS_TONE[job.lastStatus as Run["status"]] ?? "info"} icon={STATUS_ICON[job.lastStatus as Run["status"]]}>
                      {job.lastStatus}
                    </Badge>
                  ) : (
                    <span className="text-muted-foreground">Not run</span>
                  )}
                </Td>
                <Td className="text-muted-foreground">{ago(job.lastSuccessAt)}</Td>
                <Td className="text-muted-foreground">{job.nextAt ? (job.nextAt <= Date.now() ? "Now" : `in ${duration(job.nextAt - Date.now())}`) : "–"}</Td>
                <Td className="text-right tabular-nums">{job.failures}</Td>
                <Td className="text-right">
                  <button type="button" disabled={busy || !operator || !data.enabled} onClick={() => void runNow(name)} className="btn-soft pill-28 text-small">
                    Run now
                  </button>
                </Td>
              </tr>
            )
          })}
        </Table>
        {actionError && <Notice tone="critical" className="mt-3">{actionError}</Notice>}
        <RoleNote min="operator" />
      </Panel>

      <Panel title="Ingestion runs" note="Every read, newest first: what was asked for, what came back, what was kept or refused, and why a run failed">
        {data.runs.length ? (
          <Table head={["Started", "Read", "Source", "Status", "Asked", "Back", "New", "Updated", "Refused", "Calls", "Took", "Why"]} align={["left", "left", "left", "left", "right", "right", "right", "right", "right", "right", "right", "left"]}>
            {data.runs.map((r, i) => (
              <tr key={`${r.job}-${r.startedAt}-${i}`}>
                <Td className="text-muted-foreground">{dateTime(r.startedAt)}</Td>
                <Td className="font-medium">{JOB_LABEL[r.job] ?? r.job}</Td>
                <Td className="text-muted-foreground">{r.provider}</Td>
                <Td>
                  <Badge tone={STATUS_TONE[r.status]} icon={STATUS_ICON[r.status]}>
                    {r.status}
                  </Badge>
                </Td>
                <Td className="text-right tabular-nums">{num(r.requested)}</Td>
                <Td className="text-right tabular-nums">{num(r.received)}</Td>
                <Td className="text-right tabular-nums">{num(r.inserted)}</Td>
                <Td className="text-right tabular-nums">{num(r.updated)}</Td>
                <Td className="text-right tabular-nums">{num(r.rejected)}</Td>
                <Td className="text-right tabular-nums">{num(r.calls)}</Td>
                <Td className="text-right tabular-nums text-muted-foreground">{r.finishedAt ? duration(r.finishedAt - r.startedAt) : "running"}</Td>
                <Td className="text-muted-foreground">
                  <span className="block max-w-[280px] truncate" title={r.error ?? undefined}>
                    {r.errorCategory ? `${r.errorCategory}: ${r.error ?? ""}` : "–"}
                  </span>
                </Td>
              </tr>
            ))}
          </Table>
        ) : (
          <EmptyNote>No run since the API started</EmptyNote>
        )}
      </Panel>

      <Panel title="What Solana activity tracks" note="Pools of tokens CoinGecko lists, above a liquidity floor. A change rebuilds the dataset on the next minute">
        <div className="flex items-center justify-between gap-4">
          <span className="text-small font-semibold">Track Solana activity</span>
          <Switch checked={draft.enabled} onChange={(enabled) => setDraft({ ...draft, enabled })} label="Track Solana activity" disabled={!owner} />
        </div>
        <div className="mt-5 grid gap-4 md:grid-cols-3">
          <Field label="Pool cap" hint={data.budget ? `Empty takes the plan's ${num(data.budget.planCap)}` : "Needs a CoinGecko key"}>
            <input
              className={inputClass}
              type="number"
              min={10}
              max={data.budget?.planCap}
              placeholder={data.budget ? String(data.budget.planCap) : ""}
              value={draft.maxPools ?? ""}
              disabled={!owner}
              onChange={(e) => setDraft({ ...draft, maxPools: e.target.value === "" ? null : Number(e.target.value) })}
            />
          </Field>
          <Field label="Floor, top and new pools ($)" hint="Liquidity a pool needs to join">
            <input className={inputClass} type="number" min={0} step={10000} value={draft.minLiquidityUsd} disabled={!owner} onChange={(e) => setDraft({ ...draft, minLiquidityUsd: Number(e.target.value) })} />
          </Field>
          <Field label="Floor, route tokens ($)" hint="For SOL, USDC, staking tokens and tokens added here">
            <input className={inputClass} type="number" min={0} step={5000} value={draft.minRouteLiquidityUsd} disabled={!owner} onChange={(e) => setDraft({ ...draft, minRouteLiquidityUsd: Number(e.target.value) })} />
          </Field>
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <Field label="Add tokens" hint="Mint addresses, one a line: their deepest pools join">
            <textarea className={`${inputClass} h-24 font-mono text-small`} value={lists.extraMints} disabled={!owner} onChange={(e) => setLists({ ...lists, extraMints: e.target.value })} />
          </Field>
          <Field label="Add pools" hint="Pool addresses, always tracked">
            <textarea className={`${inputClass} h-24 font-mono text-small`} value={lists.extraPools} disabled={!owner} onChange={(e) => setLists({ ...lists, extraPools: e.target.value })} />
          </Field>
          <Field label="Leave out pools" hint="Pool addresses, never tracked">
            <textarea className={`${inputClass} h-24 font-mono text-small`} value={lists.excludedPools} disabled={!owner} onChange={(e) => setLists({ ...lists, excludedPools: e.target.value })} />
          </Field>
        </div>
        <button type="button" disabled={busy || !owner} onClick={() => void save()} className="btn-primary mt-5 text-body">
          Save tracking
        </button>
        <RoleNote min="owner" />
      </Panel>
    </div>
  )
}
