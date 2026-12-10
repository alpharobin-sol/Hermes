import WebSocket from 'ws';
import { logger } from '../utils/logger';
import { coingeckoPlan, coinIdsByMint } from './coingecko';

/**
 * THE LIVE PEG
 * CoinGecko streams coin prices over a WebSocket (its CGSimplePrice channel, about every 10 seconds for a traded coin) to
 * paid plans. The API holds one connection and the site asks it every few seconds, so a staking token's market price
 * against its value updates while someone watches it, instead of once a minute.
 *
 * - Only while someone watches: a token is streamed for 90 seconds after the last ask for it, and the connection closes
 *   when no token is wanted. Each message costs 0.1 of CoinGecko's credits, so a token no one looks at costs nothing.
 * - A daily cap on messages (COINGECKO_STREAM_DAILY_CREDITS, 2,000 credits by default) stops the stream for the rest of
 *   the UTC day; the minute price from CoinGecko's REST API stands in, and the site says so.
 * - Prices come in dollars: the token's and SOL's, so the token in SOL is one over the other, both from CoinGecko.
 * - The REST key works here too (x_cg_pro_api_key). Off on the demo plan and without a key: the stream is paid only.
 */

const KEY = process.env.COINGECKO_API_KEY?.trim() ?? '';
const STREAM_URL = process.env.COINGECKO_STREAM_URL?.trim() || 'wss://stream.coingecko.com/v1';
const CHANNEL = JSON.stringify({ channel: 'CGSimplePrice' });
const SOL_ID = 'solana';

const WANT_MS = 90_000; // stream a token this long after the last ask for it
const FRESH_MS = 60_000; // a streamed price older than this isn't live
const QUIET_MS = 45_000; // no message at all (CoinGecko pings every 10 seconds): the connection is dead
const MAX_BACKOFF_MS = 60_000;
const REFUSED_WAIT_MS = 10 * 60_000; // the key or plan was refused: try again much later
const DAILY_CREDITS = Number(process.env.COINGECKO_STREAM_DAILY_CREDITS || 2_000);
const CREDITS_PER_MESSAGE = 0.1;

export type StreamState = 'off' | 'idle' | 'connecting' | 'open' | 'refused' | 'budget' | 'retrying';

interface Price {
  usd: number;
  at: number; // CoinGecko's own time for the price, ms
  seen: number; // when the API got it
}

const prices = new Map<string, Price>(); // by CoinGecko coin id
const wanted = new Map<string, number>(); // coin id: until when someone wants it

let socket: WebSocket | null = null;
let state: StreamState = coingeckoPlan() === 'pro' ? 'idle' : 'off';
let subscribed = false; // the channel is confirmed
let streamed = new Set<string>(); // coin ids the channel is set to
let backoffMs = 1_000;
let retryTimer: NodeJS.Timeout | null = null;
let watchdog: NodeJS.Timeout | null = null;
let lastMessage = 0;
let refusedUntil = 0;
let lastError: string | null = null;
let day = utcDay();
let messagesToday = 0;

function utcDay(): string {
  return new Date().toISOString().slice(0, 10);
}

function budgetLeft(): boolean {
  if (day !== utcDay()) {
    day = utcDay();
    messagesToday = 0;
    if (state === 'budget') state = 'idle';
  }
  return messagesToday * CREDITS_PER_MESSAGE < DAILY_CREDITS;
}

function wantedNow(): string[] {
  const now = Date.now();
  for (const [id, until] of wanted) if (until < now) wanted.delete(id);
  return [...wanted.keys()];
}

function send(message: unknown) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function setTokens(ids: string[], action: 'set_tokens' | 'unset_tokens') {
  if (!ids.length) return;
  send({
    command: 'message',
    identifier: CHANNEL,
    data: JSON.stringify({ coin_id: ids, vs_currencies: ['usd'], action }),
  });
}

// Bring the channel's coins in line with what is wanted, and close the connection once nothing is
function sync() {
  const ids = wantedNow();
  if (!ids.length) {
    if (socket) close('no one is watching');
    return;
  }
  if (!socket) {
    connect();
    return;
  }
  if (!subscribed) return; // sync runs again once the channel is confirmed
  const want = new Set(ids.length ? [SOL_ID, ...ids] : []);
  const add = [...want].filter((id) => !streamed.has(id));
  const drop = [...streamed].filter((id) => !want.has(id));
  setTokens(add, 'set_tokens');
  setTokens(drop, 'unset_tokens');
  streamed = want;
}

function close(why: string) {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  if (watchdog) clearInterval(watchdog);
  watchdog = null;
  const old = socket;
  socket = null;
  subscribed = false;
  streamed = new Set();
  if (old) {
    old.removeAllListeners();
    old.on('error', () => undefined);
    try {
      old.close();
    } catch {
      old.terminate();
    }
    logger.info(`CoinGecko price stream closed: ${why}`);
  }
  if (state === 'open' || state === 'connecting') state = 'idle';
}

function retryLater(ms: number) {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    sync();
  }, ms);
  retryTimer.unref?.();
}

