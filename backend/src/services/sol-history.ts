import { cached } from './cache';
import { usdHistory } from './coingecko';

/**
 * SOL'S PRICE IN USD OVER TIME
 * From CoinGecko's market chart: hourly for the last 90 days, daily for the year before. Portfolio prices each deposit
 * at the hour it landed, to split what a SOL position made into what the yield earned and what SOL's price did; the
 * market record prices a staking token's year in dollars. Kept in memory and read again within the day, as CoinGecko's
 * terms ask, never stored.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export interface PricePoint {
  at: number; // ms
  price: number; // USD
}

const options = { maxStaleMs: 20 * HOUR, retryAfterMs: 10 * MINUTE };
const hourly = cached('SOL hourly price history from CoinGecko', () => usdHistory('solana', 90), { ttlMs: HOUR, ...options });
const daily = cached('SOL daily price history from CoinGecko', () => usdHistory('solana', 365), { ttlMs: 6 * HOUR, ...options });

/**
 * SOL's daily prices over the last year, oldest first. Null when CoinGecko hasn't answered.
 */
export async function solDailyUsd(): Promise<PricePoint[] | null> {
  return (await daily.get()) ?? daily.peek() ?? null;
}

/** SOL's hourly prices over the last 90 days, oldest first. Null when CoinGecko hasn't answered. */
export async function solHourlyUsd(): Promise<PricePoint[] | null> {
  return (await hourly.get()) ?? hourly.peek() ?? null;
}

// The point nearest `at`, if one falls within `within`
export function nearest(points: PricePoint[], at: number, within: number): PricePoint | null {
  if (!points.length) return null;
  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].at < at) lo = mid + 1;
    else hi = mid;
  }
  const candidates = [points[lo], points[lo - 1]].filter(Boolean);
  const best = candidates.reduce((a, b) => (Math.abs(b.at - at) < Math.abs(a.at - at) ? b : a));
  return Math.abs(best.at - at) <= within ? best : null;
}

/**
 * A lookup of SOL's price at a moment: the hourly price within 2 hours for the last 90 days (the latest point is
 * CoinGecko's current price, so a deposit minutes old finds it), the daily price within a day and a half before that.
 * Null for a moment it has no price for: older than a year, or while CoinGecko hasn't answered.
 */
export async function solUsdAt(): Promise<(at: number | null) => number | null> {
  const [byHour, byDay] = await Promise.all([
    hourly.get().then((value) => value ?? hourly.peek() ?? null),
    solDailyUsd(),
  ]);
  return (at) => {
    if (at === null || !Number.isFinite(at)) return null;
    if (byHour?.length && at >= byHour[0].at - HOUR) {
      const point = nearest(byHour, at, 2 * HOUR);
      if (point) return point.price;
    }
    return byDay ? (nearest(byDay, at, 1.5 * DAY)?.price ?? null) : null;
  };
}
