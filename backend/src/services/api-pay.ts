import { PublicKey } from '@solana/web3.js';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import { logger } from '../utils/logger';
import { HERMES_MINT } from './hermes-mint';
import { connection, http } from './rates';

/**
 * PAYING FOR THE PUBLIC API (owner's calls, 18 Dec 2026: "Let use USDC on solana", "a paid plan should take 150 calls a
 * minute", "$20 a month, $0.001 per call", and "people or agents pay as they go/use, agents can pay using x402")
 * Two ways, both in USDC on Solana into Hermes's wallet (API_PAYMENTS_WALLET on Render, an address only):
 * - a paid key: 20 USDC for 30 days at 150 calls a minute, paid by a Solana Pay transfer that Hermes finds on chain
 *   by its reference (services/key-orders.ts)
 * - pay per call (x402): an agent past the free 30 a minute, or any caller who pays up front, pays 0.001 USDC a call,
 *   checked and settled by an x402 facilitator that also pays the network fee (api/x402.ts)
 * Without API_PAYMENTS_WALLET both stay off and the API answers as before.
 *
 * $HERMES too (owner's call, 21 Dec 2026: "developers and anybody can pay with HERMES ... x402 can pay with HERMES"):
 * both ways take $HERMES beside USDC, at the same price in dollars. $HERMES has a thin market, so its price is held
 * for 5 minutes at a time and taken as the lowest Jupiter reading of the last hour, never a spike: a payer can't
 * push the price up for a moment to pay in fewer tokens. Whole tokens, rounded up. Per call it is offered only once
 * Hermes's wallet holds a $HERMES account, since an x402 transfer can't open one.
 */

export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const USDC_DECIMALS = 6;

const num = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

export const PAID_KEY_PRICE_USDC = num(process.env.API_KEY_PRICE_USDC, 20);
export const PAID_KEY_DAYS = num(process.env.API_KEY_DAYS, 30);
export const PAID_KEY_PER_MINUTE = num(process.env.API_KEY_PAID_PER_MINUTE, 150);
export const CALL_PRICE_USDC = num(process.env.X402_PRICE_USDC, 0.001);
export const FACILITATOR_URL = (process.env.X402_FACILITATOR_URL || 'https://facilitator.payai.network').replace(/\/+$/, '');

export const toUnits = (usdc: number) => BigInt(Math.round(usdc * 10 ** USDC_DECIMALS));
export const fromUnits = (units: bigint | number | string) => Number(units) / 10 ** USDC_DECIMALS;

function readWallet(): PublicKey | null {
  const raw = (process.env.API_PAYMENTS_WALLET || '').trim();
  if (!raw) return null;
  try {
    const key = new PublicKey(raw);
    if (!PublicKey.isOnCurve(key.toBytes())) {
      logger.warn('API payments off: API_PAYMENTS_WALLET is not a wallet address (it is off the curve)');
      return null;
    }
    return key;
  } catch {
    logger.warn('API payments off: API_PAYMENTS_WALLET is not a Solana address');
    return null;
  }
}

const WALLET = readWallet();

/** The wallet payments go to, or null while payments are off */
export const paymentsWallet = (): PublicKey | null => WALLET;
export const paymentsOn = (): boolean => WALLET !== null;

/** The wallet's USDC account, the account every payment must land in */
export const paymentsUsdcAccount = (): PublicKey | null =>
  WALLET ? getAssociatedTokenAddressSync(new PublicKey(USDC_MINT), WALLET, false) : null;

// ---------- $HERMES ----------

export { HERMES_MINT };
export const HERMES_DECIMALS = 9;
export type PayAsset = 'USDC' | 'HERMES';
export const HERMES_ON = !/^(off|false|0)$/i.test((process.env.API_PAY_HERMES || '').trim());

const QUOTE_MS = 5 * 60_000; // one price for 5 minutes, so a 402's amount still holds when the payment comes back
const KEEP_QUOTES_MS = 10 * 60_000;
const LOW_WINDOW_MS = 60 * 60_000;
const MAX_UNITS = 10n ** 18n; // amount_units is a bigint column

const readings: { at: number; price: number }[] = [];
let lastRead = 0;
let reading: Promise<void> | null = null;