function connect() {
  if (state === 'off' || socket || retryTimer) return;
  if (Date.now() < refusedUntil) return;
  if (!budgetLeft()) {
    state = 'budget';
    return;
  }
  state = 'connecting';
  const url = `${STREAM_URL}${STREAM_URL.includes('?') ? '&' : '?'}x_cg_pro_api_key=${encodeURIComponent(KEY)}`;
  const ws = new WebSocket(url, { handshakeTimeout: 15_000 });
  socket = ws;
  lastMessage = Date.now();

  ws.on('open', () => {
    lastMessage = Date.now();
    send({ command: 'subscribe', identifier: CHANNEL });
  });

  ws.on('message', (raw) => {
    lastMessage = Date.now();
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      return;
    }
    handle(message);
  });

  // A refused handshake (a bad key, a plan without the stream) answers with an HTTP status, not a socket
  ws.on('unexpected-response', (_request, response) => {
    const status = response.statusCode ?? 0;
    lastError = `CoinGecko refused the stream (HTTP ${status})`;
    logger.warn(lastError);
    close(lastError);
    if (status === 401 || status === 403) {
      state = 'refused';
      refusedUntil = Date.now() + REFUSED_WAIT_MS;
      retryLater(REFUSED_WAIT_MS);
    } else {
      state = 'retrying';
      retryLater(backoff());
    }
  });

  // CoinGecko's keepalive may come as a WebSocket ping (ws answers it) rather than a message: either one shows it's alive
  ws.on('ping', () => {
    lastMessage = Date.now();
  });

  ws.on('error', (error) => {
    lastError = error.message;
  });

  ws.on('close', (code) => {
    if (socket !== ws) return;
    socket = null;
    subscribed = false;
    streamed = new Set();
    if (watchdog) clearInterval(watchdog);
    watchdog = null;
    if (state === 'budget' || state === 'refused') return;
    state = 'retrying';
    logger.info(`CoinGecko price stream dropped (${code}${lastError ? `, ${lastError}` : ''})`);
    retryLater(backoff());
  });

  watchdog = setInterval(() => {
    if (socket === ws && Date.now() - lastMessage > QUIET_MS) {
      lastError = 'no message in 45 seconds';
      ws.terminate();
    }
  }, 5_000);
  watchdog.unref?.();
}

function backoff(): number {
  const ms = backoffMs;
  backoffMs = Math.min(MAX_BACKOFF_MS, backoffMs * 2);
  return ms;
}

function handle(message: Record<string, unknown>) {
  if (message.type === 'confirm_subscription') {
    subscribed = true;
    state = 'open';
    backoffMs = 1_000;
    lastError = null;
    logger.info('CoinGecko price stream open');
    sync();
    return;
  }
  if (message.type === 'reject_subscription') {
    lastError = 'CoinGecko rejected the price channel';
    logger.warn(lastError);
    close(lastError);
    state = 'refused';
    refusedUntil = Date.now() + REFUSED_WAIT_MS;
    retryLater(REFUSED_WAIT_MS);
    return;
  }
  // A price arrives as the payload itself or inside "message", the way Action Cable wraps a channel's messages
  const payload = (typeof message.message === 'object' && message.message !== null ? message.message : message) as Record<
    string,
    unknown
  >;
  if (payload.c !== 'C1' || typeof payload.i !== 'string') return;
  messagesToday++;
  const usd = Number(payload.p);
  if ((payload.vs ?? 'usd') === 'usd' && usd > 0) {
    const seconds = Number(payload.t);
    prices.set(payload.i, { usd, at: seconds > 0 ? seconds * 1000 : Date.now(), seen: Date.now() });
  }
  if (!budgetLeft()) {
    logger.warn(`CoinGecko price stream paused for the day: ${DAILY_CREDITS} credits used`);
    close('daily credit cap');
    state = 'budget';
  }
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
  if (state === 'off') return null;
  const id = (await coinIdsByMint().catch(() => null))?.get(mint);
  return id ? livePriceOf(id) : null;
}

// The same by CoinGecko coin id
export function livePriceOf(id: string): LivePrice | null {
  if (state === 'off') return null;
  const isNew = !wanted.has(id);
  wanted.set(id, Date.now() + WANT_MS);
  if (isNew || !socket) sync();
  const token = prices.get(id);
  const sol = prices.get(SOL_ID);
  const now = Date.now();
  if (!token || !sol || now - token.seen > FRESH_MS || now - sol.seen > FRESH_MS) return null;
  return { sol: token.usd / sol.usd, usd: token.usd, at: Math.min(token.at, sol.at) };
}

// Drop what no one wants any more, every 30 seconds, so a closed tab stops costing credits
const sweeper = setInterval(() => {
  if (state !== 'off' && (socket || wanted.size)) sync();
}, 30_000);
sweeper.unref?.();

export function streamStatus() {
  return {
    state,
    streaming: [...streamed].filter((id) => id !== SOL_ID),
    creditsToday: Math.round(messagesToday * CREDITS_PER_MESSAGE * 10) / 10,
    dailyCredits: DAILY_CREDITS,
    lastError,
  };
}

// For tests: forget everything and close the connection
export function resetStream() {
  close('reset');
  prices.clear();
  wanted.clear();
  messagesToday = 0;
  refusedUntil = 0;
  backoffMs = 1_000;
  lastError = null;
  state = coingeckoPlan() === 'pro' ? 'idle' : 'off';
}
