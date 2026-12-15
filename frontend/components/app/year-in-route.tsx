"use client"

import type { StakingRecord } from "@/lib/api/market-data-api"
import { LineChart, niceRange } from "@/components/charts/chart-kit"
import { MarketFacts, type MarketFact } from "./market"

// A staking token's past year in plain numbers: 10 SOL put into it on the record's first day, valued in SOL at each
// day's close on its deepest SOL pool (what it would have sold for), against simply holding the 10 SOL. Then the same in
// dollars at SOL's price then and now, so a holder sees how much of a dollar move was the yield and how much was SOL.
// Past prices from CoinGecko's daily data, never a forecast. Shown on the route pages and in the app's picked route.

const AMOUNT = 10

const longDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
const sol = (value: number) => `${value.toFixed(2)} SOL`
const usd = (value: number) => `$${Math.round(value).toLocaleString("en-US")}`
const signedSol = (value: number) => `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(2)} SOL`
const signedUsd = (value: number) => `${value >= 0 ? "+" : "−"}$${Math.round(Math.abs(value)).toLocaleString("en-US")}`

export interface YearNumbers {
  from: string
  to: string
  full: boolean // a year or more of closes
  points: { at: string; value: number }[]
  endSol: number
  usd: { then: number; solThen: number; heldAsSol: number; inToken: number; solNow: number } | null
}

export function yearNumbers(record: StakingRecord): YearNumbers | null {
  const points = record.points
  if (points.length < 30 || !(points[0].close > 0)) return null
  const first = points[0].close
  const series = points.map((point) => ({ at: point.at, value: (AMOUNT * point.close) / first }))
  const endSol = series[series.length - 1].value
  const spanDays = (Date.parse(points[points.length - 1].at) - Date.parse(points[0].at)) / 86_400_000
  const prices = record.solUsd
  return {
    from: points[0].at,
    to: points[points.length - 1].at,
    full: spanDays >= 360,
    points: series,
    endSol,
    usd: prices
      ? {
          then: AMOUNT * prices.then.usd,
          solThen: prices.then.usd,
          heldAsSol: AMOUNT * prices.now.usd,
          inToken: endSol * prices.now.usd,
          solNow: prices.now.usd,
        }
      : null,
  }
}

export function YearInRoute({
  record,
  symbol,
  heading = "h3",
  className,
}: {
  record: StakingRecord
  symbol: string
  heading?: "h2" | "h3"
  className?: string
}) {
  const year = yearNumbers(record)
  if (!year) return null
  const Heading = heading
  const added = year.endSol - AMOUNT
  const { min, max } = niceRange([...year.points.map((point) => point.value), AMOUNT])
  const step = (max - min) / 4
  const facts: MarketFact[] = year.usd
    ? [
        { label: `${AMOUNT} SOL then`, value: usd(year.usd.then), note: `SOL at $${year.usd.solThen.toFixed(2)} on ${longDay(year.from)}` },
        { label: `In ${symbol} now`, value: usd(year.usd.inToken), note: `${sol(year.endSol)} at $${year.usd.solNow.toFixed(2)}` },
        { label: "Held as SOL now", value: usd(year.usd.heldAsSol), note: `${AMOUNT} SOL at $${year.usd.solNow.toFixed(2)}` },
        {
          label: "What staking added",
          value: signedSol(added),
          note: `${signedUsd(year.usd.inToken - year.usd.heldAsSol)} at today's SOL price`,
        },
      ]
    : [{ label: "What staking added", value: signedSol(added), note: `Against holding ${AMOUNT} SOL since ${longDay(year.from)}` }]
  // A row a month for screen readers, and the last day
  const tableRows = year.points.filter((_, i) => i % 30 === 0 || i === year.points.length - 1)

  return (
    <div className={`@container min-w-0 [--chart-1:#b5651d] dark:[--chart-1:#c98a3a]${className ? ` ${className}` : ""}`}>
      <Heading className="text-lead font-semibold">{year.full ? `A year in ${symbol}` : `${symbol} since ${longDay(year.from)}`}</Heading>
      <p className="mt-1 text-small text-muted-foreground">
        {AMOUNT} SOL put into {symbol} on {longDay(year.from)} would sell for {sol(year.endSol)} at the last close, on {record.pool.name} (
        {record.pool.dex}). Held as SOL, it stays {AMOUNT} SOL.
      </p>
      <div className="mt-4">
        <LineChart
          data={year.points}
          format={sol}
          axisFormat={(value) => value.toFixed(step < 0.1 ? 2 : 1)}
          height={200}
          min={min}
          max={max}
          reference={{ value: AMOUNT, label: `Held as SOL, ${AMOUNT}` }}
          between
          tag
          tagFormat={(value) => value.toFixed(2)}
          area={false}
          label={`${AMOUNT} SOL in ${symbol} since ${longDay(year.from)}, in SOL at each day's close`}
          tableHead={["Day", `In ${symbol}`]}
          when={longDay}
        />
        {/* A row a month as a table, for screen readers. In a div: a table ignores the 1px box sr-only sets. */}
        <div className="sr-only">
          <table>
            <caption>
              {AMOUNT} SOL in {symbol} since {longDay(year.from)}, in SOL
            </caption>
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">In {symbol}</th>
              </tr>
            </thead>
            <tbody>
              {tableRows.map((point) => (
                <tr key={point.at}>
                  <td>{longDay(point.at)}</td>
                  <td>{sol(point.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <MarketFacts facts={facts} className="mt-4 grid-cols-2 @3xl:grid-cols-4" />
      <p className="mt-3 text-micro text-muted-foreground">
        Past prices from CoinGecko&apos;s daily data, not a forecast.{year.usd ? " In dollars, the rest of the move is SOL's own price." : ""} The
        line is what {symbol} sold for at each day&apos;s close, so it dips when the market price slips under the SOL behind it
        {record.pool.thin ? `. ${record.pool.name} has few trades, so a close can rest on a handful of them` : ""}.
      </p>
    </div>
  )
}
