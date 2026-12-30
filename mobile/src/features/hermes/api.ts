import { Dimensions } from 'react-native'
import { noteMarketSource } from './market-source'

// The Hermes API. The app never talks to CoinGecko itself: Hermes holds the CoinGecko key on its server and answers
// with the data and its credit, so no key ships in the APK.
export const HERMES_API = (process.env.EXPO_PUBLIC_HERMES_API_URL || 'https://api.hermesagg.xyz').replace(/\/$/, '')
export const HERMES_SITE = 'https://www.hermesagg.xyz'

export type PegState = 'at-value' | 'watch' | 'below' | 'above' | 'stale' | 'unknown'

export interface Attribution {
  text: string
  url: string
}

export interface PegToken {
  id: string
  name: string
  symbol: string
  mint: string
  value: number | null // SOL per token in its stake pool (Hermes, on chain)
  market: number | null // CoinGecko price in SOL
  marketUsd: number | null
  marketAt: string | null
  marketStale: boolean
  gap: number | null // market / value - 1
  state: PegState
  exitCost: number | null
  apy: number
  safety: number | null
  topRated: boolean
}

export interface PegList {
  tokens: PegToken[]
  thresholds: { watch: number; below: number; above: number; staleAfterHours: number }
  marketNote: string | null
  attribution: Attribution
  checkedAt: string
}

export interface PegPool {
  address: string
  name: string
  dex: string
  liquidityUsd: number
  volume24hUsd: number | null // null: no figure
  priceSol: number | null
  gap: number | null
  traded: boolean | null
  pairedWith: string
}

export interface PegPoint {
  at: string
  market: number | null
  value: number | null
  gap: number | null
}

export interface PegDetail extends PegToken {
  pools: PegPool[] | null
  poolsNote: string | null
  history: { days: 7 | 30 | 90; bin: string; points: PegPoint[]; note: string | null }
}

export interface Position {
  routeId: string
  name: string
  category: 'liquid-staking' | 'lending' | 'vault'
  token: string // what value and earned are counted in
  holding: { amount: number; symbol: string } // what the wallet holds: 1.2041 JitoSOL
  value: number | null // in `token`
  valueUsd: number | null
  earned: number | null
  apy: number | null
  safety: number | null
}

export interface Portfolio {
  positions: Position[]
  totalUsd: number | null
  priceSources?: Partial<Record<'SOL' | 'USDC' | 'USDT' | 'JupUSD', 'CoinGecko' | 'Pyth' | 'Jupiter'>> // where each price came from
  totalChange24h?: { usd: number; share: number } | null // the positions' move in 24 hours from prices alone
  unavailable: string[]
  updatedAt: string
}

export interface QuoteToken {
  symbol: string
  mint: string
  decimals: number
}

// Amounts are in whole tokens ("1.2041"), never raw units
export interface WithdrawQuote {
  routeId: string
  method: 'jupiter-swap' | 'direct' | 'withdraw-swap'
  steps: 1 | 2
  inputToken: QuoteToken // what leaves the position
  outputToken: QuoteToken // what lands in the wallet
  inAmount: string
  outAmount: string
  minOutAmount: string
  priceImpactPct: number
  slippageBps: number
  routeLabels: string[]
  beat?: { label: string; bps: number } // the next best route Hermes checked, and how much less it pays
  value: string | null // what the tokens are worth in their pool
  held: string
  available?: string | null // lending: what the reserve can pay out right now, in the route's token
  position?: string | null // lending: where the deposit is held ("Kamino Lend")
  rentBackSol?: string | null // a full exit closes the account and returns its rent
  cost: number | null
  jitoTipSol?: number | null
}

export interface WithdrawTransaction {
  quote: WithdrawQuote
  transaction: string // base64, unsigned
  lastValidBlockHeight: number
  usageId?: string | null
}

// One part of the Safety Score, worth up to `max` points
export interface SafetyPart {
  key: string
  label: string
  points: number
  max: number
  detail: string
  source: string
}

export interface SafetyDeduction {
  key: string
  label: string
  points: number
  detail: string
  source: string
  link?: string
}

export interface MarketTerms {
  depositLimit: number | null
  depositRoom: number | null
  borrowLimit: number | null
  borrowers: { ltv: number; liquidation: number; collateral: number; against: string | null } | null
  withdrawalCap: { capacity: number; left: number; hours: number } | null
  fee: { share: number; of: 'interest' | 'rewards' } | null
}

