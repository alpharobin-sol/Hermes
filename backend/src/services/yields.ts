import { logger } from '../utils/logger';
import { solanaNetwork } from '../config/runtime';
import { ROUTES, Category, DepositStatus, InputToken, depositCap, depositStatus, listingControl, offHermes } from '../registry/routes';
import { getRate, refreshRates, SOURCE_LABELS } from './rates';
import { refreshSafetyInputs, safetyScore, SafetyScore } from './safety';
import { recordSnapshots, Snapshot } from './history';
import { exitCost } from './exit-cost';
import { refreshDepth, routeDepth, RouteDepth } from './depth';
import { SolReserveDetail, solReserveDetail, swapSolReserve } from './sol-reserve';
import { routeStamp, RouteControl, scoring, Stamped } from './controls';
import { suspectRate, Suspect, medianFor } from './outliers';
import { routeMarket, RouteMarket } from './market';
import { payWithTerms } from './pay-with';
import { warmJito } from './jito';
import { runWatch, watchState } from './watch';
import { routeCollateral, RouteCollateral } from './collateral';

export type RiskTier = 'low' | 'moderate' | 'high';

export interface YieldRoute {
  id: string;
  protocol: string;
  name: string;
  category: Category;
  token: InputToken; // what the user deposits
  receipt: string | null; // token the user receives, e.g. JitoSOL
  curator: string | null; // a lending vault's curator, who picks the reserves it lends to
  apy: number; // decimal
  tvl: number; // USD
  risk: RiskTier; // band of the Safety Score, or from TVL while the route has no score
  safety: SafetyScore | null; // null while any part of the score is missing
  website: string;
  source: string; // where apy and tvl come from
  apyWindow: string | null; // how far back the APY looks, when it is measured from past values ("the last 10 epochs")
  // Part of apy a vault's curator pays in as a reward, a simple yearly rate, and when what's left runs out at today's
  // pace (ISO). Null when none.
  reward: { apy: number; endsAt: string } | null;
  updatedAt: string;
  utilization: number | null; // lending only: share of the supply that is borrowed, 1 = all of it
  withdrawable: number | null; // lending only: share of the supply that can be withdrawn right now
  deposit: DepositStatus | null; // in-app deposit on the network the API runs on
  depositCap: number | null; // largest single deposit while in beta on mainnet, in `token`
  exitCost: number | null; // share of value lost leaving today: 0 for lending, a swap back to SOL for liquid staking
  solReserve: number | null; // SOL a deposit needs beyond the amount (fees, accounts it opens): kept back from SOL, needed beside USDC or USDT
  solReserveParts: SolReserveDetail['parts'] | null; // what makes up solReserve, for the route's costs
  solReserveOpen: number | null; // the same for a wallet that already holds the accounts a first deposit opens
  // Paid with another token (Pay with): one swap into a token the route holds in the wallet, or a swap then the deposit
  payWith: { steps: 1 | 2; solReserve: number | null } | null;
  topRated: boolean; // Safety Score at or above the Top rated line, risk low, and not kept out by the admin
  // From the admin. paused: shown, no new deposits. delisted: off the site, still in Portfolio and alerts for holders.
  status: 'live' | 'paused' | 'delisted';
  statusReason: string | null; // why, shown to users while paused or delisted
  market: RouteMarket | null; // deposit room, borrowers' terms, fees and the backing check (services/market.ts)
  depth: RouteDepth | null; // liquid staking: what a swap in or out costs at six sizes (services/depth.ts)
  collateral: RouteCollateral | null; // lending: what borrowers post against the reserve and its price (services/collateral.ts)
  watch: RouteWatch | null; // what the minute watch sees on the route now, null when nothing (services/watch.ts)
}

export interface RouteWatch {
  depositsPaused: boolean;
  reason: string | null;
  until: string | null; // when the hold ends unless the watch sees the sign again
  events: { kind: string; title: string; detail: string; hold: boolean; since: string; lastSeen: string }[];
}

function routeWatch(routeId: string): RouteWatch | null {
  const state = watchState(routeId);
  if (!state.held && state.events.length === 0) return null;
  return {
    depositsPaused: state.held,
    reason: state.hold?.reason ?? null,
    until: state.hold ? new Date(state.hold.until).toISOString() : null,
    events: state.events.map((event) => ({
      kind: event.kind,
      title: event.title,
      detail: event.detail,
      hold: event.hold,
      since: new Date(event.firstAt).toISOString(),
      lastSeen: new Date(event.lastAt).toISOString(),
    })),
  };
}

