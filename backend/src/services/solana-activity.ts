import { logger } from '../utils/logger';
import { HERMES_ROUTES, TOKENS } from '../registry/routes';
import { coingecko, coingeckoPlan, dexName, WSOL_MINT } from './coingecko';
import { dbReady, pool } from './db';
import { Run } from './ingestion';
import {
  AssetObservation,
  CoinMarket,
  isAddress,
  NETWORK,
  parseCoinMarkets,
  parseDailyCandles,
  parsePools,
  parseTokens,
  PoolObservation,
  Rejections,
  TokenMeta,
} from './solana-activity-normalize';
import {
  byAsset,
  byDex,
  CandleSet,
  confidenceOf,
  DAY_MS,
  Filter,
  HOUR_MS,
  GROWTH_FLOOR_USD,
  liquiditySeries,
  matches,
  overview,
  pairLinks,
  poolMetrics,
  PoolView,
  Reading,
  startOfDay,
  volumeSeries,
  Window,
  WINDOW_DAYS,
} from './solana-activity-metrics';

/**
 * SOLANA ACTIVITY (15 Dec 2026, the owner's Solana intelligence brief, phases 2 and 3): Hermes's tracked dataset of
 * Solana DEX pools and the tokens in them, read from CoinGecko's onchain data, and Hermes's own figures over it.
 *
 * - Which pools: the pools of Hermes's route tokens (SOL, USDC and each staking token a route gives) and of any token the
 *   admin adds, Solana's top pools by 24-hour volume, and pools created in the last two days, each kept only when both
 *   its tokens are listed on CoinGecko and its liquidity clears a floor (unlisted tokens report made-up depth: on
 *   15 Dec 2026 a "Stellar / USDC" pool showed $1.86B). Up to a cap set by the CoinGecko plan, deepest first.
 * - What is read: every tracked pool and token on a schedule set by the plan, and each pool's daily candles once a UTC
 *   day. A plan without onchain data (no key) leaves the page unavailable, said so, never filled in.
 * - What is kept: CoinGecko's numbers in memory only, refreshed within the day, as its terms ask; Hermes's liquidity
 *   readings for 25 hours. The database keeps the pools' addresses and when Hermes saw them (activity_pools) and a log
 *   of every read (ingestion_runs). Never a wallet or any personal data.
 * - Never all of Solana: every figure is over the tracked dataset and says so.
 */

const MINUTE_MS = 60 * 1000;
const FRESH_MS = DAY_MS; // CoinGecko's data is refreshed within a day, or dropped
const READINGS_MS = 25 * HOUR_MS;
const BATCH = 30; // addresses per multi call: every paid plan takes 30, Analyst and above take 50

export interface Budget {
  maxPools: number;
  observeMs: number; // pools and tokens read this often
  discoverMs: number; // the dataset rebuilt this often
  topPages: number; // pages of Solana's top pools read in discovery (20 each)
  newPools: boolean; // read the pools created in the last two days
  candlesPerTick: number; // pools whose daily candles are read each minute
  gapMs: number; // pause between calls
}

// Analyst on the key Render has (free until 31 Dec 2026): about 800 calls a day of its 500,000 a month. Demo: about
// 90 a day of its 10,000, shared with the rest of Hermes. No key: no onchain data.
const BUDGETS: Record<'pro' | 'demo', Budget> = {
  pro: { maxPools: 150, observeMs: 20 * MINUTE_MS, discoverMs: 6 * HOUR_MS, topPages: 10, newPools: true, candlesPerTick: 4, gapMs: 300 },
  demo: { maxPools: 30, observeMs: 2 * HOUR_MS, discoverMs: 24 * HOUR_MS, topPages: 3, newPools: false, candlesPerTick: 1, gapMs: 2500 },
};

export function budget(): Budget | null {
  const plan = coingeckoPlan();
  return plan === 'free' ? BUDGETS.demo : BUDGETS[plan];
}

// ---- Tracking settings (the admin's, kept in app_settings as solana_activity) ----

export interface TrackingConfig {
  enabled: boolean;
  maxPools: number | null; // under the plan's cap; null takes the cap
  minLiquidityUsd: number; // for Solana's top pools and new pools
  minRouteLiquidityUsd: number; // for the pools of Hermes's route tokens and the admin's tokens
  extraMints: string[]; // tokens whose pools join the dataset
  extraPools: string[]; // pools always in the dataset
  excludedPools: string[]; // pools never in it
}

export const DEFAULT_CONFIG: TrackingConfig = {
  enabled: true,
  maxPools: null,
  minLiquidityUsd: 100_000,
  minRouteLiquidityUsd: 25_000,
  extraMints: [],
  extraPools: [],
  excludedPools: [],
};

let config: TrackingConfig = { ...DEFAULT_CONFIG };

const uniqueAddresses = (values: unknown, max: number): string[] | null => {
  if (!Array.isArray(values)) return null;
  const out = [...new Set(values.map((value) => (typeof value === 'string' ? value.trim() : value)))];
  if (out.length > max || !out.every(isAddress)) return null;
  return out as string[];
};

