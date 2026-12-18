import axios from 'axios';
import { logger } from '../utils/logger';
import { withKeyedSlot } from './jupiter';

/**
 * JUPITER PRICES, ONE SHARED READ
 * Every price Hermes reads from Jupiter (SOL for the stake pools' rates, SOL, USDC and USDT for Portfolio and Hermes's
 * records, the collateral behind lending routes for the watch) comes from one read of Jupiter's price API, at most
 * every 15 seconds, for every mint asked for in the last 10 minutes. Until 18 Dec 2026 each part read on its own,
 * several times a minute from Render's shared address, and lite-api refused most of them (429), so landed deposits
 * were recorded without a dollar value and the collateral check went unpriced.
 *
 * With JUPITER_API_KEY the read goes to api.jup.ag in the key's queue (background lane, so a wallet's swap never waits
 * on it); lite-api.jup.ag, keyless and counted per IP, stands in when the keyed read fails or there is no key. A 429
 * holds every read back for a minute.
 */

const http = axios.create({ timeout: 15_000 });
const LITE = 'https://lite-api.jup.ag/price/v3';
const KEYED = 'https://api.jup.ag/price/v3';
const MIN_GAP_MS = 15_000;
const ASKED_FOR_MS = 10 * 60_000;
const BACKOFF_MS = 60_000;
const MAX_MINTS = 150;

interface Entry {
  at: number;
  data: Record<string, unknown>;
}

const book = new Map<string, Entry>(); // by mint: Jupiter's answer for it and when
const asked = new Map<string, number>(); // by mint: when it was last asked for
const tried = new Set<string>(); // mints a read has asked Jupiter for, answered or not
let reading: Promise<void> | null = null;
let lastReadAt = 0;
let heldUntil = 0;
let lastError: Error | null = null;

async function readOnce(mints: string[]): Promise<Record<string, unknown>> {
  const answer: Record<string, unknown> = {};
  const key = process.env.JUPITER_API_KEY;
  for (let i = 0; i < mints.length; i += 50) {
    const ids = mints.slice(i, i + 50).join(',');
    let data: unknown = null;
    if (key) {
      try {
        data = (await withKeyedSlot('background', () => http.get(process.env.JUPITER_PRICE_API_URL || KEYED, { params: { ids }, headers: { 'x-api-key': key } }))).data;
      } catch (error) {
        logger.info(`Jupiter prices (keyed) failed, trying lite-api: ${error instanceof Error ? error.message : error}`);
      }
    }
    if (!data) data = (await http.get(key ? LITE : process.env.JUPITER_PRICE_API_URL || LITE, { params: { ids } })).data;
    if (data && typeof data === 'object') Object.assign(answer, data);
  }
  return answer;
}

async function refresh(): Promise<void> {
  const now = Date.now();
  for (const [mint, at] of asked) if (now - at > ASKED_FOR_MS) asked.delete(mint);
  const mints = [...asked.keys()].slice(0, MAX_MINTS);
  if (!mints.length) return;
  lastReadAt = now;
  try {
    const answer = await readOnce(mints);
    for (const mint of mints) tried.add(mint);
    for (const mint of mints) if (answer[mint]) book.set(mint, { at: Date.now(), data: answer[mint] as Record<string, unknown> });
    lastError = null;
  } catch (error: any) {
    lastError = error instanceof Error ? error : new Error(String(error));
    if (error?.response?.status === 429) heldUntil = Date.now() + BACKOFF_MS;
    throw lastError;
  }
}

/**
 * Jupiter's price answer for each mint (usdPrice, priceChange24h, ...), none older than `maxAgeMs`. Throws only when no
 * mint asked for has an answer that young: a mint Jupiter doesn't price is simply left out.
 */
export async function jupiterPrices(mints: string[], maxAgeMs = 60_000): Promise<Record<string, Record<string, unknown>>> {
  const now = Date.now();
  for (const mint of mints) asked.set(mint, now);
  const fresh = () => mints.every((mint) => (book.get(mint)?.at ?? 0) > Date.now() - maxAgeMs);
  // A read under way may have started before these mints were asked for: then one more read covers them
  for (let attempt = 0; attempt < 2 && !fresh(); attempt++) {
    const unseen = mints.some((mint) => !book.has(mint) && !tried.has(mint));
    if (reading) {
      await reading.catch(() => undefined);
      continue;
    }
    if (Date.now() < heldUntil || (!unseen && Date.now() - lastReadAt < MIN_GAP_MS)) break;
    reading = refresh().finally(() => (reading = null));
    await reading.catch(() => undefined);
  }
  const found: Record<string, Record<string, unknown>> = {};
  for (const mint of mints) {
    const entry = book.get(mint);
    if (entry && entry.at > Date.now() - maxAgeMs) found[mint] = entry.data;
  }
  if (!Object.keys(found).length && mints.length) throw lastError ?? new Error('No Jupiter price yet');
  return found;
}
