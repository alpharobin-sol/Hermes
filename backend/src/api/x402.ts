import { createHash } from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { logger } from '../utils/logger';
import {
  CALL_PRICE_USDC,
  FACILITATOR_URL,
  HERMES_MINT,
  hermesAccountOpen,
  hermesQuote,
  paymentsOn,
  paymentsWallet,
  recentCallUnits,
  toUnits,
  USDC_MINT,
} from '../services/api-pay';

/**
 * PAY PER CALL (x402, owner's call, 18 Dec 2026: "agents can pay using x402")
 * A caller past the free limit, or any caller who wants to, pays 0.001 USDC a call on Solana with the x402 protocol.
 * Over the limit, the answer is 402 Payment Required with what to pay (v2 in the PAYMENT-REQUIRED header, v1 in the
 * body, so both kinds of client read it). The caller signs a USDC transfer to Hermes's wallet and sends it again in
 * PAYMENT-SIGNATURE (v2) or X-PAYMENT (v1). Hermes hands it to an x402 facilitator (PayAI by default), which checks it,
 * adds its own signature as the fee payer and sends it; once it has landed, the call is served with the settlement in
 * PAYMENT-RESPONSE (or X-PAYMENT-RESPONSE). A paid call doesn't count against the free limit. Hermes keeps no
 * payment beyond the day's count of paid calls (client "x402" in api_usage); the transfer itself is public on chain.
 *
 * $HERMES (21 Dec 2026): the 402 offers a second option, the same price in $HERMES (services/api-pay.ts), once
 * Hermes's wallet holds a $HERMES account. A payment in $HERMES is checked against the amounts quoted in the last 10
 * minutes, so a price that moved between the 402 and the payment doesn't refuse it.
 */

const SOLANA_V2 = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';
const SOLANA_V1 = 'solana';
const TIMEOUT_SECONDS = 60;
const SUPPORTED_MS = 10 * 60 * 1000;
const SEEN_MS = 120_000;

let feePayer: { address: string; at: number } | null = null;
let fetching: Promise<string | null> | null = null;

