"use client"

import { Landmark } from "lucide-react"
import { ErrorNote, GUTTER, PageHeader, Panel, useAdminData } from "../ui"
import { RerouteHistory, routeNamer, type UsageData } from "./usage"

// The vault (Autopilot) isn't built: no Hermes program holds funds today. This page shows what is real now (the
// Reroutes users signed) and names what will fill it, with no stand-in numbers.
const LATER = [
  { title: "Vault TVL", text: "What the vault holds, read from the Hermes program's accounts on chain" },
  { title: "Strategy allocations", text: "How the vault splits its funds across routes, and the caps on each" },
  { title: "Pending proposals", text: "Rebalances the vault wants to make, from the same signals as alerts, before they run" },
  { title: "Timelock", text: "Program upgrades and strategy changes wait 24 to 48 hours in public before they take effect" },
]

export function VaultPage() {
  const { data, error } = useAdminData<UsageData>("/usage?days=90")
  const name = routeNamer(data?.routes ?? [])

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Vault" note="Autopilot's vault, once it exists" />
      <div className={`flex flex-col ${GUTTER}`}>
        <Panel>
          <div className="flex items-start gap-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-[6px] bg-secondary text-muted-foreground">
              <Landmark className="size-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-lead font-semibold">The vault isn't built yet</h2>
              <p className="mt-1 max-w-[680px] text-small text-muted-foreground">
                Today no Hermes program holds funds: every deposit and Reroute is signed by the user's own wallet. The vault needs a Hermes program, an outside
                security review and caps before real funds go in. Until then this page shows only the Reroutes people signed.
              </p>
            </div>
          </div>
        </Panel>
        <ul className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} md:grid-cols-2 xl:grid-cols-4`}>
          {LATER.map((item) => (
            <li key={item.title} className="flex flex-col rounded-[8px] border border-dashed border-hairline p-5">
              <span className="text-small text-muted-foreground">With the vault</span>
              <span className="mt-2 text-lead font-semibold">{item.title}</span>
              <p className="mt-1 text-small text-muted-foreground">{item.text}</p>
            </li>
          ))}
        </ul>
        <ErrorNote error={error} />
        {data && <RerouteHistory days={data.days} name={name} />}
      </div>
    </div>
  )
}
