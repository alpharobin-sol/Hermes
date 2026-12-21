import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { Keypair, PublicKey } from '@solana/web3.js';
import { logger } from '../utils/logger';
import { dbReady, pool } from './db';
import { connection } from './rates';
import { createApiKey, extendPaidKey, storedKeyFor } from './api-keys';
import {
  fromHermesUnits,
  fromUnits,
  HERMES_MINT,
  hermesQuote,
  type PayAsset,
  paymentsHermesAccount,
  PAID_KEY_DAYS,
  PAID_KEY_PER_MINUTE,
  PAID_KEY_PRICE_USDC,
  paymentsOn,
  paymentsUsdcAccount,
  paymentsWallet,
  toUnits,
  USDC_MINT,
} from './api-pay';

/**
 * PAID KEYS (owner's calls, 18 Dec 2026: USDC on Solana, 150 calls a minute, $20 a month)
 * A developer names their app (an email if they want one kept with the key), Hermes opens an order with a fresh
 * Solana Pay reference, and they pay 20 USDC (or $HERMES worth $20, held at that amount while the order waits) from any wallet: a QR code or a link (solana:<wallet>?amount=…&reference=…).
 * Hermes finds the payment on chain by that reference, checks that at least the price in USDC reached its wallet's USDC
 * account in a transaction that succeeded, and makes the key the first time the paid order is read back with its token.
 * The key is shown once and only its hash kept. Renewing sends the key itself with the order; paying moves its date on
 * by 30 days, from today when it had lapsed. Nothing here signs or holds a key to anyone's wallet: the payer signs a
 * plain transfer in their own wallet.
 */

export class KeyOrderError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

const ORDER_PAY_MINUTES = 30; // what the page says; the chain is still read for a day after
const ORDER_LIVE_HOURS = 24;
const CHECK_EVERY_MS = 3_000;
const ORDERS_PER_IP_HOUR = 10;

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

const opened = new Map<string, number[]>(); // ip -> when orders were opened this hour
const lastCheck = new Map<string, number>(); // order id -> when the chain was last read for it

export interface OrderView {
  id: string;
  kind: 'new' | 'renew';
  status: 'waiting' | 'paid' | 'delivered' | 'expired';
  app: string;
  asset: PayAsset;
  /** What to pay, in the order's asset */
  amount: number;
  /** The same in USDC, for a USDC order; kept for pages written before $HERMES */
  amountUsdc: number;
  payTo: string;
  reference: string;
  url: string;
  payBy: string;
  signature: string | null;
  // Shown once, on the first read after the payment lands, for a new key
  key?: string;
  keyPrefix?: string;
  expiresAt?: string | null;
  perMinute: number;
}

function payUrl(reference: string, amount: number, app: string, asset: PayAsset): string {
  const wallet = paymentsWallet()!.toBase58();
  const params = new URLSearchParams({
    amount: String(amount),
    'spl-token': asset === 'HERMES' ? HERMES_MINT : USDC_MINT,
    reference,
    label: 'Hermes API',
    message: `Hermes API key for ${app}, ${PAID_KEY_DAYS} days`,
  });
  return `solana:${wallet}?${params.toString().replace(/\+/g, '%20')}`;
}