/** The facilitator's fee payer for Solana mainnet, from its /supported answer (kept 10 minutes) */
async function facilitatorFeePayer(): Promise<string | null> {
  if (feePayer && Date.now() - feePayer.at < SUPPORTED_MS) return feePayer.address;
  fetching ??= (async () => {
    try {
      const res = await fetch(`${FACILITATOR_URL}/supported`, { signal: AbortSignal.timeout(8_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { kinds?: { x402Version?: number; scheme?: string; network?: string; extra?: { feePayer?: string } }[] };
      const kind = body.kinds?.find((k) => k.scheme === 'exact' && k.network === SOLANA_V2 && k.extra?.feePayer);
      if (!kind?.extra?.feePayer) throw new Error('no Solana mainnet fee payer');
      feePayer = { address: kind.extra.feePayer, at: Date.now() };
      return feePayer.address;
    } catch (error) {
      logger.warn(`x402 facilitator not reached: ${error instanceof Error ? error.message : error}`);
      return feePayer?.address ?? null;
    } finally {
      fetching = null;
    }
  })();
  return fetching;
}

/** Warm the fee payer at start, so the first 402 carries it */
export function warmX402(): void {
  if (paymentsOn()) void facilitatorFeePayer();
}

const resourceUrl = (req: Request) => `https://api.hermesagg.xyz${req.baseUrl}${req.path === '/' ? '' : req.path}`;
const DESCRIPTION = 'One call to the Hermes API: live Solana yield routes and their Safety Score';

interface Price {
  asset: string;
  units: bigint;
}

const usdcPrice = (): Price => ({ asset: USDC_MINT, units: toUnits(CALL_PRICE_USDC) });

/** What a call costs now: USDC, then $HERMES when it has a price and Hermes's wallet can take it */
async function prices(): Promise<Price[]> {
  const list = [usdcPrice()];
  try {
    const quote = await hermesQuote();
    if (quote && (await hermesAccountOpen())) list.push({ asset: HERMES_MINT, units: quote.callUnits });
  } catch {
    // USDC alone
  }
  return list;
}

function requirementV2(payer: string, price: Price = usdcPrice()) {
  return {
    scheme: 'exact',
    network: SOLANA_V2,
    amount: price.units.toString(),
    asset: price.asset,
    payTo: paymentsWallet()!.toBase58(),
    maxTimeoutSeconds: TIMEOUT_SECONDS,
    extra: { feePayer: payer },
  };
}

function requirementV1(req: Request, payer: string, price: Price = usdcPrice()) {
  return {
    scheme: 'exact',
    network: SOLANA_V1,
    maxAmountRequired: price.units.toString(),
    resource: resourceUrl(req),
    description: DESCRIPTION,
    mimeType: 'application/json',
    payTo: paymentsWallet()!.toBase58(),
    maxTimeoutSeconds: TIMEOUT_SECONDS,
    asset: price.asset,
    extra: { feePayer: payer },
  };
}

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');

/**
 * Answer 402 with what a call costs. False when payments are off or the facilitator can't be reached, so the caller
 * gets the plain answer (429 over the limit) instead.
 */
export async function paymentRequired(req: Request, res: Response, error: string): Promise<boolean> {
  if (!paymentsOn()) return false;
  const payer = await facilitatorFeePayer();
  if (!payer) return false;
  const now = await prices();
  const v2 = {
    x402Version: 2,
    error,
    resource: { url: resourceUrl(req), description: DESCRIPTION, mimeType: 'application/json', serviceName: 'Hermes API' },
    accepts: now.map((price) => requirementV2(payer, price)),
  };
  res.set('PAYMENT-REQUIRED', b64(v2));
  res.status(402).json({ x402Version: 1, error, accepts: now.map((price) => requirementV1(req, payer, price)) });
  return true;
}

const seen = new Map<string, number>(); // hash of a payment header -> when it was taken

async function facilitator(path: 'verify' | 'settle', body: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(`${FACILITATOR_URL}/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(path === 'settle' ? 45_000 : 15_000),
  });
  const text = await res.text();
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error(`${path} answered HTTP ${res.status}`);
  }
}

/**
 * A request that carries a payment: checked and settled by the facilitator before the call is served. A paid call
 * skips the free limit (res.locals.x402Paid). A payment that fails gets 402 with the reason and what to pay.
 */
export async function x402(req: Request, res: Response, next: NextFunction) {
  const v2Header = req.headers['payment-signature'];
  const v1Header = req.headers['x-payment'];
  const raw = typeof v2Header === 'string' ? v2Header : typeof v1Header === 'string' ? v1Header : null;
  if (!raw || req.method === 'OPTIONS' || !paymentsOn()) return next();

  const refuse = async (reason: string) => {
    if (!(await paymentRequired(req, res, reason))) res.status(402).json({ x402Version: 1, error: reason, accepts: [] });
  };

  if (raw.length > 16_000) return refuse('The payment header is too long.');
  let payment: { x402Version?: number; payload?: { transaction?: string } };
  try {
    payment = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
  } catch {
    return refuse('The payment header is not base64 JSON.');
  }
  const version = payment.x402Version === 2 ? 2 : payment.x402Version === 1 ? 1 : null;
  if (!version || typeof payment.payload?.transaction !== 'string') return refuse('The payment is not an x402 Solana payment.');

  const id = createHash('sha256').update(payment.payload.transaction).digest('hex');
  const now = Date.now();
  for (const [key, at] of seen) if (now - at > SEEN_MS) seen.delete(key);
  if (seen.has(id)) return refuse('This payment was already used.');
  seen.set(id, now);

  const payer = await facilitatorFeePayer();
  if (!payer) {
    seen.delete(id);
    res.status(503).json({ error: { code: 'payments_unavailable', message: "Payments can't be checked right now. Try again shortly." } });
    return;
  }
  // Which price the payment is for: v2 names the option it took (accepted); v1 doesn't, so each is tried in turn
  const accepted = (payment as { accepted?: { asset?: unknown; amount?: unknown } }).accepted;
  const hermesOk = await hermesAccountOpen().catch(() => false);
  const hermes = hermesOk ? recentCallUnits().map((units) => ({ asset: HERMES_MINT, units })) : [];
  let candidates: Price[] = [usdcPrice(), ...hermes];
  if (accepted && typeof accepted.asset === 'string') {
    candidates = candidates.filter((c) => c.asset === accepted.asset && (accepted.amount === undefined || String(accepted.amount) === c.units.toString()));
    if (!candidates.length) {
      seen.delete(id);
      return refuse('That payment is for a price Hermes no longer offers. Ask again for the price.');
    }
  }
  candidates = candidates.slice(0, 4);

  try {
    let body: Record<string, unknown> | null = null;
    let reason = 'invalid';
    for (const price of candidates) {
      const requirements = version === 2 ? requirementV2(payer, price) : requirementV1(req, payer, price);
      const attempt = { x402Version: version, paymentPayload: payment, paymentRequirements: requirements };
      const verified = await facilitator('verify', attempt);
      if (verified.isValid === true) {
        body = attempt;
        break;
      }
      reason = String(verified.invalidReason ?? 'invalid');
    }
    if (!body) {
      seen.delete(id);
      return refuse(`Payment not accepted: ${reason}`);
    }
    const settled = await facilitator('settle', body);
    if (settled.success !== true) return refuse(`Payment not settled: ${String(settled.errorReason ?? 'failed')}`);
    res.set(version === 2 ? 'PAYMENT-RESPONSE' : 'X-PAYMENT-RESPONSE', b64(settled));
    res.locals.x402Paid = true;
    return next();
  } catch (error) {
    seen.delete(id);
    logger.warn(`x402 payment failed at the facilitator: ${error instanceof Error ? error.message : error}`);
    res.status(503).json({ error: { code: 'payments_unavailable', message: "Payments can't be checked right now. Nothing was charged. Try again shortly." } });
  }
}
