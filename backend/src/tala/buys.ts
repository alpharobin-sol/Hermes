import axios from 'axios';
import { Connection, ParsedTransactionWithMeta, PublicKey } from '@solana/web3.js';
import type { Api } from 'grammy';
import { CoinGeckoStream, StreamState } from '../services/coingecko-stream';
import { dbReady, pool } from '../services/db';
import { HERMES_MINT } from '../services/hermes-mint';
import { logger } from '../utils/logger';
import { renameRow, talaEnv } from './settings';

/**
 * TALA'S BUYS (9 Dec 2026, the owner's ask: a buys topic like Gloam's, every buy shown)
 * Tala posts every buy of the Hermes token in one topic of the group, or in a
 * group of its own: the amount, about what it cost, the buyer, the price, the market cap, the transaction and the
 * chart, under the Hermes wing.
 *
 * - Where: an admin sends /buys in the topic (with the token's mint address unless BURN_MINT or TALA_BUYS_MINT
 *   names it). In a group of its own, the sender must be an admin there and of the Hermes group. /buys off stops.
 *   The setup is kept in the database (app_settings, tala_buys), so a restart carries on.
 * - What counts as a buy, read from the chain: a successful transaction in which a signer's balance of the token
 *   grows, and the tokens came out of program accounts (a pool or a bonding curve, owned by an address off the
 *   ed25519 curve), not from another wallet. A transfer, a sale or an arbitrage that ends flat is never posted. Every
 *   buy counts, however small (the owner's call: no minimum). Checked on Bags tokens: Meteora's bonding curve and
 *   the DAMM v2 pool a token moves to.
 * - Watching: the token's pools from DexScreener's public list (the two deepest, refreshed every 30 minutes), or the
 *   mint itself when none is listed. Every 15 seconds Tala reads the new signatures of each, then each new
 *   transaction, through TALA_BUYS_RPC_URL (the free public RPC by default, so the main RPC's budget is untouched).
 *   Buys made while the API was down are not posted afterwards.
 * - Sooner with CoinGecko (10 Dec 2026): on CoinGecko's paid plans its trade stream (the OnchainTrade channel) carries
 *   every trade in the watched pools a moment after it lands, so Tala reads that transaction at once instead of at the
 *   next 15-second round. The stream only says where to look: the same chain read and buy rule decide what posts, and
 *   a trade the stream names is never read twice. Its own daily cap (COINGECKO_TRADES_DAILY_CREDITS, 1,000 credits, a
 *   tenth of a credit a trade); at the cap, or without the stream, the 15-second read carries on alone.
 * - Price and market cap: Jupiter's token API (usdPrice, mcap), read when a buy posts. "About $" is the amount at
 *   that price. A buy waits up to 45 seconds for a price, then posts without one: Tala never posts a made-up number.
 * - Pace: one post every 3.5 seconds at most (Telegram allows about 20 a minute in a group). When Telegram asks to
 *   slow down, the same buy posts again after the wait it names. In a burst, buys wait their turn, 200 at most.
 * Nothing about a buyer is stored: the post shows the short address the chain shows everyone.
 */

const POLL_MS = 15_000;
const POOLS_MS = 30 * 60_000;
const POST_GAP_MS = 3_500;
const QUEUE_MAX = 200;
const PRICE_WAIT_MS = 45_000;
const SEEN_MAX = 5_000;
const HEARD_WAIT_MS = 1_500;
const HEARD_READS_MAX = 4;
const PUBLIC_RPC = 'https://solana-rpc.publicnode.com';
const DEFAULT_IMAGE = 'https://www.hermesagg.xyz/brand/email-avatar.png';
const SETTING = 'tala_buys';

export interface BuysSetup {
  chatId: number;
  threadId: number | null; // the topic; null for a group without topics, or General
  mint: string;
}

export interface Buy {
  signature: string;
  buyer: string;
  amountRaw: bigint;
  decimals: number;
  at: number; // ms
}

export interface TokenQuote {
  symbol: string;
  usdPrice: number | null; // null while Jupiter lists the token without a price
  marketCap: number | null;
}

const http = axios.create({ timeout: 10_000 });

