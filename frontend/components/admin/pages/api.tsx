"use client"

import { CsvButton } from "../insights-kit"
import { useMemo, useState, type FormEvent } from "react"
import { Check, Copy } from "lucide-react"
import { ago, dateTime, lastDays, num, shortDay } from "@/lib/admin/format"
import { ColumnChart, RankedBars, ViewToggle, type ChartView } from "../charts"
import { useConfirm } from "../confirm"
import {
  Badge,
  EmptyNote,
  ErrorNote,
  Field,
  GUTTER,
  inputClass,
  Notice,
  PageHeader,
  Panel,
  RoleNote,
  Segmented,
  Stat,
  StatStrip,
  Table,
  Td,
  useAdminAction,
  useAdminData,
  useCan,
} from "../ui"

// The public API (/v1): keys for teams, what was called, and the webhooks keys registered. Counts per day, key and
// endpoint, never an IP. A key is shown once when made, then only its first characters.

interface StoredKey {
  id: string
  name: string
  prefix: string
  perMinute: number
  createdAt: string
  createdBy: string | null
  revokedAt: string | null
  lastUsedAt: string | null
  // "self" for a key a developer got on the Docs API page, with the email it was made with and the app's website
  source?: "admin" | "self" | "paid"
  // A paid key works until this date (paying again moves it on)
  expiresAt?: string | null
  email?: string | null
  website?: string | null
}

type SourceKind = "hermes" | "site" | "agent" | "tool"

// Where calls came from (backend/src/services/api-callers.ts): Hermes's own pages, a website's domain, an AI agent's
// name or a kind of client. Callers are distinct callers by a keyed hash, null without ADMIN_SECRET.
interface CallerSource {
  id: string
  kind: SourceKind
  name: string
  calls: number
  today: number
  callers: number | null
  clients: { client: string; calls: number }[]
  endpoints: { endpoint: string; calls: number }[]
  firstSeen: string | null
  lastSeen: string | null
}

interface Callers {
  since: string | null
  counting: boolean
  outside: { today: number; month: number }
  hermes: { today: number; month: number }
  callers: { today: number | null; week: number | null; month: number | null }
  days: { day: string; outside: number; hermes: number; callers: number | null }[]
  sources: CallerSource[]
}

interface Webhook {
  id: string
  client: string
  url: string // host and path, long segments masked
  events: string[]
  routes: string[] | null
  createdAt: string
  active: boolean
  disabledReason: string | null
  lastAttemptAt: string | null
  lastStatus: number | null
  failures: number
  sent30: number
  failed30: number
}

interface ApiData {
  keys: StoredKey[]
  envKeys: { id: string; name: string; perMinute: number }[]
  usage: {
    days: { day: string; keyless: number; keyed: number }[]
    clients: { client: string; calls: number; today: number }[]
    endpoints: { endpoint: string; calls: number }[]
  } | null
  callers?: Callers | null
  webhooks: Webhook[]
  webhooksOn: boolean
  events: string[]
  limits: { keyless: number; keyedDefault: number }
  // Paid keys and x402 (backend/src/services/api-pay.ts): what is on, and what came in over 30 days
  payments?: {
    on: boolean
    payTo: string | null
    key: { priceUsdc: number; days: number; perMinute: number }
    perCall: { priceUsdc: number }
    summary: { keys: { paid30: number; usdc30: number; hermes30?: number; renewals30: number; active: number } } | null
  }
}

type Who = "all" | "keyless" | "keyed"
type KindFilter = "all" | SourceKind

const KIND_LABEL: Record<SourceKind, string> = { hermes: "Hermes", site: "Website", agent: "AI agent", tool: "Client" }
const KIND_PLURAL: Record<SourceKind, string> = { hermes: "Hermes's own", site: "Websites", agent: "AI agents", tool: "Clients" }

// A source's name as the admin reads it
function sourceName(source: { kind: SourceKind; name: string }): string {
  if (source.kind === "hermes") return source.name === "server" ? "Hermes's site server" : "Hermes's own pages"
  if (source.name === "others") return `Other ${KIND_PLURAL[source.kind].toLowerCase()}`
  return source.name
}
function sourceNote(source: { kind: SourceKind; name: string }): string | null {
  if (source.kind === "hermes") return source.name === "server" ? "The status page's reads" : "Badges and calls from hermesagg.xyz pages"
  if (source.kind === "site" && source.name === "localhost") return "A developer testing on their computer"
  if (source.name === "Browser, opened directly") return "No page sent its address"
  return null
}
const countOrDash = (value: number | null | undefined) => (value === null || value === undefined ? "–" : num(value))

