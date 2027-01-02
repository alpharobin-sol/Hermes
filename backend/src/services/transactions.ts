import { Connection, VersionedTransactionResponse } from '@solana/web3.js';
import { logger } from '../utils/logger';
import { dbReady, pool } from './db';
import { connection } from './rates';
import { getRoute, TOKENS, InputToken } from '../registry/routes';
import { solanaNetwork } from '../config/runtime';
import { noteHealth, recordServerEvent, TxFamily, TxStage, walletId } from './events';
import { usdPriceAt } from './usd-price';
import { insertLegs, LegPlan, maintainLegs, rejectLegs, settleLegs } from './legs';
import { markOfKeys } from './hermes-mark';

/**
 * ADMIN INTELLIGENCE: TRANSACTIONS
 * Every transaction Hermes builds, from the build to what the chain says, for the admin (14 Dec 2026, owner's call).
 * A service record, kept for every wallet: the build is recorded with the wallet that pays for it (the fee payer) and
 * the amount asked for; the browser reports only a signature; the status, slot, time, fee and what moved in and out of
 * the wallet come from the chain. A signature never counts as success on its own.
 *
 * Stages: initiated (built), signature_received (the browser reported a signature), confirmed (landed and succeeded at
 * confirmed), finalized, failed (landed with an error), expired (never landed: its blockhash ran out), abandoned (never
 * signed within two hours), mismatch (the reported signature is not this build: different instructions, or it landed
 * before the build) and verification_error (the chain couldn't be read; tried again with a growing wait, six times).
 *
 * The first check rides on the usage check (services/usage.ts), which already reads each reported transaction; this
 * module finalizes what was confirmed and picks up what the usage check couldn't settle.
 */

const historyConnection = process.env.SOLANA_HISTORY_RPC_URL
  ? new Connection(process.env.SOLANA_HISTORY_RPC_URL, 'confirmed')
  : connection;
const PROVIDER = (() => {
  try {
    return new URL(process.env.SOLANA_HISTORY_RPC_URL || process.env.SOLANA_RPC_URL || 'https://solana-rpc.publicnode.com').hostname;
  } catch {
    return 'rpc';
  }
})();
// The RPC host that reads transactions for the records: a hostname only, never its key
export const verificationProvider = () => PROVIDER;
const MAX_ATTEMPTS = 6;
const SOL_MINT = TOKENS.SOL.mint;

const on = async () => !!pool && (await dbReady());

export function familyOf(kind: string): TxFamily | null {
  if (kind === 'deposit' || kind === 'split') return 'deposit';
  if (kind === 'withdraw') return 'withdrawal';
  if (kind === 'move' || kind === 'move-out') return 'reroute';
  return null;
}

// Numbers and addresses out of a failure reason, as the usage counts do
function clean(message: string): string {
  return message.replace(/[1-9A-HJ-NP-Za-km-z]{32,88}/g, '…').slice(0, 160);
}

interface Row {
  id: string;
  build_id: string | null;
  signature: string | null;
  wallet_id: string | null;
  address: string | null;
  kind: string;
  route_id: string;
  token: string;
  requested_amount: string;
  usd_value: string | null;
  fingerprint: string[] | null;
  status: string;
  verify_attempts: number;
}

async function rowByBuild(buildId: string): Promise<Row | undefined> {
  return (
    await pool!.query(
      `select t.*, w.address from transactions t left join wallets w on w.id = t.wallet_id where t.build_id = $1`,
      [buildId]
    )
  ).rows[0];
}

function stage(row: Row, name: TxStage, properties: Record<string, unknown> = {}): void {
  const family = familyOf(row.kind);
  if (!family) return;
  recordServerEvent({
    name: `${family}_${name}`,
    wallet: row.address,
    routeId: row.route_id,
    token: row.token,
    amount: Number(row.requested_amount),
    transactionId: Number(row.id),
    properties: { kind: row.kind, ...properties },
  });
}

/**
 * A build: its row, with the wallet that pays for it. Never throws, never holds the build up.
 */
