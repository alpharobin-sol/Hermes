import Link from "next/link"
import { cn } from "@/lib/utils"
import type { YieldRoute } from "@/lib/api/yield-api"
import { percent, routeLabel, routePath } from "@/lib/route-copy"
import { TOP_WEEK, type WeekRow } from "@/lib/reports"

const move = (row: WeekRow) => {
  if (row.prevApy === null) return "—"
  const pts = (row.apy - row.prevApy) * 100
  if (Math.abs(pts) < 0.005) return "0.00"
  return `${pts > 0 ? "▲" : "▼"} ${Math.abs(pts).toFixed(2)}`
}

const amount = (n: number | null, token: string) =>
  n === null ? "—" : `${n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : n.toFixed(0)} ${token}`

// One token's routes for a week: Safety (the week's median score), then APY, the way Hermes opens
export function ReportTable({ token, rows }: { token: string; rows: WeekRow[] }) {
  const sorted = [...rows].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.apy - a.apy)
  const best = Math.max(...rows.map((r) => r.apy))
  return (
    <div className="panel overflow-hidden px-4 md:px-6">
      <table className="w-full border-collapse text-small tabular-nums md:text-body">
        <caption className="sr-only">{token} routes that week</caption>
        <thead>
          <tr className="label-caps">
            <th scope="col" className="py-3 text-left font-semibold">Route</th>
            <th scope="col" className="py-3 pl-3 text-right font-semibold">APY</th>
            <th scope="col" className="py-3 pl-3 text-right font-semibold max-sm:hidden">Move</th>
            <th scope="col" className="py-3 pl-3 text-right font-semibold">Safety</th>
            <th scope="col" className="py-3 pl-3 text-right font-semibold max-sm:hidden">Deposits</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => (
            <tr key={row.route.id} className="border-t border-row-line">
              <th scope="row" className="py-3.5 pr-3 text-left font-semibold">
                {row.live ? (
                  <Link href={routePath(row.route as YieldRoute)} prefetch={false} className="hover:text-teal">
                    {routeLabel(row.route as YieldRoute)}
                  </Link>
                ) : (
                  routeLabel(row.route as YieldRoute)
                )}
                {row.score !== null && row.score >= TOP_WEEK && <span className="block text-small font-normal text-success">Top rated</span>}
              </th>
              <td className={cn("py-3 text-right font-semibold", row.apy === best && "text-teal")}>{percent(row.apy)}</td>
              <td className="whitespace-nowrap py-3 pl-3 text-right text-muted-foreground max-sm:hidden">{move(row)}</td>
              <td className="py-3 pl-3 text-right">{row.score ?? "—"}</td>
              <td className="py-3 pl-3 text-right text-muted-foreground max-sm:hidden">{amount(row.deposits, row.route.token)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