// One route from GET /api/yields: the same answer the website reads
export interface Route {
  id: string
  protocol: string
  name: string
  category: 'liquid-staking' | 'lending'
  curator?: string | null
  token: string // what you deposit
  receipt: string | null // what lands in the wallet, null for a position held in the protocol
  apy: number
  apyWindow?: string | null
  // Part of apy a vault's curator pays into the vault as a reward, a simple yearly rate, until endsAt (ISO)
  reward?: { apy: number; endsAt: string } | null
  tvl: number
  risk: 'low' | 'moderate' | 'high'
  safety?: { score: number; parts: SafetyPart[]; deductions?: SafetyDeduction[] } | null
  website: string
  source: string
  updatedAt: string
  utilization?: number | null
  withdrawable?: number | null
  deposit: 'live' | 'beta' | null
  depositCap: number | null
  exitCost?: number | null
  solReserve?: number | null
  solReserveFirst?: number | null // the hold-back on a first deposit, which a split counts for every part
  // Pay with another token: one swap, or a swap then the deposit, and the SOL kept back when paying in SOL
  payWith?: { steps: 1 | 2; solReserve: number | null } | null
  topRated?: boolean
  status?: 'live' | 'paused' | 'delisted'
  statusReason?: string | null
  market?: {
    terms: MarketTerms
    sources: string[]
    backing: { status: 'ok' | 'waiting' | 'short' | 'loss'; detail: string; source: string; checkedAt: string } | null
  } | null
}

export interface RouteHistory {
  routeId: string
  days: 7 | 30 | 90
  bin: string
  since: string | null
  points: { at: string; apy: number; tvlUsd: number; deposits: number | null; score?: number | null }[] // score: the lowest in its bin
  watch?: { at: string; until: string | null; kind: string; title: string; hold: boolean }[] // the watch's signs in the range
  watchSince?: string // when Hermes began keeping them
}

export interface Status {
  deposits: { open: boolean; reason: string | null }
  maintenance: { on: boolean; message: string | null }
  banner: { tone: 'info' | 'warning' | 'critical'; text: string; link?: string | null } | null
}

export interface DepositQuote {
  network: string
  routeId: string
  method: 'jupiter-swap' | 'direct'
  inputToken: QuoteToken
  outputToken: QuoteToken
  inAmount: string
  outAmount: string
  minOutAmount: string
  priceImpactPct: number
  slippageBps: number
  routeLabels: string[]
  beat?: { label: string; bps: number } // the next best route Hermes checked, and how much less it pays
  compared?: { method: string; label?: string; outAmount: string }[]
  position?: string | null // lending: where the deposit is held, nothing lands in the wallet
  setupCostSol?: string | null // one-time account rent in SOL on a first deposit
  jitoTipSol?: number | null
  pay?: PayPlan | null // paid with another token than the route's own
}

// A deposit paid with another token (Engine III): what the wallet pays, and the swap that buys the route's token
export interface PayPlan {
  token: QuoteToken // what the wallet pays with
  amount: string
  swapTo: QuoteToken // the token the route puts in the wallet (one step), or the route's own token (then the deposit)
  swapOut: string
  swapMinOut: string
  value: string | null // what the swap buys, in the route's token
  cost: number | null // share of what is paid lost on the way in, at Jupiter's prices
  priceImpactPct: number
  slippageBps: number
  routeLabels: string[]
  beat?: { label: string; bps: number } // the next best route Hermes checked, and how much less it pays
  steps: 1 | 2
  jitoTipSol?: number | null
  leftover?: string | null // one transaction into a position: what the swap buys above the deposit, kept in the wallet
}

export interface DepositTransaction {
  quote: DepositQuote
  transaction: string
  transactions?: string[]
  lastValidBlockHeight: number
  usageId?: string | null
  steps?: 1 | 2 // paid with another token: 2 means this is the swap, and finish builds the deposit once it lands
}

// Step 2 of a deposit paid with another token: the deposit of what the swap paid into the wallet
export interface DepositFinish extends DepositTransaction {
  received: string // what the swap paid in, in the route's token
  kept: string | null // what stayed in the wallet
}

// A Top rated split: one ordinary deposit per part, built and simulated together
export interface SplitBuild {
  parts: (DepositTransaction & { routeId: string; amount: string })[]
  solReserve: number | null
}

