"use client"

import { useEffect, useState } from "react"
import type { Banner, GlobalControls, Stamped } from "@/lib/admin/api"
import { BannerView } from "@/components/status-banner"
import { controlsChanged } from "../admin-shell"
import { Badge, ErrorNote, Field, GUTTER, inputClass, Notice, PageHeader, Panel, RoleNote, Segmented, Switch, Updated, useAdminAction, useAdminData, useCan } from "../ui"

export function ControlsPage() {
  const { data, error, reload } = useAdminData<Stamped<GlobalControls>>("/controls", 30_000)
  const saved = () => {
    void reload()
    controlsChanged()
  }
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Controls" note="Stop deposits, maintenance and the banner. Withdrawals never stop" />
      <ErrorNote error={error} />
      {data && (
        <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-2`}>
          <Emergency data={data} onSaved={saved} />
          <BannerEditor data={data} onSaved={saved} />
        </div>
      )}
    </div>
  )
}

function Emergency({ data, onSaved }: { data: Stamped<GlobalControls>; onSaved: () => void }) {
  const value = data.value
  const [paused, setPaused] = useState(value.depositsPaused)
  const [reason, setReason] = useState(value.pauseReason ?? "")
  const [maintenance, setMaintenance] = useState(value.maintenance)
  const [message, setMessage] = useState(value.maintenanceMessage ?? "")
  const { busy, error, run } = useAdminAction()
  const operator = useCan("operator")

  useEffect(() => {
    setPaused(value.depositsPaused)
    setReason(value.pauseReason ?? "")
    setMaintenance(value.maintenance)
    setMessage(value.maintenanceMessage ?? "")
  }, [value.depositsPaused, value.pauseReason, value.maintenance, value.maintenanceMessage])

  const changed = paused !== value.depositsPaused || maintenance !== value.maintenance || reason !== (value.pauseReason ?? "") || message !== (value.maintenanceMessage ?? "")
  const invalid = (paused && reason.trim().length < 3) || (maintenance && message.trim().length < 3)

  async function save() {
    if (await run("/controls/emergency", "PUT", { depositsPaused: paused, pauseReason: paused ? reason.trim() : null, maintenance, maintenanceMessage: maintenance ? message.trim() : null })) onSaved()
  }

  return (
    <Panel
      title="Stop deposits"
      note="Withdrawals stay open in every case, so no one is locked in"
      action={value.maintenance ? (
          <Badge tone="critical" icon="paused" pill>
            Maintenance on
          </Badge>
        ) : value.depositsPaused ? (
          <Badge tone="critical" icon="paused" pill>
            All deposits paused
          </Badge>
        ) : (
          <Badge tone="good" pill>
            Deposits open
          </Badge>
        )}
    >
      <div className="flex flex-col divide-y divide-row-line">
        <div className="pb-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-small font-semibold">Pause every deposit</div>
              <div className="text-small text-muted-foreground">Hermes builds no deposit, split or Reroute into a route. Rates and quotes still show.</div>
            </div>
            <Switch checked={paused} onChange={setPaused} label="Pause every deposit" disabled={!operator} />
          </div>
          {paused && (
            <Field label="Reason users see" className="mt-3">
              <input className={inputClass} maxLength={240} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Paused while we check a report about a protocol" />
            </Field>
          )}
        </div>
        <div className="pt-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-small font-semibold">Maintenance mode</div>
              <div className="text-small text-muted-foreground">Deposits and live quotes stop, and the app says so. For an upgrade or a broken source.</div>
            </div>
            <Switch checked={maintenance} onChange={setMaintenance} label="Maintenance mode" disabled={!operator} />
          </div>
          {maintenance && (
            <Field label="Message users see" className="mt-3">
              <input className={inputClass} maxLength={240} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Back by 14:00 UTC" />
            </Field>
          )}
        </div>
      </div>
      {changed && (
        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-row-line pt-5">
          <button type="button" disabled={busy || invalid || !operator} onClick={() => void save()} className="btn-frame border-destructive-line text-body">
            {busy ? "Saving" : paused || maintenance ? "Apply now" : "Open deposits again"}
          </button>
          <span className="text-small text-muted-foreground">Takes effect on the next request. The app reads it within a minute.</span>
        </div>
      )}
      {error && <Notice tone="critical" className="mt-3">{error}</Notice>}
      <RoleNote min="operator" />
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-small text-muted-foreground">
        <span>To pause one route, open it on the Routes page</span>
        <Updated at={data.updatedAt} by={data.updatedBy} />
      </div>
    </Panel>
  )
}

function BannerEditor({ data, onSaved }: { data: Stamped<GlobalControls>; onSaved: () => void }) {
  const current = data.value.banner
  const [draft, setDraft] = useState<Banner>(current ?? { level: "warning", message: "", link: null, linkLabel: null })
  const { busy, error, run } = useAdminAction()
  const operator = useCan("operator")
  useEffect(() => {
    if (current) setDraft(current)
  }, [current])

  const linkOk = !draft.link || draft.link.startsWith("/") || /^https:\/\//.test(draft.link)
  const valid = draft.message.trim().length >= 3 && linkOk

  async function publish() {
    if (await run("/controls/banner", "PUT", { level: draft.level, message: draft.message.trim(), link: draft.link?.trim() || null, linkLabel: draft.linkLabel?.trim() || null })) onSaved()
  }
  async function remove() {
    if (await run("/controls/banner", "DELETE")) {
      setDraft({ level: "warning", message: "", link: null, linkLabel: null })
      onSaved()
    }
  }

  return (
    <Panel title="Banner" note="One line under the header on the landing page and in the app" action={current ? (
          <Badge tone="warning" icon="progress" pill>
            Live now
          </Badge>
        ) : (
          <Badge tone="info" icon="off" pill>
            Off
          </Badge>
        )}>
      <div className="grid gap-4">
        <div>
          <Segmented<Banner["level"]>
          label="Level"
          value={draft.level}
          onChange={(level) => setDraft({ ...draft, level })}
          disabled={!operator}
          options={[
            { value: "info", label: "Info" },
            { value: "warning", label: "Warning" },
            { value: "critical", label: "Critical" },
          ]}
          />
        </div>
        <Field label="Message" hint={`${draft.message.length} of 280`}>
          <textarea
            className={`${inputClass} h-20 py-2`}
            maxLength={280}
            value={draft.message}
            disabled={!operator}
            onChange={(e) => setDraft({ ...draft, message: e.target.value })}
            placeholder="Kamino is looking into a report about one of its markets. Hermes paused Kamino deposits while it checks."
          />
        </Field>
        <div className="grid gap-4 md:grid-cols-[2fr_1fr]">
          <Field label="Link (optional)" hint={linkOk ? "https:// or a page on Hermes, like /docs" : "Starts with https:// or /"}>
            <input className={inputClass} value={draft.link ?? ""} disabled={!operator} onChange={(e) => setDraft({ ...draft, link: e.target.value || null })} placeholder="https://x.com/Hermes_agg/status/…" />
          </Field>
          <Field label="Link text">
            <input className={inputClass} maxLength={40} value={draft.linkLabel ?? ""} disabled={!operator || !draft.link} onChange={(e) => setDraft({ ...draft, linkLabel: e.target.value || null })} placeholder="Read more" />
          </Field>
        </div>
      </div>

      {draft.message.trim() && (
        <div className="mt-5">
          <div className="label-caps mb-2">Preview</div>
          <div className="overflow-hidden rounded-field border border-hairline">
            <BannerView level={draft.level} link={linkOk ? draft.link : null} linkLabel={draft.linkLabel}>
              {draft.message}
            </BannerView>
          </div>
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || !valid || !operator} onClick={() => void publish()} className="btn-primary text-body">
          {current ? "Update banner" : "Publish banner"}
        </button>
        {current && (
          <button type="button" disabled={busy || !operator} onClick={() => void remove()} className="btn-frame text-body">
            Take it down
          </button>
        )}
        <Updated at={data.updatedAt} by={data.updatedBy} />
      </div>
      {error && <Notice tone="critical" className="mt-3">{error}</Notice>}
      <RoleNote min="operator" />
      <p className="mt-5 text-small text-muted-foreground">To reach the people following a route by push, email or Telegram, send a broadcast from Alerts</p>
    </Panel>
  )
}
