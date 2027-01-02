// The admin's insights on the intelligence records: the shapes /api/admin/insights/* returns (backend
// src/admin/insights.ts). Keep the two in step.

export type Token = "SOL" | "USDC" | "USDT" | "JupUSD"
export type Include = "users" | "all"
export type WalletClass = "user" | "internal" | "test"
export type TxStatus =
  | "initiated"
  | "signature_received"
  | "verification_error"
  | "confirmed"
  | "finalized"
  | "failed"
  | "expired"
  | "abandoned"
  | "mismatch"
export type TxFamily = "deposit" | "withdrawal" | "reroute"
export type Category = "wallet" | "discovery" | "decision" | "transaction" | "other"

export interface InsightWindow {
  from: string
  to: string
  days: number
  fromDay: string
  toDay: string
}

export type Definitions = Record<
  | "timezone"
  | "active"
  | "daw"
  | "new"
  | "returning"
  | "deposits"
  | "withdrawals"
  | "volume"
  | "net"
  | "success"
  | "tvl"
  | "internal"
  | "consent"
  | "counts",
  string
>

export interface Flows {
  deposits: number
  depositUsd: number
  withdrawals: number
  withdrawalUsd: number
  reroutes: number
  rerouteUsd: number
  succeeded: number
  failed: number
}

export interface InsightEvent {
  id: number
  name: string
  category: Category
  at: string
  clientAt: string | null
  wallet: string | null
  walletClass: WalletClass | null
  visit: string | null
  route: string | null
  protocol: string | null
  token: string | null
  amount: number | null
  properties: Record<string, unknown>
  source: "web" | "android" | "api"
  surface: string | null
  transaction: { id: number; signature: string | null; status: TxStatus; explorer: string | null } | null
}

export interface InsightTx {
  id: number
  ref: string // the transaction ID the admin shows, searches and exports: HX-000123
  createdAt: string
  updatedAt: string
  kind: string
  family: TxFamily | null
  route: string
  fromRoute: string | null
  protocol: string | null
  token: string
  mint: string | null
  requested: number
  usd: number | null
  priceSource: string | null
  priceAt: string | null
  status: TxStatus
  signature: string | null
  explorer: string | null
  wallet: string | null
  walletClass: WalletClass | null
  slot: number | null
  blockTime: string | null
  feeLamports: number | null
  verifiedAmount: number | null
  verifiedUsd: number | null
  amountMismatch: boolean | null
  provider: string | null
  verifiedAt: string | null
  attempts: number
  failure: string | null
  // Where the send stopped when it never landed, from the browser's or the app's report
  stop: {
    step: string
    result: string
    cause: string | null
    reason: string | null
    wallet: string | null
    device: string | null
    at: string | null
  } | null
  sentVia: string | null
  source: "android" | "web" | null // the app or the website that asked for it, null when it wasn't recorded
  landedSeconds: number | null
}

// Where the transactions come from: the days before the records' first full day (countsFrom to countsTo, null when the
// range has none) take them from the daily counts Overview shows, which hold no wallet
export interface InsightsHistory {
  recordsFrom: string | null
  countsFrom: string | null
  countsTo: string | null
}

export interface InsightsSummary {
  window: InsightWindow
  definitions: Definitions
  history: InsightsHistory
  freshness: { lastEvent: string | null; lastTransaction: string | null; lastVerified: string | null }
  // source 'all': the one count Users and Overview show, every wallet. 'records': a token, protocol or every-wallet view
  wallets: { source: "all" | "records"; total: number; daw: number; waw: number; maw: number; active: number; new: number; returning: number }
  flows: Flows & { volumeUsd: number; netUsd: number }
  outcomes: {
    built: number
    succeeded: number
    failed: number
    pending: number
    abandoned: number
    mismatch: number
    amountMismatch: number
    successRate: number | null
  }
  days: (Flows & { day: string; active: number; returning: number; new: number })[]
  categories: { category: Category; events: number; names: { name: string; events: number; wallets: number }[] }[]
  protocols: (Flows & { protocol: string; wallets: number })[]
  assets: (Flows & { token: string; depositAmount: number; withdrawalAmount: number })[]
  recentEvents: InsightEvent[]
  recentTransactions: InsightTx[]
}

export interface WalletListItem extends Flows {
  address: string
  class: WalletClass
  classNote: string | null
  firstSeen: string
  lastActive: string
  walletApp: string | null
  interactions: number
  transactions: number
  protocols: number
  lastEvent: string | null
  volumeUsd: number
}

export interface WalletDirectory {
  page: number
  pageSize: number
  total: number
  wallets: WalletListItem[]
}

