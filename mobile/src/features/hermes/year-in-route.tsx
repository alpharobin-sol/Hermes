import { View } from 'react-native'

import { LineChart } from './line-chart'
import { FactTiles, SubHead, longDay, type MarketFact } from './route-facts'
import type { YearRecord } from './route-data'
import { type } from './theme'
import { Txt } from './ui'

// A staking token's past year in plain numbers, as on the website (frontend/components/app/year-in-route.tsx): 10 SOL put
// into it on the record's first day, valued in SOL at each day's close on its deepest SOL pool (what it would have sold
// for), against simply holding the 10 SOL. Then the same in dollars at SOL's price then and now, so a holder sees how
// much of a dollar move was the yield and how much was SOL. Past prices from CoinGecko's daily data, never a forecast.

const AMOUNT = 10

const sol = (value: number) => `${value.toFixed(2)} SOL`
const usd = (value: number) => `$${Math.round(value).toLocaleString('en-US')}`
const signedSol = (value: number) => `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(2)} SOL`
const signedUsd = (value: number) => `${value >= 0 ? '+' : '−'}$${Math.round(Math.abs(value)).toLocaleString('en-US')}`

export interface YearNumbers {
  from: string
  to: string
  full: boolean // a year or more of closes
  points: { at: string; value: number }[]
  endSol: number
  usd: { then: number; solThen: number; heldAsSol: number; inToken: number; solNow: number } | null
}

export function yearNumbers(record: YearRecord): YearNumbers | null {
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

export function YearInRoute({ record, symbol }: { record: YearRecord; symbol: string }) {
  const year = yearNumbers(record)
  if (!year) return null
  const added = year.endSol - AMOUNT
  const facts: MarketFact[] = year.usd
    ? [
        {
          label: `${AMOUNT} SOL then`,
          value: usd(year.usd.then),
          note: `SOL at $${year.usd.solThen.toFixed(2)} on ${longDay(year.from)}`,
        },
        {
          label: `In ${symbol} now`,
          value: usd(year.usd.inToken),
          note: `${sol(year.endSol)} at $${year.usd.solNow.toFixed(2)}`,
        },
        {
          label: 'Held as SOL now',
          value: usd(year.usd.heldAsSol),
          note: `${AMOUNT} SOL at $${year.usd.solNow.toFixed(2)}`,
        },
        {
          label: 'What staking added',
          value: signedSol(added),
          note: `${signedUsd(year.usd.inToken - year.usd.heldAsSol)} at today’s SOL price`,
        },
      ]
    : [
        {
          label: 'What staking added',
          value: signedSol(added),
          note: `Against holding ${AMOUNT} SOL since ${longDay(year.from)}`,
        },
      ]
  const range = year.points.map((p) => p.value)
  const step = (Math.max(...range, AMOUNT) - Math.min(...range, AMOUNT)) / 4

  return (
    <View style={{ gap: 16 }}>
      <SubHead
        line={`${AMOUNT} SOL put into ${symbol} on ${longDay(year.from)} would sell for ${sol(year.endSol)} at the last close, on ${record.pool.name} (${record.pool.dex}). Held as SOL, it stays ${AMOUNT} SOL.`}
      >
        {year.full ? `A year in ${symbol}` : `${symbol} since ${longDay(year.from)}`}
      </SubHead>
      <LineChart
        points={year.points}
        format={sol}
        axisFormat={(value) => value.toFixed(step < 0.1 ? 2 : 1)}
        tagFormat={(value) => value.toFixed(2)}
        label={`${AMOUNT} SOL in ${symbol} since ${longDay(year.from)}, in SOL at each day's close`}
        reference={{ value: AMOUNT, label: `Held as SOL, ${AMOUNT}` }}
        when={longDay}
      />
      <FactTiles facts={facts} columns={2} />
      <Txt muted style={type.micro}>
        {`Past prices from CoinGecko’s daily data, not a forecast.${year.usd ? ' In dollars, the rest of the move is SOL’s own price.' : ''} The line is what ${symbol} sold for at each day’s close, so it dips when the market price slips under the SOL behind it${record.pool.thin ? `. ${record.pool.name} has few trades, so a close can rest on a handful of them` : ''}.`}
      </Txt>
    </View>
  )
}
