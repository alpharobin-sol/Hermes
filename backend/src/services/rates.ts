import { recordSupply } from './supply-history';
import axios from 'axios';
import axiosRetry from 'axios-retry';
import { Connection, PublicKey } from '@solana/web3.js';
import { StakePoolLayout } from '@solana/spl-stake-pool';
import { logger } from '../utils/logger';
import { cached } from './cache';
import { jupiterPrices } from './jupiter-prices';
import { KAMINO_MAIN_MARKET, PROJECT0_GROUP, RateSource, ROUTES, SANCTUM_EPOCHS, TOKENS } from '../registry/routes';
import { epochStarts } from './epochs';
import { epochEndValues, EpochValue, recordEpochEnds, tokenValueSeries } from './history';
import { readPrime } from './hastra';
import { readOnre } from './onre';
import { readPerena } from './perena';
import { jupiterLendGet } from './jupiter';
import { readBank } from './project0';

/**
 * Live APY and TVL for every route in the registry, read from the chain or the protocol itself:
 * - Stake pool LSTs: each pool's own account on chain, priced in USD with Jupiter's SOL price
 * - INF: Sanctum Infinity's pool account on chain. Its APY comes from Hermes's own history of INF's SOL value,
 *   and from DefiLlama only until that history is a day old (Sanctum's APY API returns 0).
 * - mSOL: Marinade's API. Kamino Lend: Kamino's API. Jupiter Lend: Jupiter's API.
 * - Kamino vaults: Kamino's API for where the vault lends, and each reserve's free liquidity on chain.
 * - Project 0: each bank's own account on chain (its API refuses outside callers).
 * Fast sources refresh every minute. When a source is down, routes that depend on it drop out.
 * Hermes never fills the gap with an estimate.
 */

export interface Rate {
  apy: number; // decimal, 0.05 = 5%
  tvl: number; // USD
  utilization?: number; // lending only: share of the supply that is borrowed, 1 = all of it
  withdrawable?: number; // lending only: share of the supply that can be withdrawn right now
  deposits?: number; // in the route's token (SOL for LSTs), for Hermes's own history
  tokenValue?: number; // LSTs: SOL per token. Vaults: tokens per share. The value APY compounds on.
  epoch?: number; // stake pools: the epoch of the pool's last update, so a move inside an epoch can be told apart
  source?: string; // where the APY came from, when not the source's usual label
  apyWindow?: string; // how far back an APY measured from past values looks: "the last epoch", "the last 10 epochs", "14 days"
  // A Kamino vault's own reward: tokens its curator put in, paid into the vault a fixed amount a second, so its share
  // value rises faster than its lending alone. Counted in apy while it lasts. apy here is that part alone, a simple
  // yearly rate on today's deposits; endsAt is when what's left runs out at today's pace.
  reward?: { apy: number; endsAt: number };
  updatedAt: number; // ms timestamp of the fetch
  defillamaPool?: string; // DefiLlama pool id, for its history
}

type RateMap = Map<string, Rate>;

// Shared by the services that read public data APIs
export const http = axios.create({ timeout: 30000 });
axiosRetry(http, {
  retries: 2,
  retryDelay: axiosRetry.exponentialDelay,
  retryCondition: (error) => axiosRetry.isNetworkOrIdempotentRequestError(error) || error.response?.status === 429,
});

const MINUTE_MS = 60 * 1000;

/**
 * A rate source cached for ttlMs. After a failed fetch its last good rates serve for up to maxStaleMs,
 * then its routes drop out.
 */
function rateSource(name: string, fetcher: () => Promise<RateMap>, ttlMs = MINUTE_MS, maxStaleMs = 15 * MINUTE_MS) {
  return cached(
    `rates from ${name}`,
    async () => {
      const rates = await fetcher();
      logger.debug(`Fetched ${rates.size} rates from ${name}`);
      return rates;
    },
    { ttlMs, maxStaleMs }
  );
}

export const connection = new Connection(process.env.SOLANA_RPC_URL || 'https://solana-rpc.publicnode.com', 'confirmed');

// SOL in USD from Jupiter's price API (the shared read, services/jupiter-prices.ts), CoinGecko's when Jupiter refuses:
// every stake pool's rate is priced with it, so without one they drop out
export const solPrice = cached(
  'SOL price',
  async () => {
    try {
      const price = Number((await jupiterPrices([TOKENS.SOL.mint]))[TOKENS.SOL.mint]?.usdPrice);
      if (price > 0) return price;
    } catch (error) {
      logger.info(`SOL price from Jupiter failed, trying CoinGecko: ${error instanceof Error ? error.message : error}`);
    }
    const { usdPrices } = await import('./coingecko');
    const price = (await usdPrices(['solana'])).get('solana')?.usd;
    if (!price || !(price > 0)) throw new Error('no SOL price');
    return price;
  },
  { ttlMs: MINUTE_MS, maxStaleMs: 15 * MINUTE_MS }
);

