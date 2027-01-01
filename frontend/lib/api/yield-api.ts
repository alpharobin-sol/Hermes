// lib/api/yield-api.ts

import { SOLANA_NETWORK, type SolanaNetwork } from "../network";

const API_BASE_URL =
  (globalThis as any).__APP_API_BASE_URL ??
  process.env.NEXT_PUBLIC_API_BASE_URL ??
  "http://localhost:3000";

// Local dev and Vercel previews only (next.config.mjs sets NEXT_PUBLIC_API_PROXY): the API's CORS list allows the
// production site, not localhost or preview hosts, so the browser calls a same-origin path that Next forwards to the
// API. Production never sets it and calls the API directly, as before. Server-side fetches always go direct.
const API_PROXY = process.env.NEXT_PUBLIC_API_PROXY === "1";

export function getFullUrl(path: string): string {
  if (API_PROXY && typeof window !== "undefined") {
    return `/api-proxy${path.startsWith("/") ? path : `/${path}`}`;
  }
  if (
    typeof window !== "undefined" &&
    API_BASE_URL.includes(window.location.origin)
  ) {
    return path.startsWith("/") ? path : `/${path}`;
  }
  const base = API_BASE_URL.endsWith("/")
    ? API_BASE_URL.slice(0, -1)
    : API_BASE_URL;
  const p = path.startsWith("/") ? path : `/${path}`;
  return `${base}${p}`;
}

export type RiskTier = "low" | "moderate" | "high";

// live: passed every integration check, including a real deposit. beta: built and simulated, not yet proven with real funds.
export type DepositStatus = "live" | "beta";

// One part of the Safety Score, worth up to `max` points
export interface SafetyPart {
  key: "size" | "track-record" | "outflows" | "exit";
  label: string;
  points: number;
  max: number;
  detail: string; // what was measured, in plain words
  source: string;
}

// 0 to 100 from live data: size, track record, 30-day outflows and exit (which counts a depeg), less deductions for
// the backing check, validator spread and incidents. Not contract risk.
// Points taken off the parts' sum. 0 when the check found nothing to take off.
export interface SafetyDeduction {
  key: "validator-spread" | "incident" | "backing" | "watch";
  label: string;
  points: number;
  detail: string;
  source: string;
  link?: string;
}

export interface SafetyScore {
  score: number;
  parts: SafetyPart[];
  deductions?: SafetyDeduction[];
}

// What a route's market looks like right now (the API's services/market.ts)
export interface MarketTerms {
  depositLimit: number | null; // in the route's token. null: no limit
  depositRoom: number | null; // what is left under the limit
  borrowLimit: number | null;
  borrowers: { ltv: number; liquidation: number; collateral: number; against: string | null } | null; // the highest LTV any collateral gets
  withdrawalCap: { capacity: number; left: number; hours: number } | null; // the most that can leave per period
  fee: { share: number; of: "interest" | "rewards" } | null; // the protocol's or pool's cut
}

// Hermes's check, from the chain, that what holders are owed is there. waiting: a stake pool between an epoch's start
// and its update. short: less than holders are owed. loss: a token's or share's value fell in the last 30 days.
export type BackingStatus = "ok" | "waiting" | "short" | "loss";

export interface RouteMarket {
  terms: MarketTerms;
  sources: string[]; // where the terms were read
  backing: { status: BackingStatus; detail: string; source: string; checkedAt: string } | null;
}

// A staking token's swap depth: what a Jupiter swap of each size costs against the token's value in its pool, both ways.
// Sizes are SOL to buy the token and tokens to sell it. cost: a share, negative when the market pays more than the pool.
// null: Jupiter found no route at that size.
export interface DepthPoint {
  size: number
  cost: number | null
  impact: number | null
}

export interface RouteDepth {
  at: string // when the older of the two directions was read
  in: DepthPoint[]
  out: DepthPoint[]
}

// Collateral borrowers post against the reserve a lending route lends into (the API's services/collateral.ts, 12 Dec
// 2026, after the Hylo exploit): what it is, how much, and whether it still holds the price the protocol counts it at
export interface CollateralItem {
  mint: string
  symbol: string
  depositedUsd: number // deposited where it may back loans of the route's token
  share: number // depositedUsd over the route's reserve. Above 1 when the collateral is larger than the reserve
  price: number | null // the market's price now, USD (Jupiter)
  protocolPrice: number | null // the price the protocol values it at, USD, when the API can read it
  peg: "usd" | "sol" | null // what it should hold: a dollar, or its usual price in SOL
  flag: string | null // why Hermes flags it now, in words
}

