import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AddressLookupTableProgram, Connection, Keypair, TransactionInstruction, VersionedTransaction } from '@solana/web3.js';
import { freshLookupTableSlot, KAMINO_LEND_PROGRAM } from './kamino-deposit';
import { MAX_COMPUTE_UNITS, unitsNeeded } from './compute-budget';

const user = Keypair.generate().publicKey;
const STALE_SLOT = 482_719_422;
const FRESH_SLOT = 482_729_805;

// What Kamino's API sends on a first deposit: create the wallet's lookup table, then init its user metadata, whose data
// is an 8-byte discriminator and the table's address
function kaminoFirstDeposit(slot: number) {
  const [create, table] = AddressLookupTableProgram.createLookupTable({ authority: user, payer: user, recentSlot: slot });
  const initUserMetadata = new TransactionInstruction({
    programId: KAMINO_LEND_PROGRAM,
    keys: [{ pubkey: user, isSigner: true, isWritable: true }],
    data: Buffer.concat([Buffer.from([117, 169, 176, 69, 197, 23, 15, 162]), table.toBuffer()]),
  });
  const deposit = new TransactionInstruction({
    programId: KAMINO_LEND_PROGRAM,
    keys: [{ pubkey: user, isSigner: true, isWritable: true }, { pubkey: table, isSigner: false, isWritable: false }],
    data: Buffer.from([216, 224, 191, 27, 204, 151, 102, 175, 0, 0, 0, 0]),
  });
  return { instructions: [create, initUserMetadata, deposit], table };
}

const slotConnection = (slot: number) => ({ getSlot: async () => slot }) as unknown as Connection;

test("a first deposit's lookup table moves to a fresh slot, everywhere Kamino named it", async () => {
  const { instructions, table: stale } = kaminoFirstDeposit(STALE_SLOT);
  const fixed = await freshLookupTableSlot(slotConnection(FRESH_SLOT), instructions, user);
  const [, fresh] = AddressLookupTableProgram.createLookupTable({ authority: user, payer: user, recentSlot: FRESH_SLOT });

  assert.equal(fixed.length, 3);
  assert.equal(Number(fixed[0].data.readBigUInt64LE(4)), FRESH_SLOT);
  assert.ok(fixed[0].keys[0].pubkey.equals(fresh));
  // The user metadata stores the new table, and nothing names the old one
  assert.ok(fixed[1].data.subarray(8, 40).equals(fresh.toBuffer()));
  assert.equal(fixed[1].data.length, 40);
  assert.ok(fixed[2].keys[1].pubkey.equals(fresh));
  for (const ix of fixed) {
    assert.ok(!ix.keys.some((key) => key.pubkey.equals(stale)));
    assert.equal(ix.data.indexOf(stale.toBuffer()), -1);
  }
  // Still one signer, the wallet
  const signers = new Set(fixed.flatMap((ix) => ix.keys.filter((key) => key.isSigner).map((key) => key.pubkey.toBase58())));
  assert.deepEqual([...signers], [user.toBase58()]);
});

test("a deposit with no new lookup table, or one the wallet doesn't own, is left as Kamino sent it", async () => {
  const plain = [new TransactionInstruction({ programId: KAMINO_LEND_PROGRAM, keys: [], data: Buffer.from([1, 2, 3]) })];
  assert.equal(await freshLookupTableSlot(slotConnection(FRESH_SLOT), plain, user), plain);

  const someoneElse = Keypair.generate().publicKey;
  const [create] = AddressLookupTableProgram.createLookupTable({ authority: someoneElse, payer: user, recentSlot: STALE_SLOT });
  const foreign = [create];
  assert.equal(await freshLookupTableSlot(slotConnection(FRESH_SLOT), foreign, user), foreign);
});

// A transaction whose compute limit is all the stand-in connection reads
const compile = (units: number) => ({ units }) as unknown as VersionedTransaction;
const simulating = (answer: { err?: unknown; unitsConsumed?: number } | Error) =>
  ({
    simulateTransaction: async (tx: { units: number }) => {
      assert.equal(tx.units, MAX_COMPUTE_UNITS);
      if (answer instanceof Error) throw answer;
      return { value: { err: answer.err ?? null, unitsConsumed: answer.unitsConsumed } };
    },
  }) as unknown as Connection;

test('a large Kamino account gets the compute it measured, with a fifth on top', async () => {
  assert.equal(await unitsNeeded(simulating({ unitsConsumed: 410_000 }), compile, 300_000), 492_000);
  assert.equal(await unitsNeeded(simulating({ unitsConsumed: 1_300_000 }), compile, 300_000), MAX_COMPUTE_UNITS);
});

test('an account that fits keeps the usual limit, and a failed measure falls back to it', async () => {
  assert.equal(await unitsNeeded(simulating({ unitsConsumed: 195_000 }), compile, 300_000), 300_000);
  assert.equal(await unitsNeeded(simulating({ err: { InstructionError: [3, 'Custom'] }, unitsConsumed: 90_000 }), compile, 300_000), 300_000);
  assert.equal(await unitsNeeded(simulating(new Error('rpc down')), compile, 300_000), 300_000);
});