// USD prices of the tokens routes take (SOL, USDC, USDT), from Jupiter's price API. For portfolio totals.
export const tokenPrices = cached(
  'token prices from Jupiter',
  async () => {
    const symbols = Object.keys(TOKENS) as (keyof typeof TOKENS)[];
    const answer = await jupiterPrices(symbols.map((symbol) => TOKENS[symbol].mint));
    const prices = new Map<string, number>();
    for (const symbol of symbols) {
      const price = Number(answer[TOKENS[symbol].mint]?.usdPrice);
      if (price > 0) prices.set(symbol, price);
    }
    return prices;
  },
  { ttlMs: MINUTE_MS, maxStaleMs: 15 * MINUTE_MS }
);

const YEAR_MS = 365.25 * 24 * 60 * MINUTE_MS;

// The epoch now and how long an epoch takes at the network's speed today, from recent slots. Only a fallback for APYs:
// each epoch's real length, from when it began and ended (services/epochs.ts), is what they are measured over.
const epochTiming = cached(
  'epoch timing',
  async () => {
    const [epochInfo, samples] = await Promise.all([connection.getEpochInfo(), connection.getRecentPerformanceSamples(60)]);
    const slots = samples.reduce((sum, sample) => sum + sample.numSlots, 0);
    const seconds = samples.reduce((sum, sample) => sum + sample.samplePeriodSecs, 0);
    if (slots <= 0 || seconds <= 0) throw new Error('no slot timing');
    const epochSeconds = (epochInfo.slotsInEpoch * seconds) / slots;
    return { epoch: epochInfo.epoch, epochMs: epochSeconds * 1000 };
  },
  { ttlMs: MINUTE_MS, maxStaleMs: 60 * MINUTE_MS }
);

// Waits for a slow read only so long: the rates go out without it and pick it up on a later read
const within = <T>(promise: Promise<T>, ms: number): Promise<T | undefined> =>
  Promise.race([promise, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms).unref())]);

// A growth over one epoch as an APY, compounded over a year of epochs as long as this one
const epochApy = (growth: number, epochMs: number) => Math.pow(growth, YEAR_MS / epochMs) - 1;

// Routes whose protocol's app shows the average APY of its last finished epochs (Sanctum's apps: 10), keyed by stake
// pool address, or by route id for INF
const EPOCH_WINDOWS = ROUTES.flatMap((route) =>
  route.source.kind === 'stake-pool' && route.source.epochs
    ? [{ key: route.source.pool, routeId: route.id, pool: route.source.pool as string | null, epochs: route.source.epochs }]
    : route.source.kind === 'infinity'
      ? [{ key: 'infinity', routeId: route.id, pool: null, epochs: SANCTUM_EPOCHS }]
      : []
);

interface EpochWindow {
  apy: number; // the average of each epoch's APY
  epochs: number; // finished epochs counted
  of: number; // the window: how many the protocol's app counts
}

/**
 * The APY over the last finished epochs, the way Sanctum's apps work it out: each epoch's APY is the token's value at
 * its end against the one before, compounded over a year of epochs as long as that one really was, and the window's
 * APY is their average. Values at each end come from the stake pool's own record (kept below) or Hermes's last reading
 * before the epoch ended; an epoch Hermes has neither for is left out. Read every 10 minutes: values change once an
 * epoch. Checked on 15 Dec 2026: Hermes's readings put epochs 1109 to 1113 of INF at 5.51%, Sanctum's app at 5.52%.
 */
