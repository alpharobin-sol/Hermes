import type { ReactNode } from 'react'
import { Linking, Text, View } from 'react-native'

import type { Attribution, Route } from './api'
import type { DepthPoint, RouteFull } from './route-data'
import { fonts, radius, tabular, type, useTheme } from './theme'
import { DataPoweredBy, LabelCaps, Txt } from './ui'

// The website's market facts on the phone (frontend/components/app/market.tsx and coingecko-market.tsx): each a box on
// the plate's fill with its label in capitals, its value and a line on what it means, in the site's words.

export interface MarketFact {
  label: string
  value: string
  note: string
  tone?: 'warning' | 'critical'
}

// ---- Numbers, written as the site writes them ----

// Drops trailing zeros after a decimal point: "1.50" reads 1.5, "200" stays 200
const trim = (text: string) => (text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text)

// 10M, 7.41M, 90K, 1,250: the same short amounts the API words its changes in
export function compactAmount(value: number): string {
  const abs = Math.abs(value)
  const short = (n: number) => trim(n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2))
  if (abs >= 1e9) return `${short(value / 1e9)}B`
  if (abs >= 1e6) return `${short(value / 1e6)}M`
  if (abs >= 1e4) return `${short(value / 1e3)}K`
  return value.toLocaleString('en-US', { maximumFractionDigits: abs >= 100 ? 0 : 2 })
}

const percent = (share: number) => `${trim((share * 100).toFixed(2))}%`

// "−0.16%": a true minus sign, two decimals
export function signedPercent(share: number | null): string {
  if (share === null || !Number.isFinite(share)) return '—'
  const pct = Math.abs(share) < 0.00005 ? 0 : share * 100
  return `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct).toFixed(2)}%`
}

export const longDay = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

// Where a route's APY and TVL come from, in words: "the chain", "Kamino"
export const sourceName = (route: Route) => (route.source === 'On-chain' ? 'the chain' : route.source)

// The window an APY measured from past values covers: " over the last 10 epochs"
export const apyWindowText = (route: Route) => (route.apyWindow ? ` over ${route.apyWindow}` : '')

// The day a vault's reward runs out at today's pace: "11 Jan 2027"
export const rewardEnds = (route: Route) =>
  route.reward
    ? new Date(route.reward.endsAt).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : ''

// Under a vault's APY when part of it is a reward: "7.30% of it a reward until 11 Jan 2027"
export const rewardShort = (route: Route) =>
  route.reward ? `${(route.reward.apy * 100).toFixed(2)}% of it a reward until ${rewardEnds(route)}` : ''

// " Of it, 7.30% is a reward Nysa pays into the vault, enough until 11 Jan 2027 at today's pace." Empty when none.
export function rewardNote(route: Route): string {
  if (!route.reward) return ''
  const who = route.curator ?? 'the vault’s curator'
  return ` Of it, ${(route.reward.apy * 100).toFixed(2)}% is a reward ${who} pays into the vault, enough until ${rewardEnds(route)} at today’s pace.`
}

// ---- The market today ----

const periodWord = (hours: number): string | null =>
  hours === 24 ? 'day' : hours === 1 ? 'hour' : hours === 168 ? 'week' : null

const BACKING_WORD = { ok: 'Checked', waiting: 'Waiting', short: 'Short', loss: 'Loss' } as const

