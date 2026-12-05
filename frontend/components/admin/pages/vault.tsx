"use client"

import { Landmark } from "lucide-react"
import { ErrorNote, PageHeader, Panel } from "../ui"
import { RerouteHistory, type UsageData } from "./usage"
import { useAdminData } from "../ui"

// The vault (Autopilot) isn't built: no Hermes program holds funds today. This page shows what is real now (the
// Reroutes users signed) and names what will fill it, with no stand-in numbers.
const LATER = [
  { title: "Vault TVL", text: "What the vault holds, read from the Hermes program's accounts on chain." },
  { title: "Strategy allocations", text: "How the vault splits its funds across routes, and the caps on each." },
  { title: "Pending proposals", text: "Rebalances the vault wants to make, from the same signals as alerts, before they run." },
  { title: "Timelock", text: "Program upgrades and strategy changes wait 24 to 48 hours in public before they take effect." },
]

export function VaultPage() {
  const { data, error } = useAdminData<UsageData>("/usage?days=90")
  const routeById = new Map((data?.routes ?? []).map((r) => [r.id, r]))
  const name = (id: string) => (routeById.get(id) ? `${routeById.get(id)!.name} ${routeById.get(id)!.token}` : id)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Autopilot" title="Vault" />
      <Panel>
        <div className="flex items-start gap-4">
          <span className="medallion">
            <Landmark className="size-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-display text-title font-bold">The vault isn't built yet</h2>
            <p className="mt-1 max-w-[640px] text-body text-muted-foreground">
              Today no Hermes program holds funds: every deposit and Reroute is signed by the user's own wallet. The vault needs a Hermes program, an outside
              security review and caps before real funds go in. Until then this page shows only the Reroutes people signed.
            </p>
          </div>
        </div>
        <ul className="mt-6 grid gap-4 md:grid-cols-2">
          {LATER.map((item) => (
            <li key={item.title} className="rounded-[4px] border border-dashed border-hairline p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-body font-semibold">{item.title}</span>
                <span className="label-caps">With the vault</span>
              </div>
              <p className="mt-1 text-small text-muted-foreground">{item.text}</p>
            </li>
          ))}
        </ul>
      </Panel>
      <ErrorNote error={error} />
      {data && <RerouteHistory days={data.days} name={name} />}
    </div>
  )
}