const epochWindows = cached(
  'epoch APYs',
  async () => {
    const windows = new Map<string, EpochWindow>();
    const timing = await epochTiming.get();
    if (!timing || EPOCH_WINDOWS.length === 0) return windows;
    const current = timing.epoch;
    const longest = Math.max(...EPOCH_WINDOWS.map((window) => window.epochs));
    // An epoch ends when the next begins: the starts of the window's first epoch to the current one
    const starts = await epochStarts(
      Array.from({ length: longest + 1 }, (_, i) => current - longest + i),
      connection
    );
    for (const window of EPOCH_WINDOWS) {
      const ends: { epoch: number; at: Date }[] = [];
      for (let epoch = current - window.epochs - 1; epoch < current; epoch++) {
        const next = starts.get(epoch + 1);
        if (next) ends.push({ epoch, at: new Date(next) });
      }
      const values = await epochEndValues(window.routeId, window.pool, ends);
      if (!values) continue;
      const apys: number[] = [];
      for (let epoch = current - window.epochs; epoch < current; epoch++) {
        const end = values.get(epoch);
        const before = values.get(epoch - 1);
        const from = starts.get(epoch);
        const to = starts.get(epoch + 1);
        if (!end || !before || !from || !to || to <= from) continue;
        const apy = epochApy(end / before, to - from);
        if (Number.isFinite(apy)) apys.push(apy);
      }
      if (apys.length > 0) {
        windows.set(window.key, { apy: apys.reduce((sum, apy) => sum + apy, 0) / apys.length, epochs: apys.length, of: window.epochs });
      }
    }
    return windows;
  },
  { ttlMs: 10 * MINUTE_MS, maxStaleMs: 6 * 60 * MINUTE_MS }
);

const windowLabel = (window: EpochWindow) =>
  window.epochs === window.of ? `the last ${window.of} epochs` : `${window.epochs} of the last ${window.of} epochs`;
const recordedEnds = new Set<string>();

// Keyed by stake pool address. TVL is the SOL the pool holds. APY, for a pool whose app shows the last epoch: what the
// pool's latest update added to SOL per token (the pool keeps the value before it), compounded over a year of epochs as
// long as the one that earned it. For a pool whose app shows several epochs: the average of their APYs (above), or the
// last epoch's until Hermes has one of them.
const stakePoolRates = rateSource('stake pools on chain', async () => {
  const pools = [...new Set(ROUTES.flatMap((route) => (route.source.kind === 'stake-pool' ? [route.source.pool] : [])))];
  const [accounts, timing, price, windows] = await Promise.all([
    connection.getMultipleAccountsInfo(pools.map((pool) => new PublicKey(pool))),
    epochTiming.get(),
    solPrice.get(),
    within(epochWindows.get(), 20 * 1000),
  ]);
  if (!price) throw new Error('no SOL price');
  if (!timing) throw new Error('no epoch timing');

  const decoded = accounts.map((account) => (account ? StakePoolLayout.decode(account.data) : null));
  // The rewards an update adds were earned over the epoch before it: from its start to the update's epoch's start
  const updated = [...new Set(decoded.flatMap((pool) => (pool ? [Number(pool.lastUpdateEpoch.toString())] : [])))];
  const starts =
    (await within(
      epochStarts(
        updated.flatMap((epoch) => [epoch - 1, epoch]),
        connection
      ),
      10 * 1000
    )) ?? new Map<number, number>();

  const rates: RateMap = new Map();
  const toRecord: EpochValue[] = [];
  const now = Date.now();
  decoded.forEach((pool, i) => {
    if (!pool) return;
    const lamports = Number(pool.totalLamports.toString());
    const current = lamports / Number(pool.poolTokenSupply.toString());
    const previous = Number(pool.lastEpochTotalLamports.toString()) / Number(pool.lastEpochPoolTokenSupply.toString());
    if (!(current > 0) || !(previous > 0) || !Number.isFinite(current) || !Number.isFinite(previous)) return;
    // The pool's last update kept SOL per token just before it as `previous`: the value at the end of the epoch before
    const epoch = Number(pool.lastUpdateEpoch.toString());
    if (!recordedEnds.has(`${pools[i]}:${epoch - 1}`)) toRecord.push({ pool: pools[i], epoch: epoch - 1, value: previous });

    const begun = starts.get(epoch - 1);
    const ended = starts.get(epoch);
    const lastEpochMs = begun && ended && ended > begun ? ended - begun : timing.epochMs;
    const window = windows?.get(pools[i]);
    rates.set(pools[i], {
      apy: window ? window.apy : epochApy(current / previous, lastEpochMs),
      apyWindow: window ? windowLabel(window) : 'the last epoch',
      tvl: (lamports / 1e9) * price,
      deposits: lamports / 1e9,
      tokenValue: current,
      epoch,
      updatedAt: now,
    });
  });

  // Kept in the background: a failed write is tried again on the next read
  if (toRecord.length > 0) {
    void recordEpochEnds(toRecord).then((ok) => {
      if (ok) for (const row of toRecord) recordedEnds.add(`${row.pool}:${row.epoch}`);
    });
  }
  return rates;
});

// Marinade's liquid staking program, whose rolling APY Marinade's app shows for mSOL
const MARINADE_LIQUID_PROGRAM = 'MarBmsSgKXdrN1egZf5sqe1TMai9K1rChYNDJgjq7aD';
const FOURTEEN_DAYS_S = 14 * 24 * 60 * 60;

