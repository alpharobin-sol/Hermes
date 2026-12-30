import axios, { AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import axiosRetry from 'axios-retry';

/**
 * Clients for Jupiter's APIs.
 *
 * - Swaps (Engine II, 7 Dec 2026): Swap API V2 on api.jup.ag (`/swap/v2/build`), with JUPITER_API_KEY when set. The key
 *   stays server-side. Jupiter counts requests per organisation over a 60-second window: 60 a minute on the free key, 30
 *   without one (JUPITER_REQUESTS_PER_MINUTE to change). JUPITER_SWAP_API_URL overrides the base.
 * - Lend and prices: lite-api.jup.ag, keyless and counted per IP, so they stay off the key's budget while lite-api
 *   answers. The key is never sent there: lite-api refuses a request that carries one (keyHeaders below).
 *   JUPITER_LEND_API_URL and JUPITER_PRICE_API_URL override the base.
 *
 * Every call goes through its host's queue. The swap queue has two lanes: a wallet's quotes and builds go first and may
 * use the whole minute's budget, and background reads (the price impact curves) start only while less than half of it
 * is used, so a deposit never waits behind them. A 429 waits for Jupiter's reset (at most 10 seconds) and retries.
 */

type JupiterApi = 'swap/v2' | 'lend/v1' | 'price/v3';
export type JupiterLane = 'user' | 'background';

export function jupiterBase(path: JupiterApi): string {
  if (path === 'swap/v2') return process.env.JUPITER_SWAP_API_URL || 'https://api.jup.ag/swap/v2';
  return `https://lite-api.jup.ag/${path}`;
}

const WINDOW_MS = 60_000;

class JupiterQueue {
  private active = 0;
  private starts: number[] = []; // when each call in the last minute started
  private lastStart = 0;
  private timer: NodeJS.Timeout | null = null;
  private lanes: Record<JupiterLane, (() => void)[]> = { user: [], background: [] };

  constructor(
    private readonly options: {
      perMinute: () => number; // Infinity: no window, only the gap
      concurrency: number;
      gapMs: Record<JupiterLane, number>;
      backgroundShare: number; // share of the minute background calls may use
    }
  ) {}

  acquire(lane: JupiterLane): Promise<void> {
    return new Promise((resolve) => {
      this.lanes[lane].push(resolve);
      this.pump();
    });
  }

  release() {
    this.active = Math.max(0, this.active - 1);
    this.pump();
  }

  stats() {
    const now = Date.now();
    return {
      active: this.active,
      waiting: this.lanes.user.length + this.lanes.background.length,
      background: this.lanes.background.length,
      lastMinute: this.starts.filter((at) => at > now - WINDOW_MS).length,
      perMinute: Number.isFinite(this.options.perMinute()) ? this.options.perMinute() : null,
    };
  }

  private pump() {
    // Work out the wait again: a wallet's call may start before a background call's wait is over
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    while (this.active < this.options.concurrency) {
      const now = Date.now();
      this.starts = this.starts.filter((at) => at > now - WINDOW_MS);
      const perMinute = this.options.perMinute();
      const used = this.starts.length;

      // A wallet's call first, within the minute's budget (one kept spare for a retry)
      let lane: JupiterLane | null = null;
      if (this.lanes.user.length && used < perMinute - 1) lane = 'user';
      else if (!this.lanes.user.length && this.lanes.background.length && used < perMinute * this.options.backgroundShare) lane = 'background';
      if (!lane) {
        // Over budget: try again when the oldest call leaves the window
        if ((this.lanes.user.length || this.lanes.background.length) && this.starts.length) this.wait(this.starts[0] + WINDOW_MS - now + 50);
        return;
      }
      const gap = this.lastStart + this.options.gapMs[lane] - now;
      if (gap > 0) {
        this.wait(gap);
        return;
      }
      this.active += 1;
      this.lastStart = now;
      this.starts.push(now);
      this.lanes[lane].shift()!();
    }
  }

  private wait(ms: number) {
    this.timer = setTimeout(() => {
      this.timer = null;
      this.pump();
    }, Math.max(10, ms));
  }
}

const perMinuteSetting = () => {
  const set = Number(process.env.JUPITER_REQUESTS_PER_MINUTE);
  if (Number.isFinite(set) && set > 0) return set;
  return process.env.JUPITER_API_KEY ? 60 : 30;
};

const queues: Record<'swap' | 'lite', JupiterQueue> = {
  // api.jup.ag: the organisation's minute
  swap: new JupiterQueue({ perMinute: perMinuteSetting, concurrency: 2, gapMs: { user: 250, background: 1500 }, backgroundShare: 0.5 }),
  // lite-api.jup.ag, counted per IP: the old pacing, at most 2 at once, 250 ms apart
  lite: new JupiterQueue({ perMinute: () => Infinity, concurrency: 2, gapMs: { user: 250, background: 250 }, backgroundShare: 1 }),
};

type QueuedConfig = InternalAxiosRequestConfig & { _queue?: JupiterQueue };

// Every call to Jupiter since the API started, for the admin's data health page
export const jupiterStats = {
  ok: 0,
  limited: 0, // 429: Jupiter's rate limit
  failed: 0,
  lastOkAt: null as number | null,
  lastErrorAt: null as number | null,
  lastError: null as string | null,
  queue: () => {
    const swap = queues.swap.stats();
    const lite = queues.lite.stats();
    return { active: swap.active + lite.active, waiting: swap.waiting + lite.waiting, swap };
  },
};

function noteJupiterError(error: any) {
  const status = error?.response?.status;
  if (status === 429) jupiterStats.limited += 1;
  else jupiterStats.failed += 1;
  jupiterStats.lastErrorAt = Date.now();
  jupiterStats.lastError = status ? `HTTP ${status}` : String(error?.message ?? error).slice(0, 120);
}

/**
 * The key goes only to Jupiter's keyed hosts (api.jup.ag), never to lite-api.jup.ag: lite-api is keyless and answers
 * 401 Unauthorized to any request that carries a key. On 7 Dec 2026 the key went on Render and lite-api refused the SOL
 * price and Jupiter Lend, so every staking token and Jupiter Lend route dropped out until this.
 */
function keyHeaders(base: string): Record<string, string> | undefined {
  const key = process.env.JUPITER_API_KEY;
  if (!key) return undefined;
  let host: string;
  try {
    host = new URL(base).hostname;
  } catch {
    return undefined;
  }
  const keyed = host === 'api.jup.ag' || (host.endsWith('.jup.ag') && host !== 'lite-api.jup.ag');
  return keyed ? { 'x-api-key': key } : undefined;
}

/**
 * A Jupiter client for one API, with the key, its host's queue and retries on 429. `lane` sets the swap queue's lane.
 */
export function createJupiterClient(path: 'swap/v2' | 'lend/v1' = 'swap/v2', options?: { override?: string; lane?: JupiterLane }): AxiosInstance {
  const queue = path === 'swap/v2' && !options?.override ? queues.swap : queues.lite;
  const lane = options?.lane ?? 'user';
  const baseURL = options?.override || jupiterBase(path);
  const client = axios.create({
    baseURL,
    timeout: 15000,
    headers: keyHeaders(baseURL),
  });

  client.interceptors.request.use(async (config: QueuedConfig) => {
    await queue.acquire(lane);
    config._queue = queue;
    return config;
  });
  // Registered before axios-retry, so the slot is free again before a retry asks for one
  client.interceptors.response.use(
    (response) => {
      (response.config as QueuedConfig)._queue?.release();
      jupiterStats.ok += 1;
      jupiterStats.lastOkAt = Date.now();
      return response;
    },
    (error) => {
      (error?.config as QueuedConfig | undefined)?._queue?.release();
      noteJupiterError(error);
      throw error;
    }
  );

  axiosRetry(client, {
    retries: 3,
    // Jupiter's reset when it gives one (at most 10 seconds), else 0.5, 1 and 2 seconds with some jitter
    retryDelay: (retryCount, error) => {
      const reset = Number(error.response?.headers?.['x-ratelimit-reset']) * 1000;
      if (error.response?.status === 429 && Number.isFinite(reset) && reset > Date.now()) return Math.min(10_000, reset - Date.now() + 100);
      return axiosRetry.exponentialDelay(retryCount, error, 500);
    },
    retryCondition: (error) => axiosRetry.isNetworkOrIdempotentRequestError(error) || error.response?.status === 429,
  });

  return client;
}

/**
 * Run one call to api.jup.ag in the key's queue (`lane` background unless a wallet waits on it), so calls made with
 * another client (prices) share the organisation's minute with swaps instead of crowding it.
 */
export async function withKeyedSlot<T>(lane: JupiterLane, run: () => Promise<T>): Promise<T> {
  await queues.swap.acquire(lane);
  try {
    const result = await run();
    jupiterStats.ok += 1;
    jupiterStats.lastOkAt = Date.now();
    return result;
  } catch (error) {
    noteJupiterError(error);
    throw error;
  } finally {
    queues.swap.release();
  }
}

/**
 * Headers for one-off Jupiter calls made with another client (prices, Lend rates): the key only where `url`'s host takes it
 */
export function jupiterHeaders(url: string): Record<string, string> | undefined {
  return keyHeaders(url);
}

// ---------- Jupiter Lend reads ----------

// Jupiter Lend's API answers in well under a second, but now and then a request hangs (it timed out about once an hour
// on 30 Dec 2026 at the old 30 seconds). So each read stops after 8 seconds and tries again, up to twice, and the
// readers that want the same path (rates and share values want earn/tokens; borrowers and collateral want
// borrow/vaults) share one request and its answer for 20 seconds.
const lendHttp = axios.create({ timeout: 8000 });
axiosRetry(lendHttp, {
  retries: 2,
  retryDelay: (count) => count * 1000,
  retryCondition: (error) =>
    axiosRetry.isNetworkOrIdempotentRequestError(error) || error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT' || error.response?.status === 429,
  shouldResetTimeout: true,
});

const lendReads = new Map<string, { at: number; data: Promise<unknown> }>();
const LEND_SHARE_MS = 20_000;

/** GET a Jupiter Lend path (`earn/tokens`, `borrow/vaults`), shared by every reader asking within 20 seconds. */
export function jupiterLendGet<T = unknown>(path: string): Promise<T> {
  const base = process.env.JUPITER_LEND_API_URL || jupiterBase('lend/v1');
  const url = `${base}/${path.replace(/^\//, '')}`;
  const hit = lendReads.get(url);
  if (hit && Date.now() - hit.at < LEND_SHARE_MS) return hit.data as Promise<T>;
  const data = lendHttp.get(url, { headers: keyHeaders(url) }).then((r) => r.data);
  lendReads.set(url, { at: Date.now(), data });
  data.catch(() => {
    if (lendReads.get(url)?.data === data) lendReads.delete(url);
  });
  return data as Promise<T>;
}
