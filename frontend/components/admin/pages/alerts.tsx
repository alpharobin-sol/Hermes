"use client"

import { cn } from "@/lib/utils"

import { useEffect, useState } from "react"
import type { AdminRoute } from "@/lib/admin/api"
import { ago, duration, num, shortDay } from "@/lib/admin/format"
import { Badge, EmptyNote, ErrorNote, Field, GUTTER, inputClass, LIST, Notice, PageHeader, Panel, RoleNote, RouteName, Segmented, Stat, StatStrip, Switch, Table, Td, useAdminAction, useAdminData, useCan } from "../ui"

type Channel = "push" | "email" | "telegram"
const CHANNEL_LABEL: Record<Channel, string> = { push: "Push", email: "Email", telegram: "Telegram" }
const KIND_LABEL: Record<string, string> = {
  "apy-drop": "APY drop",
  "better-route": "Better route",
  "exit-tight": "Reserve nearly all borrowed",
  "left-top-rated": "Left Top rated",
  depeg: "Depeg",
  outflow: "Outflow",
  "terms-change": "Terms changed",
  backing: "Backing check failed",
  "liquidity-drain": "Pools emptying",
  "value-jump": "Value jump",
  "value-fall": "Value fall",
  "fast-outflow": "Deposits running",
  collateral: "Collateral off its price",
  broadcast: "Broadcast",
  test: "Test",
}

interface AlertStats {
  on: Record<Channel, boolean>
  subscribers: { push: number; emailConfirmed: number; emailWaiting: number; telegramLinked: number; telegramWaiting: number }
  routes: { routeId: string; watching: number; holding: number }[]
  sent: { day: string; kind: string; channel: Channel; count: number }[]
  deliveries: { day: string; channel: Channel; kind: string; sent: number; failed: number; gone: number }[]
  firing: { routeId: string; name: string; kinds: string[] }[]
  check: { lastCheckAt: number | null; everyMs: number; checking: boolean }
}

export function AlertsPage() {
  const { data, error, reload } = useAdminData<AlertStats>("/alerts", 30_000)
  const routes = useAdminData<{ routes: AdminRoute[] }>("/routes")
  const byId = new Map((routes.data?.routes ?? []).map((r) => [r.id, r]))
  const routeCell = (id: string) => {
    const r = byId.get(id)
    return r ? <RouteName id={r.id} name={r.name} token={r.token} /> : <span className="font-medium">{id}</span>
  }
  const check = useAdminAction()
  const operator = useCan("operator")

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Alerts" note="Who follows what, what fired and what was delivered. Counts only">
        <button
          type="button"
          disabled={check.busy || !operator || !data}
          title="A failed send isn't marked sent, so the next check tries again while the signal still fires"
          onClick={async () => {
            if ((await check.run("/alerts/check-now", "POST")) !== null) void reload()
          }}
          className="btn-frame pill-36 text-small"
        >
          {check.busy ? "Checking" : "Run the check now"}
        </button>
      </PageHeader>
      <ErrorNote error={error} />
      {check.error && <Notice tone="critical">{check.error}</Notice>}
      {data && (
        <div className={`flex flex-col ${GUTTER}`}>
          <StatStrip label="Subscribers" className="md:grid-cols-4">
            <Stat label="Push devices" tone={data.on.push ? undefined : "warning"} value={num(data.subscribers.push)} sub={data.on.push ? "On" : "Off: no VAPID keys"} />
            <Stat
              label="Email addresses"
              tone={data.on.email ? undefined : "warning"}
              value={num(data.subscribers.emailConfirmed)}
              sub={data.on.email ? `${num(data.subscribers.emailWaiting)} waiting to confirm` : "Off: no Resend key"}
            />
            <Stat
              label="Telegram chats"
              tone={data.on.telegram ? undefined : "warning"}
              value={num(data.subscribers.telegramLinked)}
              sub={data.on.telegram ? `${num(data.subscribers.telegramWaiting)} links not opened` : "Off: no bot token"}
            />
            <Stat label="Last check" value={data.check.checking ? "Running" : ago(data.check.lastCheckAt)} sub={`Every ${duration(data.check.everyMs)}`} />
          </StatStrip>

          <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-2`}>
            <Panel title="Firing now" note="What the next check sends to anyone who hasn't heard it today">
              {data.firing.length ? (
                <ul className={cn("-my-3", LIST)}>
                  {data.firing.map((f) => (
                    <li key={f.routeId} className="flex flex-wrap items-center justify-between gap-2 py-3">
                      {routeCell(f.routeId)}
                      <span className="flex flex-wrap gap-1.5">
                        {f.kinds.map((k) => (
                          <Badge key={k} tone="warning">
                            {KIND_LABEL[k] ?? k}
                          </Badge>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="flex flex-col gap-2">
                  <Badge tone="good">Quiet</Badge>
                  <EmptyNote>No signal fires on the routes people follow</EmptyNote>
                </div>
              )}
            </Panel>

            <Panel title="Followers per route" note="Devices, addresses and chats watching a route or holding it">
              {data.routes.length ? (
                <Table head={["Route", "Watching", "Holding"]}>
                  {data.routes.map((r) => (
                    <tr key={r.routeId}>
                      <Td>{routeCell(r.routeId)}</Td>
                      <Td className="tabular-nums">{num(r.watching)}</Td>
                      <Td className="tabular-nums">{num(r.holding)}</Td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <EmptyNote>No one follows a route yet</EmptyNote>
              )}
            </Panel>
          </div>

          <Deliveries deliveries={data.deliveries} sent={data.sent} />

          <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-2`}>
            <TestSend on={data.on} />
            <Broadcast routes={routes.data?.routes ?? []} on={data.on} />
          </div>
          <p className="text-small text-muted-foreground">
            Hermes stores push endpoints, email addresses, Telegram chats and the route ids each one follows. Never a wallet
          </p>
        </div>
      )}
    </div>
  )
}