// Keyed "marinade": mSOL's APY and the SOL staked through mSOL. Marinade's app shows mSOL's APY over 14 days ("APY (14D
// avg)"): the latest point of its rolling APY, taken about once a day. Hermes reads that same point, so the two match.
// Marinade's API gives mSOL's SOL value now, and its own 14-day APY if the rolling one can't be read.
const marinadeRates = rateSource(
  'Marinade',
  async () => {
    const base = process.env.MARINADE_API_URL || 'https://api.marinade.finance';
    const apyBase = process.env.MARINADE_APY_URL || 'https://apy.marinade.finance';
    const to = Math.floor(Date.now() / 1000);
    const [apy, tlv, rolling] = await Promise.all([
      http.get(`${base}/msol/apy/14d`),
      http.get(`${base}/tlv`),
      http
        .get(`${apyBase}/v1/rolling-apy/liquid-pool-token/${MARINADE_LIQUID_PROGRAM}`, {
          params: { window: FOURTEEN_DAYS_S, from: to - 3 * 24 * 60 * 60, to },
        })
        .catch(() => null),
    ]);
    const values: unknown[] = Array.isArray(rolling?.data?.values) ? rolling!.data.values : [];
    const latest = Number(values[values.length - 1]);
    const value = Number.isFinite(latest) && latest > 0 && latest < 1 ? latest : Number(apy.data?.value);
    const tvl = Number(tlv.data?.staked_usd);
    if (!Number.isFinite(value) || !(tvl > 0)) throw new Error('unexpected Marinade response');
    const deposits = Number(tlv.data?.staked_sol);
    const tokenValue = Number(apy.data?.end_price);
    return new Map([
      [
        'marinade',
        {
          apy: value,
          apyWindow: '14 days',
          tvl,
          deposits: deposits > 0 ? deposits : undefined,
          tokenValue: tokenValue > 0 ? tokenValue : undefined,
          updatedAt: Date.now(),
        },
      ],
    ]);
  },
  5 * MINUTE_MS
);

const INFINITY_PROGRAM = new PublicKey('5ocnV1qiCgaQR8Jb8xWnVbApfaygJ8tNoZfgPwsgx9kx');
const [INFINITY_STATE] = PublicKey.findProgramAddressSync([Buffer.from('state')], INFINITY_PROGRAM);
// Pool state layout: total SOL value (u64) first, the INF mint at byte 144
const INFINITY_MINT_OFFSET = 144;
const DAY_MS = 24 * 60 * MINUTE_MS;

// Keyed "infinity". TVL is the SOL value Sanctum Infinity's pool records on chain. APY: the average of INF's APY in each
// of its last 10 finished epochs, from Hermes's readings of its SOL value as each ended (Sanctum's window and way, above).
// Until Hermes has one of them, DefiLlama's APY stands in. A window that ended now would count a part epoch: INF's value
// rises about an hour after an epoch ends, when the pools it holds pay their rewards, so it read low until then.
const infinityRates = rateSource('Sanctum Infinity on chain', async () => {
  const [state, price] = await Promise.all([connection.getAccountInfo(INFINITY_STATE), solPrice.get()]);
  if (!state || state.data.length < INFINITY_MINT_OFFSET + 32) throw new Error('no Infinity pool state');
  if (!price) throw new Error('no SOL price');
  // Supply from the mint account itself (u64 at byte 36, decimals at byte 44): public RPCs refuse getTokenSupply
  const mint = await connection.getAccountInfo(new PublicKey(state.data.subarray(INFINITY_MINT_OFFSET, INFINITY_MINT_OFFSET + 32)));
  if (!mint || mint.data.length < 45) throw new Error('no INF mint');
  const supply = Number(mint.data.readBigUInt64LE(36)) / 10 ** mint.data[44];
  const solValue = Number(state.data.readBigUInt64LE(0)) / 1e9;
  if (!(solValue > 0) || !(supply > 0)) throw new Error('empty Infinity pool');
  const tokenValue = solValue / supply;

  const window = (await within(epochWindows.get(), 20 * 1000))?.get('infinity');
  let apy: number | undefined;
  let source: string | undefined;
  let apyWindow: string | undefined;
  if (window) {
    apy = window.apy;
    apyWindow = windowLabel(window);
  } else {
    apy = (await defillamaRates.get())?.get('sanctum-infinity:INF')?.apy;
    source = 'DefiLlama';
  }
  if (apy === undefined || !Number.isFinite(apy)) return new Map();
  return new Map([['infinity', { apy, apyWindow, tvl: solValue * price, deposits: solValue, tokenValue, source, updatedAt: Date.now() }]]);
});

