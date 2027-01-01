"use client"

import { useEffect, useMemo, useState, type FormEvent } from "react"
import { Check, Copy, Download } from "lucide-react"
import { cn } from "@/lib/utils"
import { adminDownload } from "@/lib/admin/api"
import { ago, dateTime, num, usd } from "@/lib/admin/format"
import { protocolName } from "@/lib/protocol-logos"
import { RankedBars } from "../charts"
import { ProtocolLabel } from "../insights-kit"
import { useConfirm } from "../confirm"
import {
  Badge,
  EmptyNote,
  ErrorNote,
  Facts,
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
  Switch,
  Table,
  Td,
  useAdminAction,
  useAdminData,
  useCan,
} from "../ui"

// Partners: protocols Hermes routes to that read the activity Hermes sends them through the partner API
// (/partner-api/v1, the private notes). No sign-in for partners: the owner makes the partner, picks its protocols,
// decides whether its answers carry wallet addresses and signatures, and issues its keys. Every change is audited.

interface Protocol {
  id: string
  name: string
  routed: boolean
}

interface PartnerKey {
  id: string
  name: string
  prefix: string
  perMinute: number
  createdAt: string
  createdBy: string | null
  revokedAt: string | null
  lastUsedAt: string | null
}

interface Partner {
  id: string
  name: string
  status: "active" | "suspended"
  walletLevel: boolean
  protocols: Protocol[]
  keys: PartnerKey[]
  usage30d: number
  lastExport: string | null
  createdAt: string
  createdBy: string | null
}

interface PartnersData {
  partners: Partner[]
  protocols: Protocol[]
  defaultPerMinute: number
}

interface Flow {
  usd: number
  protocolProgram: { legs: number; usd: number }
  marketPurchase?: { legs: number; usd: number }
  marketSale?: { legs: number; usd: number }
}

interface PartnerDetail {
  partner: Partner
  usage: { day: string; endpoint: string; calls: number }[]
  exports: { keyId: string; kind: string; rows: number; at: string }[]
  preview: {
    wallets: number
    returningWallets: number
    interactions: number
    routeOpens: number
    deposits: number
    withdrawals: number
    reroutesIn: number
    inflow: Flow
    outflow: Flow
    successRate: number | null
  } | null
}