export function ApiPage() {
  const { data, error, reload } = useAdminData<ApiData>("/api", 60_000)
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="API" note="Keys, calls, callers and webhooks for the public API. Counts per day, key and source, never an IP" />
      <ErrorNote error={error} />
      {data && <ApiBody data={data} reload={reload} />}
      <p className="text-small text-muted-foreground">
        Calls are counted when each answer goes and written once a minute, kept 90 days. Teams read the API at /docs/api
      </p>
    </div>
  )
}

function ApiBody({ data, reload }: { data: ApiData; reload: () => Promise<void> }) {
  const [view, setView] = useState<ChartView>("chart")
  const [who, setWho] = useState<Who>("all")
  const days = data.usage?.days ?? []
  const today = lastDays(1)[0]
  const todayRow = days.find((d) => d.day === today)
  const total30 = days.reduce((s, d) => s + d.keyless + d.keyed, 0)
  const keyed30 = days.reduce((s, d) => s + d.keyed, 0)
  const activeKeys = data.keys.filter((k) => !k.revokedAt).length + data.envKeys.length
  const selfKeys = data.keys.filter((k) => !k.revokedAt && k.source === "self").length
  const payments = data.payments
  const x402Calls30 = data.usage?.clients.find((c) => c.client === "x402")?.calls ?? 0
  const paid30 = (payments?.summary?.keys.usdc30 ?? 0) + x402Calls30 * (payments?.perCall.priceUsdc ?? 0)
  const usd = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: value < 10 ? 3 : 2 })
  const callers = data.callers ?? null
  const liveHooks = data.webhooks.filter((w) => w.active)
  const failingHooks = liveHooks.filter((w) => w.failures > 0).length

  const perDay = useMemo(() => {
    const byDay = new Map(days.map((d) => [d.day, who === "keyless" ? d.keyless : who === "keyed" ? d.keyed : d.keyless + d.keyed]))
    return lastDays(30).map((day) => ({ key: day, label: shortDay(day), title: shortDay(day), value: byDay.get(day) ?? 0 }))
  }, [days, who])

  const names = useMemo(() => {
    const map = new Map<string, string>([
      ["keyless", "Without a key"],
      ["x402", "Paid per call (x402)"],
    ])
    for (const k of data.keys) map.set(k.id, k.name)
    for (const k of data.envKeys) map.set(k.id, `${k.name} (Render)`)
    return map
  }, [data.keys, data.envKeys])
  const callsOf = useMemo(() => new Map((data.usage?.clients ?? []).map((c) => [c.client, c])), [data.usage])

  return (
    <>
      <StatStrip label="The public API" className="md:grid-cols-4 2xl:grid-cols-7">
        <Stat
          label="Calls today"
          value={num((todayRow?.keyless ?? 0) + (todayRow?.keyed ?? 0))}
          sub={callers ? `${num(callers.outside.today)} from outside Hermes` : `${num(todayRow?.keyed ?? 0)} with a key`}
        />
        <Stat label="Calls, 30 days" value={num(total30)} sub={total30 ? `${Math.round((keyed30 / total30) * 100)}% with a key` : "None yet"} />
        <Stat
          label="Callers today"
          value={countOrDash(callers?.callers.today)}
          sub={callers && !callers.counting ? "Needs ADMIN_SECRET" : "Outside Hermes, each counted once"}
        />
        <Stat
          label="Callers, 30 days"
          value={countOrDash(callers?.callers.month)}
          sub={callers?.callers.week !== null && callers?.callers.week !== undefined ? `${num(callers.callers.week)} in 7 days` : "Outside Hermes"}
        />
        <Stat
          label="Keys"
          value={num(activeKeys)}
          sub={selfKeys ? `${num(selfKeys)} made on Docs` : `${data.limits.keyedDefault} a minute, ${data.limits.keyless} without one`}
        />
        <Stat
          label="Paid, 30 days"
          value={payments?.on ? `$${usd(paid30)}` : "Off"}
          sub={
            payments?.on
              ? `${num(payments.summary?.keys.paid30 ?? 0)} keys, ${num(x402Calls30)} calls by x402${
                  payments.summary?.keys.hermes30 ? `, plus ${num(payments.summary.keys.hermes30)} $HERMES for keys` : ""
                }`
              : "Set API_PAYMENTS_WALLET on Render"
          }
        />
        <Stat
          label="Webhooks"
          tone={failingHooks ? "warning" : undefined}
          value={num(liveHooks.length)}
          sub={!data.webhooksOn ? "Off: needs DATABASE_URL and ADMIN_SECRET" : failingHooks ? `${failingHooks} failing` : "Active"}
        />
      </StatStrip>

      <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]`}>
        <Panel
          title="Calls per day"
          note="Last 30 days"
          action={
            <>
              <WhoToggle value={who} onChange={setWho} />
              <ViewToggle value={view} onChange={setView} label="Calls per day" />
              <CsvButton
                name="api-calls"
                head={["Date", "Without a key", "With a key", "All"]}
                rows={() => [...days].sort((x, y) => x.day.localeCompare(y.day)).map((d) => [d.day, d.keyless, d.keyed, d.keyless + d.keyed])}
              />
            </>
          }
        >
          <ColumnChart
            data={perDay}
            view={view}
            format={(v) => `${num(v)} calls`}
            axisFormat={(v) => num(v)}
            label="Public API calls per day, last 30 days"
            tableHead={["Day", "Calls"]}
            empty="No calls in this range"
          />
        </Panel>
        <Panel title="By endpoint" note="Last 30 days">
          {data.usage?.endpoints.length ? (
            <RankedBars data={data.usage.endpoints.map((e) => ({ key: e.endpoint, label: e.endpoint.replace(/^GET /, ""), sub: e.endpoint.startsWith("GET ") ? undefined : e.endpoint.split(" ")[0], value: e.calls }))} format={(v) => num(v)} />
          ) : (
            <EmptyNote>No calls yet</EmptyNote>
          )}
        </Panel>
      </div>

      {callers && <CallerPanels callers={callers} names={names} />}
      <Keys data={data} reload={reload} callsOf={callsOf} />
      <Webhooks data={data} reload={reload} names={names} />
    </>
  )
}

function CallerPanels({ callers, names }: { callers: Callers; names: Map<string, string> }) {
  const [view, setView] = useState<ChartView>("chart")
  const [kind, setKind] = useState<KindFilter>("all")
  const since = callers.since ? `Counted since ${shortDay(callers.since)}` : "Counted from the next call"

  const perDay = useMemo(() => {
    const byDay = new Map(callers.days.map((d) => [d.day, d.callers ?? 0]))
    return lastDays(30).map((day) => ({ key: day, label: shortDay(day), title: shortDay(day), value: byDay.get(day) ?? 0 }))
  }, [callers.days])

  const byKind = useMemo(() => {
    const totals = new Map<SourceKind, number>()
    for (const source of callers.sources) totals.set(source.kind, (totals.get(source.kind) ?? 0) + source.calls)
    return (["site", "agent", "tool", "hermes"] as SourceKind[])
      .filter((k) => totals.get(k))
      .map((k) => ({ key: k, label: KIND_PLURAL[k], sub: k === "hermes" ? "badges and the status page" : undefined, value: totals.get(k) ?? 0 }))
  }, [callers.sources])

  const shown = callers.sources.filter((source) => kind === "all" || source.kind === kind)
  const keyNames = (source: CallerSource) => source.clients.map((c) => names.get(c.client) ?? c.client).join(", ")

  return (
    <>
      <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]`}>
        <Panel title="Callers per day" note={`Different callers outside Hermes. ${since}`} action={<ViewToggle value={view} onChange={setView} label="Callers per day" />}>
          {callers.counting ? (
            <ColumnChart
              data={perDay}
              view={view}
              format={(v) => `${num(v)} caller${v === 1 ? "" : "s"}`}
              axisFormat={(v) => num(v)}
              label="Different public API callers per day outside Hermes, last 30 days"
              tableHead={["Day", "Callers"]}
              empty="No callers in this range"
            />
          ) : (
            <EmptyNote>Callers are counted with a key from ADMIN_SECRET. Set it on Render</EmptyNote>
          )}
        </Panel>
        <Panel title="Calls by source" note={`Last 30 days. ${since}`}>
          {byKind.length ? <RankedBars data={byKind} format={(v) => num(v)} /> : <EmptyNote>No calls yet</EmptyNote>}
        </Panel>
      </div>

      <Panel
        title="Who calls"
        note="Each website by its domain, each AI agent by the name it gives, else the kind of client. Never an IP"
        action={
          // Five options run wider than a small phone's panel, so they scroll there instead of pushing the page wide
          <div className="max-w-full overflow-x-auto">
            <Segmented
              size="sm"
              label="Kind of caller"
              value={kind}
              onChange={setKind}
              options={[
                { value: "all", label: "All" },
                { value: "site", label: "Sites", title: "Websites" },
                { value: "agent", label: "Agents", title: "AI agents" },
                { value: "tool", label: "Clients", title: "curl, Python, browsers and other clients" },
                { value: "hermes", label: "Hermes", title: "Hermes's own pages and site server" },
              ]}
            />
          </div>
        }
      >
        {shown.length ? (
          <Table
            head={["Source", "Calls, 30 days", "Today", "Callers", "Key", "Top endpoint", "Last seen", "First seen"]}
            align={["left", "right", "right", "right", "left", "left", "left", "left"]}
          >
            {shown.map((source) => {
              const note = sourceNote(source)
              const top = source.endpoints[0]
              return (
                <tr key={source.id}>
                  <Td>
                    <span className="font-medium">{sourceName(source)}</span>
                    <span className="block text-micro text-muted-foreground">
                      {KIND_LABEL[source.kind]}
                      {note && ` · ${note}`}
                    </span>
                  </Td>
                  <Td className="text-right tabular-nums">{num(source.calls)}</Td>
                  <Td className="text-right tabular-nums">{num(source.today)}</Td>
                  <Td className="text-right tabular-nums">{countOrDash(source.callers)}</Td>
                  <Td className="max-w-[12rem] truncate">
                    <span title={keyNames(source)}>{keyNames(source)}</span>
                  </Td>
                  <Td className="text-muted-foreground">
                    {top ? (
                      <>
                        {top.endpoint.replace(/^GET /, "")}
                        {source.endpoints.length > 1 && <span> +{source.endpoints.length - 1}</span>}
                      </>
                    ) : (
                      "–"
                    )}
                  </Td>
                  <Td>{ago(source.lastSeen)}</Td>
                  <Td>{source.firstSeen ? shortDay(source.firstSeen.slice(0, 10)) : "–"}</Td>
                </tr>
              )
            })}
          </Table>
        ) : (
          <EmptyNote>{callers.sources.length ? "No callers of this kind in 30 days" : "No calls since counting began"}</EmptyNote>
        )}
      </Panel>
    </>
  )
}