// Keyed by `${project}:${symbol}`. The pools list is ~10 MB, only Solana pools are kept. Only INF's APY uses it, until Hermes has a day of history.
const defillamaRates = rateSource('DefiLlama', async () => {
  const response = await http.get('https://yields.llama.fi/pools');
  const pools: any[] = Array.isArray(response.data?.data) ? response.data.data : [];
  const rates: RateMap = new Map();
  const now = Date.now();

  for (const pool of pools) {
    if (pool.chain !== 'Solana' || !Number.isFinite(pool.apy)) continue;
    const key = `${pool.project}:${pool.symbol}`;
    const tvl = Number(pool.tvlUsd) || 0;
    // A project can list several pools with one symbol. Keep the largest.
    const current = rates.get(key);
    if (current && current.tvl >= tvl) continue;
    rates.set(key, { apy: pool.apy / 100, tvl, updatedAt: now, defillamaPool: pool.pool });
  }
  return rates;
}, 10 * MINUTE_MS, 60 * MINUTE_MS);

// Keyed by reserve address
const kaminoRates = rateSource('Kamino', async () => {
  const kaminoApi = process.env.KAMINO_API_URL || 'https://api.kamino.finance';
  const response = await http.get(`${kaminoApi}/kamino-market/${KAMINO_MAIN_MARKET}/reserves/metrics`, {
    params: { env: 'mainnet-beta' },
  });
  const reserves: any[] = Array.isArray(response.data) ? response.data : [];
  const rates: RateMap = new Map();
  const now = Date.now();

  for (const reserve of reserves) {
    const apy = Number(reserve.supplyApy);
    const tvl = Number(reserve.totalSupplyUsd) || 0;
    if (!Number.isFinite(apy)) continue;
    const supply = Number(reserve.totalSupply);
    const borrow = Number(reserve.totalBorrow);
    const utilization = supply > 0 && Number.isFinite(borrow) ? borrow / supply : undefined;
    const withdrawable = utilization !== undefined ? Math.max(0, 1 - utilization) : undefined;
    rates.set(reserve.reserve, { apy, tvl, utilization, withdrawable, deposits: supply > 0 ? supply : undefined, updatedAt: now });
  }
  return rates;
});

const KAMINO_LEND_PROGRAM_ID = new PublicKey('KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD');
// Kamino Lend reserve account: the liquidity mint at byte 128, the liquidity it can pay out right now (u64) at byte 224
const RESERVE_MINT_OFFSET = 128;
const RESERVE_AVAILABLE_OFFSET = 224;

interface VaultReserve {
  reserve: string;
  market: string;
  supplied: number; // tokens the vault has lent to the reserve
  suppliedUsd: number;
}

// Supply APY of each reserve in a Kamino Lend market
async function marketSupplyApys(kaminoApi: string, market: string): Promise<Map<string, number>> {
  const { data } = await http.get(`${kaminoApi}/kamino-market/${market}/reserves/metrics`, { params: { env: 'mainnet-beta' } });
  return new Map((Array.isArray(data) ? data : []).map((reserve: any): [string, number] => [String(reserve.reserve), Number(reserve.supplyApy)]));
}

// A vault's own reward stream (Kamino's vault account: rewardPerSecond and rewardsAvailable in the token's smallest
// units, lastIssuanceTs in seconds). Nothing while it pays nothing, has nothing left or has run out.
export function vaultReward(info: any, deposits: number, decimals: number, now = Date.now()): Rate['reward'] {
  const perSecond = Number(info?.rewardPerSecond) / 10 ** decimals;
  const left = Number(info?.rewardsAvailable) / 10 ** decimals;
  const issued = Number(info?.lastIssuanceTs) * 1000;
  if (!(perSecond > 0) || !(left > 0) || !Number.isFinite(issued) || !(deposits > 0)) return undefined;
  const endsAt = issued + (left / perSecond) * 1000;
  if (endsAt <= now) return undefined;
  return { apy: (perSecond * 365 * 86_400) / deposits, endsAt };
}