export function PartnersPage() {
  const { data, error, reload } = useAdminData<PartnersData>("/partners", 60_000)
  const [picked, setPicked] = useState<string | null>(null)
  const partners = data?.partners ?? []
  const current = picked ?? partners[0]?.id ?? null

  useEffect(() => {
    if (picked && data && !data.partners.some((p) => p.id === picked)) setPicked(null)
  }, [data, picked])

  const activeKeys = partners.reduce((s, p) => s + p.keys.filter((k) => !k.revokedAt).length, 0)
  const calls = partners.reduce((s, p) => s + p.usage30d, 0)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Partners"
        note="Protocols Hermes routes to read what Hermes sends them, through a read-only API key. No sign-in: you make the partner and issue its key"
      />
      <ErrorNote error={error} />
      {data && (
        <>
          <StatStrip label="Partners" className="xl:grid-cols-4">
            <Stat label="Partners" value={num(partners.length)} sub={`${num(partners.filter((p) => p.status === "active").length)} active`} />
            <Stat label="Keys" value={num(activeKeys)} sub="Not revoked" />
            <Stat label="Calls, 30 days" value={num(calls)} sub="Every partner" />
            <Stat
              label="Wallet-level detail"
              value={num(partners.filter((p) => p.walletLevel).length)}
              sub="Partners that see addresses and signatures"
            />
          </StatStrip>

          <Panel
            title="Reports"
            note="Every protocol Hermes routes to, a partner or not, read the way a partner reads them. Daily: a row per day and protocol with deposits, Reroutes in, withdrawals and what each was worth. Transactions: every one that landed, with its wallet and signature. Users only, exact counts, days in UTC. Each download is in the audit log"
            action={<ReportExports />}
            bodyClassName="p-0 pb-5"
          >
            {null}
          </Panel>

          <div className={`grid grid-cols-1 ${GUTTER} xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]`}>
            <div className={`flex min-w-0 flex-col ${GUTTER}`}>
              <Panel title="Partners" note="Pick one to see its keys and what it reads">
                {partners.length ? (
                  <ul className="flex flex-col gap-1">
                    {partners.map((partner) => (
                      <li key={partner.id}>
                        <button
                          type="button"
                          onClick={() => setPicked(partner.id)}
                          aria-current={partner.id === current ? "true" : undefined}
                          className={cn(
                            // 24: the logo's 12 plus the 12px around it, so the picked row's curve and the logo's share a centre
                            "flex w-full min-w-0 items-center justify-between gap-3 rounded-card px-3 py-2.5 text-left transition-colors duration-150",
                            partner.id === current ? "bg-secondary" : "hover:bg-plate"
                          )}
                        >
                          <ProtocolLabel
                            id={partner.protocols[0]?.id ?? partner.id}
                            label={partner.name}
                            className="min-w-0"
                            sub={
                              partner.protocols.length === 0
                                ? "No protocols"
                                : partner.protocols.map((p) => p.name).join(", ") === partner.name
                                  ? undefined
                                  : partner.protocols.map((p) => p.name).join(", ")
                            }
                          />
                          <span className="flex shrink-0 items-center gap-2">
                            <span className="hidden text-small text-muted-foreground tabular-nums sm:inline">{num(partner.usage30d)} calls</span>
                            {partner.status === "suspended" ? (
                              <Badge tone="warning" icon="paused">
                                Suspended
                              </Badge>
                            ) : (
                              <Badge tone="good">Active</Badge>
                            )}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyNote>No partners yet. Make one below, then issue it a key</EmptyNote>
                )}
              </Panel>
              <NewPartner protocols={data.protocols} onMade={(id) => void reload().then(() => setPicked(id))} />
            </div>
            {current ? (
              <PartnerPanel key={current} id={current} protocols={data.protocols} defaultPerMinute={data.defaultPerMinute} onChange={reload} />
            ) : (
              <Panel title="A partner">
                <EmptyNote>Make a partner to issue its first key</EmptyNote>
              </Panel>
            )}
          </div>
        </>
      )}
      <p className="text-small text-muted-foreground">
        Partners read https://api.hermesagg.xyz/partner-api/v1 with their key, GET only. What it serves is at /docs/partner-api. Only a hash of each key is kept
      </p>
    </div>
  )
}

// Every protocol in the registry, and any id typed in for a protocol Hermes doesn't route to yet
// The two reports: Daily (a row per day, and per protocol when there are several) and Transactions (every one that
// landed). Every protocol Hermes routes to, or one partner's, read as a partner reads them: a Reroute out of the
// protocol is the withdrawal it starts with. An Excel workbook by default, or CSV. The period ends today, in UTC.
type Period = "7" | "30" | "90"
const PERIODS: { value: Period; label: string }[] = [
  { value: "7", label: "7D" },
  { value: "30", label: "30D" },
  { value: "90", label: "90D" },
]
type FileFormat = "xlsx" | "csv"
const FORMATS: { value: FileFormat; label: string }[] = [
  { value: "xlsx", label: "Excel" },
  { value: "csv", label: "CSV" },
]

function ReportExports({ partner }: { partner?: { id: string; name: string } }) {
  const [period, setPeriod] = useState<Period>("30")
  const [format, setFormat] = useState<FileFormat>("xlsx")
  const [busy, setBusy] = useState<"daily" | "transactions" | null>(null)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  async function download(kind: "daily" | "transactions") {
    const days = Number(period)
    const today = new Date().toISOString().slice(0, 10)
    const from = new Date(Date.parse(`${today}T00:00:00Z`) - (days - 1) * 86_400_000).toISOString().slice(0, 10)
    const slug = (partner?.name ?? "all-protocols").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
    const fallback = `hermes-${slug}-${kind}-${from}-to-${today}.${format}`
    const query = new URLSearchParams({ from, format })
    if (partner) query.set("partner", partner.id)
    setBusy(kind)
    setResult(null)
    try {
      const file = await adminDownload(`/partners/export/${kind}?${query}`, fallback)
      setResult({ ok: true, text: `${file.name} · ${num(file.rows)} ${file.rows === 1 ? "row" : "rows"}` })
    } catch (error) {
      setResult({ ok: false, text: error instanceof Error ? error.message : "Download failed" })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex max-w-full flex-col items-end gap-1.5">
      <div className="flex max-w-full flex-wrap items-center justify-end gap-2">
        <Segmented label="Report period" size="sm" value={period} options={PERIODS} onChange={setPeriod} disabled={busy !== null} />
        <Segmented label="File type" size="sm" value={format} options={FORMATS} onChange={setFormat} disabled={busy !== null} />
        {(["daily", "transactions"] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            disabled={busy !== null}
            onClick={() => void download(kind)}
            className="btn-frame pill-32 gap-1.5 text-small disabled:opacity-60"
          >
            <Download aria-hidden className="size-3.5" />
            <span>{busy === kind ? "Preparing" : kind === "daily" ? "Daily" : "Transactions"}</span>
          </button>
        ))}
      </div>
      {result && (
        <p role="status" className={cn("max-w-full text-right text-micro [overflow-wrap:anywhere]", result.ok ? "text-muted-foreground" : "text-destructive")}>
          {result.ok ? `Downloaded ${result.text}` : result.text}
        </p>
      )}
    </div>
  )
}

function ProtocolPicker({ protocols, value, onChange }: { protocols: Protocol[]; value: string[]; onChange: (ids: string[]) => void }) {
  const [other, setOther] = useState("")
  const extra = value.filter((id) => !protocols.some((p) => p.id === id))
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id])
  function add() {
    const id = other.trim().toLowerCase()
    if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(id) || value.includes(id)) return
    onChange([...value, id])
    setOther("")
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {[...protocols, ...extra.map((id) => ({ id, name: protocolName(id), routed: false }))].map((p) => (
          <button
            key={p.id}
            type="button"
            role="checkbox"
            aria-checked={value.includes(p.id)}
            onClick={() => toggle(p.id)}
            className={cn("pill pill-32 text-small transition-colors duration-150", value.includes(p.id) ? "bg-foreground text-background" : "bg-secondary text-foreground hover:bg-hairline")}
          >
            <span>{p.name}</span>
            {!p.routed && <span className={value.includes(p.id) ? "text-background/70" : "text-muted-foreground"}>not routed yet</span>}
          </button>
        ))}
      </div>
      <div className="flex min-w-0 gap-2">
        <input
          value={other}
          onChange={(e) => setOther(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              add()
            }
          }}
          maxLength={40}
          placeholder="Another protocol id, such as lulo"
          aria-label="Another protocol id"
          className={cn(inputClass, "min-w-0 flex-1")}
        />
        <button type="button" onClick={add} className="btn-soft pill-40 shrink-0 text-small">
          Add
        </button>
      </div>
    </div>
  )
}