export function marketFacts(route: Route): MarketFact[] {
  const market = route.market
  if (!market) return []
  const { terms } = market
  const token = route.token
  const facts: MarketFact[] = []

  if (terms.depositLimit !== null && terms.depositRoom !== null) {
    const isFull = terms.depositRoom <= 0
    const near = !isFull && terms.depositRoom < terms.depositLimit * 0.05
    facts.push({
      label: 'Room to deposit',
      value: isFull ? 'Full' : `${compactAmount(terms.depositRoom)} ${token}`,
      note: isFull
        ? `At its ${compactAmount(terms.depositLimit)} ${token} limit: no deposits until some leave or the limit rises`
        : `Left under its ${compactAmount(terms.depositLimit)} ${token} deposit limit`,
      tone: isFull ? 'critical' : near ? 'warning' : undefined,
    })
  }

  if (terms.borrowers) {
    const { ltv, liquidation, collateral, against } = terms.borrowers
    const kinds = collateral === 1 ? '' : `, the highest of ${collateral} kinds of collateral`
    facts.push({
      label: 'Borrowers’ highest LTV',
      value: percent(ltv),
      note: `${against ? `Against ${against}${kinds}` : `Of ${collateral} kinds of collateral`}. Liquidated at ${percent(liquidation)}.`,
    })
  }

  if (terms.borrowLimit !== null) {
    facts.push({
      label: 'Borrow limit',
      value: `${compactAmount(terms.borrowLimit)} ${token}`,
      note: 'The most borrowers can take from it',
    })
  }

  if (terms.withdrawalCap) {
    const { capacity, left, hours } = terms.withdrawalCap
    const period = periodWord(hours)
    facts.push({
      label: 'Withdrawal cap',
      value: `${compactAmount(capacity)} ${token}`,
      note: period
        ? `Per ${period}. ${compactAmount(left)} ${token} can still leave ${period === 'day' ? 'today' : `this ${period}`}.`
        : `Per ${trim(hours.toFixed(1))} hours. ${compactAmount(left)} ${token} can still leave in this period.`,
      tone: left <= 0 ? 'critical' : undefined,
    })
  }

  if (terms.fee) {
    const who =
      route.category === 'liquid-staking' ? 'Pool’s cut' : route.curator ? 'Vault’s cut' : `${route.name}’s cut`
    facts.push({
      label: who,
      value: percent(terms.fee.share),
      note:
        terms.fee.of === 'rewards'
          ? 'Of the staking rewards, already out of the APY'
          : 'Of the interest, already out of the APY',
    })
  }

  // With a score, the backing check is one of its deductions. Without one, it shows here.
  if (market.backing && !route.safety) {
    const { status, detail } = market.backing
    facts.push({
      label: 'Backing',
      value: BACKING_WORD[status],
      note: detail,
      tone: status === 'short' || status === 'loss' ? 'critical' : status === 'waiting' ? 'warning' : undefined,
    })
  }

  return facts
}