export function validMint(value: string | undefined | null): string | null {
  const text = (value ?? '').trim();
  if (!text) return null;
  try {
    return new PublicKey(text).toBase58();
  } catch {
    return null;
  }
}

// The mint Tala uses when /buys names none and /ca answers with: TALA_BUYS_MINT or BURN_MINT when set, else $HERMES
export function defaultMint(): string | null {
  return validMint(talaEnv('BUYS_MINT')) ?? validMint(process.env.BURN_MINT) ?? HERMES_MINT;
}

// ---------- Reading a buy from a transaction ----------

const onCurve = new Map<string, boolean>();
function isWallet(address: string): boolean {
  let known = onCurve.get(address);
  if (known === undefined) {
    try {
      known = PublicKey.isOnCurve(new PublicKey(address).toBytes());
    } catch {
      known = false;
    }
    if (onCurve.size > 20_000) onCurve.clear();
    onCurve.set(address, known);
  }
  return known;
}

/**
 * The buy in one transaction, or null. A signer's balance of the token grows, and at least 90% of what it gained
 * left program accounts (owners off the curve: pools, bonding curves). Sales, transfers between wallets and trades
 * that end flat are null.
 */
export function findBuy(tx: ParsedTransactionWithMeta | null, mint: string, signature: string): Buy | null {
  if (!tx?.meta || tx.meta.err) return null;
  const pre = tx.meta.preTokenBalances ?? [];
  const post = tx.meta.postTokenBalances ?? [];
  // Each token account's change, by its owner
  const accounts = new Map<number, { owner: string; before: bigint; after: bigint; decimals: number }>();
  for (const [list, side] of [
    [pre, 'before'],
    [post, 'after'],
  ] as const) {
    for (const balance of list) {
      if (balance.mint !== mint || !balance.owner) continue;
      const entry = accounts.get(balance.accountIndex) ?? { owner: balance.owner, before: 0n, after: 0n, decimals: balance.uiTokenAmount.decimals };
      entry[side] = BigInt(balance.uiTokenAmount.amount);
      accounts.set(balance.accountIndex, entry);
    }
  }
  if (accounts.size === 0) return null;
  const change = new Map<string, bigint>();
  let decimals = 0;
  for (const entry of accounts.values()) {
    change.set(entry.owner, (change.get(entry.owner) ?? 0n) + entry.after - entry.before);
    decimals = entry.decimals;
  }

  const signers = tx.transaction.message.accountKeys.filter((key) => key.signer).map((key) => key.pubkey.toBase58());
  let buyer: string | null = null;
  let gained = 0n;
  for (const signer of signers) {
    const delta = change.get(signer) ?? 0n;
    if (delta > gained) {
      buyer = signer;
      gained = delta;
    }
  }
  if (!buyer) return null;

  let fromPrograms = 0n;
  for (const [owner, delta] of change) {
    if (delta < 0n && !isWallet(owner)) fromPrograms -= delta;
  }
  if (fromPrograms * 10n < gained * 9n) return null;
  return { signature, buyer, amountRaw: gained, decimals, at: (tx.blockTime ?? Math.floor(Date.now() / 1000)) * 1000 };
}

// ---------- Writing the post ----------

const amountOf = (buy: Buy) => Number(buy.amountRaw) / 10 ** buy.decimals;