function Deliveries({ deliveries, sent }: { deliveries: AlertStats["deliveries"]; sent: AlertStats["sent"] }) {
  const byKind = new Map<string, number>()
  for (const row of sent) byKind.set(row.kind, (byKind.get(row.kind) ?? 0) + row.count)
  const days = [...new Set(deliveries.map((d) => d.day))].sort().reverse()
  const rows = days.flatMap((day) =>
    (["push", "email", "telegram"] as Channel[])
      .map((channel) => {
        const list = deliveries.filter((d) => d.day === day && d.channel === channel)
        if (!list.length) return null
        return {
          day,
          channel,
          sent: list.reduce((s, d) => s + d.sent, 0),
          failed: list.reduce((s, d) => s + d.failed, 0),
          gone: list.reduce((s, d) => s + d.gone, 0),
        }
      })
      .filter((r): r is NonNullable<typeof r> => !!r)
  )

  return (
    <Panel title="Deliveries" note="Last 30 days. Gone: the browser dropped its subscription or the chat blocked Tala, so Hermes forgot it">
      <div className="mb-5 flex flex-wrap gap-2">
        {[...byKind.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([kind, count]) => (
            <span key={kind} className="pill pill-28 gap-1.5 bg-plate text-small">
              {KIND_LABEL[kind] ?? kind} <span className="font-semibold tabular-nums">{num(count)}</span>
            </span>
          ))}
        {byKind.size === 0 && <EmptyNote>No alert sent in the last 30 days</EmptyNote>}
      </div>
      {rows.length > 0 && (
        <Table head={["Day", "Channel", "Sent", "Failed", "Gone"]}>
          {rows.map((r) => (
            <tr key={`${r.day}-${r.channel}`}>
              <Td>{shortDay(r.day)}</Td>
              <Td>{CHANNEL_LABEL[r.channel]}</Td>
              <Td className="tabular-nums">{num(r.sent)}</Td>
              <Td className="tabular-nums">{r.failed ? <Badge tone="critical">{num(r.failed)}</Badge> : "0"}</Td>
              <Td className="tabular-nums">{num(r.gone)}</Td>
            </tr>
          ))}
        </Table>
      )}
    </Panel>
  )
}

function TestSend({ on }: { on: AlertStats["on"] }) {
  const [channel, setChannel] = useState<"email" | "telegram">(on.email ? "email" : "telegram")
  const [to, setTo] = useState("")
  const [result, setResult] = useState<string | null>(null)
  const { busy, error, run } = useAdminAction()
  const operator = useCan("operator")
  const ready = on[channel]

  async function send() {
    setResult(null)
    const answer = await run<{ result: "sent" | "failed" | "off" }>("/alerts/test", "POST", { channel, to: to.trim() })
    if (answer) setResult(answer.result === "sent" ? "Sent. Check that it arrived." : answer.result === "off" ? "That channel is off on the API." : "It didn't go out. Check the address or chat id.")
  }

  return (
    <Panel title="Test send" note="One test alert to an address or a Telegram chat. Only that a test went out is logged, not where">
      <Segmented
        label="Channel"
        value={channel}
        onChange={(c) => {
          setChannel(c)
          setResult(null)
        }}
        options={[
          { value: "email", label: "Email" },
          { value: "telegram", label: "Telegram" },
        ]}
      />
      <Field label={channel === "email" ? "Email address" : "Telegram chat id"} className="mt-4" hint={channel === "telegram" ? "Send /start to Tala in a private chat. Your chat id is your Telegram user id." : undefined}>
        <input className={inputClass} value={to} onChange={(e) => setTo(e.target.value)} placeholder={channel === "email" ? "you@example.com" : "123456789"} disabled={!operator || !ready} />
      </Field>
      {!ready && <Notice tone="warning" className="mt-3">{channel === "email" ? "Email is off: set RESEND_API_KEY on the API." : "Telegram is off: set TELEGRAM_BOT_TOKEN on the API."}</Notice>}
      <button type="button" disabled={busy || !operator || !ready || to.trim().length < 3} onClick={() => void send()} className="btn-frame mt-4 text-body">
        {busy ? "Sending" : "Send a test"}
      </button>
      {result && <p className="mt-3 text-small">{result}</p>}
      {error && <Notice tone="critical" className="mt-3">{error}</Notice>}
      <RoleNote min="operator" />
    </Panel>
  )
}