/**
 * Risk tier: low at a Safety Score of 80 or more, moderate from 60, high below (the admin's Controls can move both).
 * Without a score it comes from TVL: low at $100M or more, moderate from $10M, high below.
 * A lending reserve with 95% or more borrowed or held back is at least moderate, since withdrawals may have to wait.
 * It does not measure contract or depeg risk.
 */
export function riskTier(tvl: number, locked?: number, score?: number): RiskTier {
  const rules = scoring();
  const tier: RiskTier =
    score !== undefined
      ? score >= rules.topRatedMin ? 'low' : score >= rules.moderateMin ? 'moderate' : 'high'
      : tvl >= 100_000_000 ? 'low' : tvl >= 10_000_000 ? 'moderate' : 'high';
  if (tier === 'low' && locked !== undefined && locked >= 1 - rules.reserveRule) return 'moderate';
  return tier;
}

// Top rated: a Safety Score of 80 or more and risk level low, so no lending reserve nearly all borrowed or held back,
// unless the admin keeps the route out. The app opens on these routes, alerts point to them, and a split goes only
// into them.
export const TOP_RATED_MIN_SCORE = 80;
export const topRatedMin = () => scoring().topRatedMin;
export const isTopRated = (route: YieldRoute) => route.topRated;

// How long a request waits for Safety Score history that is still loading, e.g. just after a restart
const SAFETY_WAIT_MS = 12_000;

// View-only routes (no in-app deposit on this network) stay in the registry and keep their live
// rates, but the site leaves them out until each one gets an in-app deposit. Set to true to show them.
const SHOW_VIEW_ONLY_ROUTES = process.env.SHOW_VIEW_ONLY_ROUTES === 'true';

// Every registry route with what the admin needs beside it: its controls, whether its rate is suspect or missing
export interface AdminRoute {
  id: string;
  protocol: string;
  name: string;
  category: Category;
  token: InputToken;
  receipt: string | null;
  stage: DepositStatus | null; // beta or live on this network, from the registry. null: view only.
  control: Stamped<RouteControl>;
  route: YieldRoute | null; // null while its rate source fails
  suspect: Suspect | null;
  median: number | null; // its APY's 24-hour median in Hermes history
  rateAgeMs: number | null;
}

interface Row {
  config: (typeof ROUTES)[number];
  route: YieldRoute | null;
  suspect: Suspect | null;
}

async function buildRows(token?: InputToken, includeViewOnly = true): Promise<Row[]> {
  const network = solanaNetwork();
  const routes = ROUTES.filter(
    (route) => (!token || route.token === token) && (includeViewOnly || depositStatus(route, network) !== null)
  );

  const [rates, reserveDetails, openDetails, swapReserve] = await Promise.all([
    Promise.all(routes.map((route) => getRate(route.source))),
    Promise.all(routes.map((route) => solReserveDetail(route))),
    Promise.all(routes.map((route) => solReserveDetail(route, true))),
    swapSolReserve(),
  ]);

  const reserves = reserveDetails.map((detail) => detail?.total ?? null);

  // Scores come from cached history. If some are missing, give the refresh a moment to fill them.
  if (routes.some((route, i) => rates[i] && !safetyScore(route, rates[i]))) {
    await Promise.race([refreshSafetyInputs(), new Promise((resolve) => setTimeout(resolve, SAFETY_WAIT_MS))]);
  }

  return routes.map((route, i): Row => {
    const rate = rates[i];
    // No rate, no row
    if (!rate) return { config: route, route: null, suspect: null };
    const safety = safetyScore(route, rate);
    // Share of deposits that can't leave right now: borrowed (Kamino) or not withdrawable (Jupiter Lend, vaults)
    const locked = rate.utilization ?? (rate.withdrawable !== undefined ? 1 - rate.withdrawable : undefined);
    const control = listingControl(route);
    const risk = riskTier(rate.tvl, locked, safety?.score);
    const suspect = control.trustRate ? null : suspectRate(route.id, rate.apy);

    const row: YieldRoute = {
      id: route.id,
      protocol: route.protocol,
      name: route.name,
      category: route.category,
      token: route.token,
      receipt: route.receipt?.symbol ?? null,
      curator: route.curator ?? null,
      apy: rate.apy,
      tvl: rate.tvl,
      risk,
      safety,
      website: route.website,
      source: rate.source ?? SOURCE_LABELS[route.source.kind],
      apyWindow: rate.apyWindow ?? null,
      reward: rate.reward ? { apy: rate.reward.apy, endsAt: new Date(rate.reward.endsAt).toISOString() } : null,
      updatedAt: new Date(rate.updatedAt).toISOString(),
      utilization: rate.utilization ?? null,
      withdrawable: rate.withdrawable ?? null,
      deposit: depositStatus(route, network),
      depositCap: depositCap(route, network),
      exitCost: exitCost(route, rate),
      solReserve: reserves[i],
      solReserveParts: reserveDetails[i]?.parts ?? null,
      solReserveOpen: openDetails[i]?.total ?? null,
      payWith: payWithTerms(route, network, swapReserve, reserves[i]),
      // Hermes leads with a route only while it takes deposits
      topRated: !!safety && safety.score >= scoring().topRatedMin && risk === 'low' && !control.excludeTopRated && control.status === 'live',
      status: control.status,
      statusReason: control.status === 'live' ? null : control.reason,
      market: routeMarket(route.id),
      depth: routeDepth(route, rate),
      collateral: routeCollateral(route.id),
      watch: routeWatch(route.id),
    };
    return { config: route, route: row, suspect };
  });
}

