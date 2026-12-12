/**
 * The shapes the Hermes public API returns. Keep in step with backend/src/api/v1.ts and v1-openapi.ts.
 * Rates and shares are decimals: an apy of 0.05 is 5%.
 */

export type Token = 'SOL' | 'USDC';
export type Network = 'mainnet-beta' | 'devnet';
export type RouteType = 'liquid-staking' | 'lending' | 'lending-vault';
export type RiskTier = 'low' | 'moderate' | 'high';

/**
 * The Safety Score's method: a version that changes when what it measures changes, and a hash of the live settings
 * (the Top rated line, weights, deductions). Store both with a score: two scores compare only while both match.
 */
export interface ScoreMethod {
  /** The day the method last changed, YYYY-MM-DD */
  version: string;
  /** A hash of the live settings */
  settings: string;
}

export interface Meta {
  network: Network;
  /** When Hermes answered, ISO time */
  asOf: string;
  scoreMethod: ScoreMethod;
  [key: string]: unknown;
}

export interface HermesResponse<T, M extends Meta = Meta> {
  data: T;
  meta: M;
}

export interface SafetyPart {
  key: 'size' | 'track-record' | 'outflows' | 'exit';
  label: string;
  points: number;
  max: number;
  /** What was measured, in plain words */
  detail: string;
  source: string;
}

export interface SafetyDeduction {
  key: 'validator-spread' | 'incident' | 'backing' | 'watch';
  label: string;
  /** 0 or less: 0 when the check found nothing to take off */
  points: number;
  detail: string;
  source: string;
  link: string | null;
}

export interface Safety {
  /** 0 to 100: the parts less the deductions */
  score: number;
  parts: SafetyPart[];
  deductions: SafetyDeduction[];
}

/**
 * Hermes's own check of the chain that a token or share is fully backed and its value has not fallen.
 * ok: backed. waiting: a stake pool between a new epoch and its update. short: less behind it than holders are owed.
 * loss: its value fell in the last 30 days.
 */
export interface Backing {
  status: 'ok' | 'waiting' | 'short' | 'loss';
  detail: string;
  source: string;
  checkedAt: string;
}

export interface MarketTerms {
  /** In the route's token. null: no limit */
  depositLimit: number | null;
  /** What is left under the limit */
  depositRoom: number | null;
  borrowLimit: number | null;
  borrowers: {
    /** The highest share of their collateral's value borrowers may take */
    ltv: number;
    /** Where those loans are liquidated */
    liquidation: number;
    /** Kinds of collateral borrowers can post */
    collateral: number;
    /** The collateral that gets the highest LTV */
    against: string | null;
  } | null;
  /** The most that can leave per interval */
  withdrawalCap: { capacity: number; left: number; hours: number } | null;
  /** The protocol's or pool's cut */
  fee: { share: number; of: 'interest' | 'rewards' } | null;
}

export interface DepthPoint {
  /** SOL in, or tokens out */
  size: number;
  /** Share of value lost against the pool value. Negative: the market pays more. null: no route */
  cost: number | null;
  /** Jupiter's price impact, a share */
  impact: number | null;
}

export interface Depth {
  /** When the older of the two directions was read */
  at: string;
  /** Buying the token with SOL */
  in: DepthPoint[];
  /** Selling the token for SOL */
  out: DepthPoint[];
}

