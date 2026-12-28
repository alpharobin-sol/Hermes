"use client"

import { Fragment, useEffect, useState } from "react"
import type { AdminRoute, Caps, GlobalControls, RouteControl, RouteStatus, Stamped } from "@/lib/admin/api"
import { num, pct } from "@/lib/admin/format"
import { cn } from "@/lib/utils"
import { controlsChanged } from "../admin-shell"
import { Badge, ErrorNote, Field, GUTTER, inputClass, Notice, PageHeader, Panel, RoleNote, RouteName, Segmented, Stat, StatStrip, Switch, Table, Td, Updated, useAdminAction, useAdminData, useCan } from "../ui"

const STATUS_TONE = { live: "good", paused: "warning", delisted: "critical" } as const
const STATUS_LABEL = { live: "Live", paused: "Paused", delisted: "Delisted" } as const
const STATUS_ICON = { live: "done", paused: "paused", delisted: "off" } as const

export function statusBadge(status: RouteStatus) {
  return (
    <Badge tone={STATUS_TONE[status]} icon={STATUS_ICON[status]}>
      {STATUS_LABEL[status]}
    </Badge>
  )
}

export function RoutesPage() {
  const routes = useAdminData<{ routes: AdminRoute[]; betaCapDefaults: Caps }>("/routes", 60_000)
  const controls = useAdminData<Stamped<GlobalControls> & { betaCapDefaults: Caps }>("/controls")
  const [open, setOpen] = useState<string | null>(null)

  const list = routes.data?.routes ?? []
  const listed = list.filter((r) => r.stage && r.control.value.status !== "delisted")
  const count = (status: RouteStatus) => list.filter((r) => r.stage && r.control.value.status === status).length
  const hidden = list.filter((r) => r.stage && (r.suspect || r.control.value.excludeTopRated)).length

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Routes" note="Status, caps and Top rated for each route. Live without a deploy" />

      {routes.data && (
        <StatStrip label="Routes by status" className="md:grid-cols-4">
          <Stat label="Live" value={`${count("live")} of ${listed.length}`} meter={{ value: count("live"), of: listed.length }} />
          <Stat label="Paused" tone={count("paused") ? "warning" : undefined} value={count("paused")} sub="No new deposits" />
          <Stat label="Delisted" value={count("delisted")} sub="Off the site, withdrawals open" />
          <Stat label="Held out" tone={hidden ? "warning" : undefined} value={hidden} sub="Kept out of Top rated or rate hidden" />
        </StatStrip>
      )}

      <div className={`flex flex-col ${GUTTER}`}>
        <Panel title="Every route" note="Paused: no new deposits. Delisted: off the site too. Withdrawals never stop">
          <ErrorNote error={routes.error} />
          {routes.data && (
            <>
          <Table head={["Route", "Stage", "Status", "Top rated", "Safety", "APY", "Cap", ""]}>
            {routes.data.routes.map((r) => (
              <Fragment key={r.id}>
                <tr className={cn(open === r.id && "bg-plate")}>
                  <Td>
                    <RouteName id={r.id} name={r.name} token={r.token} sub={`${r.receipt ? `${r.receipt} · ` : ""}${r.category === "lending" ? "Lending" : "Liquid staking"}`} />
                  </Td>
                  <Td>{r.stage === "live" ? "Live" : r.stage === "beta" ? "Beta" : <span className="text-muted-foreground">View only</span>}</Td>
                  <Td>
                    <div className="flex flex-col items-start gap-1">
                      {statusBadge(r.control.value.status)}
                      {r.suspect && <Badge tone="critical">Rate hidden</Badge>}
                      {!r.route && !r.suspect && r.control.value.status !== "delisted" && <Badge tone="warning">No rate</Badge>}
                    </div>
                  </Td>
                  <Td>
                    {r.control.value.excludeTopRated ? <Badge tone="warning">Kept out</Badge> : r.route?.topRated ? <Badge tone="good">Yes</Badge> : <span className="text-muted-foreground">No</span>}
                  </Td>
                  <Td className="tabular-nums">
                    {r.route?.safety ? r.route.safety.score : "–"}
                    {r.control.value.incident && <span className="ml-1.5 text-micro font-semibold text-destructive">Incident</span>}
                  </Td>
                  <Td className="tabular-nums">{r.route ? pct(r.route.apy) : "–"}</Td>
                  <Td className="tabular-nums">
                    {r.route?.depositCap != null ? `${num(r.route.depositCap, 2)} ${r.token}` : "–"}
                    {r.control.value.cap != null && <div className="text-micro text-muted-foreground">Own cap</div>}
                  </Td>
                  <Td className="text-right">
                    <button type="button" onClick={() => setOpen(open === r.id ? null : r.id)} className="btn-frame pill-32 text-small" aria-expanded={open === r.id}>
                      {open === r.id ? "Close" : "Edit"}
                    </button>
                  </Td>
                </tr>
                {open === r.id && (
                  <tr>
                    <Td colSpan={8} className="whitespace-normal bg-plate px-4">
                      <RouteEditor route={r} onSaved={() => void routes.reload()} onClose={() => setOpen(null)} />
                    </Td>
                  </tr>
                )}
              </Fragment>
            ))}
          </Table>
              <p className="mt-4 text-small text-muted-foreground">
                Adding a route or a program address goes through code and the integration gate (docs/INTEGRATIONS.md). Every change here is in the audit log.
              </p>
            </>
          )}
        </Panel>

        {controls.data && <BetaCaps data={controls.data} onSaved={() => { void controls.reload(); void routes.reload() }} />}
      </div>
    </div>
  )
}

