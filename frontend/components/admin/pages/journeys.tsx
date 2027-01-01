"use client"

import { AdminApiError } from "@/lib/admin/api"
import { useState } from "react"
import { num, pct, usd } from "@/lib/admin/format"
import { query, type JourneysData } from "@/lib/admin/insights"
import { cn } from "@/lib/utils"
import { RankedBars } from "../charts"
import { ExportButton, FilterBar, useInsightFilters } from "../insights-kit"
import { EmptyNote, ErrorNote, GUTTER, Notice, PageHeader, Panel, Segmented, Stat, StatStrip, Table, Td, useAdminData } from "../ui"
import { useAdminHref } from "../admin-shell"

// Where people stop before a transaction lands, how new wallets do week by week, saved groups of wallets to download,
// and how long a first deposit takes. Read from the intelligence records, internal and test wallets left out.

const REASON: Record<string, string> = {
  declined: "Declined in the wallet",
  "sign-failed": "Wallet failed to sign",
  "wallet-failed": "Wallet's send failed",
  failed: "Wallet's send failed",
  "send-failed": "Hermes's send failed",
  refused: "Network's test run refused it",
  "not-landed": "Sent, never landed",
  "no-answer": "Wallet never answered",
  "never-signed": "Never signed, no reason reported",
  "failed-on-chain": "Failed on chain",
}
const DEVICE: Record<string, string> = {
  phone: "Phone",
  "phone-desktop": "Phone, desktop mode",
  tablet: "Tablet",
  "tablet-desktop": "Tablet, desktop mode",
  computer: "Computer",
  unknown: "Not reported",
}
const reasonOf = (r: string) => REASON[r] ?? r