async function kaminoVaultRate(vault: string): Promise<Rate> {
  const kaminoApi = process.env.KAMINO_API_URL || 'https://api.kamino.finance';
  const [{ data: allocation }, { data: info }] = await Promise.all([
    http.get(`${kaminoApi}/kvaults/vaults/${vault}/allocations`),
    http.get(`${kaminoApi}/kvaults/vaults/${vault}`),
  ]);
  const state = info?.state;
  const decimals = Number(state?.tokenMintDecimals);
  const shareDecimals = Number(state?.sharesMintDecimals);
  const performanceFee = Number(state?.performanceFeeBps) / 10_000;
  const managementFee = Number(state?.managementFeeBps) / 10_000;
  const idle = Number(allocation?.unallocated?.tokenAmount);
  const idleUsd = Number(allocation?.unallocated?.usd);
  const reserves: VaultReserve[] = (Array.isArray(allocation?.allocations) ? allocation.allocations : [])
    .map((a: any) => ({
      reserve: String(a.reserve),
      market: String(a.market),
      supplied: Number(a.suppliedTokenAmount),
      suppliedUsd: Number(a.suppliedUsd),
    }))
    .filter((r: VaultReserve) => r.supplied > 0);
  const numbers = [decimals, shareDecimals, performanceFee, managementFee, idle, idleUsd, ...reserves.map((r) => r.suppliedUsd)];
  if (!state?.tokenMint || reserves.length === 0 || numbers.some((n) => !Number.isFinite(n))) throw new Error(`unexpected Kamino vault response for ${vault}`);

  // Each reserve's rate from its market, the way Kamino Lend's routes read theirs. The allocations answer carries
  // rates too, but at times repeats one reserve's rate for all of them.
  const markets = await Promise.all([...new Set(reserves.map((r) => r.market))].map((market) => marketSupplyApys(kaminoApi, market)));
  const supplyApy = (reserve: string): number => {
    const apy = markets.map((market) => market.get(reserve)).find((value) => value !== undefined);
    if (apy === undefined || !Number.isFinite(apy)) throw new Error(`no rate for vault reserve ${reserve}`);
    return apy;
  };

  // What each reserve can pay out right now, on chain. Free RPCs cap a multiple-account read at 10.
  const keys = reserves.map((r) => new PublicKey(r.reserve));
  const accounts = [];
  for (let i = 0; i < keys.length; i += 10) accounts.push(...(await connection.getMultipleAccountsInfo(keys.slice(i, i + 10))));
  let withdrawable = idle;
  accounts.forEach((account, i) => {
    if (!account?.owner.equals(KAMINO_LEND_PROGRAM_ID) || account.data.length < RESERVE_AVAILABLE_OFFSET + 8) throw new Error('vault reserve not found');
    const mint = new PublicKey(account.data.subarray(RESERVE_MINT_OFFSET, RESERVE_MINT_OFFSET + 32));
    if (mint.toBase58() !== state.tokenMint) throw new Error('unexpected reserve layout');
    const available = Number(account.data.readBigUInt64LE(RESERVE_AVAILABLE_OFFSET)) / 10 ** decimals;
    withdrawable += Math.min(reserves[i].supplied, available);
  });

  const deposits = idle + reserves.reduce((sum, r) => sum + r.supplied, 0);
  // Each reserve's supply APY by its share of the vault, unlent tokens earning nothing, as continuous rates, after the
  // vault's fees: how Kamino computes its vault APY. Kamino's own figure lags by up to an hour, so Hermes works it out.
  const rate = reserves.reduce((sum, r) => sum + (r.supplied / deposits) * Math.log1p(supplyApy(r.reserve)), 0);
  // What one share is worth: the vault's tokens less fees it owes, over the shares issued
  const pendingFees = Number(state.pendingFees) / 10 ** decimals;
  const shares = Number(state.sharesIssued) / 10 ** shareDecimals;
  const tokenValue = shares > 0 && Number.isFinite(pendingFees) ? (deposits - pendingFees) / shares : undefined;
  const lending = Math.expm1(rate * (1 - performanceFee) - managementFee);
  const reward = vaultReward(state?.rewardInfo, deposits, decimals);
  return {
    // The reward is a fixed amount a second, not a share of what the vault earns, so it adds to the lending APY
    // without compounding: the same way Kamino's own figure for what holders earned counts it.
    apy: lending + (reward?.apy ?? 0),
    reward,
    tvl: idleUsd + reserves.reduce((sum, r) => sum + r.suppliedUsd, 0),
    withdrawable: deposits > 0 ? Math.min(1, withdrawable / deposits) : undefined,
    deposits,
    tokenValue: tokenValue && tokenValue > 0 ? tokenValue : undefined,
    updatedAt: Date.now(),
  };
}

// Keyed by vault address. TVL and deposits are what the vault has lent out plus what it holds unlent. Withdrawable
// is what it holds unlent, plus from each reserve the smaller of what the vault lent there and what the reserve can
// pay out right now.
const kaminoVaultRates = rateSource('Kamino vaults', async () => {
  const vaults = [...new Set(ROUTES.flatMap((route) => (route.source.kind === 'kamino-vault' ? [route.source.vault] : [])))];
  return new Map(await Promise.all(vaults.map(async (vault) => [vault, await kaminoVaultRate(vault)] as const)));
});

