import type { SignatureBytes } from '@solana/kit'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { useMobileWallet } from '@wallet-ui/react-native-kit'

import {
  get,
  Hermes,
  post,
  type Position,
  type Portfolio,
  type QuoteToken,
  type Route,
  type WithdrawQuote,
} from './api'
import { isTopRated, routePaused, TOKENS } from './routes'
import {
  decodeTransaction,
  landingResult,
  minContextSlot,
  nothingSent,
  sendResult,
  signatureText,
  type Landing,
} from './solana'
import { routerLabel } from './router-label'

// Portfolio, Withdraw and Reroute on the phone, the same as the website's (frontend/components/app/portfolio.tsx,
// withdraw-dialog.tsx, move-dialog.tsx and lib/api/withdraw-api.ts, move-api.ts): the same API, rules and words.

// ——— What the wallet holds ———

// A position as GET /api/portfolio/:address gives it, with everything the website shows
export interface HeldPosition extends Position {
  earnedUsd: number | null
  earnedNote: string | null // why earned is missing
  since: string | null
  note: string | null // anything else the holder should know: a route no longer listed, say
  // A SOL position's dollar change since its deposits: the yield it earned and what SOL's price did to what went in
  sinceDeposit?: { costUsd: number; yieldUsd: number; solPriceUsd: number } | null
  sinceDepositNote?: string | null
}

export interface HeldPortfolio extends Omit<Portfolio, 'positions'> {
  address: string
  positions: HeldPosition[]
  earnedUsd: number | null
  prices: Partial<Record<'SOL' | 'USDC' | 'USDT' | 'JupUSD', number>> // USD, for the wallet's own SOL and USDC too
  solPriceUsd?: number | null // what SOL's price did to the SOL positions since their deposits
  solPriceMissing?: string[] // SOL positions left out of it
  history?: boolean
}

// The wallet's positions. A read after a transaction or a pull to refresh (an invalidation) asks Hermes to read again,
// not to repeat its minute-old answer, as the website's refresh does.
export function usePortfolio(owner: string | undefined) {
  const queryClient = useQueryClient()
  return useQuery({
    queryKey: ['portfolio', owner],
    queryFn: () => {
      const fresh = queryClient.getQueryState(['portfolio', owner])?.isInvalidated ?? false
      return get<HeldPortfolio>(`/api/portfolio/${owner}${fresh ? '?fresh=1' : ''}`, (json) => json.portfolio)
    },
    enabled: Boolean(owner),
  })
}

// Read the positions again once a transaction lands, and once more a few seconds later: the RPC is several nodes, and
// the first read can reach one that hasn't seen the transaction yet
export function afterTransaction(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: ['portfolio'] })
  void queryClient.invalidateQueries({ queryKey: ['balance'] })
  setTimeout(() => void queryClient.invalidateQueries({ queryKey: ['portfolio'] }), 5_000)
}

// The name the wallet goes by: its SNS primary name ("alpharobin") or AllDomains main domain ("fatcat.wen"), read on
// chain by Hermes and kept an hour
export function useWalletName(owner: string | undefined) {
  return useQuery({
    queryKey: ['wallet-name', owner],
    queryFn: () =>
      get<string | null>(`/api/names/${owner}`, (json) =>
        typeof json.name === 'string' && json.name ? json.name : null,
      ),
    enabled: Boolean(owner),
    staleTime: 60 * 60 * 1000,
    retry: false,
  })
}

// ——— Withdraw ———

// What a withdrawal from a position returns, into the route's own token or another
export interface WithdrawQuoteFull extends WithdrawQuote {
  withdrawn?: string | null // withdraw-swap: what step 1 pays out, in the route's token
  leftover?: string | null // withdraw-swap in one transaction: the hair of the route's token left in the wallet
}

// Step 2 of a withdrawal into another token: the swap of what step 1 paid into the wallet
export interface WithdrawFinish {
  transaction: string
  lastValidBlockHeight: number
  received: string // what step 1 paid in, in the route's token
  swapped: string
  kept: string | null // SOL left in the wallet for fees
  outputToken: QuoteToken
  outAmount: string
  minOutAmount: string
  cost: number
  routeLabels: string[]
  beat?: { label: string; bps: number } // the next best route Hermes checked, and how much less it pays
  jitoTipSol?: number | null
  usageId?: string | null
}

export interface WithdrawParams {
  routeId: string
  amount?: string
  all?: boolean // the whole position
  receive?: string // the token to land, when not the route's own
  userPublicKey: string
}

// ——— Reroute ———

export type MoveLeg = 'withdraw' | 'swap' | 'deposit'

