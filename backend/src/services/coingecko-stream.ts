import WebSocket from 'ws';
import { logger } from '../utils/logger';
import { coingeckoPlan } from './coingecko';

/**
 * COINGECKO'S STREAMS
 * CoinGecko pushes prices and trades over a WebSocket to paid plans (wss://stream.coingecko.com/v1, its docs'
 * Action Cable format: subscribe to a channel, then a message that sets the coins or pools it carries). One
 * connection per channel; each is opened only while something is wanted on it and closed once nothing is.
 *
 * - Credits: each message CoinGecko sends with data costs 0.1 of the plan's credits. Every stream has its own daily
 *   cap; at the cap it closes until the next UTC day, and whatever uses it falls back to what it did before.
 * - A refused key or plan (HTTP 401 or 403, or a rejected channel) waits 10 minutes before trying again. A dropped
 *   connection comes back with a growing wait, up to a minute. No message for 45 seconds (CoinGecko pings every 10)
 *   counts as dropped.
 * - The REST key works here too (x_cg_pro_api_key). Off on CoinGecko's demo plan and without a key.
 */

const KEY = process.env.COINGECKO_API_KEY?.trim() ?? '';
const STREAM_URL = process.env.COINGECKO_STREAM_URL?.trim() || 'wss://stream.coingecko.com/v1';
const QUIET_MS = 45_000;
const MAX_BACKOFF_MS = 60_000;
const REFUSED_WAIT_MS = 10 * 60_000;
const CREDITS_PER_MESSAGE = 0.1;

export type StreamState = 'off' | 'idle' | 'connecting' | 'open' | 'refused' | 'budget' | 'retrying';

export interface StreamOptions {
  name: string; // for the logs: "price stream", "trade stream"
  channel: string; // CoinGecko's channel: CGSimplePrice, OnchainTrade
  dailyCredits: number;
  // The message's data that sets (or unsets) these coins or pools on the channel
  setData: (items: string[], set: boolean) => Record<string, unknown>;
  // A message with data for this channel: counted against the cap and handed on
  isData: (payload: Record<string, unknown>) => boolean;
  onData: (payload: Record<string, unknown>) => void;
}

const utcDay = () => new Date().toISOString().slice(0, 10);

export class CoinGeckoStream {
  private socket: WebSocket | null = null;
  private stateNow: StreamState = coingeckoPlan() === 'pro' ? 'idle' : 'off';
  private subscribed = false;
  private sent = new Set<string>(); // items the channel is set to
  private wanted = new Set<string>();
  private backoffMs = 1_000;
  private retryTimer: NodeJS.Timeout | null = null;
  private watchdog: NodeJS.Timeout | null = null;
  private lastMessage = 0;
  private refusedUntil = 0;
  private lastError: string | null = null;
  private day = utcDay();
  private messagesToday = 0;
  private readonly identifier: string;

  constructor(private readonly options: StreamOptions) {
    this.identifier = JSON.stringify({ channel: options.channel });
  }

  get state(): StreamState {
    return this.stateNow;
  }

  get open(): boolean {
    return this.stateNow === 'open';
  }

  /**
   * What the channel should carry. An empty list closes the connection.
   */
  want(items: Iterable<string>) {
    this.wanted = new Set(items);
    this.sync();
  }

  status() {
    return {
      state: this.stateNow,
      streaming: [...this.sent],
      creditsToday: Math.round(this.messagesToday * CREDITS_PER_MESSAGE * 10) / 10,
      dailyCredits: this.options.dailyCredits,
      lastError: this.lastError,
    };
  }

  // For tests: forget everything and close the connection
  reset() {
    this.close('reset');
    this.wanted.clear();
    this.messagesToday = 0;
    this.refusedUntil = 0;
    this.backoffMs = 1_000;
    this.lastError = null;
    this.stateNow = coingeckoPlan() === 'pro' ? 'idle' : 'off';
  }

  private budgetLeft(): boolean {
    if (this.day !== utcDay()) {
      this.day = utcDay();
      this.messagesToday = 0;
      if (this.stateNow === 'budget') this.stateNow = 'idle';
    }
    return this.messagesToday * CREDITS_PER_MESSAGE < this.options.dailyCredits;
  }

  private send(message: unknown) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private setItems(items: string[], set: boolean) {
    if (!items.length) return;
    this.send({ command: 'message', identifier: this.identifier, data: JSON.stringify(this.options.setData(items, set)) });
  }

  private sync() {
    if (this.stateNow === 'off') return;
    if (!this.wanted.size) {
      if (this.socket) this.close('nothing is wanted');
      return;
    }
    if (!this.socket) {
      this.connect();
      return;
    }
    if (!this.subscribed) return; // sync runs again once the channel is confirmed
    const add = [...this.wanted].filter((item) => !this.sent.has(item));
    const drop = [...this.sent].filter((item) => !this.wanted.has(item));
    this.setItems(add, true);
    this.setItems(drop, false);
    this.sent = new Set(this.wanted);
  }