// Keyed by bank address. Each Project 0 bank's account on chain: deposits and borrows from its shares, the lending APR
// the bank cached at its last update (what lenders earn at today's borrowing), and the oracle price it last used for
// TVL. Jupiter's price stands in when the bank hasn't read its oracle for a day.
const project0Rates = rateSource('Project 0 on chain', async () => {
  const routes = ROUTES.filter((route) => route.source.kind === 'project0');
  const banks = routes.map((route) => (route.source.kind === 'project0' ? route.source.bank : ''));
  const infos = await connection.getMultipleAccountsInfo(banks.map((bank) => new PublicKey(bank)));
  const rates: RateMap = new Map();
  const now = Date.now();
  for (const [i, info] of infos.entries()) {
    const route = routes[i];
    if (!info) continue;
    const bank = readBank(info.owner, info.data, PROJECT0_GROUP);
    if (bank.mint !== TOKENS[route.token].mint || !bank.deposits.gt(0)) continue;
    const price = bank.price > 0 && now - bank.priceAt < DAY_MS ? bank.price : (await tokenPrices.get())?.get(route.token);
    if (!price) continue;
    const deposits = bank.deposits.toNumber();
    const utilization = Math.min(1, bank.borrowed.div(bank.deposits).toNumber());
    rates.set(banks[i], {
      // The APR compounds as interest accrues into the share value
      apy: Math.expm1(bank.lendingApr),
      tvl: deposits * price,
      utilization,
      withdrawable: Math.max(0, 1 - utilization),
      deposits,
      updatedAt: now,
    });
  }
  return rates;
});

// Keyed by token mint
const jupiterLendRates = rateSource('Jupiter Lend', async () => {
  const data = await jupiterLendGet('earn/tokens');
  const tokens: any[] = Array.isArray(data) ? data : [];
  const rates: RateMap = new Map();
  const now = Date.now();

  for (const token of tokens) {
    // Supply rate plus rewards, as an APR in basis points. Jupiter's app compounds it into the APY it shows (5.26% shows
    // as 5.4%), and so does Hermes.
    const rateBps = Number(token.totalRate);
    const decimals = Number(token.asset?.decimals);
    const price = Number(token.asset?.price);
    if (!Number.isFinite(rateBps) || !Number.isFinite(decimals) || !Number.isFinite(price)) continue;
    const tvl = (Number(token.totalAssets) / 10 ** decimals) * price;
    // What can leave right now: limited by the liquidity not lent out and by Jupiter Lend's withdrawal limit
    const supplied = Number(token.liquiditySupplyData?.supply);
    const withdrawableNow = Number(token.liquiditySupplyData?.withdrawable);
    const withdrawable = supplied > 0 && Number.isFinite(withdrawableNow) ? Math.min(1, withdrawableNow / supplied) : undefined;
    const deposits = Number(token.totalAssets) / 10 ** decimals;
    rates.set(token.assetAddress, { apy: Math.expm1(rateBps / 10_000), tvl, withdrawable, deposits, updatedAt: now });
  }
  return rates;
});

// Keyed "hastra". PRIME's value is the pool's stored Chainlink price (wYLDS per PRIME, wYLDS one for one with USDC), the
// price its deposits and redemptions use. APY: PRIME's value now against Hermes's earliest reading in the last 30 days,
// once those readings span 7 days, compounded over a year. Until then DefiLlama's APY stands in, named.
const hastraRates = rateSource('Hastra on chain', async () => {
  const state = await readPrime(connection);
  const deposits = state.supply * state.price;
  let apy: number | undefined;
  let source: string | undefined;
  let apyWindow: string | undefined;
  const series = await within(tokenValueSeries('hastra-prime', 30), 5 * 1000);
  const first = series?.find((point) => point.value > 0);
  const days = first ? (Date.now() - first.at) / DAY_MS : 0;
  if (first && days >= 7 && state.price >= first.value) {
    apy = Math.pow(state.price / first.value, 365 / days) - 1;
    apyWindow = `${Math.round(days)} days`;
  } else {
    apy = (await defillamaRates.get())?.get('hastra:PRIME')?.apy;
    source = 'DefiLlama';
  }
  if (apy === undefined || !Number.isFinite(apy)) return new Map();
  return new Map([
    [
      'hastra',
      {
        apy,
        apyWindow,
        source,
        tvl: deposits,
        deposits,
        tokenValue: state.price,
        // No "can leave now": PRIME leaves by a Jupiter sale, measured by its swap depth (services/depth.ts), and what
        // backs it is the backing check's (services/market.ts)
        updatedAt: Date.now(),
      },
    ],
  ]);
});