export interface RouteCollateral {
  items: CollateralItem[] // the largest 12 and every flagged one
  kinds: number
  depositedUsd: number
  protocol: string
  source: string
  readAt: string
}

// What Hermes's minute watch sees on a route now (the API's services/watch.ts): a value jump or fall, deposits leaving
// fast, or collateral off its price. depositsPaused: Hermes holds new deposits until it clears.
export interface RouteWatch {
  depositsPaused: boolean
  reason: string | null
  until: string | null
  events: { kind: "value-jump" | "value-fall" | "fast-outflow" | "collateral"; title: string; detail: string; hold: boolean; since: string; lastSeen: string }[]
}

// A change to a route's market parameters, worded by the API
export interface MarketChange {
  at: string;
  label: string;
  before: string;
  after: string;
}

export type SolReservePartKind = "token-account" | "protocol-accounts" | "swap-account" | "fees" | "wallet-minimum";
export interface SolReservePart {
  kind: SolReservePartKind;
  sol: number;
  opened?: boolean; // the connected wallet already holds this account, so a deposit pays nothing for it (sol 0)
}

// What a deposit into one route keeps back in SOL for one wallet, part by part
export interface SolReserveDetail {
  total: number;
  parts: SolReservePart[];
}

// One route from GET /api/yields
export interface YieldRoute {
  id: string;
  protocol: string;
  name: string;
  category: "liquid-staking" | "lending";
  curator?: string | null; // a lending vault's curator, who picks the reserves it lends to
  solReserve?: number | null; // SOL a deposit needs beyond the amount (fees, accounts it opens): kept back from SOL, needed beside USDC or USDT
  // What makes up solReserve, counted for a first deposit: the route's token account or the protocol's accounts (rent
  // the wallet keeps), a wrapped SOL account a swap closes again, the wallet's minimum, and the network fee's ceiling
  solReserveParts?: SolReservePart[] | null;
  solReserveOpen?: number | null; // the same for a wallet that already holds the accounts a first deposit opens
  // The first-deposit figure, kept when the app swaps in the connected wallet's own hold-back (a split still counts
  // every part as a first deposit, as the API does)
  solReserveFirst?: number | null;
  // Paid with another token (Pay with): 1, one swap into the token the route holds in the wallet; 2, a swap, then the
  // deposit. solReserve: SOL kept back when paying in SOL, or needed beside another token.
  payWith?: { steps: 1 | 2; solReserve: number | null } | null;
  token: string; // what the user deposits
  receipt: string | null; // token the user receives, e.g. JitoSOL
  apy: number; // decimal
  tvl: number; // USD
  risk: RiskTier; // band of the Safety Score (from TVL when unscored); lending reserves 95% or more borrowed are at least moderate
  safety?: SafetyScore | null; // null while any part of the score is missing
  website: string;
  source: string; // where apy and tvl come from
  apyWindow?: string | null; // how far back the APY looks when measured from past values: "the last 10 epochs", "14 days"
  // Part of apy a vault's curator pays into the vault as a reward, a simple yearly rate, until endsAt (ISO), when what's
  // left runs out at today's pace. Null or absent when none.
  reward?: { apy: number; endsAt: string } | null
  updatedAt: string;
  utilization?: number | null; // lending only: share of the supply that is borrowed, 1 = all of it
  withdrawable?: number | null; // lending only: share of the supply that can be withdrawn right now
  deposit: DepositStatus | null; // null: view only, deposit in the protocol's app
  depositCap: number | null; // largest single deposit while in beta on mainnet, in `token`
  exitCost?: number | null; // share of value lost leaving today: 0 for lending, a swap back to SOL for liquid staking
  topRated?: boolean; // the API's call: the Top rated line, risk low, and not kept out in the admin
  status?: "live" | "paused" | "delisted"; // set in the admin: paused takes no new deposits, delisted is off the site
  statusReason?: string | null; // why, while paused or delisted
  market?: RouteMarket | null; // deposit room, borrowers' terms, fees and the backing check. null while nothing is read
  depth?: RouteDepth | null; // liquid staking: what a swap in or out costs at six sizes, read every 30 minutes
  collateral?: RouteCollateral | null; // lending: what borrowers post against the reserve, read every minute
  watch?: RouteWatch | null; // what the minute watch sees on the route now. null when nothing
}