export async function recordTransactionBuild(input: {
  buildId: string;
  kind: string;
  routeId: string;
  fromRouteId: string | null;
  token: InputToken | string;
  amount: number;
  usd: number | null;
  priceSource?: string | null;
  feePayer: string | null;
  fingerprint: string[];
  // Which of Hermes's on-chain marks it carries (services/hermes-mark.ts): 'swap', 'hermes', or null for none
  mark: 'swap' | 'hermes' | null;
  legs: LegPlan[]; // one per protocol it touches (services/legs.ts)
  source: 'android' | 'web' | null; // the app or a browser that asked for it (services/request-source.ts)
  saved?: number | null; // what the route choice saved, in `token` (deposits that compared paths)
}): Promise<void> {
  try {
    if (!(await on())) return;
    const wallet = input.feePayer ? await walletId(input.feePayer) : null;
    const route = getRoute(input.routeId);
    const inserted = await pool!.query(
      `insert into transactions (build_id, wallet_id, network, kind, route_id, from_route_id, protocol_id, token, asset_mint,
         requested_amount, usd_value, price_source, price_at, fingerprint, onchain_mark, status, saved_amount, saved_usd, source)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now(), $13, $14, 'initiated', $15, $16, $17)
       on conflict (build_id) do nothing
       returning id`,
      [
        input.buildId,
        wallet,
        solanaNetwork(),
        input.kind,
        input.routeId,
        input.fromRouteId || null,
        route?.protocol ?? null,
        input.token,
        TOKENS[input.token as InputToken]?.mint ?? null,
        input.amount,
        input.usd,
        input.usd != null ? input.priceSource ?? 'jupiter' : null,
        input.fingerprint,
        input.mark,
        input.saved ?? null,
        input.saved != null && input.usd != null && input.amount > 0 ? (input.saved / input.amount) * input.usd : null,
        input.source,
      ]
    );
    if (!inserted.rowCount) return;
    // A build that carries neither mark can't be found on chain as Hermes's: counted, so the admin sees any gap
    if (!input.mark) noteHealth('tx_unmarked', input.kind);
    await insertLegs(inserted.rows[0].id, input.legs);
    noteHealth('tx_recorded', input.kind);
    stage(
      {
        id: inserted.rows[0].id,
        build_id: input.buildId,
        signature: null,
        wallet_id: wallet != null ? String(wallet) : null,
        address: input.feePayer,
        kind: input.kind,
        route_id: input.routeId,
        token: input.token,
        requested_amount: String(input.amount),
        usd_value: input.usd != null ? String(input.usd) : null,
        fingerprint: input.fingerprint,
        status: 'initiated',
        verify_attempts: 0,
      },
      'initiated'
    );
  } catch (error) {
    noteHealth('tx_record_failed', 'build');
    logger.info(`Transaction not recorded: ${error instanceof Error ? error.message : error}`);
  }
}

/**
 * The browser reported a signature for a build. One signature belongs to one build: a second build claiming it is
 * counted, not recorded.
 */
export async function recordTransactionSignature(buildId: string, signature: string, via: string | null): Promise<void> {
  try {
    if (!(await on())) return;
    const row = await rowByBuild(buildId);
    if (!row) return;
    if (row.signature && row.signature !== signature) {
      // The wallet refreshed the blockhash and sent it again: the newer signature is the one to follow
      noteHealth('tx_signature_replaced');
    }
    const claimed = (
      await pool!.query(`select build_id from transactions where signature = $1 and build_id <> $2`, [signature, buildId])
    ).rows[0];
    if (claimed) {
      noteHealth('tx_duplicate_signature');
      return;
    }
    const updated = await pool!.query(
      `update transactions set signature = $2, sent_via = coalesce($3, sent_via),
         status = case when status = 'initiated' then 'signature_received' else status end, updated_at = now()
       where build_id = $1 returning status`,
      [buildId, signature, via]
    );
    if (row.status === 'initiated' && updated.rows[0]?.status === 'signature_received') stage(row, 'signature_received');
  } catch (error) {
    noteHealth('tx_record_failed', 'signature');
    logger.info(`Transaction signature not recorded: ${error instanceof Error ? error.message : error}`);
  }
}

interface Transfer {
  mint: string;
  raw: bigint;
  decimals: number;
}

/**
 * What moved in or out of the fee payer's wallet, net per token: SOL as its native balance (fee put back) plus any
 * wrapped SOL it held, and every token account it owns. A route with several legs nets to one line per token.
 */