function NewPartner({ protocols, onMade }: { protocols: Protocol[]; onMade: (id: string) => void }) {
  const owner = useCan("owner")
  const { busy, error, run } = useAdminAction()
  const [name, setName] = useState("")
  const [picked, setPicked] = useState<string[]>([])
  if (!owner)
    return (
      <Panel title="New partner">
        <RoleNote min="owner" />
      </Panel>
    )
  async function create(event: FormEvent) {
    event.preventDefault()
    const made = await run<{ id: string }>("/partners", "POST", { name: name.trim(), protocols: picked })
    if (made) {
      setName("")
      setPicked([])
      onMade(made.id)
    }
  }
  return (
    <Panel title="New partner" note="Its key reads only these protocols. A protocol Hermes doesn't route to yet reads nothing until a route for it is live">
      {error && <Notice tone="critical" className="mb-4">{error}</Notice>}
      <form onSubmit={(e) => void create(e)} className="flex flex-col gap-4">
        <Field label="Name" hint="The protocol's team, as you write to them">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required minLength={2} className={inputClass} placeholder="Lulo" />
        </Field>
        <div>
          <span className="label-caps">Protocols</span>
          <div className="mt-1.5">
            <ProtocolPicker protocols={protocols} value={picked} onChange={setPicked} />
          </div>
        </div>
        <button type="submit" disabled={busy || name.trim().length < 2 || !picked.length} className="btn-primary self-start">
          Make partner
        </button>
      </form>
    </Panel>
  )
}