// A staking token's year on the market, from its deepest SOL pool's daily trades (GeckoTerminal through CoinGecko)
export interface StakingRecord {
  routeId: string
  symbol: string
  pool: { address: string; name: string; dex: string; liquidityUsd: number; volume24hUsd: number | null; thin: boolean }
  from: string
  days: number
  worstDip: number // the furthest a close fell under the token's own earlier high
  worstAt: string | null
  daysUnder1pct: number
  dipNow: number
  earned: { days: number; change: number; yearly: number } | null // what holding it earned in SOL
  points: { at: string; close: number; dip: number }[]
}

export interface MarketRecord {
  routeId: string
  record: StakingRecord | null
  recordNote: string | null
  holders: { count: number; top10: number | null; updatedAt: string | null } | null
  holdersNote: string | null
  attribution: Attribution
  onchainAttribution: Attribution
}

export interface StablePeg {
  symbol: 'USDC' | 'USDT' | 'JupUSD'
  price: number | null
  gap: number | null
  state: PegState
  updatedAt: string | null
  worst90d: { gap: number; at: string } | null
}

export interface StableList {
  stables: StablePeg[]
  note: string | null
  attribution: Attribution
  checkedAt: string
}

// The Market check (the API's services/market-check.ts): who controls a route's tokens, where a staking token trades
// and how deep, and CoinGecko's prices for checking a swap. CoinGecko's data stays on Hermes's own apps.
export interface MarketAuthority {
  coingecko: 'yes' | 'no' | null // GeckoTerminal's flag
  chain: 'none' | 'program' | 'key' | null // Hermes's read of the mint account
  address: string | null
  stakePool: boolean
}

export interface TokenControl {
  mint: string
  symbol: string
  role: 'deposit' | 'hold'
  issuer: string | null
  mintAuthority: MarketAuthority
  freezeAuthority: MarketAuthority
  honeypot: boolean | null
}

export interface Venue {
  name: string
  onchain: boolean
  pairs: string[]
  volume24hUsd: number
  sellTo2pctUsd: number | null
}

export interface LiquidityDrain {
  nowSol: number
  highSol: number
  highAt: string
  drop: number
}

export interface MarketCheck {
  routeId: string
  tokens: TokenControl[]
  venues: {
    list: Venue[]
    more: number
    total: { volume24hUsd: number; sellTo2pctUsd: number; exchanges: number; onchain: number }
  } | null
  venuesNote: string | null
  liquidity: {
    nowSol: number
    highSol: number
    pools: number
    trackedHours: number
    drain: LiquidityDrain | null
  } | null
  attribution: Attribution
  onchainAttribution: Attribution
}

export interface MarketPrice {
  symbol: string
  usd: number
  updatedAt: string | null
  stale: boolean
}

export class HermesError extends Error {}