function plain(value: number, digits: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

// $0.3166, $0.00001234, $1.27, $2,340
export function usdPrice(value: number): string {
  if (value >= 1000) return `$${plain(value, 0)}`;
  if (value >= 1) return `$${value.toFixed(2)}`;
  return `$${Number(value.toPrecision(4)).toLocaleString('en-US', { maximumSignificantDigits: 4 })}`;
}

// about $557, about $4.20, under $0.01 (every buy posts, so some are that small)
export function usdAmount(value: number): string {
  if (value >= 10) return `about $${plain(value, 0)}`;
  if (value >= 0.01) return `about $${value.toFixed(2)}`;
  return 'under $0.01';
}

// $157.6K, $4.62M, $1.20B
export function usdCompact(value: number): string {
  if (value >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `$${(value / 1e6).toFixed(2)}M`;
  if (value >= 1e3) return `$${(value / 1e3).toFixed(1)}K`;
  return `$${plain(value, 0)}`;
}

export function tokenAmount(value: number): string {
  return plain(value, value >= 1000 ? 0 : value >= 1 ? 2 : 6);
}

export const shortAddress = (address: string) => `${address.slice(0, 4)}...${address.slice(-4)}`;

// The post, laid out like Gloam's: plain lines Telegram links by itself. Without a price, the lines that need one
// are left out.
export function buyText(buy: Buy, token: TokenQuote | null, mint: string): string {
  const amount = amountOf(buy);
  const symbol = (token?.symbol ?? '').replace(/\s+/g, '');
  const price = token?.usdPrice ?? null;
  const market = [...(price ? [`Price ${usdPrice(price)}`] : []), ...(price && token?.marketCap ? [`Market cap ${usdCompact(token.marketCap)}`] : [])];
  return [
    symbol ? `New $${symbol} buy` : 'New buy',
    '',
    `${tokenAmount(amount)} ${symbol || 'tokens'}${price ? `, ${usdAmount(amount * price)}` : ''}`,
    `Buyer ${shortAddress(buy.buyer)}`,
    ...(market.length ? ['', ...market] : []),
    '',
    `Tx: solscan.io/tx/${buy.signature}`,
    `Chart: dexscreener.com/solana/${mint}`,
  ].join('\n');
}

// ---------- The feed ----------

export interface BuyFeedOptions {
  connection?: Connection;
  quote?: (mint: string) => Promise<TokenQuote | null>; // tests give their own
  pools?: (mint: string) => Promise<string[]>;
  image?: string;
  persist?: boolean;
  trades?: boolean; // CoinGecko's trade stream; tests turn it off
}

export interface TradeStreamStatus {
  state: StreamState;
  creditsToday: number;
  dailyCredits: number;
  lastError: string | null;
  firstHeard: number; // trades the stream named before the 15-second read found them, since the API started
}

export class BuyFeed {
  private api: Api | null = null;
  private setup: BuysSetup | null = null;
  private timer: NodeJS.Timeout | null = null;
  private polling = false;
  private cursors = new Map<string, string>(); // each watched address's newest signature seen
  private seen = new Set<string>();
  private retry = new Map<string, number>(); // signatures whose transaction wasn't readable yet, and how often tried
  private queue: Buy[] = [];
  private posting = false;
  private watched: { addresses: string[]; at: number; mint: string } | null = null;
  private photo: string; // the image's URL, then Telegram's file id once sent
  private photoFailedAt = 0; // the image couldn't be sent: text only for an hour
  private quoteCache: { mint: string; at: number; value: TokenQuote } | null = null;
  private symbol: { mint: string; value: string } | null = null; // the token's symbol, kept when a price isn't
  private trades: CoinGeckoStream | null = null;
  private firstHeard = 0;
  private heardReads = 0; // the stream's transaction reads in flight
  readonly connection: Connection;
  // What /status reports
  lastPostAt: number | null = null;
  readError: string | null = null; // the last poll's failure, cleared by the next good one
  postError: string | null = null; // the last post's failure, cleared by the next post that lands

  constructor(private readonly options: BuyFeedOptions = {}) {
    this.connection = options.connection ?? new Connection(talaEnv('BUYS_RPC_URL') || PUBLIC_RPC, 'confirmed');
    this.photo = options.image ?? (talaEnv('BUYS_IMAGE') || DEFAULT_IMAGE);
    if (options.trades !== false) {
      this.trades = new CoinGeckoStream({
        name: 'trade stream',
        channel: 'OnchainTrade',
        dailyCredits: Number(process.env.COINGECKO_TRADES_DAILY_CREDITS || 1_000),
        setData: (pools, set) => ({ 'network_id:pool_addresses': pools, action: set ? 'set_pools' : 'unset_pools' }),
        isData: (payload) => payload.c === 'G2',
        onData: (payload) => this.heard(payload),
      });
    }
  }

  // CoinGecko's trade stream, for /status: null when Tala runs without it
  tradeStatus(): TradeStreamStatus | null {
    if (!this.trades) return null;
    const { state, creditsToday, dailyCredits, lastError } = this.trades.status();
    return { state, creditsToday, dailyCredits, lastError, firstHeard: this.firstHeard };
  }

  attach(api: Api) {
    this.api = api;
  }

  current(): BuysSetup | null {
    return this.setup;
  }

  // At startup: the setup an admin made before the restart
  async load(): Promise<void> {
    if (this.options.persist === false || !(await dbReady())) return;
    await renameRow('buys');
    try {
      const result = await pool!.query(`select value from app_settings where key = $1`, [SETTING]);
      const saved = result.rows[0]?.value ? (JSON.parse(result.rows[0].value) as BuysSetup) : null;
      if (saved && validMint(saved.mint)) this.start({ chatId: saved.chatId, threadId: saved.threadId ?? null, mint: saved.mint });
    } catch (error) {
      logger.warn(`Tala buys: could not read the setup: ${error instanceof Error ? error.message : error}`);
    }
  }

  // Saved to the database when there is one; in memory either way. False when it couldn't be saved.
  async configure(setup: BuysSetup | null): Promise<boolean> {
    if (setup) this.start(setup);
    else this.stop();
    if (this.options.persist === false || !(await dbReady())) return false;
    try {
      if (setup) {
        await pool!.query(
          `insert into app_settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`,
          [SETTING, JSON.stringify(setup)]
        );
      } else {
        await pool!.query(`delete from app_settings where key = $1`, [SETTING]);
      }
      return true;
    } catch (error) {
      logger.warn(`Tala buys: could not save the setup: ${error instanceof Error ? error.message : error}`);
      return false;
    }
  }

  private start(setup: BuysSetup) {
    const mintChanged = this.setup?.mint !== setup.mint;
    this.setup = setup;
    if (mintChanged) {
      this.cursors.clear();
      this.watched = null;
      this.queue = [];
    }
    this.readError = null;
    this.postError = null;
    if (!this.timer) {
      this.timer = setInterval(() => void this.poll(), POLL_MS);
      this.timer.unref?.();
    }
    void this.poll();
    logger.info(`Tala buys: watching ${setup.mint} for ${setup.chatId}${setup.threadId ? ` topic ${setup.threadId}` : ''}`);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.setup = null;
    this.cursors.clear();
    this.watched = null;
    this.queue = [];
    this.trades?.want([]);
  }

  // The addresses whose signatures carry the token's trades: its deepest pools, or the mint
  private async addresses(mint: string): Promise<string[]> {
    if (this.watched && this.watched.mint === mint && Date.now() - this.watched.at < POOLS_MS) return this.watched.addresses;
    let addresses: string[] = [];
    try {
      addresses = await (this.options.pools ?? dexScreenerPools)(mint);
    } catch (error) {
      logger.debug(`Tala buys: no pool list: ${error instanceof Error ? error.message : error}`);
    }
    if (addresses.length === 0) addresses = [mint];
    // A pool dropped from the list keeps no cursor; a new one starts from now
    for (const known of [...this.cursors.keys()]) if (!addresses.includes(known)) this.cursors.delete(known);
    this.watched = { addresses, at: Date.now(), mint };
    // The trade stream carries pools only: the mint alone (no pool listed) waits for the 15-second read
    this.trades?.want(addresses[0] === mint ? [] : addresses.map((address) => `solana:${address}`));
    return addresses;
  }

  /**
   * A trade from CoinGecko's stream: read its transaction now. Every trade is read, sales included, since the stream's
   * buy or sell is the pool's base token's and the Hermes token may be either side; the chain read decides, as in poll.
   */
  private heard(payload: Record<string, unknown>) {
    const setup = this.setup;
    const signature = typeof payload.tx === 'string' ? payload.tx.trim() : '';
    if (!setup || !signature || this.seen.has(signature) || this.retry.has(signature)) return;
    // A busy minute: past four reads at once, the trade is left for the 15-second read (not marked seen, so it finds it)
    if (this.heardReads >= HEARD_READS_MAX) return;
    this.remember(signature);
    this.firstHeard += 1;
    this.heardReads += 1;
    void this.readHeard(setup, signature).finally(() => {
      this.heardReads -= 1;
    });
  }

  private async readHeard(setup: BuysSetup, signature: string) {
    // CoinGecko can name a trade a moment before the RPC's node returns it
    await sleep(HEARD_WAIT_MS);
    if (this.setup?.mint !== setup.mint) return;
    const tx = await this.connection
      .getParsedTransaction(signature, { maxSupportedTransactionVersion: 1, commitment: 'confirmed' })
      .catch(() => undefined);
    if (!tx) {
      // Still not readable: the next rounds of poll try it, three times
      this.retry.set(signature, 0);
      return;
    }
    if (this.setup?.mint !== setup.mint) return;
    const buy = findBuy(tx, setup.mint, signature);
    if (buy) this.enqueue(buy);
  }

  async poll(): Promise<void> {
    const setup = this.setup;
    if (!setup || this.polling) return;
    this.polling = true;
    try {
      const fresh: string[] = [...this.retry.keys()];
      for (const address of await this.addresses(setup.mint)) {
        // undefined: never read. '': read, and nothing had happened there yet, so everything new counts.
        const until = this.cursors.get(address);
        const first = until === undefined;
        const signatures = await this.connection.getSignaturesForAddress(new PublicKey(address), { limit: first ? 1 : 100, until: until || undefined });
        if (signatures.length === 0) {
          if (first) this.cursors.set(address, '');
          continue;
        }
        this.cursors.set(address, signatures[0].signature);
        // The first read only marks where to start: buys from before the feed started are not posted
        if (first) continue;
        for (const entry of [...signatures].reverse()) {
          if (entry.err || this.seen.has(entry.signature)) continue;
          this.remember(entry.signature);
          fresh.push(entry.signature);
        }
      }
      for (const signature of fresh) {
        if (this.setup?.mint !== setup.mint) break;
        const tx = await this.connection
          .getParsedTransaction(signature, { maxSupportedTransactionVersion: 1, commitment: 'confirmed' })
          .catch(() => undefined);
        if (!tx) {
          // Not readable yet on this node: tried again next round, three times at most
          const tries = (this.retry.get(signature) ?? 0) + 1;
          if (tries < 3) this.retry.set(signature, tries);
          else this.retry.delete(signature);
          continue;
        }
        this.retry.delete(signature);
        const buy = findBuy(tx, setup.mint, signature);
        if (buy) this.enqueue(buy);
      }
      this.readError = null;
    } catch (error) {
      this.readError = error instanceof Error ? error.message : String(error);
      logger.debug(`Tala buys: ${this.readError}`);
    } finally {
      this.polling = false;
    }
  }

  private remember(signature: string) {
    this.seen.add(signature);
    if (this.seen.size > SEEN_MAX) this.seen.delete(this.seen.values().next().value!);
  }

  private enqueue(buy: Buy) {
    this.queue.push(buy);
    if (this.queue.length > QUEUE_MAX) this.queue.shift();
    void this.drain();
  }

  // The token's price, kept 20 seconds. A price older than that is never used; the symbol is kept for good.
  private async quote(mint: string): Promise<TokenQuote | null> {
    if (this.quoteCache && this.quoteCache.mint === mint && Date.now() - this.quoteCache.at < 20_000) return this.quoteCache.value;
    const value = await (this.options.quote ?? jupiterQuote)(mint).catch(() => null);
    if (value?.symbol) this.symbol = { mint, value: value.symbol };
    if (value?.usdPrice) this.quoteCache = { mint, at: Date.now(), value };
    if (value) return value;
    return this.symbol?.mint === mint ? { symbol: this.symbol.value, usdPrice: null, marketCap: null } : null;
  }

  // Posts one buy at a time, POST_GAP_MS apart. A buy waits a little for a price, then posts without one.
  private async drain(): Promise<void> {
    if (this.posting) return;
    this.posting = true;
    try {
      let slowed = 0;
      while (this.queue.length > 0) {
        const setup = this.setup;
        if (!setup || !this.api) {
          this.queue = [];
          break;
        }
        const buy = this.queue[0];
        const token = await this.quote(setup.mint);
        if (!token?.usdPrice && Date.now() - buy.at < PRICE_WAIT_MS) {
          await sleep(5_000);
          continue;
        }
        const wait = await this.post(setup, buy, token);
        // Telegram asked to slow down: the same buy again after the wait it named, five times at most
        if (wait !== null && slowed < 5 && this.queue[0] === buy) {
          slowed += 1;
          await sleep(wait * 1000);
          continue;
        }
        slowed = 0;
        if (this.queue[0] === buy) this.queue.shift();
        await sleep(POST_GAP_MS);
      }
    } finally {
      this.posting = false;
    }
  }

  private posted() {
    this.lastPostAt = Date.now();
    this.postError = null;
  }

  // Null once done (posted, or failed for good); the seconds to wait when Telegram asks to slow down
  private async post(setup: BuysSetup, buy: Buy, token: TokenQuote | null): Promise<number | null> {
    const api = this.api!;
    const where = setup.threadId ? { message_thread_id: setup.threadId } : {};
    const caption = buyText(buy, token, setup.mint);
    const text = () => api.sendMessage(setup.chatId, caption, { ...where, link_preview_options: { is_disabled: true } });
    try {
      if (Date.now() - this.photoFailedAt < 60 * 60_000) {
        await text();
        this.posted();
        return null;
      }
      const sent = await api.sendPhoto(setup.chatId, this.photo, { ...where, caption });
      // Telegram keeps the image: later posts send its id, not the URL
      const sizes = sent.photo ?? [];
      if (sizes.length > 0) this.photo = sizes[sizes.length - 1].file_id;
      this.posted();
      return null;
    } catch (error) {
      const retryAfter = slowDown(error);
      if (retryAfter !== null) return retryAfter;
      const why = error instanceof Error ? error.message : String(error);
      // The image failed (it moved, or Telegram couldn't fetch it): the same words without it
      if (/photo|image|file|url|web ?page/i.test(why)) {
        this.photoFailedAt = Date.now();
        logger.warn(`Tala buys: the image failed (${why}), posting text for an hour`);
        try {
          await text();
          this.posted();
          return null;
        } catch (second) {
          const retry = slowDown(second);
          if (retry !== null) return retry;
          this.postError = second instanceof Error ? second.message : String(second);
        }
      } else {
        this.postError = why;
      }
      logger.warn(`Tala buys: could not post: ${this.postError}`);
      return null;
    }
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Telegram's "Too Many Requests: retry after N": the seconds it names, or null for any other error
function slowDown(error: unknown): number | null {
  const found = error as { error_code?: number; parameters?: { retry_after?: number } };
  if (found?.error_code !== 429) return null;
  const seconds = Number(found.parameters?.retry_after);
  return seconds > 0 && seconds <= 300 ? seconds : 5;
}

// The token's pools on Solana from DexScreener's public list, deepest first: the two deepest, and any other over a
// tenth of the deepest's liquidity (up to three in all)
export async function dexScreenerPools(mint: string): Promise<string[]> {
  const response = await http.get(`https://api.dexscreener.com/token-pairs/v1/solana/${mint}`);
  const pairs = (Array.isArray(response.data) ? response.data : []) as {
    chainId?: string;
    pairAddress?: string;
    liquidity?: { usd?: number };
    baseToken?: { address?: string };
    quoteToken?: { address?: string };
  }[];
  const pools = pairs
    .filter((pair) => pair.chainId === 'solana' && validMint(pair.pairAddress) && (pair.baseToken?.address === mint || pair.quoteToken?.address === mint))
    .map((pair) => ({ address: pair.pairAddress!, liquidity: Number(pair.liquidity?.usd ?? 0) }))
    .sort((a, b) => b.liquidity - a.liquidity);
  const deepest = pools[0]?.liquidity ?? 0;
  return pools.filter((pool, index) => index < 2 || (index < 3 && pool.liquidity >= deepest / 10)).map((pool) => pool.address);
}

// The token's symbol, USD price and market cap from Jupiter's token API (keyless lite-api). Null when Jupiter doesn't
// know the token; a token it lists without a price comes back with usdPrice null.
export async function jupiterQuote(mint: string): Promise<TokenQuote | null> {
  const response = await http.get('https://lite-api.jup.ag/tokens/v2/search', { params: { query: mint } });
  const token = (Array.isArray(response.data) ? response.data : []).find((entry: { id?: string }) => entry.id === mint);
  if (!token) return null;
  const price = Number(token.usdPrice);
  const marketCap = Number(token.mcap ?? token.fdv);
  return {
    symbol: String(token.symbol || '').trim(),
    usdPrice: price > 0 ? price : null,
    marketCap: price > 0 && marketCap > 0 ? marketCap : null,
  };
}
