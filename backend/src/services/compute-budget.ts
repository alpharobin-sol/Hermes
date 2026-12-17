import { ComputeBudgetProgram, Connection, PublicKey, TransactionInstruction, VersionedTransaction } from '@solana/web3.js';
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

// The most compute one transaction may ask for on Solana
export const MAX_COMPUTE_UNITS = 1_400_000;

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
 * Compute unit limit and price instructions for `units` at `microLamports`, the price capped (PRIORITY_FEE_CAP_LAMPORTS)
 */
export function budgetInstructions(units: number, microLamports: number): TransactionInstruction[] {
  return [
    ComputeBudgetProgram.setComputeUnitLimit({ units }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: capPrice(microLamports, units) }),
  ];
}

/**
 * Compute unit limit and price instructions, to go first in a deposit transaction
 */
export async function depositBudgetInstructions(
  connection: Connection,
  writableAccounts: PublicKey[],
  units: number = DEPOSIT_COMPUTE_UNITS
): Promise<TransactionInstruction[]> {
  return budgetInstructions(units, await priorityFeeMicroLamports(connection, writableAccounts));
}

/**
 * The compute limit for a transaction whose need depends on the wallet: `usual`, or more when a simulation at Solana's
 * most shows it uses more, with a fifth on top. A Kamino Lend account refreshes every reserve it holds before a deposit
 * or withdrawal, so a large one needs more than most: on 17 Dec 2026 a deposit ran out at 300,000 units. A simulation
 * that fails, or can't be run, leaves `usual`, and the build's own simulation then says what went wrong.
 */
export async function unitsNeeded(
  connection: Connection,
  compile: (units: number) => VersionedTransaction,
  usual: number
): Promise<number> {
  try {
    const simulation = await connection.simulateTransaction(compile(MAX_COMPUTE_UNITS), { sigVerify: false, replaceRecentBlockhash: true });
    const used = simulation.value.unitsConsumed;
    if (simulation.value.err || !used) return usual;
    return Math.min(MAX_COMPUTE_UNITS, Math.max(usual, Math.ceil(used * 1.2)));
  } catch (error) {
    logger.warn('Could not measure compute units, using the usual limit:', error);
    return usual;
  }
}
