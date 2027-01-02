import {
  AddressLookupTableAccount,
  ComputeBudgetProgram,
  PACKET_DATA_SIZE,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import { DONT_FRONT } from './jito';
import { logger } from '../utils/logger';

/**
 * HERMES'S MARK (17 Dec 2026, for DefiLlama's volume listing: docs/DEFILLAMA.md)
 *
 * Every transaction Hermes builds for a wallet carries one of two read-only accounts, so anyone can find on chain what
 * Hermes built and count it, the way DefiLlama counts an aggregator's volume:
 * - A swap carries Jito's DontFront marker on its tip transfer, `jitodontfront1111111111Hermes11111111111111`
 *   (services/jito.ts). The browser sends a transaction with it to Jito's block engine as a swap, so nothing else
 *   may carry it.
 * - Everything else carries Hermes's mark, `HermesAgg11111111111111111111111111111111111`, on an instruction that moves
 *   nothing: a transfer of 0 SOL from the wallet to itself, with the mark as one more account the System program
 *   ignores. The mark is off the curve, so no one holds a key for it; it holds nothing and never signs.
 *
 * The mark costs 50 bytes (82 when the transaction doesn't already name the System program) and 150 compute units,
 * inside every builder's limit. It goes in after a builder has decided what fits, and only when the transaction still
 * fits with it: a deposit too large with the mark goes without it, so the mark never adds a signature or stops one.
 * `HERMES_ONCHAIN_MARK=false` on Render leaves it out.
 */
export const HERMES_MARK = new PublicKey('HermesAgg11111111111111111111111111111111111');

export function markOn(): boolean {
  return !/^(false|off|0|no)$/i.test(process.env.HERMES_ONCHAIN_MARK ?? '');
}

/** The mark: 0 SOL from the wallet to itself, the mark riding as a read-only account */
export function markInstruction(user: PublicKey): TransactionInstruction {
  const instruction = SystemProgram.transfer({ fromPubkey: user, toPubkey: user, lamports: 0 });
  instruction.keys.push({ pubkey: HERMES_MARK, isSigner: false, isWritable: false });
  return instruction;
}

/** Whether these instructions already carry a mark: a swap's DontFront tip, or Hermes's own */
export function carriesMark(instructions: TransactionInstruction[]): boolean {
  return instructions.some((ix) => ix.keys.some((key) => key.pubkey.equals(DONT_FRONT) || key.pubkey.equals(HERMES_MARK)));
}

/** Whether a transaction fits Solana's 1,232 bytes. web3.js serializes past it, so the bytes are counted. */
export function fitsPacket(transaction: VersionedTransaction): boolean {
  try {
    return transaction.serialize().length <= PACKET_DATA_SIZE;
  } catch {
    return false; // past web3.js's own buffer
  }
}

/**
 * THE LEAN MARK (2 Jan 2027, the owner: every transaction carries the mark, whatever its size). When the mark's own
 * instruction (50 to 82 bytes) doesn't fit, the mark rides as one more read-only account on an instruction already in
 * the transaction, for 33 bytes: a System transfer (the System program reads only the accounts it needs), else the
 * compute limit (the runtime reads only its data). The mark still sits among the transaction's own accounts, where
 * anyone counting Hermes's transactions looks. Each caller simulates what it builds, so a program that minded the
 * extra account would fail there, before anyone signs.
 */
export function leanMarked(user: PublicKey, instructions: TransactionInstruction[]): TransactionInstruction[] | null {
  const isTransfer = (ix: TransactionInstruction) =>
    ix.programId.equals(SystemProgram.programId) && ix.data.length >= 4 && ix.data.readUInt32LE(0) === 2 && ix.keys[0]?.pubkey.equals(user);
  const isLimit = (ix: TransactionInstruction) => ix.programId.equals(ComputeBudgetProgram.programId) && ix.data[0] === 2;
  const at = instructions.findIndex(isTransfer) >= 0 ? instructions.findIndex(isTransfer) : instructions.findIndex(isLimit);
  if (at < 0) return null;
  return instructions.map((ix, i) =>
    i === at ? new TransactionInstruction({ programId: ix.programId, data: ix.data, keys: [...ix.keys, { pubkey: HERMES_MARK, isSigner: false, isWritable: false }] }) : ix
  );
}

/**
 * The instructions with the mark at the end when the compiled transaction still fits; as they are otherwise. `compile`
 * puts the transaction together from a list of instructions.
 */
export function markIfFits(
  user: PublicKey,
  instructions: TransactionInstruction[],
  compile: (instructions: TransactionInstruction[]) => VersionedTransaction
): VersionedTransaction {
  if (markOn() && !carriesMark(instructions)) {
    const marked = compile([...instructions, markInstruction(user)]);
    if (fitsPacket(marked)) return marked;
    const lean = leanMarked(user, instructions);
    if (lean) {
      const leaner = compile(lean);
      if (fitsPacket(leaner)) return leaner;
    }
    logger.warn('Built without Hermes\'s mark: the transaction is too large with it');
  }
  return compile(instructions);
}

/**
 * Of several ways to put one transaction together (with a priority fee, with the compute limit alone, bare), the first
 * that fits and carries a mark; failing that, the first that fits; failing that, the last. So a fallback that only
 * drops a fee never leaves the mark out when a leaner version has room for it (2 Jan 2027: compileVault took the
 * unmarked version with its budget before trying a bare one that fit the mark).
 */
export function firstMarked(variants: (() => VersionedTransaction)[]): VersionedTransaction {
  let fitting: VersionedTransaction | null = null;
  let last: VersionedTransaction | null = null;
  for (const build of variants) {
    const transaction = build();
    last = transaction;
    if (!fitsPacket(transaction)) continue;
    if (markOf(transaction) || !markOn()) return transaction;
    fitting ??= transaction;
  }
  return fitting ?? last!;
}

/** Which mark an account list carries: the DontFront account, Hermes's mark, or none */
export function markOfKeys(keys: PublicKey[]): 'swap' | 'hermes' | null {
  if (keys.some((key) => key.equals(DONT_FRONT))) return 'swap';
  if (keys.some((key) => key.equals(HERMES_MARK))) return 'hermes';
  return null;
}

/**
 * Which mark a built transaction carries: 'swap' for the DontFront account on a swap's tip, 'hermes' for Hermes's mark,
 * null for none. Both ride as instruction accounts, so they sit among the transaction's own (static) accounts.
 */
export function markOf(transaction: VersionedTransaction): 'swap' | 'hermes' | null {
  return markOfKeys(transaction.message.staticAccountKeys);
}

/** A version 0 transaction for `payer`, marked when it fits */
export function compileMarked(opts: {
  payer: PublicKey;
  recentBlockhash: string;
  instructions: TransactionInstruction[];
  lookupTables?: AddressLookupTableAccount[];
}): VersionedTransaction {
  const { payer, recentBlockhash, instructions, lookupTables } = opts;
  return markIfFits(payer, instructions, (ixs) =>
    new VersionedTransaction(new TransactionMessage({ payerKey: payer, recentBlockhash, instructions: ixs }).compileToV0Message(lookupTables))
  );
}
