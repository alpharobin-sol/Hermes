"use client"

import { useEffect, useMemo, useState } from "react"
import { adminFetch, AdminApiError } from "@/lib/admin/api"
import { ago, compact, dateTime, num, pct, shortDay } from "@/lib/admin/format"
import { CATEGORY_LABEL, eventLabel, query, TX_STATUS_LABEL, type ActivityData, type Category, type InsightEvent, type TxStatus } from "@/lib/admin/insights"
import { cn } from "@/lib/utils"
import { ColumnChart, ViewToggle, type ChartView, type Column } from "../charts"
import {
  DefinitionsNote,
  FilterBar,
  RouteLabel,
  Select,
  SignatureLink,
  StatusBadge,
  useInsightFilters,
  useQueryState,
  useRouteBook,
  WalletLink,
  When,
  ExportButton,
} from "../insights-kit"
import { EmptyNote, ErrorNote, GUTTER, inputClass, Notice, PageHeader, Panel, Table, Td, useAdminData } from "../ui"

// What wallets do in the app, in order: the deposit funnel, events per day by kind, and the feed itself. In-app events
// come only from visitors who chose Accept All; a transaction's stages are Hermes's own records for every wallet.

const CATEGORIES = Object.keys(CATEGORY_LABEL) as Category[]
const STAGES = Object.keys(TX_STATUS_LABEL).filter((stage) => !["signature_received", "verification_error", "mismatch"].includes(stage)) as TxStatus[]
const SOURCE_LABEL: Record<string, string> = { web: "App", android: "Android", api: "Hermes" }

// The fields the row already shows elsewhere stay out of its details
const SHOWN = new Set(["route", "token", "amount"])
export function eventDetails(event: InsightEvent): string {
  return Object.entries(event.properties)
    .filter(([key, value]) => !SHOWN.has(key) && value !== null && value !== undefined && value !== "")
    .map(([key, value]) => `${key}=${typeof value === "object" ? JSON.stringify(value) : String(value)}`)
    .join(" · ")
}