export function walletTransfers(tx: VersionedTransactionResponse): { wallet: string | null; transfers: Transfer[]; fee: number } {
  const keys = tx.transaction.message.staticAccountKeys.map((key) => key.toBase58());
  const wallet = keys[0] ?? null;
  const meta = tx.meta;
  if (!wallet || !meta) return { wallet, transfers: [], fee: 0 };
  const net = new Map<string, { raw: bigint; decimals: number }>();
  const add = (mint: string, raw: bigint, decimals: number) => {
    const entry = net.get(mint) ?? { raw: 0n, decimals };
    entry.raw += raw;
    net.set(mint, entry);
  };
  add(SOL_MINT, BigInt(meta.postBalances[0] ?? 0) - BigInt(meta.preBalances[0] ?? 0) + BigInt(meta.fee ?? 0), 9);
  for (const balance of meta.preTokenBalances ?? []) {
    if (balance.owner === wallet) add(balance.mint, -BigInt(balance.uiTokenAmount.amount), balance.uiTokenAmount.decimals);
  }
  for (const balance of meta.postTokenBalances ?? []) {
    if (balance.owner === wallet) add(balance.mint, BigInt(balance.uiTokenAmount.amount), balance.uiTokenAmount.decimals);
  }
  const transfers = [...net.entries()].filter(([, value]) => value.raw !== 0n).map(([mint, value]) => ({ mint, raw: value.raw, decimals: value.decimals }));
  return { wallet, transfers, fee: meta.fee ?? 0 };
}

const asDecimal = (raw: bigint, decimals: number) => Number(raw) / 10 ** decimals;

/**
 * The chain's answer for a build's signature. `matched` false: the signature is not this build.
 */
export async function recordTransactionLanded(buildId: string, signature: string, tx: VersionedTransactionResponse, matched: boolean): Promise<void> {
  try {
    if (!(await on())) return;
    const row = await rowByBuild(buildId);
    if (!row || ['confirmed', 'finalized', 'failed', 'mismatch'].includes(row.status)) return;
    await settleRow(row, signature, tx, matched);
  } catch (error) {
    noteHealth('tx_verify_error', 'record');
    logger.info(`Transaction verification not recorded: ${error instanceof Error ? error.message : error}`);
  }
}

async function markMismatch(row: Row, signature: string): Promise<void> {
  await pool!.query(
    `update transactions set status = 'mismatch', signature = coalesce(signature, $2), failure_reason = $3,
       verification_provider = $4, verified_at = now(), updated_at = now() where id = $1`,
    [row.id, signature, 'The reported signature is not this build', PROVIDER]
  );
  await rejectLegs([row.id]);
  noteHealth('tx_mismatch');
}

async function settleRow(row: Row, signature: string, tx: VersionedTransactionResponse, matched: boolean): Promise<void> {
  if (!matched) {
    await markMismatch(row, signature);
    return;
  }
  const failed = tx.meta?.err != null;
  const { transfers, fee } = walletTransfers(tx);
  const requested = Number(row.requested_amount);
  const mint = TOKENS[row.token as InputToken]?.mint;
  const family = familyOf(row.kind);
  const moved = mint ? transfers.find((transfer) => transfer.mint === mint) : undefined;
  let verified: number | null = null;
  if (!failed && moved) {
    const amount = asDecimal(moved.raw, moved.decimals);
    if (family === 'deposit' && amount < 0) verified = -amount;
    if (family === 'withdrawal' && amount > 0) verified = amount;
  }
  const verifiedUsd = verified != null && row.usd_value != null && requested > 0 ? (verified * Number(row.usd_value)) / requested : null;
  // A deposit whose route token left the wallet in a different amount than asked: rent and fees aside
  const tolerance = Math.max(requested * 0.01, row.token === 'SOL' ? 0.005 : 0.01);
  const mismatch = family === 'deposit' && verified != null ? Math.abs(verified - requested) > tolerance : null;
  const status: TxStage = failed ? 'failed' : 'confirmed';
  await pool!.query(
    `update transactions set status = $2, signature = $3, slot = $4, block_time = $5, fee_lamports = $6, verified_amount = $7,
       verified_usd = $8, amount_mismatch = $9, verification_provider = $10, verified_at = now(), failure_reason = $11,
       updated_at = now()
     where id = $1`,
    [
      row.id,
      status,
      signature,
      tx.slot,
      tx.blockTime ? new Date(tx.blockTime * 1000) : null,
      fee,
      verified,
      verifiedUsd,
      mismatch,
      PROVIDER,
      failed ? clean(JSON.stringify(tx.meta?.err)) : null,
    ]
  );
  // Each protocol leg, judged from the chain: through its own program or on the market (services/legs.ts)
  if (failed) await rejectLegs([row.id]);
  else await settleLegs(row.id, row.kind, tx, transfers, verified);
  if (!failed) {
    for (const transfer of transfers) {
      await pool!.query(
        `insert into transaction_transfers (transaction_id, token_mint, amount_raw, decimals, amount_decimal, direction)
         values ($1, $2, $3, $4, $5, $6) on conflict (transaction_id, token_mint) do nothing`,
        [row.id, transfer.mint, transfer.raw.toString(), transfer.decimals, asDecimal(transfer.raw, transfer.decimals), transfer.raw > 0n ? 'in' : 'out']
      );
    }
  }
  if (mismatch) noteHealth('tx_amount_mismatch', row.kind);
  noteHealth(failed ? 'tx_failed' : 'tx_confirmed', row.kind);
  // The mark as it landed, from the transaction's own accounts: a landing without one is counted beside unmarked builds
  const landedMark = markOfKeys(tx.transaction.message.staticAccountKeys);
  await pool!.query(`update transactions set landed_mark = $2 where id = $1`, [row.id, landedMark ?? 'none']);
  if (!landedMark) noteHealth('tx_landed_unmarked', row.kind);
  stage(row, status, failed ? {} : { verified });
}