function PartnerPanel({ id, protocols, defaultPerMinute, onChange }: { id: string; protocols: Protocol[]; defaultPerMinute: number; onChange: () => Promise<void> }) {
  const { data, error, reload } = useAdminData<PartnerDetail>(`/partners/${encodeURIComponent(id)}`, 60_000)
  const owner = useCan("owner")
  const { busy, error: actionError, run } = useAdminAction()
  const confirm = useConfirm()
  const [editing, setEditing] = useState<string[] | null>(null)
  const refresh = async () => {
    await Promise.all([reload(), onChange()])
  }

  const byEndpoint = useMemo(() => {
    const map = new Map<string, number>()
    for (const row of data?.usage ?? []) map.set(row.endpoint, (map.get(row.endpoint) ?? 0) + row.calls)
    return [...map.entries()].sort((a, b) => b[1] - a[1]).map(([endpoint, calls]) => ({ key: endpoint, label: `/${endpoint}`, value: calls }))
  }, [data])

  if (!data) return <Panel title="Partner">{error ? <ErrorNote error={error} /> : <EmptyNote>Loading</EmptyNote>}</Panel>
  const { partner, preview } = data

  async function setWalletLevel(on: boolean) {
    const ok = await confirm(
      on
        ? {
            title: `Turn on wallet-level detail for ${partner.name}?`,
            body: "Its answers and CSVs will carry the wallet address and signature of each transaction Hermes built into its protocols, and it can look a transaction up by signature.",
            action: "Turn on",
            tone: "sensitive",
          }
        : {
            title: `Turn off wallet-level detail for ${partner.name}?`,
            body: "Its answers stop carrying wallet addresses and signatures from its next request. Counts, volumes and assets stay.",
            action: "Turn off",
          }
    )
    if (!ok) return
    if (await run(`/partners/${partner.id}`, "PUT", { walletLevel: on })) await refresh()
  }
  async function setStatus(status: "active" | "suspended") {
    if (
      status === "suspended" &&
      !(await confirm({
        title: `Suspend ${partner.name}?`,
        body: "Every key it holds is refused from the next request, until you reactivate it.",
        action: "Suspend",
        tone: "danger",
      }))
    )
      return
    if (await run(`/partners/${partner.id}`, "PUT", { status })) await refresh()
  }
  async function saveProtocols() {
    if (!editing?.length) return
    if (await run(`/partners/${partner.id}/protocols`, "PUT", { protocols: editing })) {
      setEditing(null)
      await refresh()
    }
  }

  return (
    <div className={`flex min-w-0 flex-col ${GUTTER}`}>
      <Panel
        title={partner.name}
        note={`Made ${dateTime(partner.createdAt)}${partner.createdBy ? ` by ${partner.createdBy}` : ""}`}
        action={
          owner &&
          (partner.status === "active" ? (
            <button type="button" disabled={busy} onClick={() => void setStatus("suspended")} className="btn-frame pill-32 text-small">
              Suspend
            </button>
          ) : (
            <button type="button" disabled={busy} onClick={() => void setStatus("active")} className="btn-frame pill-32 text-small">
              Reactivate
            </button>
          ))
        }
      >
        {actionError && <Notice tone="critical" className="mb-4">{actionError}</Notice>}
        {partner.status === "suspended" && (
          <Notice tone="warning" className="mb-4">
            Suspended: every key of this partner is refused until you reactivate it
          </Notice>
        )}
        <div className="flex flex-col gap-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="label-caps">Protocols it reads</span>
              {owner && !editing && (
                <button type="button" onClick={() => setEditing(partner.protocols.map((p) => p.id))} className="btn-soft pill-28 text-small">
                  Change
                </button>
              )}
            </div>
            {editing ? (
              <div className="mt-2 flex flex-col gap-3">
                <ProtocolPicker protocols={protocols} value={editing} onChange={setEditing} />
                <div className="flex gap-2">
                  <button type="button" disabled={busy || !editing.length} onClick={() => void saveProtocols()} className="btn-frame pill-32 text-small">
                    Save protocols
                  </button>
                  <button type="button" onClick={() => setEditing(null)} className="btn-soft pill-32 text-small">
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
                {partner.protocols.map((p) => (
                  <li key={p.id}>
                    <ProtocolLabel id={p.id} sub={p.routed ? "Routed" : "Not routed yet: reads nothing until a route is live"} />
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex items-start justify-between gap-4 rounded-field bg-plate p-4">
            <div className="min-w-0">
              <span className="block font-medium">Wallet-level detail</span>
              <span className="mt-0.5 block text-small text-muted-foreground">
                {partner.walletLevel
                  ? "On: its transaction rows and CSVs carry each wallet address and signature, and it can look a transaction up by signature"
                  : "Off: it sees counts, volumes and assets, never a wallet address or a signature"}
              </span>
            </div>
            <Switch checked={partner.walletLevel} onChange={(on) => void setWalletLevel(on)} label="Wallet-level detail" disabled={!owner || busy} />
          </div>
        </div>
      </Panel>

      <Panel
        title="What its key reads"
        note="Last 30 days, the same answer its /overview gives. A Reroute out of its protocol reads as a withdrawal. The reports are its protocols alone, with exact counts"
        action={partner.protocols.length ? <ReportExports partner={{ id: partner.id, name: partner.name }} /> : undefined}
      >
        {preview ? (
          <Facts
            className="grid-cols-1 sm:grid-cols-2 xl:grid-cols-3"
            items={[
              { label: "Wallets", value: num(preview.wallets), sub: `${num(preview.returningWallets)} returning` },
              { label: "Deposits", value: num(preview.deposits), sub: `${num(preview.reroutesIn)} Reroutes in` },
              { label: "Withdrawals", value: num(preview.withdrawals) },
              {
                label: "In, verified",
                value: usd(preview.inflow.usd),
                sub: `${usd(preview.inflow.protocolProgram.usd)} through its program, ${usd(preview.inflow.marketPurchase?.usd ?? 0)} bought on the market`,
              },
              {
                label: "Out, verified",
                value: usd(preview.outflow.usd),
                sub: `${usd(preview.outflow.protocolProgram.usd)} through its program, ${usd(preview.outflow.marketSale?.usd ?? 0)} sold on the market`,
              },
              { label: "Interactions", value: num(preview.interactions), sub: `${num(preview.routeOpens)} route opens` },
            ]}
          />
        ) : (
          <EmptyNote>No protocols set</EmptyNote>
        )}
      </Panel>

      <Keys partner={partner} defaultPerMinute={defaultPerMinute} onChange={refresh} />

      <div className={`grid grid-cols-1 ${GUTTER} 2xl:grid-cols-2`}>
        <Panel title="Calls by endpoint" note="Last 30 days">
          {byEndpoint.length ? <RankedBars data={byEndpoint} format={(v) => num(v)} /> : <EmptyNote>No calls yet</EmptyNote>}
        </Panel>
        <Panel title="Exports" note="Every file its keys downloaded, also in the audit log">
          {data.exports.length ? (
            <Table head={["When", "What", "Rows"]} align={["left", "left", "right"]}>
              {data.exports.map((e, i) => (
                <tr key={`${e.at}-${i}`}>
                  <Td>{ago(e.at)}</Td>
                  <Td>/{e.kind}</Td>
                  <Td className="text-right tabular-nums">{num(e.rows)}</Td>
                </tr>
              ))}
            </Table>
          ) : (
            <EmptyNote>No CSVs yet</EmptyNote>
          )}
        </Panel>
      </div>
    </div>
  )
}

function Keys({ partner, defaultPerMinute, onChange }: { partner: Partner; defaultPerMinute: number; onChange: () => Promise<void> }) {
  const owner = useCan("owner")
  const { busy, error, run } = useAdminAction()
  const confirm = useConfirm()
  const [name, setName] = useState("Server")
  const [perMinute, setPerMinute] = useState(String(defaultPerMinute))
  const [made, setMade] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  async function create(event: FormEvent) {
    event.preventDefault()
    const result = await run<{ id: string; key: string; prefix: string }>(`/partners/${partner.id}/keys`, "POST", { name: name.trim(), perMinute: Number(perMinute) })
    if (result) {
      setMade(result.key)
      setCopied(false)
      void onChange()
    }
  }
  async function revoke(key: PartnerKey) {
    const ok = await confirm({
      title: `Revoke ${partner.name}'s key "${key.name}"?`,
      body: "It is refused from the next request. A revoked key can't be turned back on: make a new one instead.",
      action: "Revoke key",
      tone: "danger",
    })
    if (!ok) return
    if (await run(`/partners/${partner.id}/keys/${key.id}/revoke`, "POST")) await onChange()
  }
  async function copy() {
    if (!made) return
    try {
      await navigator.clipboard.writeText(made)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <Panel title="Keys" note="Send a key to the partner privately. It goes in Authorization: Bearer on every call">
      {error && <Notice tone="critical" className="mb-4">{error}</Notice>}
      {made && (
        <Notice tone="good" className="mb-4">
          <div className="flex flex-col gap-2">
            <span>{partner.name}&apos;s key. Copy it now: Hermes keeps only its hash, so it won&apos;t show again</span>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <code className="min-w-0 break-all rounded-tile bg-background/60 px-2 py-1 font-mono text-small select-all">{made}</code>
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
      {partner.keys.length ? (
        <Table head={["Name", "Key", "Limit", "Last used", "Made", ""]} align={["left", "left", "right", "left", "left", "right"]}>
          {partner.keys.map((key) => (
            <tr key={key.id}>
              <Td className="font-medium">{key.name}</Td>
              <Td className="font-mono text-small text-muted-foreground">{key.prefix}…</Td>
              <Td className="text-right tabular-nums">{num(key.perMinute)}/min</Td>
              <Td>{ago(key.lastUsedAt)}</Td>
              <Td>{dateTime(key.createdAt)}</Td>
              <Td className="text-right">
                {key.revokedAt ? (
                  <Badge tone="info" icon="off">
                    Revoked
                  </Badge>
                ) : (
                  owner && (
                    <button type="button" disabled={busy} onClick={() => void revoke(key)} className="btn-frame pill-28 text-small">
                      Revoke
                    </button>
                  )
                )}
              </Td>
            </tr>
          ))}
        </Table>
      ) : (
        <EmptyNote>No keys yet</EmptyNote>
      )}
      {owner ? (
        <form onSubmit={(e) => void create(e)} className="mt-5 grid gap-4 rounded-field bg-plate p-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] md:items-end">
          <Field label="Key name" hint="Where it runs, such as Server or Analytics">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required minLength={2} className={inputClass} />
          </Field>
          <Field label="Calls a minute" hint="10 to 600">
            <input value={perMinute} onChange={(e) => setPerMinute(e.target.value.replace(/\D/g, ""))} inputMode="numeric" required className={inputClass} />
          </Field>
          <button type="submit" disabled={busy || name.trim().length < 2 || partner.status !== "active"} className="btn-frame md:mb-6">
            Make a key
          </button>
        </form>
      ) : (
        <RoleNote min="owner" />
      )}
    </Panel>
  )
}
