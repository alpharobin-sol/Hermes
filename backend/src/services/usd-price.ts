import { InputToken } from '../registry/routes';
import { usdHistory, usdPrices } from './coingecko';
import { tokenPrices } from './rates';

/**
 * A token's price in USD for Hermes's own records (usage, transactions, partner legs): Jupiter's first, CoinGecko's
 * when Jupiter refuses (its price API limits each IP, and Render's is shared), so a landed deposit is never counted at
 * $0 for want of a price. Never a made-up price: null when neither answers.
 */
const COINGECKO_IDS: Record<InputToken, string> = { SOL: 'solana', USDC: 'usd-coin', USDT: 'tether', JupUSD: 'jupusd' };

export type PriceSource = 'jupiter' | 'coingecko' | 'coingecko-history';

export async function usdPrice(token: InputToken | string): Promise<{ price: number; source: PriceSource } | null> {
  try {
    const price = (await tokenPrices.get())?.get(token as InputToken);
    if (price && price > 0) return { price, source: 'jupiter' };
  } catch {
    // CoinGecko next
  }
  const id = COINGECKO_IDS[token as InputToken];
  if (!id) return null;
  try {
    const price = (await usdPrices([id])).get(id)?.usd;
    if (price && price > 0) return { price, source: 'coingecko' };
  } catch {
    // Neither answered
  }
  return null;
}

// Hourly history per coin, kept a while: a repair pass prices many records from one read
const histories = new Map<string, { at: number; points: { at: number; price: number }[] }>();
const HISTORY_TTL_MS = 30 * 60_000;
const HOUR_MS = 60 * 60_000;

/**
 * A token's price in USD near a past moment (within two hours), from CoinGecko's hourly history (90 days back).
 */
export async function usdPriceAt(token: InputToken | string, at: Date): Promise<number | null> {
  const id = COINGECKO_IDS[token as InputToken];
  if (!id) return null;
  const age = Date.now() - at.getTime();
  if (age < 2 * HOUR_MS) return (await usdPrice(token))?.price ?? null;
  if (age > 89 * 24 * HOUR_MS) return null;
  let cached = histories.get(id);
  if (!cached || Date.now() - cached.at > HISTORY_TTL_MS) {
    try {
      cached = { at: Date.now(), points: await usdHistory(id, 90) };
      histories.set(id, cached);
    } catch {
      return null;
    }
  }
  let best: { at: number; price: number } | null = null;
  for (const point of cached.points) {
    if (!best || Math.abs(point.at - at.getTime()) < Math.abs(best.at - at.getTime())) best = point;
  }
  return best && Math.abs(best.at - at.getTime()) <= 2 * HOUR_MS && best.price > 0 ? best.price : null;
}