function WhoToggle({ value, onChange }: { value: Who; onChange: (who: Who) => void }) {
  return (
    <Segmented
      size="sm"
      label="Whose calls"
      value={value}
      onChange={onChange}
      options={[
        { value: "all", label: "All", title: "Every call" },
        { value: "keyed", label: "Keys", title: "Calls with a key" },
        { value: "keyless", label: "No key", title: "Calls without a key" },
      ]}
    />
  )
}

function Keys({ data, reload, callsOf }: { data: ApiData; reload: () => Promise<void>; callsOf: Map<string, { calls: number; today: number }> }) {
  const owner = useCan("owner")
  const { busy, error, run } = useAdminAction()
  const confirm = useConfirm()
  const [name, setName] = useState("")
  const [perMinute, setPerMinute] = useState(String(data.limits.keyedDefault))
  const [made, setMade] = useState<{ name: string; key: string } | null>(null)
  const [copied, setCopied] = useState(false)

  async function create(event: FormEvent) {
    event.preventDefault()
    const result = await run<{ id: string; key: string; prefix: string }>("/api/keys", "POST", { name: name.trim(), perMinute: Number(perMinute) })
    if (result) {
      setMade({ name: name.trim(), key: result.key })
      setCopied(false)
      setName("")
      void reload()
    }
  }
  async function revoke(key: StoredKey) {
    const ok = await confirm({
      title: `Revoke ${key.name}'s key?`,
      body: "Its calls fall back to the keyless limit at once, and its webhooks stop.",
      action: "Revoke key",
      tone: "danger",
    })
    if (!ok) return
    if (await run(`/api/keys/${key.id}/revoke`, "POST")) await reload()
  }
  async function copy() {
    if (!made) return
    try {
      await navigator.clipboard.writeText(made.key)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  const rows = [
    ...data.envKeys.map((k) => ({
      kind: "env" as const,
      id: k.id,
      name: k.name,
      prefix: null,
      perMinute: k.perMinute,
      createdAt: null,
      createdBy: null,
      lastUsedAt: null,
      revokedAt: null,
      source: undefined,
      expiresAt: null,
      email: null,
      website: null,
      key: null,
    })),
    ...data.keys.map((k) => ({ kind: "admin" as const, ...k, key: k })),
  ]

  return (
    <Panel title="Keys" note="A key raises a team's limit and lets it register webhooks. Developers get one on /docs/api with a code to their email. Only a hash is stored">
      {error && <Notice tone="critical" className="mb-4">{error}</Notice>}
      {made && (
        <Notice tone="good" className="mb-4">
          <div className="flex flex-col gap-2">
            <span>
              {made.name}&apos;s key. Copy it now and send it to them privately: Hermes keeps only its hash, so it won&apos;t show again
            </span>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <code className="min-w-0 break-all rounded-tile bg-background/60 px-2 py-1 font-mono text-small select-all">{made.key}</code>
              <button type="button" onClick={() => void copy()} className="btn-frame pill-28 text-small">
                {copied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
              <button type="button" onClick={() => setMade(null)} className="btn-soft pill-28 text-small">
                Done
              </button>
            </div>
          </div>
        </Notice>
      )}
      {rows.length ? (
        <Table head={["Name", "Contact", "Key", "Limit", "Calls, 30 days", "Today", "Last used", "Made", ""]} align={["left", "left", "left", "right", "right", "right", "left", "left", "right"]}>
          {rows.map((row) => {
            const calls = callsOf.get(row.id)
            return (
              <tr key={row.id}>
                <Td>
                  <span className="font-medium">{row.name}</span>
                  {row.kind === "env" && <span className="ml-1.5 text-micro text-muted-foreground">PUBLIC_API_KEYS on Render</span>}
                  {row.kind === "admin" && (
                    <span className="block text-micro text-muted-foreground">
                      {row.source === "paid"
                        ? `Paid in USDC${row.expiresAt ? `, ${new Date(row.expiresAt).getTime() > Date.now() ? "until" : "lapsed"} ${dateTime(row.expiresAt)}` : ""}`
                        : row.source === "self"
                          ? "Made on Docs"
                          : `Made here${row.createdBy ? ` by ${row.createdBy}` : ""}`}
                    </span>
                  )}
                </Td>
                <Td>
                  {row.kind === "admin" && (row.email || row.website) ? (
                    <>
                      {row.email && (
                        <a href={`mailto:${row.email}`} className="font-medium underline-offset-2 hover:underline">
                          {row.email}
                        </a>
                      )}
                      {row.website && <span className="block text-micro text-muted-foreground">{row.website}</span>}
                    </>
                  ) : (
                    <span className="text-muted-foreground">–</span>
                  )}
                </Td>
                <Td className="font-mono text-small text-muted-foreground">{row.prefix ? `${row.prefix}…` : "–"}</Td>
                <Td className="text-right tabular-nums">{num(row.perMinute)}/min</Td>
                <Td className="text-right tabular-nums">{num(calls?.calls ?? 0)}</Td>
                <Td className="text-right tabular-nums">{num(calls?.today ?? 0)}</Td>
                <Td>{row.kind === "admin" ? ago(row.lastUsedAt) : "–"}</Td>
                <Td>{row.createdAt ? dateTime(row.createdAt) : "–"}</Td>
                <Td className="text-right">
                  {row.revokedAt ? (
                    <Badge tone="info" icon="off">
                      Revoked
                    </Badge>
                  ) : row.kind === "env" ? (
                    <span className="text-small text-muted-foreground">Remove on Render</span>
                  ) : (
                    owner && (
                      <button type="button" disabled={busy} onClick={() => void revoke(row.key!)} className="btn-frame pill-28 text-small">
                        Revoke
                      </button>
                    )
                  )}
                </Td>
              </tr>
            )
          })}
        </Table>
      ) : (
        <EmptyNote>No keys yet. Every team reads the API at {data.limits.keyless} calls a minute without one</EmptyNote>
      )}

      {owner ? (
        <form onSubmit={(e) => void create(e)} className="mt-5 grid gap-4 rounded-field bg-plate p-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] md:items-end">
          <Field label="Team or app" hint="Shown here and in the audit log, never to the team">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required minLength={2} className={inputClass} placeholder="Acme Lend" />
          </Field>
          <Field label="Calls a minute" hint="60 to 6,000">
            <input value={perMinute} onChange={(e) => setPerMinute(e.target.value.replace(/\D/g, ""))} inputMode="numeric" required className={inputClass} />
          </Field>
          <button type="submit" disabled={busy || name.trim().length < 2} className="btn-primary md:mb-6">
            Make a key
          </button>
        </form>
      ) : (
        <RoleNote min="owner" />
      )}
    </Panel>
  )
}

function Webhooks({ data, reload, names }: { data: ApiData; reload: () => Promise<void>; names: Map<string, string> }) {
  const owner = useCan("owner")
  const { busy, error, run } = useAdminAction()
  const confirm = useConfirm()

  async function remove(hook: Webhook) {
    const ok = await confirm({
      title: `Delete this webhook of ${names.get(hook.client) ?? hook.client}?`,
      body: "It stops at once. The key that made it can register a new one.",
      action: "Delete webhook",
      tone: "danger",
    })
    if (!ok) return
    if (await run(`/api/webhooks/${hook.id}`, "DELETE")) await reload()
  }

  return (
    <Panel
      title="Webhooks"
      note={`What keys asked Hermes to post to, checked every 10 minutes. ${data.events.length} events: ${data.events.join(", ")}`}
    >
      {error && <Notice tone="critical" className="mb-4">{error}</Notice>}
      {data.webhooks.length ? (
        <Table head={["Key", "Address", "Follows", "Sent, 30 days", "Last try", "State", ""]} align={["left", "left", "left", "right", "left", "left", "right"]}>
          {data.webhooks.map((hook) => (
            <tr key={hook.id}>
              <Td className="font-medium">{names.get(hook.client) ?? hook.client}</Td>
              <Td className="max-w-[18rem] truncate text-muted-foreground">
                <span title={hook.url}>{hook.url}</span>
              </Td>
              <Td>
                {hook.events.length === data.events.length ? "Every event" : `${hook.events.length} events`}, {hook.routes ? `${hook.routes.length} route${hook.routes.length === 1 ? "" : "s"}` : "every route"}
              </Td>
              <Td className="text-right tabular-nums">
                {num(hook.sent30)}
                {hook.failed30 > 0 && <span className="text-muted-foreground"> · {num(hook.failed30)} failed</span>}
              </Td>
              <Td>
                {hook.lastAttemptAt ? (
                  <>
                    {ago(hook.lastAttemptAt)}
                    {hook.lastStatus !== null && <span className="text-muted-foreground"> · {hook.lastStatus}</span>}
                  </>
                ) : (
                  "Not yet"
                )}
              </Td>
              <Td>
                {!hook.active ? (
                  <Badge tone="info" icon="off">
                    {hook.disabledReason ?? "Off"}
                  </Badge>
                ) : hook.failures > 0 ? (
                  <Badge tone="warning">{hook.failures} failed in a row</Badge>
                ) : (
                  <Badge tone="good">Active</Badge>
                )}
              </Td>
              <Td className="text-right">
                {owner && (
                  <button type="button" disabled={busy} onClick={() => void remove(hook)} className="btn-frame pill-28 text-small">
                    Delete
                  </button>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      ) : (
        <EmptyNote>No webhooks yet. A team with a key registers one with POST /v1/webhooks</EmptyNote>
      )}
      <p className="mt-4 text-small text-muted-foreground">
        HTTPS only, never to a private address, each post signed with the webhook&apos;s own secret. 50 failures in a row turn one off, and a test ping from its key turns it back on
      </p>
    </Panel>
  )
}