/**
 * The usage check's last look found nothing: the signature never landed, and its blockhash is long gone
 */
export async function recordTransactionMissing(buildId: string): Promise<void> {
  try {
    if (!(await on())) return;
    const row = await rowByBuild(buildId);
    if (!row || row.status !== 'signature_received') return;
    await expire(row);
  } catch (error) {
    noteHealth('tx_verify_error', 'missing');
  }
}

async function expire(row: Row): Promise<void> {
  const updated = await pool!.query(
    `update transactions set status = 'expired', verification_provider = $2, verified_at = now(), updated_at = now()
     where id = $1 and status in ('signature_received', 'verification_error')`,
    [row.id, PROVIDER]
  );
  if (!updated.rowCount) return;
  await rejectLegs([row.id]);
  noteHealth('tx_expired', row.kind);
  stage(row, 'expired');
}

/**
 * A build saved while no price answered, priced as it lands (services/usage.ts): its value and its legs' values, at
 * `price` per unit of the route's token. Only a record still without a value changes.
 */
export async function priceTransactionBuild(buildId: string, price: number, source: string): Promise<void> {
  try {
    if (!(await on())) return;
    const updated = await pool!.query(
      `update transactions set usd_value = requested_amount * $2, price_source = $3, price_at = now(), updated_at = now()
       where build_id = $1 and usd_value is null returning id, token`,
      [buildId, price, source]
    );
    const row = updated.rows[0];
    if (row) await priceLegs(row.id, row.token, price, source, new Date());
  } catch (error) {
    logger.info(`Transaction price not recorded: ${error instanceof Error ? error.message : error}`);
  }
}

// Legs in the record's own token take its price; a leg in another token (a Reroute's source) is priced on its own
async function priceLegs(transactionId: number, token: string, price: number, source: string, at: Date): Promise<void> {
  const legs = (await pool!.query(`select id, token, amount from transaction_legs where transaction_id = $1 and usd_value is null and amount is not null`, [transactionId])).rows;
  for (const leg of legs) {
    const legPrice = leg.token === token ? price : await usdPriceAt(leg.token, at);
    if (legPrice == null) continue;
    await pool!.query(`update transaction_legs set usd_value = amount * $2, price_source = $3, price_at = $4, updated_at = now() where id = $1 and usd_value is null`, [
      leg.id,
      legPrice,
      leg.token === token ? source : 'coingecko-history',
      at,
    ]);
  }
}

/**
 * Records that landed without a dollar value (no price answered at the build or as it landed): priced from
 * CoinGecko's hourly history at the time they landed, and the day's counts on Overview and Usage get the value they
 * missed. Each record is priced once: only one still without a value changes, in one database transaction.
 */