export interface MoveQuote {
  from: string
  to: string
  kind: 'swap' | 'two-step' | 'cross'
  steps: 1 | 2 | 3 // signatures
  legs: MoveLeg[]
  groups?: MoveLeg[][] // the legs each signature carries, in order
  token: string // the old route's token, what values and costs are counted in
  toToken: string // the new route's token
  inputToken: QuoteToken
  inAmount: string
  outputToken: QuoteToken
  outAmount: string
  minOutAmount: string
  held: string // the whole position, in inputToken
  valueIn: string // in `token`
  valueOut: string // in `toToken`
  cost: string // valueIn - valueOut, in `token`
  fromApy: number
  toApy: number
  extraPerYear: string // in `token`, at today's APYs
  breakEvenDays: number | null // null: the new route earns less, or the token changes
  priceImpactPct: number
  routeLabels: string[]
  beat?: { label: string; bps: number } // the next best route Hermes checked, and how much less it pays
  rentBackSol: string | null
  available: string | null // lending: what can leave the old route right now
  firstKaminoDeposit: boolean
  jitoTipSol?: number | null
  setupCostSol?: string | null // a first signature that deposits: one-time rent of the accounts it opens, in SOL
}

export interface MoveTransaction {
  quote: MoveQuote
  step: 1
  steps: 1 | 2 | 3
  through?: number // legs done once this step lands, passed back to finish as `done`
  transaction: string
  lastValidBlockHeight: number
  usageId?: string | null
}

// The next step, built from what the confirmed step before paid into the wallet
export interface MoveFinish {
  quote: {
    inAmount: string
    outAmount: string
    inputToken: QuoteToken
    outputToken: QuoteToken
    setupCostSol?: string | null
    jitoTipSol?: number | null
  }
  transaction: string
  transactions?: string[]
  lastValidBlockHeight: number
  usageId?: string | null
  step: 2 | 3
  steps: 2 | 3
  leg: 'swap' | 'deposit'
  legs?: MoveLeg[]
  through?: number
  final: boolean // the step that lands in the new route
  received: string
  kept: string | null
  value: string
}

export interface MoveParams {
  from: string
  to: string
  amount?: string
  all?: boolean
  userPublicKey: string
}

export const Positions = {
  withdrawQuote: (params: WithdrawParams) => post<WithdrawQuoteFull>('/api/withdraw/quote', params),
  withdrawBuild: (params: WithdrawParams) =>
    post<{ quote: WithdrawQuoteFull; transaction: string; lastValidBlockHeight: number; usageId?: string | null }>(
      '/api/withdraw/build',
      params,
    ),
  withdrawFinish: (params: WithdrawParams & { signature: string }) =>
    post<WithdrawFinish>('/api/withdraw/finish', params),
  moveQuote: (params: MoveParams) => post<MoveQuote>('/api/move/quote', params),
  moveBuild: (params: MoveParams) => post<MoveTransaction>('/api/move/build', params),
  moveFinish: (params: MoveParams & { signature: string; step: number; done: number }) =>
    post<MoveFinish>('/api/move/finish', params),
}

// ——— The website's rules ———

// The tokens a position can leave in, or reroute into: its own first, then the app's tokens
export function tokenChoices(own: string): string[] {
  return [own, ...TOKENS.filter((token) => token !== own)]
}

// Routes a position can move into for one token (its own by default): deposits open, top rated first, then by APY
export function moveTargets(routes: Route[], position: Position, token = position.token): Route[] {
  return routes
    .filter((route) => route.token === token && route.deposit && !routePaused(route) && route.id !== position.routeId)
    .sort((a, b) => Number(isTopRated(b)) - Number(isTopRated(a)) || b.apy - a.apy)
}

// The tokens a position can reroute into: its own first, then the others, each with a route open for deposits
export function moveTokens(routes: Route[], position: Position): string[] {
  return tokenChoices(position.token).filter((token) => moveTargets(routes, position, token).length > 0)
}

// Hermes proposes a reroute when a top rated route for the same token pays at least half a point more today
const SUGGEST_GAIN = 0.005

export function suggestion(routes: Route[], position: Position): Route | null {
  if (position.apy === null) return null
  const best = moveTargets(routes, position)
    .filter(isTopRated)
    .reduce<Route | null>((top, route) => (!top || route.apy > top.apy ? route : top), null)
  return best && best.apy - position.apy >= SUGGEST_GAIN ? best : null
}

const COUNTS = ['', 'one', 'two', 'three']

