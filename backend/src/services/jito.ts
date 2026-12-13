import axios from 'axios';
import { PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js';
import { solanaNetwork } from '../config/runtime';
import { cached } from './cache';

/**
 * MEV-AWARE SENDING (Engine II, 7 Dec 2026)
 *
 * A swap can be sandwiched: someone who sees it before it lands buys ahead of it and sells right after, so the swap
 * fills at its worst allowed price. Hermes caps that loss with slippage (Jupiter's live estimate, never above 0.5%).
 * This keeps the swap away from the people who would do it:
 * - Every swap Hermes builds carries Jito's DontFront marker: a read-only account whose address starts with
 *   `jitodontfront`, added to the tip transfer below. Jito's block engine refuses any bundle that puts a transaction
 *   with the marker anywhere but first, so no one can bundle a trade in front of it. The account needs no data and
 *   doesn't sign. It works only in Jito's block engine, and Jito doesn't promise it.
 * - The swap tips Jito's validators a little SOL, the last instruction in it, so the browser can send it through Jito's
 *   block engine as a bundle of one (`bundleOnly`): it lands only through Jito's auction, off the public path, and if it
 *   would fail it doesn't land at all (no fee).
 * The tip is the 75th percentile of the tips that landed lately (Jito's tip floor), between 1,000 lamports (Jito's
 * minimum) and 0.0001 SOL. On 7 Dec it was 0.0000028 SOL. When Hermes's own swaps sent at that tip often need the RPC
 * after 20 seconds, it pays the 95th percentile instead, under the same cap (Engine IV, services/fills.ts feeLevels).
 *
 * Not covered: a validator that runs its own private mempool sees whatever its leader slots receive. Hermes doesn't
 * keep a list of them (no public list is reliable), so the slippage cap is the backstop there.
 */

// The DontFront marker: any address starting with `jitodontfront`. This one is Hermes's own, so a landed swap shows it.
export const DONT_FRONT = new PublicKey('jitodontfront1111111111Hermes11111111111111');

// Jito's tip accounts (getTipAccounts). Fixed since launch, read again every hour in case they change.
const TIP_ACCOUNTS = [
  '96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5',
  'HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe',
  'Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY',
  'ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1zt6iGPaS49',
  'DfXygSm4jCyNCybVYYK6DwvWqjKee8pbDmJGcLWNDXjh',
  'ADuUkR4vqLUMWXxW9gh6D6L8pMSawimctcNZ5pGwDcEt',
  'DttWaMuVvTiduZRnguLF7jNxTgiMBZ1hyAumKUiL2KRL',
  '3AVi9Tg9Uo68tJfuvoKvqKNWKkC5wPdSSdeBnizKZ6jT',
];

export const MIN_TIP_LAMPORTS = 1_000; // Jito's minimum
export const MAX_TIP_LAMPORTS = 100_000; // 0.0001 SOL: the SOL hold-back counts on this cap
const DEFAULT_TIP_LAMPORTS = 10_000; // while the tip floor can't be read

const BLOCK_ENGINE = process.env.JITO_BLOCK_ENGINE_URL || 'https://mainnet.block-engine.jito.wtf';
const TIP_FLOOR = process.env.JITO_TIP_FLOOR_URL || 'https://bundles.jito.wtf/api/v1/bundles/tip_floor';

const tipAccounts = cached(
  'Jito tip accounts',
  async () => {
    const { data } = await axios.post(
      `${BLOCK_ENGINE}/api/v1/getTipAccounts`,
      { jsonrpc: '2.0', id: 1, method: 'getTipAccounts', params: [] },
      { timeout: 5_000 }
    );
    // Only addresses that parse, so a bad answer can't break a swap
    const accounts: string[] = (data?.result ?? []).filter((account: unknown) => {
      if (typeof account !== 'string') return false;
      try {
        return new PublicKey(account).toBase58() === account;
      } catch {
        return false;
      }
    });
    if (accounts.length === 0) throw new Error('no tip accounts');
    return accounts;
  },
  { ttlMs: 60 * 60 * 1000, maxStaleMs: 7 * 24 * 60 * 60 * 1000 }
);

// Which of Jito's landed-tip percentiles a swap pays (Engine IV picks it from how Hermes's swaps land)
export type TipLevel = 'p75' | 'p95';

// Tips that landed lately, in SOL, at the 75th and 95th percentiles
const tipFloor = cached(
  'Jito tip floor',
  async () => {
    const { data } = await axios.get(TIP_FLOOR, { timeout: 5_000 });
    const p75 = Number(data?.[0]?.landed_tips_75th_percentile);
    const p95 = Number(data?.[0]?.landed_tips_95th_percentile);
    if (!Number.isFinite(p75) || p75 <= 0) throw new Error('no tip floor');
    return { p75, p95: Number.isFinite(p95) && p95 >= p75 ? p95 : p75 };
  },
  { ttlMs: 60 * 1000, maxStaleMs: 10 * 60 * 1000 }
);

// Whether swaps carry the tip and the marker: mainnet only, since Jito's tip accounts are mainnet accounts
export function mevProtection(): boolean {
  return solanaNetwork() === 'mainnet-beta' && process.env.JITO_PROTECTION !== 'false';
}

/** The tip for a swap built now, in lamports. Reads the tip floor at most once a minute and never waits on it long. */
export async function tipLamports(level: TipLevel = 'p75'): Promise<number> {
  const floor = (await tipFloor.get()) ?? null;
  const lamports = floor === null ? DEFAULT_TIP_LAMPORTS : Math.ceil(floor[level] * 1e9);
  return Math.min(MAX_TIP_LAMPORTS, Math.max(MIN_TIP_LAMPORTS, lamports));
}

/** Warm the tip floor and tip accounts, so the first swap doesn't wait on them */
export function warmJito(): void {
  if (!mevProtection()) return;
  void tipFloor.get();
  void tipAccounts.get();
}

/**
 * The tip transfer, from the user to one of Jito's tip accounts, carrying the DontFront marker. `avoid`: addresses in
 * the swap's lookup tables. Jito reads a tip only from the transaction's own accounts, so a tip account a table holds
 * is skipped. Null when every tip account is in a table (never seen): the swap then goes without the tip.
 */
export async function tipInstruction(user: PublicKey, lamports: number, avoid: Set<string>): Promise<TransactionInstruction | null> {
  const accounts = ((await tipAccounts.get()) ?? TIP_ACCOUNTS).filter((account) => !avoid.has(account));
  if (accounts.length === 0) return null;
  const tipAccount = new PublicKey(accounts[Math.floor(Math.random() * accounts.length)]);
  const transfer = SystemProgram.transfer({ fromPubkey: user, toPubkey: tipAccount, lamports });
  // The marker rides as one more account the system program ignores: read-only, not a signer
  transfer.keys.push({ pubkey: DONT_FRONT, isSigner: false, isWritable: false });
  return transfer;
}

/** A quote's tip in SOL for the dialogs, null when the swap goes without one */
export function tipSol(lamports: number): number | null {
  return lamports > 0 ? lamports / 1e9 : null;
}