/** Checks the admin's settings. A reason when something is wrong, never a partial save. */
export function validateConfig(input: unknown): { config: TrackingConfig } | { error: string } {
  const value = (input ?? {}) as Record<string, unknown>;
  const next: TrackingConfig = { ...config };
  if ('enabled' in value) {
    if (typeof value.enabled !== 'boolean') return { error: 'enabled must be true or false' };
    next.enabled = value.enabled;
  }
  if ('maxPools' in value) {
    if (value.maxPools === null) next.maxPools = null;
    else if (!Number.isInteger(value.maxPools) || (value.maxPools as number) < 5 || (value.maxPools as number) > 200) {
      return { error: 'maxPools must be a whole number from 5 to 200, or null for the plan’s cap' };
    } else next.maxPools = value.maxPools as number;
  }
  for (const key of ['minLiquidityUsd', 'minRouteLiquidityUsd'] as const) {
    if (!(key in value)) continue;
    const amount = value[key];
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 1_000 || amount > 100_000_000) {
      return { error: `${key} must be from 1,000 to 100,000,000 dollars` };
    }
    next[key] = Math.round(amount);
  }
  for (const key of ['extraMints', 'extraPools', 'excludedPools'] as const) {
    if (!(key in value)) continue;
    const list = uniqueAddresses(value[key], 50);
    if (!list) return { error: `${key} must be a list of up to 50 Solana addresses` };
    next[key] = list;
  }
  return { config: next };
}

export function trackingConfig(): TrackingConfig {
  return { ...config, extraMints: [...config.extraMints], extraPools: [...config.extraPools], excludedPools: [...config.excludedPools] };
}

export async function saveConfig(next: TrackingConfig): Promise<boolean> {
  if (!(await dbReady())) return false;
  await pool!.query(
    `insert into app_settings (key, value) values ('solana_activity', $1) on conflict (key) do update set value = excluded.value`,
    [JSON.stringify(next)]
  );
  const rediscover = JSON.stringify({ ...config, enabled: true }) !== JSON.stringify({ ...next, enabled: true });
  config = next;
  // New tokens, pools, floors or caps take effect at the next discovery, run straight away
  if (rediscover) jobs.discovery.nextAt = 0;
  return true;
}

async function loadConfig(): Promise<void> {
  if (!(await dbReady())) return;
  try {
    const { rows } = await pool!.query(`select value from app_settings where key = 'solana_activity'`);
    if (!rows[0]) return;
    const parsed = validateConfig(JSON.parse(rows[0].value));
    if ('config' in parsed) config = parsed.config;
    else logger.warn(`Solana activity settings ignored: ${parsed.error}`);
  } catch (error: any) {
    logger.warn(`Couldn't read the Solana activity settings: ${error.message}`);
  }
}

const enabled = () => config.enabled && process.env.SOLANA_ACTIVITY !== 'off';

function maxPools(): number {
  const cap = budget()?.maxPools ?? 0;
  return config.maxPools === null ? cap : Math.min(config.maxPools, cap);
}

// ---- State: CoinGecko's observations in memory, the tracked set mirrored in the database ----

interface Tracked {
  address: string;
  dexId: string;
  baseMint: string;
  quoteMint: string;
  sources: Set<string>;
  firstSeenAt: number;
}

const tracked = new Map<string, Tracked>();
const observations = new Map<string, PoolObservation>();
const tokens = new Map<string, TokenMeta>();
const dexNames = new Map<string, string>();
const assets = new Map<string, AssetObservation>();
const markets = new Map<string, CoinMarket>();
const candles = new Map<string, CandleSet>();
const readings = new Map<string, Reading[]>();
let round = 0;

interface JobState {
  nextAt: number;
  lastSuccessAt: number | null;
  lastAttemptAt: number | null;
  lastStatus: string | null;
  failures: number;
}

const job = (): JobState => ({ nextAt: 0, lastSuccessAt: null, lastAttemptAt: null, lastStatus: null, failures: 0 });
const jobs = { discovery: job(), pools: job(), assets: job(), candles: job() };
type JobName = keyof typeof jobs;