export function ActivityPage() {
  const { filters, set, api } = useInsightFilters("7")
  const { get } = useQueryState()
  const book = useRouteBook()
  const feed = {
    wallet: get("wallet") || undefined,
    category: get("category") || undefined,
    name: get("name") || undefined,
    outcome: get("outcome") || undefined,
    source: get("source") || undefined,
  }
  const path = `/insights/activity${query({ ...api, ...feed })}`

  // Older pages, loaded on request. While any are shown the first page stops refreshing, so no gap opens between them.
  const [older, setOlder] = useState<InsightEvent[]>([])
  const [olderNext, setOlderNext] = useState<number | null | undefined>(undefined)
  const [moreError, setMoreError] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  useEffect(() => {
    setOlder([])
    setOlderNext(undefined)
    setMoreError(null)
  }, [path])

  const { data, error, loading } = useAdminData<ActivityData>(path, older.length ? undefined : 60_000)
  const [insights, setInsights] = useState<ActivityData["insights"]>(null)
  useEffect(() => {
    if (data?.insights) setInsights(data.insights)
  }, [data])

  const events = useMemo(() => {
    const first = data?.events ?? []
    const ids = new Set(first.map((event) => event.id))
    return [...first, ...older.filter((event) => !ids.has(event.id))]
  }, [data, older])
  const next = olderNext === undefined ? data?.next ?? null : olderNext

  async function showOlder() {
    if (!next) return
    setLoadingMore(true)
    setMoreError(null)
    try {
      const page = await adminFetch<ActivityData>(`/insights/activity${query({ ...api, ...feed, before: next })}`)
      setOlder((rows) => [...rows, ...page.events])
      setOlderNext(page.next)
    } catch (err) {
      setMoreError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoadingMore(false)
    }
  }

  const off = error instanceof AdminApiError && error.status === 503

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Activity" note="What wallets do in the app, step by step" />
      <FilterBar filters={filters} set={set} protocols={book.protocols} />
      {off ? <Notice tone="info">The records need DATABASE_URL on the API. Nothing is recorded until it is set.</Notice> : <ErrorNote error={error} />}
      {!off && (
        <div className={cn(`flex flex-col ${GUTTER} transition-opacity duration-150`, loading && "opacity-60")}>
          {insights && (
            <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]`}>
              <Funnel steps={insights.funnel} days={insights.window.days} />
              <EventsPerDay days={insights.days} />
            </div>
          )}
          <Feed
            events={events}
            book={book}
            loaded={!!data}
            feed={feed}
            names={data?.names ?? []}
            set={set}
            next={next}
            loadingMore={loadingMore}
            moreError={moreError}
            onMore={showOlder}
            exportQuery={query({ ...api, ...feed })}
          />
          <DefinitionsNote definitions={data?.definitions} keys={["consent", "internal", "timezone"]} />
        </div>
      )}
    </div>
  )
}

function Funnel({ steps, days }: { steps: NonNullable<ActivityData["insights"]>["funnel"]; days: number }) {
  const top = steps[0]?.wallets ?? 0
  return (
    <Panel
      title="From wallet to deposit"
      note={`Distinct wallets, last ${days === 1 ? "day" : `${days} days`}. Each step counts only after the one before it`}
    >
      {top === 0 ? (
        <EmptyNote>No wallet connected in this range with analytics on</EmptyNote>
      ) : (
        <ol className="flex flex-col gap-4">
          {steps.map((step, i) => (
            <li key={step.key} className="min-w-0">
              <div className="flex items-baseline gap-2 text-small">
                <span className="w-5 shrink-0 tabular-nums text-muted-foreground">{i + 1}</span>
                <span className="min-w-0 truncate font-medium" title={step.events.map(eventLabel).join(", ")}>
                  {step.label}
                </span>
                <span className="ml-auto shrink-0 font-semibold tabular-nums">{num(step.wallets)}</span>
              </div>
              <div className="ml-7 mt-2 h-1 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
                <div className="h-full rounded-full bg-[var(--chart-1)]" style={{ width: `${top > 0 ? Math.max(step.wallets > 0 ? 1.5 : 0, (step.wallets / top) * 100) : 0}%` }} />
              </div>
              {i > 0 && (
                <div className="ml-7 mt-1 text-micro text-muted-foreground">
                  {step.fromPrevious != null ? `${pct(step.fromPrevious, 0)} of the step before` : "No wallet at the step before"}
                  {step.dropped ? `, ${num(step.dropped)} stopped here` : ""}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      <p className="mt-5 text-micro text-muted-foreground">
        Only wallets that chose Accept All reach step 1, since the app sends their events only then. Steps 5 and 6 come from Hermes&apos;s own transaction
        records
      </p>
    </Panel>
  )
}

function EventsPerDay({ days }: { days: NonNullable<ActivityData["insights"]>["days"] }) {
  const [view, setView] = useState<ChartView>("chart")
  const totals: Column[] = days.map((d) => ({
    key: d.day,
    label: shortDay(d.day),
    title: shortDay(d.day),
    value: CATEGORIES.reduce((sum, c) => sum + (d[c] ?? 0), 0),
  }))
  return (
    <Panel title="Events per day" note="Every recorded event, by kind in the table" action={<ViewToggle value={view} onChange={setView} label="Events per day" />}>
      {view === "chart" ? (
        <ColumnChart
          data={totals}
          format={(v) => `${num(v)} ${v === 1 ? "event" : "events"}`}
          axisFormat={(v) => compact(v)}
          label="Events per day"
          tableHead={["Day", "Events"]}
          empty="No event in this range"
        />
      ) : (
        <Table head={["Day", ...CATEGORIES.map((c) => CATEGORY_LABEL[c]), "All"]} align={["left", ...CATEGORIES.map(() => "right" as const), "right"]}>
          {[...days].reverse().map((d) => (
            <tr key={d.day}>
              <Td className="font-medium">{shortDay(d.day)}</Td>
              {CATEGORIES.map((c) => (
                <Td key={c} className="text-right tabular-nums">
                  {num(d[c] ?? 0)}
                </Td>
              ))}
              <Td className="text-right font-semibold tabular-nums">{num(CATEGORIES.reduce((sum, c) => sum + (d[c] ?? 0), 0))}</Td>
            </tr>
          ))}
        </Table>
      )}
    </Panel>
  )
}

function Feed({
  events,
  book,
  loaded,
  feed,
  names,
  set,
  next,
  loadingMore,
  moreError,
  onMore,
  exportQuery,
}: {
  exportQuery: string
  events: InsightEvent[]
  book: ReturnType<typeof useRouteBook>
  loaded: boolean
  feed: { wallet?: string; category?: string; name?: string; outcome?: string; source?: string }
  names: string[]
  set: (patch: Record<string, string | number | null | undefined | false>) => void
  next: number | null
  loadingMore: boolean
  moreError: string | null
  onMore: () => void
}) {
  const [wallet, setWallet] = useState(feed.wallet ?? "")
  useEffect(() => setWallet(feed.wallet ?? ""), [feed.wallet])
  const filtered = !!(feed.wallet || feed.category || feed.name || feed.outcome || feed.source)

  return (
    <Panel
      title="Feed"
      note="Newest first. Times are UTC. Download takes every event these filters match"
      action={<ExportButton kind="activity" query={exportQuery} />}
      bodyClassName="flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <form
          className="flex min-w-0 flex-[1_1_16rem] items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            set({ wallet: wallet.trim() || null })
          }}
        >
          <label htmlFor="activity-wallet" className="sr-only">
            Wallet address
          </label>
          <input
            id="activity-wallet"
            value={wallet}
            onChange={(e) => setWallet(e.target.value)}
            placeholder="Wallet address, then Enter"
            autoComplete="off"
            spellCheck={false}
            className={cn(inputClass, "h-8 min-w-0 rounded-full px-3 font-mono text-small")}
          />
        </form>
        <Select
          label="Kind of event"
          value={feed.category ?? ""}
          onChange={(category) => set({ category, name: null })}
          options={[{ value: "", label: "Every kind" }, ...CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABEL[c] }))]}
        />
        <Select
          label="Event"
          value={feed.name ?? ""}
          onChange={(name) => set({ name, category: null })}
          options={[{ value: "", label: "Every event" }, ...names.map((name) => ({ value: name, label: eventLabel(name) }))]}
        />
        <Select
          label="Transaction outcome"
          value={feed.outcome ?? ""}
          onChange={(outcome) => set({ outcome })}
          options={[{ value: "", label: "Any outcome" }, ...STAGES.map((stage) => ({ value: stage, label: TX_STATUS_LABEL[stage] }))]}
        />
        <Select
          label="Source"
          value={feed.source ?? ""}
          onChange={(source) => set({ source })}
          options={[
            { value: "", label: "App and Hermes" },
            { value: "app", label: "From the app" },
            { value: "api", label: "Hermes's records" },
          ]}
        />
        {filtered && (
          <button
            type="button"
            onClick={() => set({ wallet: null, category: null, name: null, outcome: null, source: null })}
            className="btn-soft pill-32 text-small"
          >
            Clear
          </button>
        )}
      </div>

      {events.length ? (
        <Table head={["Time", "Wallet", "Event", "Route", "Amount", "Details", "Transaction", "Source"]} align={["left", "left", "left", "left", "right", "left", "left", "left"]}>
          {events.map((event) => {
            const details = eventDetails(event)
            return (
              <tr key={event.id}>
                <Td className="tabular-nums text-muted-foreground">
                  <When at={event.at} />
                </Td>
                <Td>
                  <WalletLink address={event.wallet} walletClass={event.walletClass} />
                </Td>
                <Td className="font-medium">{eventLabel(event.name)}</Td>
                <Td>
                  <RouteLabel id={event.route} book={book} />
                </Td>
                <Td className="text-right tabular-nums">
                  {event.amount != null ? (
                    <>
                      {num(event.amount, 6)} <span className="text-muted-foreground">{event.token ?? ""}</span>
                    </>
                  ) : event.token ? (
                    <span className="text-muted-foreground">{event.token}</span>
                  ) : (
                    <span className="text-muted-foreground">–</span>
                  )}
                </Td>
                <Td className="text-muted-foreground">
                  <span className="block max-w-[280px] truncate" title={details || undefined}>
                    {details || "–"}
                  </span>
                </Td>
                <Td>
                  {event.transaction ? (
                    <span className="flex items-center gap-2">
                      <StatusBadge status={event.transaction.status} />
                      <SignatureLink signature={event.transaction.signature} explorer={event.transaction.explorer} />
                    </span>
                  ) : (
                    <span className="text-muted-foreground">–</span>
                  )}
                </Td>
                <Td className="text-muted-foreground">
                  {SOURCE_LABEL[event.source] ?? event.source}
                  {event.visit && <span className="ml-1.5 font-mono text-micro" title="This visit's id, last 6 characters">{event.visit}</span>}
                </Td>
              </tr>
            )
          })}
        </Table>
      ) : loaded ? (
        <EmptyNote>{filtered ? "No event matches these filters in this range" : "No event in this range"}</EmptyNote>
      ) : (
        <EmptyNote>Loading</EmptyNote>
      )}

      {moreError && <Notice tone="critical">{moreError}</Notice>}
      {next && (
        <div>
          <button type="button" onClick={onMore} disabled={loadingMore} className="btn-soft pill-36 text-small disabled:opacity-60">
            {loadingMore ? "Loading" : "Show older"}
          </button>
        </div>
      )}
    </Panel>
  )
}