export class YieldAPI {
  // Routes for one deposit token, or for every token when `token` is left out
  // revalidate: on the server, let Next reuse the answer for this many seconds. The browser always asks fresh.
  static async getRoutes(token?: string, opts?: { signal?: AbortSignal; revalidate?: number }): Promise<YieldRoute[]> {
    const query = token ? `?token=${encodeURIComponent(token)}` : "";
    const res = await fetch(getFullUrl(`/api/yields${query}`), {
      ...(opts?.revalidate != null ? { next: { revalidate: opts.revalidate } } : { cache: "no-cache" as RequestCache }),
      signal: opts?.signal,
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) throw new Error(json?.error || "Failed to fetch yields");

    // Rows without an id come from an older API version and cannot be deposited into or linked
    const routes: YieldRoute[] = (Array.isArray(json.data) ? json.data : []).filter(
      (route: any) => typeof route?.id === "string" && typeof route?.name === "string"
    );

    // Deposits built for another network would fail or land on the wrong chain, so show those routes as view only
    const network: SolanaNetwork = json.network ?? "mainnet-beta";
    if (network !== SOLANA_NETWORK) {
      console.warn(`Hermes API network (${network}) does not match the app (${SOLANA_NETWORK}). In-app deposits are off.`);
      return routes.map((route) => ({ ...route, deposit: null }));
    }
    return routes;
  }

  // What a deposit into each route keeps back in SOL for this wallet: none for accounts it already holds
  static async getHoldBacks(address: string, opts?: { signal?: AbortSignal }): Promise<Record<string, SolReserveDetail>> {
    const res = await fetch(getFullUrl(`/api/deposit/hold-backs/${encodeURIComponent(address)}`), { cache: "no-store", signal: opts?.signal });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success || typeof json.data !== "object") throw new Error(json?.error || "Hold-backs are unavailable right now");
    return json.data as Record<string, SolReserveDetail>;
  }

  // One route's APY, TVL and deposits over the last 7, 30 or 90 days, from Hermes's own readings
  static async getHistory(id: string, days: HistoryRange, opts?: { signal?: AbortSignal; revalidate?: number }): Promise<RouteHistory> {
    const res = await fetch(getFullUrl(`/api/yields/${encodeURIComponent(id)}/history?days=${days}`), {
      ...(opts?.revalidate != null ? { next: { revalidate: opts.revalidate } } : {}),
      signal: opts?.signal,
    });
    const json = await res.json().catch(() => ({}));
    // An API older than the history (a 404 for the path itself) reads the same as history being off
    if (!res.ok || !json?.success) throw new Error(res.status === 404 && json?.error !== "Unknown route" ? "Rate history is unavailable right now" : json?.error || "Rate history is unavailable right now");
    return json.data as RouteHistory;
  }

  // Changes to one route's market parameters over the last 90 days. revalidate: as in getRoutes.
  static async getChanges(id: string, opts?: { signal?: AbortSignal; revalidate?: number }): Promise<RouteChanges> {
    const res = await fetch(getFullUrl(`/api/yields/${encodeURIComponent(id)}/changes`), {
      ...(opts?.revalidate != null ? { next: { revalidate: opts.revalidate } } : {}),
      signal: opts?.signal,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) throw new Error(json?.error || "The change record is unavailable right now");
    return json.data as RouteChanges;
  }
}

export type HistoryRange = 7 | 30 | 90;

export interface RouteChanges {
  routeId: string;
  since: string | null; // when Hermes began keeping the route's parameters
  changes: MarketChange[]; // the last 90 days, newest first
}

export interface RouteHistory {
  routeId: string;
  days: HistoryRange;
  bin: string; // "1 hour", "6 hours" or "1 day": each point is the median of its bin
  since: string | null; // Hermes's first reading of the route
  points: { at: string; apy: number; tvlUsd: number; deposits: number | null; score?: number | null }[]; // score: the lowest in its bin
  // The minute watch's signs on the route in the same days (absent from an API older than 14 Dec 2026)
  watch?: { at: string; until: string | null; kind: string; title: string; hold: boolean }[];
  watchSince?: string; // the watch began recording signs then
}