export interface WalletProfile {
  address: string
  network: string
  class: WalletClass
  classNote: string | null
  tags: string[]
  tagsNote: string | null
  card: {
    rank: number // its place among users by first seen
    users: number
    daysActive: number
    visits: number
    firstDepositAt: string | null
    secondsToFirstDeposit: number | null
    deposits: number
    reroutes: number
    gifts: number
    claims: number
    declined: number
    stopped: number
    alerts: boolean
    sources: string[] // "android", "web"
  }
  // What it did, newest line first: one line per visit or day
  story: { day: string; steps: string[] }[]
  firstSeen: string
  lastActive: string
  summary: Flows & { volumeUsd: number; netUsd: number; transactions: number; statuses: Partial<Record<TxStatus, number>> }
  protocols: (Flows & { protocol: string; transactions: number; views: number; interactions: number; lastAt: string | null })[]
  assets: (Flows & { token: string; depositAmount: number; withdrawalAmount: number })[]
  walletApps: { app: string; times: number; firstAt: string; lastAt: string }[]
  timeline: InsightEvent[]
  timelineMore: number | null // pass as ?before= for the next 100
  transactions: (InsightTx & { transfers: { mint: string; amount: number; direction: "in" | "out" }[] })[]
  explorer: string
}

export interface FunnelStep {
  key: string
  label: string
  events: string[]
  wallets: number
  fromPrevious: number | null
  dropped: number | null
}

export interface ActivityData {
  window: InsightWindow
  events: InsightEvent[]
  next: number | null // pass as ?before= for the next page
  names: string[]
  definitions: Definitions
  // Left out (null) on a next page
  insights: {
    window: InsightWindow
    definitions: Definitions
    funnel: FunnelStep[]
    days: ({ day: string } & Record<Category, number>)[]
    categories: Category[]
  } | null
}

export interface TransactionsData {
  window: InsightWindow
  definitions: Definitions
  summary: {
    byStatus: Partial<Record<TxStatus, number>>
    total: number
    succeeded: number
    pending: number
    successRate: number | null
    amountMismatch: number
    retries: number
    landedMedianSeconds: number | null
    wallets: number // users: every wallet a transaction in this range was built for
    walletsLanded: number // and those with one that landed
  }
  transactions: InsightTx[]
  next: number | null
}

export interface TransactionDetail extends InsightTx {
  buildId: string | null
  fingerprintSize: number
  transfers: { mint: string; raw: string; decimals: number; amount: number; direction: "in" | "out" }[]
  events: InsightEvent[]
}

export interface ProtocolInsight extends Flows {
  protocol: string
  routes: string[] // the routes Hermes offers for it today
  offered: boolean // false: Hermes no longer offers it, shown while it has records
  wallets: number
  returning: number
  interactions: number
  views: number
  built: number
  volumeUsd: number
  successRate: number | null
  assets: (Flows & { token: string })[]
}

export interface ProtocolsData {
  window: InsightWindow
  definitions: Definitions
  history: InsightsHistory
  protocols: ProtocolInsight[]
  detail: {
    protocol: string
    days: (Flows & { day: string; wallets: number })[]
    routes: (Flows & { route: string; built: number; wallets: number; successRate: number | null })[]
  } | null
}

export interface PipelineHealth {
  days: number
  provider: string
  buffer: number
  counts: { day: string; metric: string; detail: string; count: number }[]
  queue: {
    initiated: number
    awaiting: number
    errors: number
    oldestPending: string | null
    lastVerified: string | null
    lastFinalized: string | null
    retried: number
    attempts: number
    unfinalized: number
    lastRecorded: string | null
  }
  events: { lastClient: string | null; lastServer: string | null; clientHour: number; serverHour: number }
  unlinked: number
}

export const TX_STATUS_LABEL: Record<TxStatus, string> = {
  initiated: "Built",
  signature_received: "Signed, checking",
  verification_error: "Check failed, retrying",
  confirmed: "Confirmed",
  finalized: "Finalized",
  failed: "Failed on chain",
  expired: "Never landed",
  abandoned: "Never signed",
  mismatch: "Not this build",
}

// Where each stage stands, as the status chip's icon: built is a dashed circle, signed half, confirmed three quarters,
// finalized a check
export const TX_STATUS_ICON: Record<TxStatus, "pending" | "progress" | "review" | "done" | "failed" | "alert" | "expired" | "off"> = {
  initiated: "pending",
  signature_received: "progress",
  verification_error: "alert",
  confirmed: "review",
  finalized: "done",
  failed: "failed",
  expired: "expired",
  abandoned: "off",
  mismatch: "alert",
}

export const TX_STATUS_TONE: Record<TxStatus, "good" | "warning" | "critical" | "info"> = {
  initiated: "info",
  signature_received: "info",
  verification_error: "warning",
  confirmed: "good",
  finalized: "good",
  failed: "critical",
  expired: "warning",
  abandoned: "info",
  mismatch: "critical",
}

export const KIND_LABEL: Record<string, string> = {
  deposit: "Deposit",
  split: "Split part",
  withdraw: "Withdrawal",
  move: "Reroute",
  "move-out": "Reroute, first step",
  gift: "Claim link made",
  claim: "Claim link claimed",
  step: "Step of a flow",
}

export const CATEGORY_LABEL: Record<Category, string> = {
  wallet: "Wallet",
  discovery: "Discovery",
  decision: "Decision",
  transaction: "Transaction",
  other: "Other",
}

