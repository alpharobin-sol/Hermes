"use client"

import { useState } from "react"
import type { AndroidStats } from "@/lib/admin/api"
import { compact, dateTime, num, shortDay } from "@/lib/admin/format"
import { cn } from "@/lib/utils"
import { ColumnChart, ViewToggle, type ChartView, type Column } from "../charts"
import { CsvButton } from "../insights-kit"
import { AppTransactions } from "./android-transactions"
import { EmptyNote, ErrorNote, GUTTER, Notice, PageHeader, Panel, Segmented, Stat, StatStrip, Table, Td, useAdminData } from "../ui"

// Installs of Hermes for Android (backend services/android-installs.ts). The dApp Store shows a publisher no download
// count, so these are Hermes's own: exact installs from 1.0.3, and an estimate of phones a day for every version.

export function AndroidPage() {
  const [range, setRange] = useState<"7" | "30" | "90">("30")
  const { data, error, loading } = useAdminData<AndroidStats>(`/android?days=${range}`, 60_000)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Android app" note="Installs and transactions on Seeker and other Android phones">
        {data?.on && (
          <CsvButton
            name={`android-${range}d`}
            label="Installs CSV"
            head={["Date", "New installs (1.0.3 and later)", "Phones (estimate, every version)"]}
            rows={() => data.days.map((d) => [d.day, d.installs, d.phones])}
          />
        )}
        <Segmented
          label="Range"
          value={range}
          onChange={setRange}
          options={[
            { value: "7", label: "7D", title: "7 days" },
            { value: "30", label: "30D", title: "30 days" },
            { value: "90", label: "90D", title: "90 days" },
          ]}
        />
      </PageHeader>
      <ErrorNote error={error} />
      {data && !data.on && <Notice tone="info">Install counts are off. The API counts installs once ADMIN_SECRET and DATABASE_URL are set.</Notice>}
      {data?.on && data.installs.total === 0 && (
        <Notice tone="info">
          No install counted yet. Installs count from version 1.0.3. Phones on 1.0.2 show only in the daily estimate until they update.
        </Notice>
      )}
      {data && <AndroidBody data={data} range={Number(range)} loading={loading} />}
      <AppTransactions range={range} />
      <p className="max-w-[760px] text-small text-muted-foreground">
        The dApp Store doesn&apos;t tell publishers how many downloads an app has. An install counts when version 1.0.3 or later first opens, so a download
        never opened isn&apos;t counted, a reinstall counts again and a phone updating from 1.0.2 counts once. It can&apos;t say whether the app came from the
        dApp Store or GitHub. Phones per day is an estimate from network addresses, for every version, background checks included: a phone that changes
        network counts twice, and phones sharing one count once. Days are UTC
      </p>
    </div>
  )
}

function AndroidBody({ data, range, loading }: { data: AndroidStats; range: number; loading: boolean }) {
  const [installView, setInstallView] = useState<ChartView>("chart")
  const [phoneView, setPhoneView] = useState<ChartView>("chart")
  const { installs, github } = data
  const column = (pick: "installs" | "phones"): Column[] =>
    data.days.map((d) => ({ key: d.day, label: shortDay(d.day), title: shortDay(d.day), value: d[pick] }))

  return (
    <div className={cn(`flex flex-col ${GUTTER} transition-opacity duration-150`, loading && "opacity-60")}>
      {data.on && (
        <>
          <StatStrip label="Installs" className="xl:grid-cols-5">
            <Stat
              className="col-span-2 xl:col-span-1"
              label="Installs"
              value={num(installs.total)}
              sub={data.since ? `Since ${dateTime(data.since)}` : "From version 1.0.3"}
            />
            <Stat label="New today" value={num(installs.today)} sub="UTC day" />
            <Stat label={`New in ${range} days`} value={num(installs.range)} sub="First opens" />
            <Stat
              label="Opened in 30 days"
              value={num(installs.active30)}
              meter={{ value: installs.active30, of: installs.total }}
              sub={`${num(installs.active7)} in 7 days`}
            />
            <Stat label="Phones today" value={`≈ ${num(data.phonesToday)}`} sub="Every version" />
          </StatStrip>
          <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-2`}>
            <Panel title="New installs per day" note="Version 1.0.3 and later" action={<ViewToggle value={installView} onChange={setInstallView} label="New installs per day" />}>
              <ColumnChart
                data={column("installs")}
                view={installView}
                format={(v) => `${num(v)} ${v === 1 ? "install" : "installs"}`}
                axisFormat={(v) => compact(v)}
                label={`New installs per day, last ${range} days`}
                tableHead={["Day", "New installs"]}
                empty="No install in this range"
              />
            </Panel>
            <Panel title="Phones per day" note="Estimate, every version" action={<ViewToggle value={phoneView} onChange={setPhoneView} label="Phones per day" />}>
              <ColumnChart
                data={column("phones")}
                view={phoneView}
                format={(v) => `≈ ${num(v)} ${v === 1 ? "phone" : "phones"}`}
                axisFormat={(v) => compact(v)}
                label={`Phones per day, last ${range} days, estimated`}
                tableHead={["Day", "Phones"]}
                empty="No phone in this range"
              />
            </Panel>
          </div>
        </>
      )}
      <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-2`}>
        {data.on && (
          <Panel title="Versions" note="The version each install last opened">
            {data.versions.length ? (
              <Table head={["Version", "Installs", "Opened in 30 days"]} align={["left", "right", "right"]}>
                {data.versions.map((v) => (
                  <tr key={v.version}>
                    <Td className="font-medium">{v.version}</Td>
                    <Td className="text-right tabular-nums">{num(v.installs)}</Td>
                    <Td className="text-right tabular-nums">{num(v.active30)}</Td>
                  </tr>
                ))}
              </Table>
            ) : (
              <EmptyNote>No install yet</EmptyNote>
            )}
          </Panel>
        )}
        <Panel title="APK downloads on GitHub" note="Counted by GitHub, apart from the dApp Store">
          {github?.length ? (
            <Table head={["Version", "Downloads"]} align={["left", "right"]}>
              {github.map((g) => (
                <tr key={g.version}>
                  <Td className="font-medium">{g.version}</Td>
                  <Td className="text-right tabular-nums">{num(g.downloads)}</Td>
                </tr>
              ))}
            </Table>
          ) : (
            <EmptyNote>{github ? "No release yet" : "GitHub didn't answer. Hermes asks again in 5 minutes"}</EmptyNote>
          )}
        </Panel>
      </div>
    </div>
  )
}
