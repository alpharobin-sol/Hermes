import { ComputeBudgetProgram, Connection, PublicKey, TransactionInstruction } from '@solana/web3.js';
import { logger } from '../utils/logger';

/**
 * Compute budget and priority fee for direct deposits on mainnet, so they land without delay
 */

// Measured on mainnet, including token account creation: Jito depositSol about 31k, Marinade deposit about 47k
const DEPOSIT_COMPUTE_UNITS = 100_000;
// Priority fee bounds in micro-lamports per compute unit. At 100k units the top is 0.0001 SOL. Larger transactions stop at
// the shared cap below.
const MIN_PRIORITY_MICRO_LAMPORTS = 20_000;
const MAX_PRIORITY_MICRO_LAMPORTS = 1_000_000;
// The most any transaction Hermes builds pays in priority fees: 0.0002 SOL. Hermes's swaps paid 0.000013 to 0.000021 SOL
// on 11 Dec, so this is about ten times what they spend. The SOL hold-back counts on this cap (services/sol-reserve.ts).
export const PRIORITY_FEE_CAP_LAMPORTS = 200_000;

// The highest price per compute unit that keeps a transaction of `units` under the cap
export function capPrice(microLamports: number, units: number): number {
  return Math.min(microLamports, Math.floor((PRIORITY_FEE_CAP_LAMPORTS * 1_000_000) / units));
}

/**
 * Priority fee from what recent transactions touching these accounts paid, within fixed bounds
 */
export async function priorityFeeMicroLamports(connection: Connection, accounts: PublicKey[]): Promise<number> {
  try {
    const fees = (await connection.getRecentPrioritizationFees({ lockedWritableAccounts: accounts }))
      .map((fee) => fee.prioritizationFee)
      .sort((a, b) => a - b);
    const p75 = fees.length > 0 ? fees[Math.floor(fees.length * 0.75)] : 0;
    return Math.min(Math.max(p75, MIN_PRIORITY_MICRO_LAMPORTS), MAX_PRIORITY_MICRO_LAMPORTS);
  } catch (error) {
    logger.warn('Could not read recent priority fees, using the minimum:', error);
    return MIN_PRIORITY_MICRO_LAMPORTS;
  }
}

/**
 * Compute unit limit and price instructions, to go first in a deposit transaction
 */
export async function depositBudgetInstructions(
  connection: Connection,
  writableAccounts: PublicKey[],
  units: number = DEPOSIT_COMPUTE_UNITS
): Promise<TransactionInstruction[]> {
  return [
    ComputeBudgetProgram.setComputeUnitLimit({ units }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: capPrice(await priorityFeeMicroLamports(connection, writableAccounts), units) }),
  ];
}