/** After a failure the next try waits longer each time, up to the job's own interval; a rate limit waits at least 2 minutes */
function backoff(state: JobState, every: number, category: string | null): void {
  state.failures++;
  const wait = Math.min(every, MINUTE_MS * 2 ** Math.min(state.failures, 6));
  state.nextAt = Date.now() + (category === 'rate-limit' ? Math.max(wait, 2 * MINUTE_MS) : wait);
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The mints Hermes routes with: SOL, USDC and every staking token a route gives */
export function routeMints(): string[] {
  const mints = new Set<string>([WSOL_MINT, TOKENS.USDC.mint]);
  for (const route of HERMES_ROUTES) if (route.category === 'liquid-staking' && route.receipt) mints.add(route.receipt.mint);
  return [...mints];
}

function remember(parsed: { tokens: Map<string, TokenMeta>; dexes: Map<string, string> }): void {
  for (const [mint, meta] of parsed.tokens) tokens.set(mint, meta);
  for (const [id, name] of parsed.dexes) dexNames.set(id, name);
}

function observe(obs: PoolObservation): void {
  observations.set(obs.address, obs);
  const list = readings.get(obs.address) ?? [];
  // One reading per round
  if (!list.length || list[list.length - 1].round !== round) list.push({ at: obs.observedAt, round, usd: obs.liquidityUsd });
  const cutoff = Date.now() - READINGS_MS;
  readings.set(
    obs.address,
    list.filter((reading) => reading.at >= cutoff)
  );
}

/** Both tokens listed on CoinGecko: a pool of an unlisted token can report any depth */
const listed = (obs: PoolObservation) => Boolean(tokens.get(obs.baseMint)?.coinId && tokens.get(obs.quoteMint)?.coinId);

// ---- Discovery ----

interface Candidate {
  obs: PoolObservation;
  sources: Set<string>;
  priority: number; // 0 the admin's pools, 1 route and admin tokens, 2 top pools, 3 new pools
}

async function discover(): Promise<void> {
  const plan = budget()!;
  const run = new Run('discovery', 'coingecko');
  const rejected = new Rejections();
  const candidates = new Map<string, Candidate>();
  const filtered = { unlisted: 0, belowFloor: 0, excluded: 0 };
  const excluded = new Set(config.excludedPools);
  let stop = false;

  const consider = (obs: PoolObservation, source: string, priority: number, floor: number | null) => {
    if (excluded.has(obs.address)) return void filtered.excluded++;
    if (floor !== null && !listed(obs)) return void filtered.unlisted++;
    if (floor !== null && obs.liquidityUsd < floor) return void filtered.belowFloor++;
    const existing = candidates.get(obs.address);
    if (existing) {
      existing.sources.add(source);
      existing.priority = Math.min(existing.priority, priority);
      existing.obs = obs;
    } else candidates.set(obs.address, { obs, sources: new Set([source]), priority });
  };

  const read = async (path: string, params: Record<string, string | number>, family: string) => {
    if (stop) return null;
    run.data.calls++;
    try {
      const body = await coingecko<unknown>(path, params, family, 'background');
      const parsed = parsePools(body, Date.now(), rejected);
      remember(parsed);
      run.data.received += parsed.received;
      return parsed.pools;
    } catch (error) {
      if (run.fail(error) === 'rate-limit' || run.data.errorCategory === 'plan') stop = true;
      return null;
    } finally {
      await pause(plan.gapMs);
    }
  };

  const include = { include: 'base_token,quote_token,dex' };

  // The admin's pools, whatever their size
  for (let i = 0; i < config.extraPools.length; i += BATCH) {
    const batch = config.extraPools.slice(i, i + BATCH);
    run.data.requested += batch.length;
    for (const obs of (await read(`/onchain/networks/${NETWORK}/pools/multi/${batch.join(',')}`, include, 'onchain/pools/multi')) ?? []) {
      consider(obs, 'admin', 0, null);
    }
  }
  // Hermes's route tokens and the admin's tokens: their 10 deepest pools that clear the route floor
  const mintsToRead = [...new Set([...routeMints(), ...config.extraMints])];
  for (const mint of mintsToRead) {
    run.data.requested++;
    const pools = await read(
      `/onchain/networks/${NETWORK}/tokens/${mint}/pools`,
      { ...include, page: 1, sort: 'h24_volume_usd_liquidity_desc' },
      'onchain/tokens/pools'
    );
    const source = config.extraMints.includes(mint) && !routeMints().includes(mint) ? 'admin-token' : 'route-token';
    for (const obs of (pools ?? []).sort((a, b) => b.liquidityUsd - a.liquidityUsd).slice(0, 10)) consider(obs, source, 1, config.minRouteLiquidityUsd);
  }
  // Solana's top pools by 24-hour volume
  for (let page = 1; page <= plan.topPages; page++) {
    run.data.requested++;
    const pools = await read(`/onchain/networks/${NETWORK}/pools`, { ...include, page, sort: 'h24_volume_usd_desc' }, 'onchain/pools/top');
    for (const obs of pools ?? []) consider(obs, 'top', 2, config.minLiquidityUsd);
  }
  // Pools created in the last two days
  if (plan.newPools) {
    run.data.requested++;
    const pools = await read(`/onchain/networks/${NETWORK}/new_pools`, { ...include, page: 1 }, 'onchain/pools/new');
    for (const obs of pools ?? []) consider(obs, 'new', 3, config.minLiquidityUsd);
  }

  run.data.rejected = rejected.total;
  run.data.detail = { rejected: rejected.toJSON(), filtered, candidates: candidates.size, plan: coingeckoPlan() };

  // Nothing came back: keep the dataset as it was rather than empty it
  if (!candidates.size) {
    const finished = await run.finish(run.data.error ? 'failed' : 'ok');
    jobs.discovery.lastStatus = finished.status;
    if (finished.status === 'failed') return backoff(jobs.discovery, plan.discoverMs, finished.errorCategory);
    jobs.discovery.nextAt = Date.now() + plan.discoverMs;
    return;
  }

  const kept = [...candidates.values()].sort((a, b) => a.priority - b.priority || b.obs.liquidityUsd - a.obs.liquidityUsd).slice(0, maxPools());
  const now = Date.now();
  round++;
  const previous = new Set(tracked.keys());
  tracked.clear();
  for (const candidate of kept) {
    const before = previous.has(candidate.obs.address);
    if (before) run.data.updated++;
    else run.data.inserted++;
    tracked.set(candidate.obs.address, {
      address: candidate.obs.address,
      dexId: candidate.obs.dexId,
      baseMint: candidate.obs.baseMint,
      quoteMint: candidate.obs.quoteMint,
      sources: candidate.sources,
      firstSeenAt: firstSeen.get(candidate.obs.address) ?? now,
    });
    firstSeen.set(candidate.obs.address, firstSeen.get(candidate.obs.address) ?? now);
    observe(candidate.obs);
  }
  // Pools that left the dataset leave memory too
  for (const address of previous) if (!tracked.has(address)) forget(address);
  run.data.detail = { ...run.data.detail, tracked: tracked.size, dropped: [...previous].filter((a) => !tracked.has(a)).length };
  await saveTracked();

  const finished = await run.finish();
  jobs.discovery.lastStatus = finished.status;
  jobs.discovery.lastSuccessAt = now;
  jobs.discovery.failures = 0;
  jobs.discovery.nextAt = now + plan.discoverMs;
  // The pools were just read: the next round of pools can wait its turn
  jobs.pools.lastSuccessAt = now;
  jobs.pools.nextAt = now + plan.observeMs;
}

function forget(address: string): void {
  observations.delete(address);
  candles.delete(address);
  readings.delete(address);
}

const firstSeen = new Map<string, number>();

async function saveTracked(): Promise<void> {
  if (!(await dbReady())) return;
  try {
    const list = [...tracked.values()];
    await pool!.query(
      `insert into activity_pools (network, address, dex_id, base_mint, quote_mint, sources, tracked, first_seen_at, last_seen_at)
       select $1, address, dex_id, base_mint, quote_mint, string_to_array(sources, ','), true, now(), now()
         from unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[]) as t(address, dex_id, base_mint, quote_mint, sources)
       on conflict (network, address) do update
         set dex_id = excluded.dex_id, base_mint = excluded.base_mint, quote_mint = excluded.quote_mint,
             sources = excluded.sources, tracked = true, last_seen_at = now()`,
      [
        NETWORK,
        list.map((t) => t.address),
        list.map((t) => t.dexId),
        list.map((t) => t.baseMint),
        list.map((t) => t.quoteMint),
        list.map((t) => [...t.sources].join(',')),
      ]
    );
    await pool!.query(`update activity_pools set tracked = false where network = $1 and tracked and not (address = any($2::text[]))`, [
      NETWORK,
      list.map((t) => t.address),
    ]);
  } catch (error: any) {
    logger.warn(`Couldn't save the tracked pools: ${error.message}`);
  }
}

/** The tracked set from the database, so a restart reads the same pools without rediscovering them */
async function loadTracked(): Promise<void> {
  if (!(await dbReady())) return;
  try {
    const { rows } = await pool!.query(
      `select address, dex_id, base_mint, quote_mint, sources, tracked, extract(epoch from first_seen_at) * 1000 as first_seen,
              extract(epoch from last_seen_at) * 1000 as last_seen
         from activity_pools where network = $1`,
      [NETWORK]
    );
    let lastDiscovery = 0;
    for (const row of rows) {
      if (!isAddress(row.address)) continue;
      firstSeen.set(row.address, Number(row.first_seen));
      if (!row.tracked) continue;
      tracked.set(row.address, {
        address: row.address,
        dexId: row.dex_id,
        baseMint: row.base_mint,
        quoteMint: row.quote_mint,
        sources: new Set(row.sources ?? []),
        firstSeenAt: Number(row.first_seen),
      });
      lastDiscovery = Math.max(lastDiscovery, Number(row.last_seen));
    }
    const plan = budget();
    if (plan && tracked.size) jobs.discovery.nextAt = lastDiscovery + plan.discoverMs;
    if (tracked.size) logger.info(`Solana activity: ${tracked.size} tracked pools read back`);
  } catch (error: any) {
    logger.warn(`Couldn't read the tracked pools: ${error.message}`);
  }
}

// ---- Observation rounds ----

async function observePools(): Promise<void> {
  const plan = budget()!;
  const run = new Run('pools', 'coingecko');
  const rejected = new Rejections();
  const addresses = [...tracked.keys()];
  run.data.requested = addresses.length;
  round++;
  const seen = new Set<string>();
  for (let i = 0; i < addresses.length; i += BATCH) {
    const batch = addresses.slice(i, i + BATCH);
    run.data.calls++;
    try {
      const body = await coingecko<unknown>(
        `/onchain/networks/${NETWORK}/pools/multi/${batch.join(',')}`,
        { include: 'base_token,quote_token,dex' },
        'onchain/pools/multi',
        'background'
      );
      const parsed = parsePools(body, Date.now(), rejected);
      remember(parsed);
      run.data.received += parsed.received;
      for (const obs of parsed.pools) {
        if (!tracked.has(obs.address)) continue;
        seen.add(obs.address);
        run.data.updated++;
        observe(obs);
      }
    } catch (error) {
      const category = run.fail(error);
      if (category === 'rate-limit' || category === 'plan') break;
    }
    await pause(plan.gapMs);
  }
  run.data.rejected = rejected.total;
  run.data.detail = { rejected: rejected.toJSON(), missing: addresses.filter((a) => !seen.has(a)).length };
  const finished = await run.finish();
  settle('pools', finished.status, finished.errorCategory, plan.observeMs);
}

async function observeAssets(): Promise<void> {
  const plan = budget()!;
  const run = new Run('assets', 'coingecko');
  const rejected = new Rejections();
  // Every listed token in a tracked pool, and Hermes's route tokens
  const mints = new Set(routeMints());
  for (const t of tracked.values()) {
    for (const mint of [t.baseMint, t.quoteMint]) if (tokens.get(mint)?.coinId) mints.add(mint);
  }
  const list = [...mints];
  run.data.requested = list.length;
  for (let i = 0; i < list.length; i += BATCH) {
    run.data.calls++;
    try {
      const body = await coingecko<unknown>(`/onchain/networks/${NETWORK}/tokens/multi/${list.slice(i, i + BATCH).join(',')}`, {}, 'onchain/tokens/multi', 'background');
      const parsed = parseTokens(body, Date.now(), rejected);
      run.data.received += parsed.received;
      for (const asset of parsed.assets) {
        if (assets.has(asset.mint)) run.data.updated++;
        else run.data.inserted++;
        assets.set(asset.mint, asset);
      }
    } catch (error) {
      const category = run.fail(error);
      if (category === 'rate-limit' || category === 'plan') break;
    }
    await pause(plan.gapMs);
  }
  // Price changes over 1 hour to 30 days for the listed ones, in one call of up to 250
  const ids = [...new Set(list.map((mint) => tokens.get(mint)?.coinId ?? assets.get(mint)?.coinId).filter((id): id is string => Boolean(id)))].slice(0, 250);
  if (coingeckoPlan() !== 'free' && ids.length && run.data.errorCategory !== 'rate-limit') {
    run.data.calls++;
    try {
      const body = await coingecko<unknown>(
        '/coins/markets',
        { vs_currency: 'usd', ids: ids.join(','), price_change_percentage: '1h,24h,7d,30d', per_page: 250, page: 1 },
        'coins/markets'
      );
      for (const market of parseCoinMarkets(body, rejected)) markets.set(market.coinId, market);
    } catch (error) {
      run.fail(error);
    }
  }
  run.data.rejected = rejected.total;
  run.data.detail = { rejected: rejected.toJSON(), coins: ids.length };
  const finished = await run.finish();
  settle('assets', finished.status, finished.errorCategory, plan.observeMs);
}

function settle(name: JobName, status: string, category: string | null, every: number): void {
  const state = jobs[name];
  state.lastStatus = status;
  if (status === 'failed') return backoff(state, every, category);
  state.failures = 0;
  state.lastSuccessAt = Date.now();
  state.nextAt = Date.now() + every;
}

// ---- Daily candles: each pool once a UTC day, a few a minute ----

let candleRun: Run | null = null;
const CANDLE_DAYS = 62; // 30 days and the 30 before, and a day either side

const needsCandles = (address: string, now: number) => {
  const set = candles.get(address);
  // Read again once the UTC day has turned and the last day's candle has settled (10 minutes in)
  return !set || (set.fetchedAt < startOfDay(now) && now - startOfDay(now) > 10 * MINUTE_MS);
};

async function readCandles(): Promise<void> {
  const plan = budget()!;
  const now = Date.now();
  const due = [...tracked.keys()].filter((address) => needsCandles(address, now));
  if (!due.length) {
    if (candleRun) {
      const finished = await candleRun.finish();
      candleRun = null;
      settle('candles', finished.status, finished.errorCategory, MINUTE_MS);
    }
    return;
  }
  if (!candleRun) {
    // A sweep: one run from the first pool due to the last, logged once
    candleRun = new Run('candles', 'coingecko');
    candleRun.data.requested = due.length;
  }
  const rejected = new Rejections();
  for (const address of due.slice(0, plan.candlesPerTick)) {
    candleRun.data.calls++;
    try {
      const body = await coingecko<unknown>(
        `/onchain/networks/${NETWORK}/pools/${address}/ohlcv/day`,
        { aggregate: 1, limit: CANDLE_DAYS, currency: 'usd' },
        'onchain/pools/ohlcv',
        'background'
      );
      const parsed = parseDailyCandles(body, rejected);
      candleRun.data.received++;
      if (candles.has(address)) candleRun.data.updated++;
      else candleRun.data.inserted++;
      candles.set(address, { candles: parsed, fetchedAt: Date.now() });
    } catch (error) {
      const category = candleRun.fail(error);
      if (category === 'rate-limit' || category === 'plan') {
        const finished = await candleRun.finish();
        candleRun = null;
        backoff(jobs.candles, 30 * MINUTE_MS, finished.errorCategory);
        return;
      }
      // A pool CoinGecko won't chart today isn't asked again until tomorrow
      candles.set(address, { candles: candles.get(address)?.candles ?? [], fetchedAt: Date.now() });
    }
    await pause(plan.gapMs);
  }
  candleRun.data.rejected += rejected.total;
  jobs.candles.lastAttemptAt = Date.now();
}

// ---- The scheduler ----

let busy = false;
let started = false;

async function tick(): Promise<void> {
  if (busy) return;
  const plan = budget();
  if (!plan || !enabled()) return;
  busy = true;
  try {
    const now = Date.now();
    if (!tracked.size || jobs.discovery.nextAt <= now) {
      jobs.discovery.lastAttemptAt = now;
      await discover();
    }
    if (tracked.size && jobs.pools.nextAt <= Date.now()) {
      jobs.pools.lastAttemptAt = Date.now();
      await observePools();
    }
    if (tracked.size && jobs.assets.nextAt <= Date.now()) {
      jobs.assets.lastAttemptAt = Date.now();
      await observeAssets();
    }
    if (tracked.size && jobs.candles.nextAt <= Date.now()) await readCandles();
    dropStale();
  } catch (error: any) {
    logger.warn(`Solana activity: ${error.message}`);
  } finally {
    busy = false;
  }
}

/** CoinGecko's figures older than a day go: shown fresh or not at all */
function dropStale(): void {
  const cutoff = Date.now() - FRESH_MS;
  for (const [address, obs] of observations) if (obs.observedAt < cutoff) observations.delete(address);
  for (const [mint, asset] of assets) if (asset.observedAt < cutoff) assets.delete(mint);
  for (const [address, set] of candles) if (set.fetchedAt < cutoff - HOUR_MS) candles.delete(address);
}

/** Reads the settings and tracked pools, then runs every minute */
export function startSolanaActivity(): NodeJS.Timeout {
  if (!started) {
    started = true;
    void loadConfig()
      .then(loadTracked)
      .then(() => {
        const plan = budget();
        logger.info(plan ? `Solana activity on (${coingeckoPlan()} plan, up to ${maxPools()} pools)` : 'Solana activity off: no CoinGecko key');
        return tick();
      });
  }
  return setInterval(() => void tick(), MINUTE_MS);
}

/** For the admin: run a job now */
export function runNow(name: JobName): boolean {
  if (!budget() || !enabled()) return false;
  jobs[name].nextAt = 0;
  void tick();
  return true;
}

// ---- What the API serves ----

export type DatasetStatus = 'current' | 'stale' | 'partial' | 'unavailable';

export interface ActivityMeta {
  status: DatasetStatus;
  reason: string | null;
  dataset: string;
  plan: string;
  trackedPools: number;
  observedPools: number;
  lastObservedAt: number | null;
  lastDiscoveryAt: number | null;
  candlesThrough: number | null; // the newest full UTC day the daily candles cover
  readingsSince: number | null; // Hermes's oldest liquidity reading kept
  now: number;
}

export function activityMeta(): ActivityMeta {
  const now = Date.now();
  const plan = budget();
  const fresh = [...tracked.keys()].filter((address) => observations.has(address));
  let lastObservedAt: number | null = null;
  for (const address of fresh) lastObservedAt = Math.max(lastObservedAt ?? 0, observations.get(address)!.observedAt);
  let readingsSince: number | null = null;
  for (const list of readings.values()) if (list.length) readingsSince = Math.min(readingsSince ?? Infinity, list[0].at);
  let candlesThrough: number | null = null;
  for (const set of candles.values()) if (set.candles.length) candlesThrough = Math.max(candlesThrough ?? 0, startOfDay(set.fetchedAt) - DAY_MS);

  let status: DatasetStatus = 'current';
  let reason: string | null = null;
  if (!plan) {
    status = 'unavailable';
    reason = 'CoinGecko’s onchain data needs an API key, and none is set.';
  } else if (!enabled()) {
    status = 'unavailable';
    reason = 'Solana activity is turned off.';
  } else if (!fresh.length) {
    status = 'unavailable';
    reason = tracked.size ? 'No pool has been read in the last day.' : 'The dataset is still being built.';
  } else if (lastObservedAt !== null && now - lastObservedAt > 3 * plan.observeMs) {
    status = 'stale';
    reason = 'The latest read is older than usual.';
  } else if (fresh.length < tracked.size * 0.9 || jobs.pools.lastStatus === 'partial') {
    status = 'partial';
    reason = `${fresh.length} of ${tracked.size} tracked pools have a current read.`;
  }
  return {
    status,
    reason,
    dataset: 'Hermes’s tracked dataset of Solana DEX pools, not all of Solana',
    plan: coingeckoPlan(),
    trackedPools: tracked.size,
    observedPools: fresh.length,
    lastObservedAt,
    lastDiscoveryAt: jobs.discovery.lastSuccessAt,
    candlesThrough,
    readingsSince,
    now,
  };
}

function views(filter: Filter = {}): PoolView[] {
  const out: PoolView[] = [];
  for (const t of tracked.values()) {
    const obs = observations.get(t.address);
    if (!obs) continue;
    const view: PoolView = {
      obs,
      firstSeenAt: t.firstSeenAt,
      sources: [...t.sources],
      candles: candles.get(t.address) ?? null,
      readings: readings.get(t.address) ?? [],
    };
    if (matches(view, filter)) out.push(view);
  }
  return out;
}

const tokenRef = (mint: string) => ({ mint, symbol: tokens.get(mint)?.symbol ?? null, name: tokens.get(mint)?.name ?? null });
const dexLabel = (id: string) => dexNames.get(id) ?? dexName(id);

export interface PoolRow {
  address: string;
  name: string | null;
  dexId: string;
  dex: string;
  base: { mint: string; symbol: string | null; name: string | null };
  quote: { mint: string; symbol: string | null; name: string | null };
  sources: string[];
  firstSeenAt: number;
  // What CoinGecko reported for this pool
  observed: {
    liquidityUsd: number;
    volume24hUsd: number | null;
    priceChange24hPct: number | null;
    buys24h: number | null;
    sells24h: number | null;
    createdAt: number | null;
    observedAt: number;
  };
  // What Hermes worked out from it
  metrics: {
    window: Window;
    volumeUsd: number | null;
    volumeBasis: 'rolling-24h' | 'full-days';
    volumeChangePct: number | null;
    volumeComplete: boolean;
    liquidityChange24hPct: number | null;
    dailyTurnover: number | null;
    activityTrendPct: number | null;
    buyShare24h: number | null;
    liquidityShare: number | null; // of the filtered dataset
  };
  links: { geckoterminal: string; explorer: string };
}

function poolRow(view: PoolView, window: Window, now: number, totalLiquidity: number | null): PoolRow {
  const m = poolMetrics(view, window, now);
  const o = view.obs;
  return {
    address: o.address,
    name: o.name,
    dexId: o.dexId,
    dex: dexLabel(o.dexId),
    base: tokenRef(o.baseMint),
    quote: tokenRef(o.quoteMint),
    sources: view.sources,
    firstSeenAt: view.firstSeenAt,
    observed: {
      liquidityUsd: o.liquidityUsd,
      volume24hUsd: o.volumeUsd.h24,
      priceChange24hPct: o.priceChangePct.h24,
      buys24h: o.tx24h?.buys ?? null,
      sells24h: o.tx24h?.sells ?? null,
      createdAt: o.createdAt,
      observedAt: o.observedAt,
    },
    metrics: {
      window,
      volumeUsd: m.volume.usd,
      volumeBasis: m.volume.basis,
      volumeChangePct: m.volume.changePct,
      volumeComplete: m.volume.complete,
      liquidityChange24hPct: m.liquidityChange24hPct,
      dailyTurnover: m.dailyTurnover,
      activityTrendPct: m.activityTrendPct,
      buyShare24h: m.buyShare24h,
      liquidityShare: totalLiquidity ? o.liquidityUsd / totalLiquidity : null,
    },
    // Built from the address CoinGecko returned and Hermes checked as base58
    links: { geckoterminal: `https://www.geckoterminal.com/solana/pools/${o.address}`, explorer: `https://solscan.io/account/${o.address}` },
  };
}

export type PoolSort = 'liquidity' | 'volume' | 'growth' | 'new' | 'turnover';

/** The pools in a filter, sorted. Growth needs the earlier period above its floor; new is by CoinGecko's creation time in the window. */
export function sortedPools(window: Window, filter: Filter, sort: PoolSort): PoolRow[] {
  const now = Date.now();
  const list = views(filter);
  const total = list.reduce((sum, view) => sum + view.obs.liquidityUsd, 0) || null;
  let rows = list.map((view) => poolRow(view, window, now, total));
  if (sort === 'liquidity') rows.sort((a, b) => b.observed.liquidityUsd - a.observed.liquidityUsd);
  if (sort === 'volume') rows = rows.filter((r) => r.metrics.volumeUsd !== null).sort((a, b) => b.metrics.volumeUsd! - a.metrics.volumeUsd!);
  if (sort === 'turnover') rows = rows.filter((r) => r.metrics.dailyTurnover !== null).sort((a, b) => b.metrics.dailyTurnover! - a.metrics.dailyTurnover!);
  if (sort === 'growth') rows = rows.filter((r) => r.metrics.volumeChangePct !== null).sort((a, b) => b.metrics.volumeChangePct! - a.metrics.volumeChangePct!);
  if (sort === 'new') {
    const since = now - WINDOW_DAYS[window] * DAY_MS;
    rows = rows.filter((r) => r.observed.createdAt !== null && r.observed.createdAt >= since).sort((a, b) => b.observed.createdAt! - a.observed.createdAt!);
  }
  return rows;
}

export function dexExists(id: string): boolean {
  return [...tracked.values()].some((t) => t.dexId === id);
}

export interface Dashboard {
  meta: ActivityMeta & { window: Window; filter: Filter; growthFloorUsd: number };
  overview: ReturnType<typeof overview> & { coverage: ReturnType<typeof overview>['coverage'] & { tracked: number } };
  series: { volume: ReturnType<typeof volumeSeries>; liquidity: ReturnType<typeof liquiditySeries> };
  dexes: (ReturnType<typeof byDex>[number] & { dex: string })[];
  assets: ReturnType<typeof assetRows>;
  pools: { liquidity: PoolRow[]; volume: PoolRow[]; growth: PoolRow[]; new: PoolRow[] };
  globe: { pools: GlobePool[]; links: ReturnType<typeof pairLinks> };
  options: { dexes: { id: string; name: string; pools: number }[]; assets: { mint: string; symbol: string | null; pools: number }[] };
}

export interface GlobePool {
  address: string;
  name: string | null;
  dexId: string;
  liquidityUsd: number;
  volumeUsd: number | null;
  volumeChangePct: number | null;
}

function assetRows(list: PoolView[], window: Window) {
  return byAsset(list, window, tokens, assets, markets).map((row) => ({
    mint: row.mint,
    symbol: row.symbol,
    name: row.name,
    coinId: row.coinId,
    pools: row.pools,
    // Hermes's figures over the tracked pools with this token
    metrics: { liquidityInPoolsUsd: row.liquidityInPoolsUsd, volumeInPoolsUsd: row.volumeInPoolsUsd },
    // CoinGecko's figures for the token itself
    observed: {
      priceUsd: row.observed?.priceUsd ?? row.market?.priceUsd ?? null,
      marketCapUsd: row.observed?.marketCapUsd ?? null,
      solanaVolume24hUsd: row.observed?.volume24hUsd ?? null,
      solanaLiquidityUsd: row.observed?.liquidityUsd ?? null,
      change24hPct: row.market?.changePct.h24 ?? null,
      change7dPct: row.market?.changePct.d7 ?? null,
      change30dPct: row.market?.changePct.d30 ?? null,
      observedAt: row.observed?.observedAt ?? null,
    },
    route: routeMints().includes(row.mint),
  }));
}

export function dashboard(window: Window, filter: Filter): Dashboard {
  const now = Date.now();
  const list = views(filter);
  const all = views();
  const o = overview(list, window, now);
  const trackedInFilter = [...tracked.values()].filter((t) =>
    (!filter.dex || t.dexId === filter.dex) && (!filter.asset || t.baseMint === filter.asset || t.quoteMint === filter.asset)
  ).length;
  const top = (sort: PoolSort) => sortedPools(window, filter, sort).slice(0, 10);
  const dexOptions = new Map<string, number>();
  const assetOptions = new Map<string, number>();
  for (const view of all) {
    dexOptions.set(view.obs.dexId, (dexOptions.get(view.obs.dexId) ?? 0) + 1);
    for (const mint of [view.obs.baseMint, view.obs.quoteMint]) assetOptions.set(mint, (assetOptions.get(mint) ?? 0) + 1);
  }
  return {
    meta: { ...activityMeta(), window, filter, growthFloorUsd: GROWTH_FLOOR_USD[window] },
    overview: {
      ...o,
      coverage: { ...o.coverage, tracked: trackedInFilter, observed: list.length, confidence: confidenceOf(o.coverage.withWindow, trackedInFilter) },
    },
    series: { volume: volumeSeries(list, 30, now), liquidity: liquiditySeries(list, now) },
    dexes: byDex(list, window, now).map((row) => ({ ...row, dex: dexLabel(row.dexId) })),
    assets: assetRows(list, window).slice(0, 25),
    pools: { liquidity: top('liquidity'), volume: top('volume'), growth: top('growth'), new: top('new') },
    globe: {
      pools: list
        .map((view) => {
          const m = poolMetrics(view, window, now);
          return { address: view.obs.address, name: view.obs.name, dexId: view.obs.dexId, liquidityUsd: view.obs.liquidityUsd, volumeUsd: m.volume.usd, volumeChangePct: m.volume.changePct };
        })
        .sort((a, b) => b.liquidityUsd - a.liquidityUsd)
        .slice(0, 150),
      links: pairLinks(list, tokens),
    },
    options: {
      dexes: [...dexOptions].map(([id, pools]) => ({ id, name: dexLabel(id), pools })).sort((a, b) => b.pools - a.pools),
      assets: [...assetOptions]
        .filter(([mint]) => tokens.get(mint)?.coinId)
        .map(([mint, pools]) => ({ mint, symbol: tokens.get(mint)?.symbol ?? null, pools }))
        .sort((a, b) => b.pools - a.pools)
        .slice(0, 60),
    },
  };
}

export interface PoolDetail {
  meta: ActivityMeta & { window: Window };
  pool: PoolRow;
  candles: { day: number; closeUsd: number; volumeUsd: number }[]; // CoinGecko's daily candles, the last 30 full days
  candlesReadAt: number | null;
  liquidity: { at: number; usd: number }[]; // Hermes's readings, the last 24 hours
}

export function poolDetail(address: string, window: Window): PoolDetail | null {
  const view = views().find((v) => v.obs.address === address);
  if (!view) return null;
  const now = Date.now();
  const total = views().reduce((sum, v) => sum + v.obs.liquidityUsd, 0) || null;
  const set = view.candles;
  const end = set ? startOfDay(set.fetchedAt) : 0;
  return {
    meta: { ...activityMeta(), window },
    pool: poolRow(view, window, now, total),
    candles: set ? set.candles.filter((c) => c.day < end && c.day >= end - 30 * DAY_MS) : [],
    candlesReadAt: set?.fetchedAt ?? null,
    liquidity: view.readings.filter((r) => r.at >= now - DAY_MS).map((r) => ({ at: r.at, usd: r.usd })),
  };
}

/** A route token's markets in the dataset, for a route's Details in the app */
export function tokenActivity(mint: string, window: Window) {
  const board = dashboard(window, { asset: mint });
  return {
    meta: board.meta,
    token: tokenRef(mint),
    overview: board.overview,
    asset: board.assets.find((row) => row.mint === mint) ?? null,
    dexes: board.dexes,
    pools: board.pools.liquidity,
    globe: board.globe,
  };
}

/** For the admin's Data health */
export function activityHealth() {
  const plan = budget();
  return {
    meta: activityMeta(),
    config: trackingConfig(),
    budget: plan ? { ...plan, maxPools: maxPools(), planCap: plan.maxPools } : null,
    enabled: enabled(),
    jobs: Object.fromEntries(Object.entries(jobs).map(([name, state]) => [name, { ...state }])),
    counts: {
      tracked: tracked.size,
      observed: [...tracked.keys()].filter((a) => observations.has(a)).length,
      withCandles: [...tracked.keys()].filter((a) => candles.get(a)?.candles.length).length,
      tokens: tokens.size,
      assets: assets.size,
      bySource: [...tracked.values()].reduce<Record<string, number>>((acc, t) => {
        for (const source of t.sources) acc[source] = (acc[source] ?? 0) + 1;
        return acc;
      }, {}),
    },
  };
}