async function readHermesPrice(): Promise<void> {
  if (Date.now() - lastRead < 60_000) return;
  reading ??= (async () => {
    try {
      const response = await http.get('https://lite-api.jup.ag/price/v3', { params: { ids: HERMES_MINT }, timeout: 8_000 });
      const price = Number(response.data?.[HERMES_MINT]?.usdPrice);
      if (Number.isFinite(price) && price > 0) {
        readings.push({ at: Date.now(), price });
        while (readings.length && Date.now() - readings[0].at > LOW_WINDOW_MS) readings.shift();
      }
      lastRead = Date.now();
    } catch (error) {
      logger.warn(`$HERMES price not read: ${error instanceof Error ? error.message : error}`);
      lastRead = Date.now() - 30_000; // try again in half a minute
    } finally {
      reading = null;
    }
  })();
  return reading;
}

export interface HermesQuote {
  id: string;
  at: number;
  priceUsd: number;
  keyUnits: bigint;
  callUnits: bigint;
}

const quotes: HermesQuote[] = [];

/** Units of $HERMES worth a dollar amount at a price, in whole tokens rounded up */
const hermesUnits = (usd: number, price: number) => BigInt(Math.ceil(usd / price)) * 10n ** BigInt(HERMES_DECIMALS);

/** The price $HERMES is taken at now, or null while it has none (then only USDC is offered) */
export async function hermesQuote(): Promise<HermesQuote | null> {
  if (!HERMES_ON || !paymentsOn()) return null;
  const current = quotes[quotes.length - 1];
  if (current && Date.now() - current.at < QUOTE_MS) return current;
  await readHermesPrice();
  const fresh = readings.filter((r) => Date.now() - r.at < 10 * 60_000);
  if (!fresh.length) return null; // no reading in 10 minutes: don't price from an old one
  const price = Math.min(...readings.map((r) => r.price));
  const quote: HermesQuote = {
    id: `q${Date.now().toString(36)}`,
    at: Date.now(),
    priceUsd: price,
    keyUnits: hermesUnits(PAID_KEY_PRICE_USDC, price),
    callUnits: hermesUnits(CALL_PRICE_USDC, price),
  };
  if (quote.keyUnits > MAX_UNITS) return null;
  quotes.push(quote);
  while (quotes.length && Date.now() - quotes[0].at > KEEP_QUOTES_MS) quotes.shift();
  return quote;
}

/** Per-call amounts in $HERMES quoted in the last 10 minutes, newest first: a payment for any of them is taken */
export const recentCallUnits = (): bigint[] =>
  quotes.filter((q) => Date.now() - q.at < KEEP_QUOTES_MS).map((q) => q.callUnits).reverse();

let hermesAccount: { open: boolean; at: number } | null = null;

/** Hermes's wallet's $HERMES account, the account every $HERMES payment lands in */
export const paymentsHermesAccount = (): PublicKey | null =>
  WALLET ? getAssociatedTokenAddressSync(new PublicKey(HERMES_MINT), WALLET, false) : null;

/** Whether that account exists (an hour when open, a minute when not) */
export async function hermesAccountOpen(): Promise<boolean> {
  const account = paymentsHermesAccount();
  if (!account) return false;
  if (hermesAccount && Date.now() - hermesAccount.at < (hermesAccount.open ? 60 * 60_000 : 60_000)) return hermesAccount.open;
  try {
    const info = await connection.getAccountInfo(account, 'confirmed');
    hermesAccount = { open: info !== null, at: Date.now() };
  } catch {
    hermesAccount = { open: hermesAccount?.open ?? false, at: Date.now() };
  }
  return hermesAccount.open;
}

export const fromHermesUnits = (units: bigint | number | string) => Number(BigInt(units) / 10n ** BigInt(HERMES_DECIMALS));

/** What the Docs page and GET /api/keys show */
export async function paymentTerms() {
  const quote = await hermesQuote().catch(() => null);
  const perCallHermes = quote ? await hermesAccountOpen() : false;
  return {
    on: paymentsOn(),
    payTo: WALLET?.toBase58() ?? null,
    asset: 'USDC',
    mint: USDC_MINT,
    key: { priceUsdc: PAID_KEY_PRICE_USDC, days: PAID_KEY_DAYS, perMinute: PAID_KEY_PER_MINUTE },
    perCall: { priceUsdc: CALL_PRICE_USDC, protocol: 'x402' },
    // $HERMES at the same price in dollars, or null while it has no price
    hermes: quote
      ? {
          mint: HERMES_MINT,
          priceUsd: quote.priceUsd,
          key: fromHermesUnits(quote.keyUnits),
          perCall: perCallHermes ? fromHermesUnits(quote.callUnits) : null,
        }
      : null,
  };
}