// Shared by every feature's calls: Hermes's answers carry { success, data } and an error in plain words
export async function get<T>(path: string, pick: (json: any) => T): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${HERMES_API}${path}`, { headers: { accept: 'application/json' } })
  } catch {
    throw new HermesError("Hermes didn't answer. Check your connection and try again.")
  }
  const json = await res.json().catch(() => ({}))
  if (!res.ok || json?.success === false) throw new HermesError(json?.error || `Hermes answered ${res.status}`)
  return pick(json)
}

export async function post<T>(path: string, body: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${HERMES_API}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new HermesError("Hermes didn't answer. Check your connection and try again.")
  }
  const json = await res.json().catch(() => ({}))
  if (!res.ok || !json?.success) throw new HermesError(json?.error || `Hermes answered ${res.status}`)
  return json.data as T
}

export const Hermes = {
  routes: () =>
    get<{ routes: Route[]; network: string }>('/api/yields', (json) => ({
      routes: (Array.isArray(json.data) ? json.data : []).filter(
        (r: Route) => typeof r?.id === 'string' && typeof r?.name === 'string',
      ),
      network: json.network ?? 'mainnet-beta',
    })),
  history: (id: string, days: 7 | 30 | 90) =>
    get<RouteHistory>(`/api/yields/${encodeURIComponent(id)}/history?days=${days}`, (json) => json.data),
  status: () => get<Status>('/api/status', (json) => json.data),
  depositQuote: (params: { routeId: string; amount: string; userPublicKey?: string; payWith?: string }) =>
    post<DepositQuote>('/api/deposit/quote', params),
  depositBuild: (params: { routeId: string; amount: string; userPublicKey: string; payWith?: string }) =>
    post<DepositTransaction>('/api/deposit/build', params),
  // Step 2 of a deposit paid with another token, from what the confirmed swap paid in
  depositFinish: (params: {
    routeId: string
    amount: string
    payWith: string
    userPublicKey: string
    signature: string
  }) => post<DepositFinish>('/api/deposit/finish', params),
  depositSplit: (params: { token: string; userPublicKey: string; parts: { routeId: string; amount: string }[] }) =>
    post<SplitBuild>('/api/deposit/split', params),
  record: (id: string) => get<MarketRecord>(`/api/peg/${encodeURIComponent(id)}/record`, (json) => json.record),
  stable: () => get<StableList>('/api/peg/stable', (json) => json.stable),
  marketCheck: (id: string) => get<MarketCheck>(`/api/market-check/${encodeURIComponent(id)}`, (json) => json.check),
  marketPrices: (mints: string[]) =>
    get<Record<string, MarketPrice>>(`/api/market-check/prices?mints=${mints.join(',')}`, (json) => {
      noteMarketSource(json.attribution?.url)
      return json.prices ?? {}
    }),
  drains: () =>
    get<{ routeId: string; symbol: string; drain: LiquidityDrain }[]>(
      '/api/market-check/drains',
      (json) => json.drains ?? [],
    ),
  pegList: () => get<PegList>('/api/peg', (json) => json.peg),
  pegDetail: (id: string, days: 7 | 30 | 90) =>
    get<{ peg: PegDetail; attribution: Attribution }>(`/api/peg/${encodeURIComponent(id)}?days=${days}`, (json) => ({
      peg: json.peg,
      attribution: json.attribution,
    })),
  // What the wallet holds in each route Hermes lists. The address goes to Hermes for this read only and isn't stored.
  // What Hermes's route choice saved this wallet on deposits that landed, against the next best path it quoted
  walletHistory: (address: string, before?: string) =>
    get<{ items: WalletHistoryItem[]; next: string | null } | null>(
      `/api/portfolio/${address}/history${before ? `?before=${before}` : ''}`,
      (json) => json.history,
    ),
  saved: (address: string) =>
    get<{ usd: number; routed: number; deposits: number } | null>(
      `/api/portfolio/${address}/saved`,
      (json) => json.saved,
    ),
  portfolio: (address: string, fresh = false) =>
    get<Portfolio>(`/api/portfolio/${address}${fresh ? '?fresh=1' : ''}`, (json) => json.portfolio),
  withdrawQuote: (params: { routeId: string; amount?: string; all?: boolean; userPublicKey: string }) =>
    post<WithdrawQuote>('/api/withdraw/quote', params),
  withdrawBuild: (params: { routeId: string; amount?: string; all?: boolean; userPublicKey: string }) =>
    post<WithdrawTransaction>('/api/withdraw/build', params),
  // How a send went, step by step, as the website reports it (Engine IV): the flow, the route, the step, the result and
  // the reason the wallet or the network gave, and the kind of screen. Never the wallet's address or the signature.
  // The app's sends go through Mobile Wallet Adapter, so the wallet sends: steps are 'wallet-send' and 'end'.
  reportSend: (
    usageId: string | null | undefined,
    outcome: {
      kind: 'deposit' | 'pay' | 'split' | 'withdraw' | 'move' | 'gift' | 'claim'
      routeId: string
      step: 'wallet-send' | 'end'
      result: string
      reason?: string | null
      // Who sent it: the wallet, or Hermes through the network's RPC (a claim)
      via?: 'wallet' | 'rpc'
    },
  ) => {
    const { width, height } = Dimensions.get('screen')
    void fetch(`${HERMES_API}/api/usage/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(usageId ? { id: usageId } : {}),
        outcome: {
          ...outcome,
          reason: outcome.reason ? outcome.reason.slice(0, 600) : null,
          via: outcome.via ?? 'wallet',
          wallet: null,
          device: Math.min(width, height) < 600 ? 'phone' : 'tablet',
        },
      }),
    }).catch(() => undefined)
  },
  // Tells Hermes a transaction it built was signed, so it can measure the swap's fill (Engine IV). Never the wallet.
  reportUsage: (id: string | null | undefined, signature: string) => {
    if (!id) return
    void fetch(`${HERMES_API}/api/usage/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, signature, via: 'wallet' }),
    }).catch(() => undefined)
  },
}

// What a wallet did through Hermes that reached the chain (GET /api/portfolio/:address/history)
export interface WalletHistoryItem {
  id: string
  action: string
  route: { id: string; name: string } | null
  from: { id: string; name: string } | null
  token: string
  amount: number
  usd: number | null
  moved: { symbol: string | null; amount: number; direction: 'in' | 'out' }[]
  state: 'landed' | 'failed'
  signature: string
  at: string
}