function span(seconds: number | null): string {
  if (seconds == null) return "–"
  if (seconds < 90) return `${Math.round(seconds)} s`
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`
  if (seconds < 172800) return `${Math.round(seconds / 3600)} h`
  return `${Math.round(seconds / 86400)} days`
}
const share = (part: number, whole: number) => (whole ? pct(part / whole) : "–")

function WalletLink({ address, href }: { address: string; href: (path: string) => string }) {
  return (
    <a href={href(`/wallets?address=${encodeURIComponent(address)}`)} className="font-mono text-small underline-offset-4 hover:underline">
      {address.slice(0, 4)}…{address.slice(-4)}
    </a>
  )
}

type TopBy = "volume" | "held" | "protocols"
const TOP: { value: TopBy; label: string; head: string; format: (v: number) => string }[] = [
  { value: "volume", label: "Volume", head: "Volume", format: (v) => usd(v) },
  { value: "held", label: "Held longest", head: "Days held", format: (v) => `${num(v)} d` },
  { value: "protocols", label: "Protocols", head: "Protocols", format: (v) => num(v) },
]

function TopWallets({ data, href }: { data: JourneysData; href: (path: string) => string }) {
  const [by, setBy] = useState<TopBy>("volume")
  const pick = TOP.find((t) => t.value === by)!
  const rows = data.top[by]
  return (
    <Panel
      title="Top wallets"
      note="Every day so far. Volume: deposits, withdrawals and Reroutes. Held longest: still in, from the first deposit"
      action={<Segmented label="Top by" size="sm" value={by} onChange={setBy} options={TOP.map(({ value, label }) => ({ value, label }))} />}
    >
      {rows.length ? (
        <Table head={["#", "Wallet", pick.head, "Put in", "Last active"]} align={["left", "left", "right", "right", "left"]}>
          {rows.map((r, i) => (
            <tr key={r.address}>
              <Td className="tabular-nums text-muted-foreground">{i + 1}</Td>
              <Td>
                <WalletLink address={r.address} href={href} />
              </Td>
              <Td className="text-right tabular-nums font-medium">{pick.format(r.value)}</Td>
              <Td className="text-right tabular-nums">{usd(r.depositUsd)}</Td>
              <Td className="tabular-nums text-muted-foreground">{r.lastActive.slice(0, 10)}</Td>
            </tr>
          ))}
        </Table>
      ) : (
        <EmptyNote>No wallet has deposited yet</EmptyNote>
      )}
    </Panel>
  )
}

export function JourneysPage() {
  const { filters, set, api } = useInsightFilters("30")
  const href = useAdminHref()
  const { data, error, loading } = useAdminData<JourneysData>(`/insights/journeys${query(api)}`, 60_000)
  const off = error instanceof AdminApiError && error.status === 503

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Journeys" note="Where people stop before a transaction lands, how new wallets do week by week, and groups of wallets to download" />
      <FilterBar filters={filters} set={set} protocols={[]} showProtocol={false} />
      {off ? <Notice tone="info">The records need DATABASE_URL on the API. Nothing is recorded until it is set.</Notice> : <ErrorNote error={error} />}
      {data && (
        <div className={cn(`flex flex-col ${GUTTER} transition-opacity duration-150`, loading && "opacity-60")}>
          <StatStrip label="Where they stop" className="md:grid-cols-3 xl:grid-cols-6">
            <Stat label="Built" value={num(data.dropoff.built)} sub="Transactions Hermes built" />
            <Stat label="Signed" value={num(data.dropoff.signed)} sub={`${share(data.dropoff.signed, data.dropoff.built)} of built`} />
            <Stat label="Landed" value={num(data.dropoff.landed)} sub={`${share(data.dropoff.landed, data.dropoff.built)} of built`} />
            <Stat label="Stopped" value={num(data.dropoff.stopped)} sub={`${num(data.dropoff.stoppedWallets)} wallets`} />
            <Stat label="Reviews closed" value={num(data.dropoff.reviewsClosed)} sub={`${num(data.dropoff.reviewsClosedWallets)} wallets, unsigned`} />
            <Stat
              label="First deposit"
              value={span(data.firstDeposit.medianSeconds)}
              sub={data.firstDeposit.deposited ? `median, ${num(data.firstDeposit.deposited)} of ${num(data.firstDeposit.newWallets)} new wallets` : "No new wallet deposited yet"}
            />
          </StatStrip>

          <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-2`}>
            <Panel title="Why they stopped" note="From the send report kept on each transaction since 29 Dec 2026, else from where it ended">
              {data.dropoff.reasons.length ? (
                <RankedBars
                  data={data.dropoff.reasons.map((r) => ({ key: r.reason, label: reasonOf(r.reason), value: r.count, sub: `${num(r.wallets)} wallets` }))}
                  format={(v) => num(v)}
                />
              ) : (
                <EmptyNote>Nothing stopped in this range</EmptyNote>
              )}
            </Panel>
            <Panel title="By wallet app and screen" note="Which wallet apps and screens the stops come from">
              {data.dropoff.apps.length ? (
                <Table head={["Wallet app", "Screen", "Why", "Times", "Wallets"]} align={["left", "left", "left", "right", "right"]}>
                  {data.dropoff.apps.map((a, i) => (
                    <tr key={`${a.app}-${a.device}-${a.reason}-${i}`}>
                      <Td className="font-medium">{a.app}</Td>
                      <Td>{DEVICE[a.device] ?? a.device}</Td>
                      <Td className="text-muted-foreground">{reasonOf(a.reason)}</Td>
                      <Td className="text-right tabular-nums">{num(a.count)}</Td>
                      <Td className="text-right tabular-nums">{num(a.wallets)}</Td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <EmptyNote>Nothing stopped in this range</EmptyNote>
              )}
            </Panel>
          </div>

          <Panel title="By route" note="How many of each route's transactions landed">
            {data.dropoff.routes.length ? (
              <Table head={["Route", "Built", "Landed", "Stopped", "Landed share"]} align={["left", "right", "right", "right", "right"]}>
                {data.dropoff.routes.map((r) => (
                  <tr key={r.route}>
                    <Td className="font-medium">{r.name}</Td>
                    <Td className="text-right tabular-nums">{num(r.built)}</Td>
                    <Td className="text-right tabular-nums">{num(r.landed)}</Td>
                    <Td className="text-right tabular-nums">{num(r.stopped)}</Td>
                    <Td className="text-right tabular-nums">{share(r.landed, r.built)}</Td>
                  </tr>
                ))}
              </Table>
            ) : (
              <EmptyNote>Nothing built in this range</EmptyNote>
            )}
          </Panel>

          <Panel title="Latest that stopped" to={href("/transactions")} toLabel="Open Transactions" note="Open a wallet to see what it did before and after">
            {data.dropoff.recent.length ? (
              <Table head={["Transaction", "Wallet", "Route", "Amount", "Why", "Where"]} align={["left", "left", "left", "right", "left", "left"]}>
                {data.dropoff.recent.map((r) => (
                  <tr key={r.ref}>
                    <Td>
                      <a href={href(`/transactions?q=${encodeURIComponent(r.ref)}`)} className="font-medium tabular-nums underline-offset-4 hover:underline">
                        {r.ref}
                      </a>
                      <span className="block text-micro text-muted-foreground">{r.at.slice(0, 16).replace("T", " ")} UTC</span>
                    </Td>
                    <Td>
                      {r.wallet ? (
                        <WalletLink address={r.wallet} href={href} />
                      ) : (
                        "–"
                      )}
                    </Td>
                    <Td>{r.name}</Td>
                    <Td className="text-right tabular-nums">
                      {num(r.amount, 6)} <span className="text-muted-foreground">{r.token}</span>
                    </Td>
                    <Td>
                      {reasonOf(r.reason)}
                      {r.detail && <span className="block max-w-[16rem] truncate text-micro text-muted-foreground" title={r.detail}>{r.detail}</span>}
                    </Td>
                    <Td className="text-muted-foreground">{[r.app, r.device ? DEVICE[r.device] ?? r.device : null].filter(Boolean).join(", ") || "–"}</Td>
                  </tr>
                ))}
              </Table>
            ) : (
              <EmptyNote>Nothing stopped in this range</EmptyNote>
            )}
          </Panel>

          <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]`}>
            <Panel
              title="New wallets by week"
              note="Wallets by the week Hermes first saw them. Deposited: a deposit landed by then. Holding: they had put in more than they took out, at the prices when built"
            >
              <Table head={["Week of", "Wallets", "Week 1", "Week 4", "Week 8"]} align={["left", "right", "right", "right", "right"]}>
                {data.cohorts.map((c) => (
                  <tr key={c.week}>
                    <Td className="tabular-nums">{c.week}</Td>
                    <Td className="text-right tabular-nums">{num(c.size)}</Td>
                    {c.marks.map((m) => (
                      <Td key={m.weeks} className="text-right tabular-nums">
                        {m.deposited == null ? (
                          <span className="text-muted-foreground">Not yet</span>
                        ) : !c.size ? (
                          <span className="text-muted-foreground">–</span>
                        ) : (
                          <>
                            {share(m.deposited, c.size)}
                            <span className="block text-micro text-muted-foreground">{share(m.holding ?? 0, c.size)} holding</span>
                          </>
                        )}
                      </Td>
                    ))}
                  </tr>
                ))}
              </Table>
            </Panel>
            <Panel title="Time to first deposit" note="New wallets in this range, from the first time Hermes saw them to their first deposit that landed">
              <div className="flex flex-col gap-4">
                <RankedBars data={data.firstDeposit.buckets.map((b) => ({ key: b.label, label: b.label, value: b.count }))}
                  ranked={false} format={(v) => num(v)} />
                <p className="text-small text-muted-foreground">
                  Median {span(data.firstDeposit.medianSeconds)}, three in four within {span(data.firstDeposit.p75Seconds)}
                  {data.firstDeposit.medianVisits != null ? `, after ${num(data.firstDeposit.medianVisits)} recorded visits at the median` : ""}.{" "}
                  {num(data.firstDeposit.newWallets - data.firstDeposit.deposited)} new wallets haven&apos;t deposited yet.
                </p>
              </div>
            </Panel>
          </div>

          <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-2`}>
            <Panel
              title="Who left"
              note="Wallets that took out 95% or more of what they put in, at the prices when built. Stayed: from their first deposit to their last withdrawal"
            >
              <div className="flex flex-col gap-4">
                <p className="text-small text-muted-foreground">
                  {num(data.leavers.count)} of {num(data.leavers.depositors)} wallets that deposited have left
                  {data.leavers.medianStayedDays != null ? `, after ${num(data.leavers.medianStayedDays)} days at the median` : ""}.{" "}
                  {num(data.leavers.reroutedFirst)} had rerouted before they left.
                </p>
                {data.leavers.recent.length ? (
                  <Table head={["Wallet", "Put in", "Took out", "Stayed", "Left"]} align={["left", "right", "right", "right", "left"]}>
                    {data.leavers.recent.map((r) => (
                      <tr key={r.address}>
                        <Td>
                          <WalletLink address={r.address} href={href} />
                        </Td>
                        <Td className="text-right tabular-nums">{usd(r.depositUsd)}</Td>
                        <Td className="text-right tabular-nums">{usd(r.withdrawalUsd)}</Td>
                        <Td className="text-right tabular-nums">{num(r.stayedDays)} d</Td>
                        <Td className="tabular-nums text-muted-foreground">{r.lastWithdrawalAt?.slice(0, 10)}</Td>
                      </tr>
                    ))}
                  </Table>
                ) : (
                  <EmptyNote>No wallet has left</EmptyNote>
                )}
              </div>
            </Panel>
            <TopWallets data={data} href={href} />
          </div>

          <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-2`}>
            <Panel
              title="Where they come from"
              note="Each visit's source: its UTM source, else its ref, else the site that sent it, else Direct. From visitors who chose Accept All, since 29 Dec 2026"
            >
              {data.sources.bySource.length ? (
                <Table head={["Source", "Visits", "Wallets", "Deposited"]} align={["left", "right", "right", "right"]}>
                  {data.sources.bySource.map((r) => (
                    <tr key={r.source}>
                      <Td className="font-medium">
                        {r.source}
                        {r.medium && <span className="block text-micro text-muted-foreground">{r.medium}</span>}
                      </Td>
                      <Td className="text-right tabular-nums">{num(r.visits)}</Td>
                      <Td className="text-right tabular-nums">{num(r.wallets)}</Td>
                      <Td className="text-right tabular-nums">{num(r.depositors)}</Td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <EmptyNote>No visit recorded in this range</EmptyNote>
              )}
            </Panel>
            <Panel title="Pages that bring depositors" note="The page each visit landed on, with how many of its wallets have had a deposit land">
              {data.sources.byPage.length ? (
                <Table head={["Landed on", "Visits", "Wallets", "Deposited"]} align={["left", "right", "right", "right"]}>
                  {data.sources.byPage.map((r) => (
                    <tr key={r.page}>
                      <Td className="font-mono text-small [overflow-wrap:anywhere]">{r.page}</Td>
                      <Td className="text-right tabular-nums">{num(r.visits)}</Td>
                      <Td className="text-right tabular-nums">{num(r.wallets)}</Td>
                      <Td className="text-right tabular-nums">{num(r.depositors)}</Td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <EmptyNote>No visit recorded in this range</EmptyNote>
              )}
            </Panel>
          </div>

          <Panel title="Segments" note="Groups of wallets, counted now across every day. Download one for its wallets">
            <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2 2xl:grid-cols-3">
              {data.segments.map((s) => (
                <li key={s.id} className="flex flex-col gap-3 rounded-field bg-background p-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-semibold">{s.name}</span>
                    <span className="text-title tabular-nums">{num(s.count)}</span>
                  </div>
                  <p className="text-small text-muted-foreground">{s.note}</p>
                  {s.count > 0 && (
                    <ExportButton kind={s.id} endpoint={`/insights/segments/${s.id}/export`} query={query({ include: api.include })} label="Wallets" />
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      )}
    </div>
  )
}
