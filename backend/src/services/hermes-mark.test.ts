import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js';
import { carriesMark, compileMarked, HERMES_MARK, markInstruction, markOf } from './hermes-mark';
import { DONT_FRONT } from './jito';

const user = Keypair.generate().publicKey;
const blockhash = '11111111111111111111111111111111';
const keysOf = (tx: ReturnType<typeof compileMarked>) => tx.message.staticAccountKeys.map((key) => key.toBase58());

// An instruction that names `count` new accounts, to fill a transaction up
const filler = (count: number) =>
  new TransactionInstruction({
    programId: SystemProgram.programId,
    keys: Array.from({ length: count }, () => ({ pubkey: Keypair.generate().publicKey, isSigner: false, isWritable: false })),
    data: Buffer.alloc(0),
  });

test('the mark is off the curve, so no one holds its key', () => {
  assert.equal(PublicKey.isOnCurve(HERMES_MARK.toBytes()), false);
  assert.equal(HERMES_MARK.toBase58(), 'HermesAgg11111111111111111111111111111111111');
});

test('the mark is a 0 SOL transfer from the wallet to itself, the mark read-only and not a signer', () => {
  const ix = markInstruction(user);
  assert.ok(ix.programId.equals(SystemProgram.programId));
  assert.equal(ix.data.readUInt32LE(0), 2); // transfer
  assert.equal(ix.data.readBigUInt64LE(4), 0n);
  assert.ok(ix.keys[0].pubkey.equals(user) && ix.keys[0].isSigner);
  assert.ok(ix.keys[1].pubkey.equals(user));
  assert.deepEqual(ix.keys[2], { pubkey: HERMES_MARK, isSigner: false, isWritable: false });
});

test('a transaction gets the mark at the end', () => {
  const tx = compileMarked({ payer: user, recentBlockhash: blockhash, instructions: [filler(2)] });
  assert.ok(keysOf(tx).includes(HERMES_MARK.toBase58()));
  const last = tx.message.compiledInstructions.at(-1)!;
  assert.equal(tx.message.staticAccountKeys[last.programIdIndex].toBase58(), SystemProgram.programId.toBase58());
  assert.equal(tx.message.header.numRequiredSignatures, 1);
});

test('a swap carrying the DontFront marker gets no second mark', () => {
  const tip = SystemProgram.transfer({ fromPubkey: user, toPubkey: Keypair.generate().publicKey, lamports: 1_000 });
  tip.keys.push({ pubkey: DONT_FRONT, isSigner: false, isWritable: false });
  assert.ok(carriesMark([tip]));
  const tx = compileMarked({ payer: user, recentBlockhash: blockhash, instructions: [tip] });
  assert.equal(keysOf(tx).includes(HERMES_MARK.toBase58()), false);
  assert.equal(tx.message.compiledInstructions.length, 1);
});

test('a transaction too large with the mark goes without it', () => {
  // The mark adds 50 bytes here: 30 accounts are 1,161 bytes (1,211 marked), 32 are 1,227 (1,277 marked)
  const roomy = compileMarked({ payer: user, recentBlockhash: blockhash, instructions: [filler(30)] });
  assert.ok(keysOf(roomy).includes(HERMES_MARK.toBase58()));
  assert.equal(roomy.serialize().length, 1211);
  const full = compileMarked({ payer: user, recentBlockhash: blockhash, instructions: [filler(32)] });
  assert.equal(keysOf(full).includes(HERMES_MARK.toBase58()), false);
  assert.equal(full.serialize().length, 1227);
});

test('HERMES_ONCHAIN_MARK=false leaves the mark out', () => {
  process.env.HERMES_ONCHAIN_MARK = 'false';
  try {
    const tx = compileMarked({ payer: user, recentBlockhash: blockhash, instructions: [filler(1)] });
    assert.equal(keysOf(tx).includes(HERMES_MARK.toBase58()), false);
  } finally {
    delete process.env.HERMES_ONCHAIN_MARK;
  }
});

test('markOf names the mark a built transaction carries', () => {
  assert.equal(markOf(compileMarked({ payer: user, recentBlockhash: blockhash, instructions: [filler(1)] })), 'hermes');
  const tip = SystemProgram.transfer({ fromPubkey: user, toPubkey: Keypair.generate().publicKey, lamports: 1_000 });
  tip.keys.push({ pubkey: DONT_FRONT, isSigner: false, isWritable: false });
  assert.equal(markOf(compileMarked({ payer: user, recentBlockhash: blockhash, instructions: [tip] })), 'swap');
  assert.equal(markOf(compileMarked({ payer: user, recentBlockhash: blockhash, instructions: [filler(32)] })), null);
});

test('firstMarked takes a leaner version that carries the mark over a fuller one that fits only without it', async () => {
  const { firstMarked, markOf: of, compileMarked: cm } = await import('./hermes-mark');
  const { Keypair, SystemProgram, TransactionInstruction } = await import('@solana/web3.js');
  const payer = Keypair.generate().publicKey;
  const recentBlockhash = Keypair.generate().publicKey.toBase58();
  const wide = (n: number) =>
    new TransactionInstruction({ programId: SystemProgram.programId, keys: Array.from({ length: n }, () => ({ pubkey: Keypair.generate().publicKey, isSigner: false, isWritable: false })), data: Buffer.alloc(0) });
  // The fuller version fits without the mark and not with it; the leaner one has room for it
  let heavy = 1;
  while (of(cm({ payer, recentBlockhash, instructions: [wide(heavy)] })) !== null || heavy < 2) heavy++;
  const chosen = firstMarked([
    () => cm({ payer, recentBlockhash, instructions: [wide(heavy)] }),
    () => cm({ payer, recentBlockhash, instructions: [wide(heavy - 5)] }),
  ]);
  assert.equal(of(chosen), 'hermes');
});