/**
 * Registry routes that have a live rate, highest APY first.
 * Only routes Hermes can deposit into, unless includeViewOnly or SHOW_VIEW_ONLY_ROUTES is set. Routes delisted in the
 * admin and rates that look broken (services/outliers.ts) stay off, unless includeDelisted: alerts still follow a
 * delisted route people hold. includeSuspect keeps a broken-looking rate in, for alerts and webhooks.
 */
export async function getYieldRoutes(
  token?: InputToken,
  includeViewOnly: boolean = SHOW_VIEW_ONLY_ROUTES,
  opts: { includeDelisted?: boolean; includeSuspect?: boolean } = {}
): Promise<YieldRoute[]> {
  const rows = await buildRows(token, includeViewOnly);
  return rows
    .filter((row) => row.route && (opts.includeSuspect || !row.suspect) && (opts.includeDelisted || row.route.status !== 'delisted'))
    .map((row) => row.route!)
    .sort((a, b) => b.apy - a.apy);
}

/**
 * Every registry route for the admin, rate or not, with its controls and checks
 */
export async function adminRoutes(): Promise<AdminRoute[]> {
  const network = solanaNetwork();
  // Routes off Hermes (registry/routes.ts) stay out of every admin view: Hermes doesn't offer them
  const rows = (await buildRows(undefined, true)).filter(({ config }) => !offHermes(config));
  return rows.map(({ config, route, suspect }) => ({
    id: config.id,
    protocol: config.protocol,
    name: config.name,
    category: config.category,
    token: config.token,
    receipt: config.receipt?.symbol ?? null,
    stage: depositStatus(config, network),
    control: routeStamp(config.id),
    route,
    suspect,
    median: medianFor(config.id),
    rateAgeMs: route ? Date.now() - Date.parse(route.updatedAt) : null,
  }));
}

// Every route's current rate, for Hermes's own history
async function collectSnapshots(): Promise<Snapshot[]> {
  const rows = await Promise.all(
    ROUTES.map(async (route): Promise<Snapshot | null> => {
      const rate = await getRate(route.source);
      if (!rate) return null;
      return {
        routeId: route.id,
        apy: rate.apy,
        tvlUsd: rate.tvl,
        deposits: rate.deposits,
        tokenValue: rate.tokenValue,
        withdrawable: rate.withdrawable,
        safetyScore: safetyScore(route, rate)?.score,
      };
    })
  );
  return rows.filter((row): row is Snapshot => row !== null);
}

/**
 * Keep the rate and Safety Score caches warm so user requests never wait on a cold fetch,
 * and record history every 10 minutes when DATABASE_URL is set
 */
export function startRateRefresh(intervalMs: number = 60 * 1000): NodeJS.Timeout {
  // Safety Score history goes after the rates: DefiLlama deposit history needs each route's pool id
  const refresh = () =>
    refreshRates()
      // The swap depth (the exit costs and the score's exit sale among it) runs on its own in Jupiter's background
      // lane and takes minutes, so nothing here waits for it. Snapshots after the score's inputs, so each carries the
      // route's Safety Score.
      .then(() => {
        // The minute watch (after Hylo): every route's value, deposits and collateral against its normal, right after
        // the rates it reads
        void runWatch();
        void refreshDepth();
        // Jito's tip floor and tip accounts, so a swap built next never waits on them
        warmJito();
        return refreshSafetyInputs();
      })
      .then(() => recordSnapshots(collectSnapshots))
      .catch((error) => logger.error('Rate refresh failed:', error));
  refresh();
  return setInterval(refresh, intervalMs);
}