// Where the terms were read, for the line under them
export function marketSources(route: Route): string {
  const lower = (source: string) => source.replace(/^The /, 'the ').replace(/, on chain/, ' on chain')
  const all: string[] = []
  const backing = !route.safety && route.market?.backing ? [route.market.backing.source] : []
  for (const source of [...(route.market?.sources ?? []), ...backing]) {
    if (!all.includes(lower(source))) all.push(lower(source))
  }
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}` : (all[0] ?? '')
}

// ---- Swap depth ----

// The share a swap loses against the pool value: "0.04%", "<0.01%", "−0.02%" when the market pays more
export function depthCost(point: DepthPoint | undefined): { text: string; tone?: 'warning' | 'critical' } {
  if (!point || point.cost === null) return { text: 'No route', tone: 'critical' }
  const cost = point.cost
  const abs = Math.abs(cost)
  const text = abs < 0.0001 ? '<0.01%' : `${cost < 0 ? '−' : ''}${trim((abs * 100).toFixed(2))}%`
  return { text, tone: cost >= 0.05 ? 'critical' : cost >= 0.01 ? 'warning' : undefined }
}

// The largest size that costs under 1% both ways, for the line over the table
export function depthSummary(route: RouteFull): string | null {
  const depth = route.depth
  if (!depth) return null
  let largest: number | null = null
  for (const point of depth.in) {
    const out = depth.out.find((other) => other.size === point.size)
    if (point.cost !== null && out?.cost != null && point.cost < 0.01 && out.cost < 0.01) largest = point.size
    else break
  }
  const token = route.receipt ?? 'the token'
  return largest === null
    ? `Even the smallest swap of ${token} costs 1% or more one way.`
    : `Under 1% both ways up to ${compactAmount(largest)} SOL in or ${compactAmount(largest)} ${token} out.`
}

// ---- Boxes ----

export function toneColor(c: ReturnType<typeof useTheme>['c'], tone?: 'warning' | 'critical'): string | undefined {
  return tone === 'critical' ? c.destructive : tone === 'warning' ? c.warning : undefined
}

// One fact in its box. corner: something beside the label (the live dot); foot: a line under the note.
export function FactTile({ fact, corner, foot }: { fact: MarketFact; corner?: ReactNode; foot?: ReactNode }) {
  const { c } = useTheme()
  return (
    <View
      style={{ flexGrow: 1, minWidth: 0, backgroundColor: c.plate, borderRadius: radius.field, padding: 16, gap: 4 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <LabelCaps style={{ flexShrink: 1 }}>{fact.label}</LabelCaps>
        {corner}
      </View>
      <Txt
        style={[{ ...type.lead, fontFamily: fonts.semibold, color: toneColor(c, fact.tone) ?? c.foreground }, tabular]}
      >
        {fact.value}
      </Txt>
      <Txt muted style={type.small}>
        {fact.note}
      </Txt>
      {foot}
    </View>
  )
}

// Facts one under another, or two to a row (an odd one keeps half the width, as in the site's grid)
export function FactTiles({ facts, columns = 1 }: { facts: (MarketFact | ReactNode)[]; columns?: 1 | 2 }) {
  // In a row each tile takes half the width and the row's height; one under another, each its own height
  const tiles = facts.map((fact, i) => (
    <View key={isFact(fact) ? `${fact.label}-${i}` : i} style={columns === 2 ? { flex: 1, minWidth: 0 } : undefined}>
      {isFact(fact) ? <FactTile fact={fact} /> : fact}
    </View>
  ))
  if (columns === 1) return <View style={{ gap: 8 }}>{tiles}</View>
  const rows: ReactNode[][] = []
  for (let i = 0; i < tiles.length; i += 2) rows.push(tiles.slice(i, i + 2))
  return (
    <View style={{ gap: 8 }}>
      {rows.map((row, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
          {row}
          {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
        </View>
      ))}
    </View>
  )
}

function isFact(value: unknown): value is MarketFact {
  return typeof value === 'object' && value !== null && 'label' in value && 'value' in value && 'note' in value
}

// A small heading inside a section, in Inter like the site's h3 and h4
export function SubHead({ children, line }: { children: string; line?: ReactNode }) {
  return (
    <View style={{ gap: 4 }}>
      <Txt style={{ ...type.lead, fontFamily: fonts.semibold }}>{children}</Txt>
      {line ? (
        <Txt muted style={type.small}>
          {line}
        </Txt>
      ) : null}
    </View>
  )
}

// ---- Credits ----

const GECKOTERMINAL_URL = 'https://www.geckoterminal.com/?utm_source=hermes&utm_medium=referral'

function CreditLink({ label, url }: { label: string; url: string }) {
  const { c } = useTheme()
  return (
    <Text
      accessibilityRole="link"
      onPress={() => void Linking.openURL(url)}
      style={{ fontFamily: fonts.regular, ...type.micro, color: c.foreground, textDecorationLine: 'underline' }}
    >
      {label}
    </Text>
  )
}

/**
 * The credits CoinGecko's attribution guide asks for, next to the data: "Data powered by" beside CoinGecko's logo, and
 * "On-chain data provided by GeckoTerminal" beside its onchain data. Each opens its site. tail: a sentence after them,
 * as the Market check's.
 */
export function Credits({
  coingecko,
  geckoterminal,
  tail,
}: {
  coingecko?: Attribution | null | false
  geckoterminal?: Attribution | null | false
  tail?: string
}) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 16, rowGap: 4 }}>
      {coingecko !== false ? <DataPoweredBy url={coingecko?.url} /> : null}
      {geckoterminal !== false && geckoterminal !== undefined ? (
        <Txt muted style={type.micro}>
          {'On-chain data provided by '}
          <CreditLink label="GeckoTerminal" url={geckoterminal?.url ?? GECKOTERMINAL_URL} />
        </Txt>
      ) : null}
      {tail ? (
        <Txt muted style={type.micro}>
          {tail}
        </Txt>
      ) : null}
    </View>
  )
}