export interface Route {
  /** Hermes's id, e.g. jito */
  id: string;
  /** The route page's slug, e.g. jitosol */
  slug: string;
  name: string;
  protocol: string;
  type: RouteType;
  /** What you deposit */
  token: Token | 'USDT';
  /** The deposit token's mint address */
  mint: string;
  /** The token you receive, for liquid staking and Jupiter Lend */
  receipt: string | null;
  /** The mint of the token you receive. null when the deposit is a position in the protocol's accounts */
  receiptMint: string | null;
  /** A lending vault's curator */
  curator: string | null;
  /** Today's APY, a decimal. Never a promise of returns */
  apy: number;
  /** How far back the APY looks, or "today" */
  apyWindow: string;
  tvlUsd: number;
  /** Lending: share of the supply borrowed */
  utilization: number | null;
  /** Lending: share of the supply that can leave now */
  withdrawable: number | null;
  /** Share of value lost leaving today: 0 for lending, a swap back to SOL for liquid staking. null: not read yet */
  exitCost: number | null;
  risk: RiskTier;
  /** Safety Score at or above the Top rated line (80 by default) and risk low */
  topRated: boolean;
  /** null while any part of the score is missing */
  safety: Safety | null;
  backing: Backing | null;
  market: { terms: MarketTerms; sources: string[] } | null;
  /** What Hermes's minute watch sees on the route now. null when nothing */
  watch: Watch | null;
  deposit: {
    /** Deposit status on Hermes: beta routes are capped per deposit */
    status: 'live' | 'beta' | null;
    /** Whether Hermes takes deposits into it right now */
    open: boolean;
    /** Largest single deposit while in beta, in the route's token */
    cap: number | null;
    routeStatus: 'live' | 'paused' | 'delisted';
    reason: string | null;
  };
  /** Where the APY and TVL come from */
  source: string;
  updatedAt: string;
  links: {
    /** Opens the route in the Hermes app */
    app: string;
    /** The route's page on hermesagg.xyz */
    page: string;
    /** The protocol's own site */
    protocol: string;
  };
}

/** exposure: a staking token the route holds (Sanctum Infinity) or lends against jumped or fell, anywhere on Solana */
export type WatchKind = 'value-jump' | 'value-fall' | 'fast-outflow' | 'collateral' | 'exposure';

/** What Hermes's minute watch (12 Dec 2026, after the Hylo exploit) sees on a route */
export interface Watch {
  /** Whether Hermes paused new deposits into the route. Withdrawals never pause */
  depositsPaused: boolean;
  reason: string | null;
  /** When the hold ends unless the watch sees the sign again */
  until: string | null;
  events: {
    kind: WatchKind;
    title: string;
    detail: string;
    /** Whether this event paused new deposits */
    hold: boolean;
    since: string;
    lastSeen: string;
  }[];
}

export interface CollateralItem {
  mint: string;
  symbol: string;
  /** Deposited where it may back loans of the route's token, USD */
  depositedUsd: number;
  /** depositedUsd over the route's reserve: the most of it this collateral could back */
  share: number;
  /** The market's price now, USD (Jupiter's price API) */
  price: number | null;
  /** The price the protocol values it at, USD, when Hermes can read it */
  protocolPrice: number | null;
  /** What it should hold: a dollar, or its usual price in SOL */
  peg: 'usd' | 'sol' | null;
  /** Why Hermes flags it now: 5% or more off its peg, or valued 5% or more above the market */
  flag: string | null;
}

/** Lending: what borrowers post against the reserve the route lends into */
export interface Collateral {
  /** The largest 12 and every flagged one */
  items: CollateralItem[];
  kinds: number;
  depositedUsd: number;
  protocol: string;
  source: string;
  readAt: string;
}

/** A route from /v1/routes/{id}, with its swap depth (liquid staking) and collateral (lending) */
export interface RouteDetail extends Route {
  collateral: Collateral | null;
  depth: Depth | null;
}

export interface RoutesMeta extends Meta {
  count: number;
  topRatedMin: number;
}

export interface HistoryPoint {
  /** The start of the bin, ISO */
  at: string;
  /** The bin's median APY, a decimal */
  apy: number;
  tvlUsd: number;
  /** In the route's token */
  deposits: number | null;
  /** The bin's lowest Safety Score. null while the route had none */
  score: number | null;
}

export interface History {
  routeId: string;
  days: 7 | 30 | 90;
  /** '1 hour', '6 hours' or '1 day': APY, TVL and deposits are the bin's median, the score its lowest */
  bin: string;
  /** Hermes's first reading of this route, kept up to 90 days */
  since: string | null;
  points: HistoryPoint[];
}

export interface Change {
  at: string;
  label: string;
  before: string;
  after: string;
}

