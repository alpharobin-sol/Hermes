import { coingeckoPlan, coinIdsByMint } from './coingecko';
import { CoinGeckoStream } from './coingecko-stream';

/**
 * THE LIVE PEG
 * CoinGecko streams coin prices over a WebSocket (its CGSimplePrice channel, about every 10 seconds for a traded coin) to
 * paid plans. The API holds one connection (services/coingecko-stream.ts) and the site asks it every few seconds, so a
 * staking token's market price against its value updates while someone watches it, instead of once a minute.
 *
 * - Only while someone watches: a token is streamed for 90 seconds after the last ask for it, and the connection closes
 *   when no token is wanted. Each message costs 0.1 of CoinGecko's credits, so a token no one looks at costs nothing.
 * - A daily cap on messages (COINGECKO_STREAM_DAILY_CREDITS, 2,000 credits by default) stops the stream for the rest of
 *   the UTC day; the minute price from CoinGecko's REST API stands in, and the site says so.
 * - Prices come in dollars: the token's and SOL's, so the token in SOL is one over the other, both from CoinGecko.
 */

const SOL_ID = 'solana';
const WANT_MS = 90_000; // stream a token this long after the last ask for it
const FRESH_MS = 60_000; // a streamed price older than this isn't live

interface Price {
  usd: number;
  at: number; // CoinGecko's own time for the price, ms
  seen: number; // when the API got it
}

const prices = new Map<string, Price>(); // by CoinGecko coin id
const wanted = new Map<string, number>(); // coin id: until when someone wants it

const stream = new CoinGeckoStream({
  name: 'price stream',
  channel: 'CGSimplePrice',
  dailyCredits: Number(process.env.COINGECKO_STREAM_DAILY_CREDITS || 2_000),
  setData: (ids, set) => ({ coin_id: ids, vs_currencies: ['usd'], action: set ? 'set_tokens' : 'unset_tokens' }),
  isData: (payload) => payload.c === 'C1' && typeof payload.i === 'string',
  onData: (payload) => {
    const usd = Number(payload.p);
    if ((payload.vs ?? 'usd') !== 'usd' || !(usd > 0)) return;
    const seconds = Number(payload.t);
    prices.set(payload.i as string, { usd, at: seconds > 0 ? seconds * 1000 : Date.now(), seen: Date.now() });
  },
});

// The coins the channel should carry: SOL beside every token someone asked for in the last 90 seconds
function sync() {
  const now = Date.now();
  for (const [id, until] of wanted) if (until < now) wanted.delete(id);
  stream.want(wanted.size ? [SOL_ID, ...wanted.keys()] : []);
}

export interface LivePrice {
  sol: number; // the token in SOL
  usd: number;
  at: number; // the older of the two prices' times, ms
}

/**
 * The token's live price in SOL from the stream, or null when the stream has no fresh price for it. Asking marks the
 * token wanted for 90 seconds, so the stream starts (or keeps) carrying it.
 */
export async function livePrice(mint: string): Promise<LivePrice | null> {
  if (stream.state === 'off') return null;
  const id = (await coinIdsByMint().catch(() => null))?.get(mint);
  return id ? livePriceOf(id) : null;
}

// The same by CoinGecko coin id
export function livePriceOf(id: string): LivePrice | null {
  if (stream.state === 'off') return null;
  const isNew = !wanted.has(id);
  wanted.set(id, Date.now() + WANT_MS);
  if (isNew || !stream.open) sync();
  const token = prices.get(id);
  const sol = prices.get(SOL_ID);
  const now = Date.now();
  if (!token || !sol || now - token.seen > FRESH_MS || now - sol.seen > FRESH_MS) return null;
  return { sol: token.usd / sol.usd, usd: token.usd, at: Math.min(token.at, sol.at) };
}

// Drop what no one wants any more, every 30 seconds, so a closed tab stops costing credits
if (coingeckoPlan() === 'pro') {
  const sweeper = setInterval(() => {
    if (wanted.size || stream.state !== 'idle') sync();
  }, 30_000);
  sweeper.unref?.();
}

export function streamStatus() {
  const status = stream.status();
  return { ...status, streaming: status.streaming.filter((id) => id !== SOL_ID) };
}

// For tests: forget everything and close the connection
export function resetStream() {
  stream.reset();
  prices.clear();
  wanted.clear();
}