async function repricePast(): Promise<void> {
  const rows = (
    await pool!.query(
      `select id, kind, route_id, coalesce(from_route_id, '') as from_route_id, token, requested_amount, verified_amount, status,
         coalesce(block_time, created_at) as at, created_at
       from transactions
       where usd_value is null and status in ('confirmed', 'finalized') and created_at > now() - interval '89 days'
       order by created_at limit 20`
    )
  ).rows;
  for (const row of rows) {
    const at = new Date(row.at);
    const price = await usdPriceAt(row.token, at);
    if (price == null) continue;
    const amount = Number(row.requested_amount);
    const client = await pool!.connect();
    try {
      await client.query('begin');
      const updated = await client.query(
        `update transactions set usd_value = requested_amount * $2,
           verified_usd = case when verified_amount is not null then verified_amount * $2 else verified_usd end,
           price_source = 'coingecko-history', price_at = $3, updated_at = now()
         where id = $1 and usd_value is null`,
        [row.id, price, at]
      );
      if (updated.rowCount && row.kind !== 'step') {
        // The usage count for that day and route was made with no value: it gets this one, and counts as priced
        const day = new Date(row.created_at).toISOString().slice(0, 10);
        await client.query(
          `update usage_daily set volume_usd = volume_usd + $6, priced = priced + 1
           where day = $1 and kind = $2 and route_id = $3 and from_route_id = $4 and token = $5`,
          [day, row.kind, row.route_id, row.from_route_id, row.token, amount * price]
        );
      }
      await client.query('commit');
      if (updated.rowCount) {
        await priceLegs(row.id, row.token, price, 'coingecko-history', at);
        noteHealth('tx_repriced', row.kind);
        logger.info(`Priced a ${row.kind} recorded without a value: ${amount} ${row.token} at $${price}`);
      }
    } catch (error) {
      await client.query('rollback').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}

// ---------- Every minute ----------

let running: Promise<void> | null = null;

/**
 * Builds never signed in two hours are abandoned; confirmed transactions are checked for finality; what the usage
 * check left (a read that failed, a report that came late) is read again with a growing wait.
 */
export function runTransactionsMaintenance(): Promise<void> {
  if (!running) running = maintain().finally(() => (running = null));
  return running;
}

async function maintain(): Promise<void> {
  try {
    if (!(await on())) return;
    // Never signed
    const abandoned = await pool!.query(
      `update transactions set status = 'abandoned', updated_at = now()
       where status = 'initiated' and created_at < now() - interval '2 hours'
       returning transactions.*, (select address from wallets where id = transactions.wallet_id) as address`
    );
    for (const row of abandoned.rows as Row[]) stage(row, 'abandoned');
    if (abandoned.rowCount) noteHealth('tx_abandoned', '', abandoned.rowCount);
    await rejectLegs((abandoned.rows as Row[]).map((row) => row.id));

    await finalize();
    await retry();
    await repricePast().catch((error) => logger.info(`Repricing failed: ${error instanceof Error ? error.message : error}`));
    // Legs for records from before legs existed, and any landed leg still waiting to be judged
    await maintainLegs(
      (signature) => historyConnection.getTransaction(signature, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' }),
      (tx) => walletTransfers(tx).transfers
    );
  } catch (error) {
    logger.info(`Transaction maintenance failed: ${error instanceof Error ? error.message : error}`);
  }
}

async function finalize(): Promise<void> {
  const rows: Row[] = (
    await pool!.query(
      `select t.*, w.address from transactions t left join wallets w on w.id = t.wallet_id
       where t.status = 'confirmed' and t.verified_at < now() - interval '30 seconds' and t.verified_at > now() - interval '1 day'
       order by t.verified_at limit 100`
    )
  ).rows;
  if (rows.length === 0) return;
  try {
    const statuses = await historyConnection.getSignatureStatuses(
      rows.map((row) => row.signature!),
      { searchTransactionHistory: true }
    );
    for (const [index, status] of statuses.value.entries()) {
      const row = rows[index];
      if (!status) continue;
      if (status.err) continue; // A confirmed success never turns into a failure; leave it to a person to look at
      if (status.confirmationStatus === 'finalized') {
        const updated = await pool!.query(
          `update transactions set status = 'finalized', updated_at = now() where id = $1 and status = 'confirmed'`,
          [row.id]
        );
        if (updated.rowCount) {
          noteHealth('tx_finalized', row.kind);
          stage(row, 'finalized');
        }
      }
    }
  } catch (error) {
    noteHealth('tx_verify_error', 'finality');
    logger.info(`Finality check failed: ${error instanceof Error ? error.message : error}`);
  }
}

async function retry(): Promise<void> {
  const rows: Row[] = (
    await pool!.query(
      `select t.*, w.address from transactions t left join wallets w on w.id = t.wallet_id
       where t.signature is not null and t.verify_attempts < $1 and (
         (t.status = 'signature_received' and t.updated_at < now() - interval '5 minutes')
         or (t.status = 'verification_error' and t.updated_at < now() - (t.verify_attempts * interval '2 minutes'))
       )
       order by t.updated_at limit 20`,
      [MAX_ATTEMPTS]
    )
  ).rows;
  for (const row of rows) {
    try {
      const tx = await historyConnection.getTransaction(row.signature!, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' });
      if (!tx) {
        // Nothing on chain 5 minutes after the report: its blockhash has run out, so it never will
        await expire(row);
        continue;
      }
      await settleRow(row, row.signature!, tx, fingerprintMatches(row.fingerprint, tx));
    } catch (error) {
      // Hermes builds version 0 transactions only: a signature the RPC can only read as a newer version is not a build
      if (error instanceof Error && /Transaction version \(\d+\) is not supported/.test(error.message)) {
        await markMismatch(row, row.signature!);
        continue;
      }
      noteHealth('tx_verify_error', error instanceof Error ? error.message.slice(0, 40) : 'error');
      await pool!.query(
        `update transactions set status = 'verification_error', verify_attempts = verify_attempts + 1, updated_at = now() where id = $1`,
        [row.id]
      );
    }
  }
}

/**
 * An admin asked for one transaction to be read again now: one the usage check couldn't settle, or one that expired
 * and may have landed late. Settled rows are left alone; a confirmed one is checked for finality.
 */
export async function reverifyTransaction(id: number): Promise<{ result: 'settled' | 'not_found' | 'no_signature' | 'unchanged'; status: string }> {
  const row: Row | undefined = (
    await pool!.query(`select t.*, w.address from transactions t left join wallets w on w.id = t.wallet_id where t.id = $1`, [id])
  ).rows[0];
  if (!row) throw new RangeError('Unknown transaction');
  if (!row.signature) return { result: 'no_signature', status: row.status };
  if (['finalized', 'failed', 'mismatch'].includes(row.status)) return { result: 'unchanged', status: row.status };
  if (row.status === 'confirmed') {
    const status = (await historyConnection.getSignatureStatuses([row.signature], { searchTransactionHistory: true })).value[0];
    if (status?.confirmationStatus === 'finalized' && !status.err) {
      await pool!.query(`update transactions set status = 'finalized', updated_at = now() where id = $1 and status = 'confirmed'`, [row.id]);
      noteHealth('tx_finalized', row.kind);
      stage(row, 'finalized');
      return { result: 'settled', status: 'finalized' };
    }
    return { result: 'unchanged', status: row.status };
  }
  let tx: VersionedTransactionResponse | null;
  try {
    tx = await historyConnection.getTransaction(row.signature, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' });
  } catch (error) {
    if (error instanceof Error && /Transaction version \(\d+\) is not supported/.test(error.message)) {
      await markMismatch(row, row.signature);
      return { result: 'settled', status: 'mismatch' };
    }
    throw error;
  }
  if (!tx) return { result: 'not_found', status: row.status };
  await settleRow(row, row.signature, tx, fingerprintMatches(row.fingerprint, tx));
  const after = (await pool!.query(`select status from transactions where id = $1`, [row.id])).rows[0]?.status ?? row.status;
  return { result: 'settled', status: after };
}

// Set by services/usage.ts, which owns how a build's instructions are fingerprinted
let fingerprintOfTransaction: ((tx: VersionedTransactionResponse) => string[]) | null = null;
export function useFingerprint(reader: (tx: VersionedTransactionResponse) => string[]): void {
  fingerprintOfTransaction = reader;
}

function fingerprintMatches(expected: string[] | null, tx: VersionedTransactionResponse): boolean {
  if (!expected || expected.length === 0 || !fingerprintOfTransaction) return true;
  const landed = new Set(fingerprintOfTransaction(tx));
  return expected.every((entry) => landed.has(entry));
}