function RouteEditor({ route, onSaved, onClose }: { route: AdminRoute; onSaved: () => void; onClose: () => void }) {
  const control = route.control.value
  const [draft, setDraft] = useState<RouteControl>(control)
  const [cap, setCap] = useState(control.cap == null ? "" : String(control.cap))
  const { busy, error, run } = useAdminAction()
  const operator = useCan("operator")
  const owner = useCan("owner")
  useEffect(() => setDraft(route.control.value), [route.control.value])

  const ownerOnly = draft.status === "delisted" || control.status === "delisted" || (cap.trim() === "" ? null : Number(cap)) !== control.cap
  const needsReason = draft.status !== "live"
  const capValue = cap.trim() === "" ? null : Number(cap)
  const invalid = (needsReason && (draft.reason ?? "").trim().length < 3) || (capValue !== null && !(capValue > 0))

  async function save() {
    const saved = await run(`/routes/${route.id}`, "PUT", {
      status: draft.status,
      reason: draft.status === "live" ? null : (draft.reason ?? "").trim(),
      excludeTopRated: draft.excludeTopRated,
      trustRate: draft.trustRate,
      cap: capValue,
    })
    if (saved) {
      onSaved()
      controlsChanged()
      onClose()
    }
  }

  return (
    <div className="flex flex-col gap-4 py-2">
      <div className="flex flex-wrap items-center gap-4">
        <Segmented<RouteStatus>
          label="Status"
          value={draft.status}
          onChange={(status) => setDraft({ ...draft, status })}
          disabled={!operator}
          options={[
            { value: "live", label: "Live" },
            { value: "paused", label: "Paused" },
            { value: "delisted", label: "Delisted" },
          ]}
        />
        <Updated at={route.control.updatedAt} by={route.control.updatedBy} />
      </div>
      {needsReason && (
        <Field label="Reason users see" hint={draft.status === "paused" ? "Shown on the route in place of the deposit button." : "Shown in Portfolio to people who still hold it."}>
          <input
            className={inputClass}
            maxLength={240}
            value={draft.reason ?? ""}
            placeholder={draft.status === "paused" ? "Paused while we check a report about the protocol" : "Delisted after the April 2026 exploit"}
            onChange={(event) => setDraft({ ...draft, reason: event.target.value })}
          />
        </Field>
      )}
      <div className="grid gap-x-8 gap-y-5 md:grid-cols-3">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-small font-semibold">Keep out of Top rated</div>
            <div className="text-small text-muted-foreground">Whatever it scores. For a report the data hasn't caught yet.</div>
          </div>
          <Switch checked={draft.excludeTopRated} onChange={(v) => setDraft({ ...draft, excludeTopRated: v })} label="Keep out of Top rated" disabled={!operator} />
        </div>
        <Field label={`Cap per deposit (${route.token})`} hint="Blank: the token's cap, if any. Only lowers it.">
          <input className={inputClass} inputMode="decimal" value={cap} placeholder="No own cap" onChange={(event) => setCap(event.target.value.replace(/[^\d.]/g, ""))} disabled={!owner} />
        </Field>
        {(route.suspect || control.trustRate) && (
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-small font-semibold">Trust this rate</div>
              <div className="text-small text-muted-foreground">
                {route.suspect ? `Hidden: ${route.suspect.why}. Show it anyway if you checked it in the protocol's app.` : "Shown even when it looks like an outlier."}
              </div>
            </div>
            <Switch checked={draft.trustRate} onChange={(v) => setDraft({ ...draft, trustRate: v })} label="Trust this rate" disabled={!operator} />
          </div>
        )}
      </div>
      {ownerOnly && !owner && <Notice tone="warning">Delisting, relisting and caps need the owner role.</Notice>}
      {error && <Notice tone="critical">{error}</Notice>}
      <div className="flex items-center gap-3">
        <button type="button" disabled={busy || invalid || !operator || (ownerOnly && !owner)} onClick={() => void save()} className="btn-teal text-body">
          {busy ? "Saving" : "Save"}
        </button>
        <button type="button" onClick={onClose} className="text-small text-muted-foreground transition-colors duration-150 hover:text-foreground">
          Cancel
        </button>
      </div>
      <RoleNote min="operator" />
    </div>
  )
}