// The signatures a move takes and what each carries: "Withdraw and swap, then deposit: two signatures"
export function stepsText(groups: MoveLeg[][]): string {
  if (groups.length === 1 && groups[0].length === 1 && groups[0][0] === 'swap') return 'One swap, one signature'
  const text = groups
    .map((group) => (group.length === 1 ? group[0] : `${group.slice(0, -1).join(', ')} and ${group[group.length - 1]}`))
    .join(', then ')
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}: ${COUNTS[groups.length] ?? groups.length} signature${groups.length > 1 ? 's' : ''}`
}

// A quote from an API without `groups` carries one leg a signature
export const groupsOf = (quote: { legs: MoveLeg[]; groups?: MoveLeg[][] }) =>
  quote.groups ?? quote.legs.map((leg) => [leg])

// ——— Numbers, as the website writes them ———

const usdFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

// "$1,234.56", "−$1.60", "<$0.01": a true minus sign
export function formatUsd(value: number): string {
  if (value !== 0 && Math.abs(value) < 0.01) return value < 0 ? '−<$0.01' : '<$0.01'
  return value < 0 ? `−${usdFormat.format(-value)}` : usdFormat.format(value)
}

// "+$28.20", "−$1,600.00"
export function signedUsd(value: number): string {
  return `${value >= 0 ? '+' : '−'}${formatUsd(Math.abs(value))}`
}

// 4 decimals for SOL, 2 for a stablecoin
export function tokenAmount(value: number, symbol: string): string {
  const digits = symbol === 'SOL' ? 4 : 2
  return value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

// "+0.0493 SOL", "−1.20 USDC"
export function signedToken(value: number, token: string): string {
  return `${value < 0 ? '−' : '+'}${tokenAmount(Math.abs(value), token)} ${token}`
}

// An amount from a quote, up to 6 decimals: "0.761234"
export function exact(value: string | number, digits = 6): string {
  return Number(value).toLocaleString('en-US', { maximumFractionDigits: digits })
}

// A share as a percent, trailing zeros dropped: "0.5%", "1.23%"
export function percent(share: number): string {
  return `${(share * 100).toFixed(2).replace(/\.?0+$/, '')}%`
}

// A position's size as typed in an amount box: cut, never rounded up, to the token's decimals
export function amountInput(value: number, decimals: number): string {
  const factor = 10 ** decimals
  return String(Math.floor(value * factor) / factor)
}

// Where a swap's quote came from, the way Titan names the venue that won: "Jupiter via Meteora"
export function swapLabel(labels: string[]): string {
  return routerLabel(labels)
}

// ——— Signing ———

type SignAndSend = ReturnType<typeof useMobileWallet>['signAndSendTransaction']
type SignAndSendMany = ReturnType<typeof useMobileWallet>['signAndSendTransactions']

// The wallet stopped after it had the transaction, so it may have gone out: never offered again blind, as a split
export class MaybeSent extends Error {}

const MAYBE_SENT =
  'Your wallet stopped before Hermes heard back, so it may have gone out. Check Portfolio before you try again.'

// How each send goes is reported for this withdrawal or Reroute and the route it leaves (Engine IV), as the website
// does: the wallet's send, then how it ended. A gift reports the same. Never the wallet's address or the signature.
export interface SendReport {
  kind: 'withdraw' | 'move' | 'gift'
  routeId: string
}

export function reportFailure(usageId: string | null | undefined, report: SendReport, error: unknown) {
  const result = sendResult(error)
  Hermes.reportSend(usageId, { ...report, step: 'wallet-send', result: result.send, reason: result.reason })
  Hermes.reportSend(usageId, { ...report, step: 'end', result: result.end, reason: result.reason })
}

// How a transaction the wallet sent ended on chain: landed, failed, or not seen before its blockhash ran out
export function reportLanding(usageId: string | null | undefined, report: SendReport, landing: Landing) {
  Hermes.reportSend(usageId, { ...report, step: 'end', result: landingResult(landing) })
}

// Hands one transaction Hermes built to the wallet, which signs and sends it. Reports the build's signature so Hermes
// can measure its fill (Engine IV), never the wallet.
export async function signAndSendOne(
  sign: SignAndSend,
  base64: string,
  usageId: string | null | undefined,
  report: SendReport,
): Promise<string> {
  const transaction = decodeTransaction(base64)
  const slot = await minContextSlot()
  let bytes: SignatureBytes
  try {
    bytes = await sign(transaction, slot)
  } catch (error) {
    reportFailure(usageId, report, error)
    if (nothingSent(error)) throw error
    throw new MaybeSent(MAYBE_SENT)
  }
  Hermes.reportSend(usageId, { ...report, step: 'wallet-send', result: 'sent' })
  const signature = signatureText(bytes)
  Hermes.reportUsage(usageId, signature)
  return signature
}

// More than one transaction (a stake pool's update before the deposit): one approval, the wallet sends them in order
export async function signAndSendMany(
  sign: SignAndSendMany,
  encoded: string[],
  usageId: string | null | undefined,
  report: SendReport,
): Promise<string[]> {
  const transactions = encoded.map(decodeTransaction)
  const slot = await minContextSlot()
  let bytes: SignatureBytes[]
  try {
    bytes = await sign(transactions, slot)
  } catch (error) {
    reportFailure(usageId, report, error)
    if (nothingSent(error)) throw error
    throw new MaybeSent(MAYBE_SENT)
  }
  Hermes.reportSend(usageId, { ...report, step: 'wallet-send', result: 'sent' })
  const signatures = bytes.map(signatureText)
  Hermes.reportUsage(usageId, signatures[signatures.length - 1])
  return signatures
}