export interface Changes {
  routeId: string;
  /** When Hermes started recording this route's parameters */
  trackedSince: string | null;
  changes: Change[];
}

export interface Protocol {
  protocol: string;
  website: string;
  routes: { id: string; name: string; token: string; score: number | null; topRated: boolean; apy: number }[];
  tvlUsd: number;
  score: { min: number; max: number } | null;
  /** The worst backing check among its routes */
  backing: Backing | null;
  incidents: { label: string; points: number; detail: string; source: string; link: string | null }[];
}

export type MatchRisk = 'low' | 'moderate' | 'any';
export type MatchHorizon = '1m' | '6m' | '1y';
export type MatchAccess = 'any-day' | 'can-wait';

export interface MatchParams {
  token: Token;
  /** low: Top rated only. moderate: Safety 60 or more and not high risk. any: every route. Default low */
  risk?: MatchRisk;
  /** Default 1y */
  horizon?: MatchHorizon;
  /** any-day leaves out lending reserves 95% or more borrowed or held back. Default any-day */
  access?: MatchAccess;
  /** In the token. Default 1 */
  amount?: number;
}

export interface MatchResult {
  rank: number;
  /** What the amount leaves over the horizon at today's APY, the exit cost taken off. null: exit cost not read yet */
  leaves: number | null;
  route: Route;
}

export interface MatchMeta extends Meta {
  count: number;
  query: Required<MatchParams>;
  method: string;
}

export interface Fill {
  /** e.g. SOL>JitoSOL */
  pair: string;
  size: '<$10' | '$10-100' | '$100-1k' | '$1k-10k' | '$10k+' | 'unpriced';
  landed: number;
  /** Refused by the network for slippage */
  refused: number;
  /** What reached the wallet against the quote, in basis points. Below zero: more than quoted */
  meanBps: number | null;
  sdBps: number | null;
  p95Bps: number | null;
  /** What Hermes sets now. null: Jupiter's live estimate */
  slippageBps: number | null;
  via: { jito: number; 'jito-rpc': number; rpc: number; wallet: number };
}

export interface Fills {
  pairs: Fill[];
  /** Whether each chain of legs fit one transaction when Hermes last built it */
  fits: { key: string; fits: boolean; at: string }[];
}

/** A part of the Safety Score or a deduction, as /v1/methodology describes it */
export interface MethodItem {
  key: string;
  /** Points at most */
  max: number;
  measures: string;
  scale: string;
  source: string;
}

export interface Methodology {
  version: string;
  settings: { hash: string; values: Record<string, unknown> };
  scale: string;
  tiers: { low: string; moderate: string; high: string; reserveRule: string; unscored: string };
  topRated: string;
  parts: MethodItem[];
  deductions: MethodItem[];
  notCovered: string[];
  /** Newest first */
  changes: { version: string; changes: string[] }[];
}

export interface Status {
  deposits: { open: boolean; reason: string | null };
  maintenance: boolean;
  banner: { level: 'info' | 'warning' | 'critical'; message: string; link: string | null; linkLabel: string | null } | null;
  /** The Safety Score a route needs to be Top rated */
  topRatedMin: number;
}

export interface UptimeDay {
  /** YYYY-MM-DD, UTC */
  day: string;
  /** Share of the day's 5-minute slots the API ran */
  api: number | null;
  /** Share of listed routes with a live rate over the day, a slot the API missed counting as none */
  rates: number | null;
  /** Share of the day deposits were open, a slot the API missed counting as closed */
  deposits: number | null;
  slots: number;
  expected: number;
}

/** Whether Hermes is working right now, and its uptime from its own record */
export interface Health {
  /** degraded: a listed route has no live rate, or rate history is behind. paused: deposits are paused */
  status: 'normal' | 'degraded' | 'paused';
  api: { up: boolean; startedAt: string };
  /** missing: listed routes with no live rate right now */
  rates: { live: number; listed: number; missing: string[] };
  history: { recording: boolean; lastRecorded: string | null; behind: boolean };
  deposits: { open: boolean; maintenance: boolean; reason: string | null };
  banner: Status['banner'];
  /** A mark every 5 minutes the API ran, 90 days. null while the record can't be read */
  uptime: {
    since: string | null;
    slotMinutes: number;
    days: UptimeDay[];
    total: { api: number | null; rates: number | null; deposits: number | null; days: number };
  } | null;
}