/** Open an order for a new paid key, or to renew one. Answers the order with its token, the only way to read it back. */
export async function openKeyOrder(
  input: { app?: string; email?: string; key?: string; asset?: PayAsset },
  ip: string
): Promise<{ token: string; order: OrderView }> {
  if (!paymentsOn()) throw new KeyOrderError("Paid keys aren't open yet. Write to team@hermesagg.xyz.", 503);
  if (!(await dbReady())) throw new KeyOrderError("Keys can't be bought right now. Try again shortly.", 503);

  const now = Date.now();
  const recent = (opened.get(ip) ?? []).filter((t) => now - t < 60 * 60 * 1000);
  if (recent.length >= ORDERS_PER_IP_HOUR) throw new KeyOrderError('Too many orders from here this hour. Try again later.', 429);

  let kind: 'new' | 'renew' = 'new';
  let keyId: string | null = null;
  let app = (input.app ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  let email: string | null = null;

  if (input.key) {
    const stored = await storedKeyFor(input.key.trim());
    if (!stored) throw new KeyOrderError("That key isn't a Hermes key.", 404);
    if (stored.revoked) throw new KeyOrderError('That key was revoked. Buy a new one.', 409);
    if (stored.source !== 'paid') throw new KeyOrderError("That key isn't a paid key, so it has nothing to renew.", 409);
    kind = 'renew';
    keyId = stored.id;
    app = stored.name;
  } else {
    if (app.length < 2 || app.length > 60) throw new KeyOrderError('Name your app or team in 2 to 60 characters.');
    const given = (input.email ?? '').trim().toLowerCase();
    if (given) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(given) || given.length > 254) throw new KeyOrderError("That email address doesn't look right.");
      email = given;
    }
  }

  const id = `ord_${randomBytes(8).toString('hex')}`;
  const token = randomBytes(24).toString('base64url');
  const reference = Keypair.generate().publicKey.toBase58();
  // $HERMES is priced in dollars when the order opens and held at that amount while it waits
  const asset: PayAsset = input.asset === 'HERMES' ? 'HERMES' : 'USDC';
  let units = toUnits(PAID_KEY_PRICE_USDC);
  if (asset === 'HERMES') {
    const quote = await hermesQuote();
    if (!quote) throw new KeyOrderError("$HERMES has no price right now, so pay in USDC or try again shortly.", 503);
    units = quote.keyUnits;
  }
  await pool!.query(
    `insert into api_key_orders (id, token_hash, reference, kind, key_id, app, email, amount_units, asset) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [id, hash(token), reference, kind, keyId, app, email, units.toString(), asset]
  );
  recent.push(now);
  opened.set(ip, recent);
  return { token, order: (await readOrder(id, token))! };
}

/**
 * Find the payment for an order on chain: a successful transaction that carries the order's reference and moved at
 * least the price in USDC into Hermes's wallet's USDC account. Answers its signature and the wallet that paid.
 */
async function findPayment(reference: string, units: bigint, asset: PayAsset): Promise<{ signature: string; payer: string } | null> {
  const mint = asset === 'HERMES' ? HERMES_MINT : USDC_MINT;
  const account = (asset === 'HERMES' ? paymentsHermesAccount() : paymentsUsdcAccount())!.toBase58();
  const wallet = paymentsWallet()!.toBase58();
  const sigs = await connection.getSignaturesForAddress(new PublicKey(reference), { limit: 10 }, 'confirmed');
  for (const sig of sigs) {
    if (sig.err) continue;
    // Version 1 transactions too: some wallets send them now, and an error on one mustn't hide a payment
    let tx: Awaited<ReturnType<typeof connection.getParsedTransaction>> = null;
    try {
      tx = await connection.getParsedTransaction(sig.signature, { maxSupportedTransactionVersion: 1 as 0, commitment: 'confirmed' });
    } catch {
      continue;
    }
    if (!tx?.meta || tx.meta.err) continue;
    const keys = tx.transaction.message.accountKeys.map((k) => k.pubkey.toBase58());
    const index = keys.indexOf(account);
    if (index < 0) continue;
    const balance = (list: typeof tx.meta.postTokenBalances) =>
      BigInt(list?.find((b) => b.accountIndex === index && b.mint === mint && b.owner === wallet)?.uiTokenAmount.amount ?? '0');
    const received = balance(tx.meta.postTokenBalances) - balance(tx.meta.preTokenBalances);
    if (received < units) continue;
    return { signature: sig.signature, payer: keys[0] };
  }
  return null;
}

/** The order as its token may see it. Reads the chain (every 3 seconds at most) while it waits for a payment. */
export async function readOrder(id: string, token: string): Promise<OrderView | null> {
  if (!(await dbReady())) throw new KeyOrderError("Orders can't be read right now. Try again shortly.", 503);
  let row = (await pool!.query(`select * from api_key_orders where id = $1`, [id])).rows[0];
  if (!row || !sameHash(row.token_hash, hash(token))) return null;

  const created = new Date(row.created_at).getTime();
  const live = Date.now() - created < ORDER_LIVE_HOURS * 60 * 60 * 1000;
  if (!row.paid_at && live && paymentsOn() && Date.now() - (lastCheck.get(id) ?? 0) >= CHECK_EVERY_MS) {
    lastCheck.set(id, Date.now());
    try {
      const paid = await findPayment(row.reference, BigInt(row.amount_units), row.asset === 'HERMES' ? 'HERMES' : 'USDC');
      if (paid) {
        // A signature pays one order only (unique), so a payment can't be read twice
        const updated = await pool!.query(
          `update api_key_orders set paid_at = now(), signature = $2, payer = $3 where id = $1 and paid_at is null returning *`,
          [id, paid.signature, paid.payer]
        );
        if (updated.rows[0]) {
          row = updated.rows[0];
          if (row.kind === 'renew' && row.key_id) {
            await extendPaidKey(row.key_id, PAID_KEY_DAYS);
            await pool!.query(`update api_key_orders set delivered_at = now() where id = $1`, [id]);
            row.delivered_at = new Date();
          }
          logger.info(`API key order ${id} paid (${row.kind})`);
        }
      }
    } catch (error) {
      if (error instanceof Error && /duplicate key/.test(error.message)) logger.warn(`API key order ${id}: its payment already paid another order`);
      else logger.warn(`API key order ${id} not checked: ${error instanceof Error ? error.message : error}`);
    }
  }

  const view: OrderView = {
    id,
    kind: row.kind,
    status: row.delivered_at ? 'delivered' : row.paid_at ? 'paid' : live ? 'waiting' : 'expired',
    app: row.app,
    asset: row.asset === 'HERMES' ? 'HERMES' : 'USDC',
    amount: row.asset === 'HERMES' ? fromHermesUnits(row.amount_units) : fromUnits(row.amount_units),
    amountUsdc: row.asset === 'HERMES' ? 0 : fromUnits(row.amount_units),
    payTo: paymentsWallet()?.toBase58() ?? '',
    reference: row.reference,
    url: paymentsOn() ? payUrl(row.reference, row.asset === 'HERMES' ? fromHermesUnits(row.amount_units) : fromUnits(row.amount_units), row.app, row.asset === 'HERMES' ? 'HERMES' : 'USDC') : '',
    payBy: new Date(created + ORDER_PAY_MINUTES * 60 * 1000).toISOString(),
    signature: row.signature ?? null,
    perMinute: PAID_KEY_PER_MINUTE,
  };

  // A new key is made on the first read after the payment, shown in this answer once. Only the reader that claims the
  // order makes it, so two reads at once never make two keys.
  if (row.paid_at && !row.delivered_at && row.kind === 'new') {
    const claimed = (await pool!.query(`update api_key_orders set delivered_at = now() where id = $1 and delivered_at is null returning id`, [id])).rows[0];
    if (claimed) {
      try {
        const made = await createApiKey(row.app, PAID_KEY_PER_MINUTE, `order:${id}`, { email: row.email, website: null, paidDays: PAID_KEY_DAYS });
        await pool!.query(`update api_key_orders set key_id = $2 where id = $1`, [id, made.id]);
        const stored = await storedKeyFor(made.key);
        return { ...view, status: 'delivered', key: made.key, keyPrefix: made.prefix, expiresAt: stored?.expiresAt ?? null };
      } catch (error) {
        await pool!.query(`update api_key_orders set delivered_at = null where id = $1`, [id]);
        throw error;
      }
    }
  }

  if (row.key_id) {
    const key = (await pool!.query(`select prefix, expires_at from api_keys where id = $1`, [row.key_id])).rows[0];
    if (key) {
      view.keyPrefix = key.prefix;
      view.expiresAt = key.expires_at ? new Date(key.expires_at).toISOString() : null;
    }
  }
  return view;
}

/** Unpaid orders go after a day, paid ones after two years (the Privacy page says so) */
export async function pruneKeyOrders(): Promise<void> {
  if (!(await dbReady())) return;
  try {
    await pool!.query(
      `delete from api_key_orders where (paid_at is null and created_at < now() - interval '1 day') or created_at < now() - interval '2 years'`
    );
  } catch (error) {
    logger.warn(`API key orders not pruned: ${error instanceof Error ? error.message : error}`);
  }
  for (const [id, at] of lastCheck) if (Date.now() - at > ORDER_LIVE_HOURS * 60 * 60 * 1000) lastCheck.delete(id);
}

export interface PaymentsSummary {
  keys: { paid30: number; usdc30: number; hermes30: number; renewals30: number; active: number };
}

/** For the admin's API page */
export async function keyPaymentsSummary(): Promise<PaymentsSummary | null> {
  if (!(await dbReady())) return null;
  const row = (
    await pool!.query(
      `select count(*) filter (where paid_at > now() - interval '30 days')::int as paid30,
         coalesce(sum(amount_units) filter (where paid_at > now() - interval '30 days' and asset = 'USDC'), 0)::bigint as units30,
         coalesce(sum(amount_units) filter (where paid_at > now() - interval '30 days' and asset = 'HERMES'), 0)::numeric::text as hermes30,
         count(*) filter (where paid_at > now() - interval '30 days' and kind = 'renew')::int as renewals30,
         (select count(*) from api_keys where source = 'paid' and revoked_at is null and expires_at > now())::int as active
       from api_key_orders`
    )
  ).rows[0];
  return { keys: { paid30: row.paid30, usdc30: fromUnits(row.units30), hermes30: fromHermesUnits(row.hermes30.split('.')[0]), renewals30: row.renewals30, active: row.active } };
}