const asText = (caps: Caps) => ({ SOL: String(caps.SOL ?? ""), USDC: String(caps.USDC ?? ""), USDT: String(caps.USDT ?? "") })
const capText = (cap: number | null, token: string) => (cap === null ? `no ${token} cap` : `${num(cap)} ${token}`)

function BetaCaps({ data, onSaved }: { data: Stamped<GlobalControls> & { betaCapDefaults: Caps }; onSaved: () => void }) {
  const current = data.value.betaCaps
  const defaults = data.betaCapDefaults
  const [caps, setCaps] = useState(() => asText(current ?? defaults))
  const { busy, error, run } = useAdminAction()
  const owner = useCan("owner")
  const parse = (text: string) => (text.trim() === "" ? null : Number(text))
  const parsed = { SOL: parse(caps.SOL), USDC: parse(caps.USDC), USDT: parse(caps.USDT) }
  const valid = Object.values(parsed).every((v) => v === null || v > 0)

  async function save(next: Caps | null) {
    if (await run("/controls/caps", "PUT", { caps: next })) {
      if (!next) setCaps(asText(defaults))
      onSaved()
    }
  }

  return (
    <Panel
      title="Cap per deposit"
      note={current ? "Set here, in place of the defaults in code" : `The defaults in code: ${capText(defaults.SOL, "SOL")}, ${capText(defaults.USDC, "USDC")}`}
      action={<Updated at={data.updatedAt} by={data.updatedBy} />}
    >
      <div className="flex flex-wrap items-end gap-4">
        {/* USDT keeps its stored cap, unshown: Hermes offers no USDT route (registry/routes.ts) */}
        {(["SOL", "USDC"] as const).map((token) => (
          <Field key={token} label={token} className="w-36">
            <input
              className={inputClass}
              inputMode="decimal"
              value={caps[token]}
              placeholder="No cap"
              disabled={!owner}
              onChange={(event) => setCaps({ ...caps, [token]: event.target.value.replace(/[^\d.]/g, "") })}
            />
          </Field>
        ))}
        <button type="button" disabled={!owner || busy || !valid} onClick={() => void save(parsed)} className="btn-frame text-body">
          Save caps
        </button>
        {current && (
          <button type="button" disabled={!owner || busy} onClick={() => void save(null)} className="h-10 text-small text-muted-foreground hover:text-foreground">
            Back to the defaults
          </button>
        )}
      </div>
      <p className="mt-3 text-small text-muted-foreground">Blank: no cap. Applies to every mainnet beta route. A route's own cap can only go lower. A split stays within one deposit's cap.</p>
      {error && <Notice tone="critical" className="mt-3">{error}</Notice>}
      <RoleNote min="owner" />
    </Panel>
  )
}