// ---------- The Solana-wide watch ----------

/** A route exposed to a staking token, and what a sign on that token does there */
export interface WatchExposure {
  route: string;
  name: string;
  /** Sanctum Infinity holds it, or borrowers post it against the route */
  how: 'infinity' | 'collateral';
  /** The token's share of the route, decimal */
  share: number;
  action: 'pause' | 'alert' | 'record';
}

/** An open sign on a staking token: a value jump or fall past its line in the last day */
export interface WatchSign {
  token: string;
  mint: string | null;
  /** The Hermes route whose token this is, when it is one */
  route: string | null;
  kind: 'value-jump' | 'value-fall';
  title: string;
  detail: string;
  /** The move in value, decimal */
  move: number;
  threshold: number;
  /** Between two readings of the same epoch: the signature of the Hylo exploit */
  inEpoch: boolean | null;
  depositsPaused: boolean;
  since: string;
  lastSeen: string;
  exposure: WatchExposure[];
}

export interface WatchedToken {
  symbol: string;
  mint: string;
  pool: string;
  program: string;
  sol: number;
  /** SOL per token at the last reading */
  value: number | null;
  epoch: number | null;
  readAt: string | null;
  infinityShare: number | null;
  route: string | null;
}

/** Every staking token Hermes reads every 15 seconds across Solana, and the open signs */
export interface SolanaWatch {
  everySeconds: number;
  minSol: number;
  watched: number;
  programs: { program: string; name: string; pools: number; watched: number }[];
  lastRead: string | null;
  signs: WatchSign[];
  /** Every token watched, with tokens: true. null otherwise */
  tokens: WatchedToken[] | null;
}

// ---------- Webhooks ----------

export type WebhookEventName =
  | 'score.dropped'
  | 'apy.dropped'
  | 'liquidity.low'
  | 'depeg'
  | 'deposits.outflow'
  | 'terms.changed'
  | 'backing.failed'
  | 'watch.flagged'
  | 'collateral.flagged';

export interface WebhookEventInfo {
  name: WebhookEventName;
  /** When Hermes sends it */
  when: string;
}

export interface Webhook {
  id: string;
  url: string;
  events: WebhookEventName[];
  /** Route ids followed, or null for every route */
  routes: string[] | null;
  createdAt: string;
  /** false once 50 sends in a row failed, or the key was revoked. A test ping that lands turns it back on */
  active: boolean;
  disabledReason: string | null;
  lastAttemptAt: string | null;
  lastStatus: number | null;
  /** Failed sends in a row */
  failures: number;
}

/** A new webhook, with the secret that signs its posts. Shown in this answer only: keep it */
export interface NewWebhook extends Webhook {
  secret: string;
}

export interface WebhookTest {
  delivered: boolean;
  /** Your server's answer, or null when none came */
  status: number | null;
  error: string | null;
}

/** What Hermes posts to a webhook */
export interface WebhookEvent {
  /** evt_…: the same id on a retry, so you can drop a repeat */
  id: string;
  type: WebhookEventName | 'ping';
  createdAt: string;
  network: string;
  /** The route it is about, or null for a ping */
  route: {
    id: string;
    slug: string;
    name: string;
    protocol: string;
    token: Token;
    mint: string | null;
    receiptMint: string | null;
    apy: number;
    safety: { score: number } | null;
    topRated: boolean;
    links: { page: string; api: string };
  } | null;
  /** What changed: before and now, the changes, the exit cost... (see /v1/webhooks/events) */
  data: Record<string, unknown>;
  scoreMethod: ScoreMethod;
}

export interface ApiErrorBody {
  error: { code: string; message: string };
}