function Broadcast({ routes, on }: { routes: AdminRoute[]; on: AlertStats["on"] }) {
  const [routeId, setRouteId] = useState<string>("")
  const [title, setTitle] = useState("")
  const [body, setBody] = useState("")
  const [channels, setChannels] = useState<Record<Channel, boolean>>({ push: on.push, email: on.email, telegram: on.telegram })
  const [confirm, setConfirm] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const reach = useAdminData<Record<Channel, number>>(`/alerts/reach${routeId ? `?route=${encodeURIComponent(routeId)}` : ""}`)
  const { busy, error, run } = useAdminAction()
  const owner = useCan("owner")
  useEffect(() => setConfirm(false), [routeId, title, body, channels])

  const picked = (Object.keys(channels) as Channel[]).filter((c) => channels[c] && on[c])
  const total = reach.data ? picked.reduce((s, c) => s + reach.data![c], 0) : 0
  const valid = title.trim().length >= 3 && body.trim().length >= 3 && picked.length > 0

  async function send() {
    const answer = await run<Record<Channel, { sent: number; failed: number }>>("/alerts/broadcast", "POST", {
      routeId: routeId || null,
      title: title.trim(),
      body: body.trim(),
      channels: picked,
    })
    if (answer) {
      const sent = picked.reduce((s, c) => s + answer[c].sent, 0)
      const failed = picked.reduce((s, c) => s + answer[c].failed, 0)
      setResult(`Sent to ${num(sent)}${failed ? `, ${num(failed)} failed` : ""}.`)
      setConfirm(false)
    }
  }

  return (
    <Panel title="Broadcast" note="One message to everyone following a route, or everyone with alerts on. Owner only">
      <div className="flex flex-col gap-4">
        <Field label="Who">
          <select className={inputClass} value={routeId} onChange={(e) => setRouteId(e.target.value)} disabled={!owner}>
            <option value="">Everyone with alerts on</option>
            {routes
              .filter((r) => r.stage)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  Following {r.name} {r.token}
                </option>
              ))}
          </select>
        </Field>
        <Field label="Title" hint={`${title.length} of 80`}>
          <input className={inputClass} maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Kamino under investigation" disabled={!owner} />
        </Field>
        <Field label="Message" hint={`${body.length} of 400`}>
          <textarea
            className={`${inputClass} h-24 py-2`}
            maxLength={400}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Kamino is looking into a report. Hermes paused new Kamino deposits while it checks. Your funds stay in your Kamino account and you can withdraw any time."
            disabled={!owner}
          />
        </Field>
        <div className="flex flex-wrap gap-4">
          {(["push", "email", "telegram"] as Channel[]).map((c) => (
            <span key={c} className="flex items-center gap-2 text-small">
              <Switch checked={channels[c] && on[c]} onChange={(v) => setChannels({ ...channels, [c]: v })} label={CHANNEL_LABEL[c]} disabled={!owner || !on[c]} />
              {CHANNEL_LABEL[c]}
              <span className="text-muted-foreground tabular-nums">{reach.data ? num(reach.data[c]) : "–"}</span>
            </span>
          ))}
        </div>
      </div>
      {result && <p className="mt-4 text-small">{result}</p>}
      {error && <Notice tone="critical" className="mt-3">{error}</Notice>}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        {confirm ? (
          <>
            <button type="button" disabled={busy || !valid || !owner} onClick={() => void send()} className="btn-primary text-body">
              {busy ? "Sending" : `Send to ${num(total)}`}
            </button>
            <button type="button" onClick={() => setConfirm(false)} className="text-small text-muted-foreground transition-colors duration-150 hover:text-foreground">
              Cancel
            </button>
          </>
        ) : (
          <button type="button" disabled={!valid || !owner || total === 0} onClick={() => setConfirm(true)} className="btn-frame text-body">
            Review and send
          </button>
        )}
        {reach.data && <span className="text-small text-muted-foreground">Reaches {num(total)} on the channels picked</span>}
      </div>
      <RoleNote min="owner" />
    </Panel>
  )
}