  private close(why: string) {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (this.watchdog) clearInterval(this.watchdog);
    this.watchdog = null;
    const old = this.socket;
    this.socket = null;
    this.subscribed = false;
    this.sent = new Set();
    if (old) {
      old.removeAllListeners();
      old.on('error', () => undefined);
      try {
        old.close();
      } catch {
        old.terminate();
      }
      logger.info(`CoinGecko ${this.options.name} closed: ${why}`);
    }
    if (this.stateNow === 'open' || this.stateNow === 'connecting') this.stateNow = 'idle';
  }

  private retryLater(ms: number) {
    if (this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.sync();
    }, ms);
    this.retryTimer.unref?.();
  }

  private backoff(): number {
    const ms = this.backoffMs;
    this.backoffMs = Math.min(MAX_BACKOFF_MS, this.backoffMs * 2);
    return ms;
  }

  private refuse(why: string) {
    this.lastError = why;
    logger.warn(`CoinGecko ${this.options.name}: ${why}`);
    this.close(why);
    this.stateNow = 'refused';
    this.refusedUntil = Date.now() + REFUSED_WAIT_MS;
    this.retryLater(REFUSED_WAIT_MS);
  }

  private connect() {
    if (this.stateNow === 'off' || this.socket || this.retryTimer) return;
    if (Date.now() < this.refusedUntil) return;
    if (!this.budgetLeft()) {
      this.stateNow = 'budget';
      return;
    }
    this.stateNow = 'connecting';
    const url = `${STREAM_URL}${STREAM_URL.includes('?') ? '&' : '?'}x_cg_pro_api_key=${encodeURIComponent(KEY)}`;
    const ws = new WebSocket(url, { handshakeTimeout: 15_000 });
    this.socket = ws;
    this.lastMessage = Date.now();

    ws.on('open', () => {
      this.lastMessage = Date.now();
      this.send({ command: 'subscribe', identifier: this.identifier });
    });

    ws.on('message', (raw) => {
      this.lastMessage = Date.now();
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(raw.toString());
      } catch {
        return;
      }
      this.handle(message);
    });

    // A refused handshake (a bad key, a plan without streams) answers with an HTTP status, not a socket
    ws.on('unexpected-response', (_request, response) => {
      const status = response.statusCode ?? 0;
      if (status === 401 || status === 403) {
        this.refuse(`refused (HTTP ${status})`);
        return;
      }
      this.lastError = `HTTP ${status}`;
      this.close(this.lastError);
      this.stateNow = 'retrying';
      this.retryLater(this.backoff());
    });

    // CoinGecko's keepalive may come as a WebSocket ping (ws answers it) rather than a message: either shows it's alive
    ws.on('ping', () => {
      this.lastMessage = Date.now();
    });

    ws.on('error', (error) => {
      this.lastError = error.message;
    });

    ws.on('close', (code) => {
      if (this.socket !== ws) return;
      this.socket = null;
      this.subscribed = false;
      this.sent = new Set();
      if (this.watchdog) clearInterval(this.watchdog);
      this.watchdog = null;
      if (this.stateNow === 'budget' || this.stateNow === 'refused') return;
      this.stateNow = 'retrying';
      logger.info(`CoinGecko ${this.options.name} dropped (${code}${this.lastError ? `, ${this.lastError}` : ''})`);
      this.retryLater(this.backoff());
    });

    this.watchdog = setInterval(() => {
      if (this.socket === ws && Date.now() - this.lastMessage > QUIET_MS) {
        this.lastError = 'no message in 45 seconds';
        ws.terminate();
      }
    }, 5_000);
    this.watchdog.unref?.();
  }

  private handle(message: Record<string, unknown>) {
    if (message.type === 'confirm_subscription') {
      this.subscribed = true;
      this.stateNow = 'open';
      this.backoffMs = 1_000;
      this.lastError = null;
      logger.info(`CoinGecko ${this.options.name} open`);
      this.sync();
      return;
    }
    if (message.type === 'reject_subscription') {
      this.refuse(`the ${this.options.channel} channel was rejected`);
      return;
    }
    // Data arrives as the payload itself or inside "message", the way Action Cable wraps a channel's messages
    const payload = (typeof message.message === 'object' && message.message !== null ? message.message : message) as Record<
      string,
      unknown
    >;
    if (!this.options.isData(payload)) return;
    this.messagesToday++;
    try {
      this.options.onData(payload);
    } catch (error) {
      logger.debug(`CoinGecko ${this.options.name}: ${error instanceof Error ? error.message : error}`);
    }
    if (!this.budgetLeft()) {
      logger.warn(`CoinGecko ${this.options.name} paused for the day: ${this.options.dailyCredits} credits used`);
      this.close('daily credit cap');
      this.stateNow = 'budget';
    }
  }
}