// Plain names for each event, in the feed and filters
export const EVENT_LABEL: Record<string, string> = {
  wallet_connected: "Connected a wallet",
  wallet_disconnected: "Disconnected",
  page_viewed: "Opened a page",
  opportunity_list_viewed: "Viewed the routes",
  opportunity_viewed: "Picked a route",
  protocol_detail_viewed: "Opened a route's details",
  asset_selected: "Chose a token",
  sort_changed: "Changed the sort",
  filter_applied: "Changed a filter",
  risk_preference_selected: "Answered Match",
  strategy_selected: "Chose a strategy",
  amount_entered: "Typed an amount",
  quote_received: "Got quotes",
  quote_requested: "Opened a review",
  quote_rejected: "Closed a review unsigned",
  portfolio_viewed: "Opened Portfolio",
  alerts_enabled: "Turned on alerts",
}

export function eventLabel(name: string): string {
  if (EVENT_LABEL[name]) return EVENT_LABEL[name]
  const [family, ...rest] = name.split("_")
  const stage = rest.join("_") as TxStatus
  const what = family === "deposit" ? "Deposit" : family === "withdrawal" ? "Withdrawal" : family === "reroute" ? "Reroute" : family
  return TX_STATUS_LABEL[stage] ? `${what}: ${TX_STATUS_LABEL[stage].toLowerCase()}` : name
}

// Query strings from filter objects, leaving out empty values, so filters stay in the page's address
export function query(params: Record<string, string | number | null | undefined | false>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "" || value === false) continue
    search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ""
}

const STOP_RESULT: Record<string, string> = {
  declined: "Declined in the wallet",
  "sign-failed": "The wallet failed to sign",
  "wallet-failed": "The wallet's send failed",
  failed: "The wallet's send failed",
  "send-failed": "Hermes's send failed",
  refused: "The network's test run refused it",
  "not-landed": "Sent, never landed",
  "no-answer": "The wallet never answered",
}
const DEVICE: Record<string, string> = {
  phone: "a phone",
  "phone-desktop": "a phone in desktop mode",
  tablet: "a tablet",
  "tablet-desktop": "a tablet in desktop mode",
  computer: "a computer",
}

// "Declined in Phantom on a phone", for a transaction whose send stopped short
export function stopLabel(stop: InsightTx["stop"]): string | null {
  if (!stop) return null
  const what = STOP_RESULT[stop.result] ?? stop.result
  const wallet = stop.wallet && stop.wallet !== "unknown" && stop.wallet !== "other" ? ` in ${stop.wallet}` : ""
  const device = stop.device && DEVICE[stop.device] ? ` on ${DEVICE[stop.device]}` : ""
  const lead = stop.result === "declined" ? `Declined${wallet}${device}` : `${what}${wallet ? ` (${stop.wallet})` : ""}${device}`
  return lead
}

export interface JourneysData {
  window: { from: string; to: string; days: number }
  dropoff: {
    built: number
    signed: number
    landed: number
    stopped: number
    stoppedWallets: number
    reviewsClosed: number
    reviewsClosedWallets: number
    reasons: { reason: string; count: number; wallets: number }[]
    apps: { app: string; device: string; reason: string; count: number; wallets: number }[]
    routes: { route: string; name: string; built: number; landed: number; stopped: number }[]
    recent: {
      ref: string
      at: string
      kind: string
      route: string
      name: string
      amount: number
      token: string
      wallet: string | null
      reason: string
      app: string | null
      device: string | null
      detail: string | null
    }[]
  }
  firstDeposit: {
    newWallets: number
    deposited: number
    medianSeconds: number | null
    p75Seconds: number | null
    medianVisits: number | null
    buckets: { label: string; count: number }[]
  }
  cohorts: { week: string; size: number; marks: { weeks: number; deposited: number | null; holding: number | null }[] }[]
  segments: { id: string; name: string; note: string; count: number }[]
  leavers: {
    count: number
    depositors: number
    reroutedFirst: number
    medianStayedDays: number | null
    recent: (WalletMoney & { stayedDays: number })[]
  }
  sources: {
    visits: number
    bySource: { source: string; medium: string | null; visits: number; wallets: number; depositors: number }[]
    byPage: { page: string; visits: number; wallets: number; depositors: number }[]
  }
  top: { volume: (WalletMoney & { value: number })[]; held: (WalletMoney & { value: number })[]; protocols: (WalletMoney & { value: number })[] }
}

export interface WalletMoney {
  address: string
  depositUsd: number
  withdrawalUsd: number
  rerouteUsd: number
  reroutes: number
  protocols: number
  firstDepositAt: string | null
  lastWithdrawalAt: string | null
  lastActive: string
}

export interface WalletHoldings {
  totalUsd: number | null
  earnedUsd: number | null
  unavailable: string[]
  updatedAt: string
  positions: { routeId: string; name: string; holding: { amount: number; symbol: string }; value: number | null; token: string; valueUsd: number | null; earnedUsd: number | null; since: string | null }[]
}