// Keyed "onre". ONyc's value is OnRe's NAV (USDC per ONyc) from its MarketStats account, the price its offer mints at.
// APY: OnRe's own, stored beside it, from the offer's APR. No withdrawable share: OnRe's redemption vault holds little
// USDC (0.003% of deposits on 28 Dec 2026) and isn't Hermes's way out. Hermes exits by selling ONyc on Jupiter, which
// the Safety Score's exit part and the exit cost measure.
const onreRates = rateSource('OnRe on chain', async () => {
  const state = await readOnre(connection);
  if (!(state.apy >= 0) || !Number.isFinite(state.apy)) return new Map();
  const deposits = state.supply * state.nav;
  return new Map([
    [
      'onre',
      {
        apy: state.apy,
        tvl: deposits,
        deposits,
        tokenValue: state.nav,
        updatedAt: Date.now(),
      },
    ],
  ]);
});

// Keyed "perena". All on chain: USD*'s price from the vault, its APY from that price against the older one the vault
// keeps (7 to 14 days back; Perena's own APY, named, only when there is none), its supply from the mint, so deposits are
// supply × price. Withdrawable: the USDC the vault holds itself, the part that can leave at once (33K USDC, 0.44% of
// deposits, on 30 Dec 2026: Perena's SDK routes no more than that through its Kamino and Marginfi positions that day).
const perenaRates = rateSource('Perena', async () => {
  const state = await readPerena(connection);
  void recordSupply('perena-usd-star', state.supply);
  const deposits = state.supply * state.price;
  return new Map([
    [
      'perena',
      {
        apy: state.apy / 100,
        apyWindow: state.apyDays ? `${Math.round(state.apyDays)} days` : undefined,
        source: state.apyDays ? undefined : 'Perena',
        tvl: deposits,
        deposits,
        tokenValue: state.price,
        withdrawable: deposits > 0 ? Math.min(1, state.cash / deposits) : undefined,
        updatedAt: Date.now(),
      },
    ],
  ]);
});

export const SOURCE_LABELS: Record<RateSource['kind'], string> = {
  'stake-pool': 'On-chain',
  infinity: 'On-chain',
  marinade: 'Marinade',
  defillama: 'DefiLlama',
  kamino: 'Kamino',
  'kamino-vault': 'Kamino',
  project0: 'On-chain',
  'jupiter-lend': 'Jupiter Lend',
  hastra: 'On-chain',
  onre: 'On-chain',
  perena: 'On-chain',
};

/**
 * Current rate for a route's source, or undefined when the source has none
 */
export async function getRate(source: RateSource): Promise<Rate | undefined> {
  switch (source.kind) {
    case 'stake-pool':
      return (await stakePoolRates.get())?.get(source.pool);
    case 'marinade':
      return (await marinadeRates.get())?.get('marinade');
    case 'infinity':
      return (await infinityRates.get())?.get('infinity');
    case 'defillama':
      return (await defillamaRates.get())?.get(`${source.project}:${source.symbol}`);
    case 'kamino':
      return (await kaminoRates.get())?.get(source.reserve);
    case 'kamino-vault':
      return (await kaminoVaultRates.get())?.get(source.vault);
    case 'project0':
      return (await project0Rates.get())?.get(source.bank);
    case 'jupiter-lend':
      return (await jupiterLendRates.get())?.get(source.mint);
    case 'hastra':
      return (await hastraRates.get())?.get('hastra');
    case 'onre':
      return (await onreRates.get())?.get('onre');
    case 'perena':
      return (await perenaRates.get())?.get('perena');
  }
}

/**
 * Fetch every source whose cache is due, so requests hit a warm cache
 */
export async function refreshRates(): Promise<void> {
  await Promise.all([stakePoolRates, infinityRates, marinadeRates, kaminoRates, kaminoVaultRates, project0Rates, jupiterLendRates, hastraRates, onreRates, perenaRates].map((source) => source.get()));
}

/**
 * DefiLlama's reading of one pool, by its pool id: a second voice beside Hermes's own source (services/intel-model.ts,
 * 2 Jan 2027). Undefined when DefiLlama hasn't answered or doesn't list the pool.
 */
export async function defillamaPoolRate(poolId: string): Promise<Rate | undefined> {
  const rates = (await defillamaRates.get()) ?? undefined;
  if (!rates) return undefined;
  for (const rate of rates.values()) if (rate.defillamaPool === poolId) return rate;
  return undefined;
}
