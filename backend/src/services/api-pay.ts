import { PublicKey } from '@solana/web3.js';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import { logger } from '../utils/logger';

/**
 * PAYING FOR THE PUBLIC API (owner's calls, 18 Dec 2026: "Let use USDC on solana", "a paid plan should take 150 calls a
 * minute", "$20 a month, $0.001 per call", and "people or agents pay as they go/use, agents can pay using x402")
 * Two ways, both in USDC on Solana into Hermes's wallet (API_PAYMENTS_WALLET on Render, an address only):
 * - a paid key: 20 USDC for 30 days at 150 calls a minute, paid by a Solana Pay transfer that Hermes finds on chain
 *   by its reference (services/key-orders.ts)
 * - pay per call (x402): an agent past the free 30 a minute, or any caller who pays up front, pays 0.001 USDC a call,
 *   checked and settled by an x402 facilitator that also pays the network fee (api/x402.ts)
 * Without API_PAYMENTS_WALLET both stay off and the API answers as before.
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

/** What the Docs page and GET /api/keys show */
export function paymentTerms() {
  return {
    on: paymentsOn(),
    payTo: WALLET?.toBase58() ?? null,
    asset: 'USDC',
    mint: USDC_MINT,
    key: { priceUsdc: PAID_KEY_PRICE_USDC, days: PAID_KEY_DAYS, perMinute: PAID_KEY_PER_MINUTE },
    perCall: { priceUsdc: CALL_PRICE_USDC, protocol: 'x402' },
  };
}
