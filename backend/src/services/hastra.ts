import { createHash } from 'crypto';
import Decimal from 'decimal.js';
import { Connection, PublicKey, TransactionInstruction, VersionedTransaction } from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import { logger } from '../utils/logger';
import { TOKENS, TokenInfo } from '../registry/routes';
import { depositBudgetInstructions } from './compute-budget';
import { compileMarked } from './hermes-mark';
import { DepositError, SimulationError } from './errors';
import { tokenAmount } from './jupiter-lend-deposit';

/**
 * Hastra PRIME (mainnet only), built from Hastra's own Anchor programs (provenance-io/hastra-sol-vault, the instructions,
 * accounts and seeds in its Curator Integration Guide). Hastra publishes no SDK, so Hermes builds the two instructions
 * itself, the way it builds Project 0's from its IDL.
 *
 * A deposit is one transaction: vault-mint's `deposit` turns USDC into wYLDS one for one, then the PRIME pool's `deposit`
 * stakes that wYLDS for PRIME at the pool's stored Chainlink price (wYLDS per PRIME). PRIME lands in the wallet.
 * Taking PRIME back to wYLDS is instant (`redeem`); wYLDS back to USDC is a request Hastra fulfils off chain, so Hermes
 * takes PRIME out by selling it on Jupiter.
 */

export const HASTRA_MINT_PROGRAM = new PublicKey('9WUyNREiPDMgwMh5Gt81Fd3JpiCKxpjZ5Dpq9Bo1RhMV');
export const HASTRA_PRIME_PROGRAM = new PublicKey('97V7JsExNC6yFWu5KjK1FLfVkNVvtMpAFL5QkLWKEGxY');
export const WYLDS: TokenInfo = { symbol: 'wYLDS', mint: '8fr7WGTVFszfyNWRMXj6fRjZZAnDwmXwEpCrtzmUkdih', decimals: 6 };
export const PRIME: TokenInfo = { symbol: 'PRIME', mint: '3b8X44fLF9ooXaUm3hhSgjpmVs6rZZ3pPoGnGahc3Uu7', decimals: 6 };
// The PRIME pool's wYLDS account: what backs PRIME, and the account whose balance history gives the route's outflows
export const PRIME_STAKE_VAULT = 'FvkbfMm98jefJWrqkvXvsSZ9RFaRBae8k6c1jaYA5vY3';

// Measured on mainnet, 26 Dec 2026: both token accounts and both deposits use about 50k compute units
const HASTRA_COMPUTE_UNITS = 120_000;

const pda = (seeds: (string | PublicKey)[], program: PublicKey) =>
  PublicKey.findProgramAddressSync(seeds.map((seed) => (typeof seed === 'string' ? Buffer.from(seed) : seed.toBuffer())), program)[0];
const discriminator = (name: string) => createHash('sha256').update(`global:${name}`).digest().subarray(0, 8);

const MINT_CONFIG = pda(['config'], HASTRA_MINT_PROGRAM);
const MINT_VAULT_CONFIG = pda(['vault_token_account_config', MINT_CONFIG], HASTRA_MINT_PROGRAM);
const MINT_AUTHORITY = pda(['mint_authority'], HASTRA_MINT_PROGRAM);
const STAKE_CONFIG = pda(['stake_config'], HASTRA_PRIME_PROGRAM);
const STAKE_VAULT_CONFIG = pda(['stake_vault_token_account_config', STAKE_CONFIG], HASTRA_PRIME_PROGRAM);
const STAKE_PRICE_CONFIG = pda(['stake_price_config', STAKE_CONFIG], HASTRA_PRIME_PROGRAM);
const STAKE_VAULT_AUTHORITY = pda(['vault_authority'], HASTRA_PRIME_PROGRAM);
const STAKE_MINT_AUTHORITY = pda(['mint_authority'], HASTRA_PRIME_PROGRAM);

export interface PrimeState {
  price: number; // wYLDS per PRIME, the pool's stored Chainlink price
  priceAgeS: number; // seconds since the price's observation
  maxStalenessS: number; // past this, deposits and redemptions stop until Hastra posts a new price
  priceRaw: bigint;
  priceScale: bigint;
  supply: number; // PRIME in existence
  backing: number; // wYLDS in the pool's vault
  usdcVault: PublicKey; // vault-mint's USDC account
}

/**
 * The PRIME pool on chain: its stored price (StakePriceConfig: four 32-byte keys after the discriminator, then price i128,
 * price_scale u64, price_timestamp i64, price_max_staleness i64), PRIME's supply and the wYLDS behind it.
 */
export async function readPrime(connection: Connection): Promise<PrimeState> {
  const [priceConfig, mintVaultConfig, mint, vault] = await connection.getMultipleAccountsInfo([
    STAKE_PRICE_CONFIG,
    MINT_VAULT_CONFIG,
    new PublicKey(PRIME.mint),
    new PublicKey(PRIME_STAKE_VAULT),
  ]);
  if (!priceConfig || priceConfig.data.length < 177 || !mintVaultConfig || !mint || !vault) throw new Error('Hastra PRIME accounts unavailable');
  const data = priceConfig.data;
  const offset = 8 + 128;
  const priceRaw = (data.readBigInt64LE(offset + 8) << 64n) + data.readBigUInt64LE(offset);
  const priceScale = data.readBigUInt64LE(offset + 16);
  const timestamp = Number(data.readBigInt64LE(offset + 24));
  const maxStalenessS = Number(data.readBigInt64LE(offset + 32));
  if (priceRaw <= 0n || priceScale <= 0n || timestamp <= 0) throw new Error('Hastra PRIME has no price');
  return {
    price: Number(priceRaw) / Number(priceScale),
    priceAgeS: Date.now() / 1000 - timestamp,
    maxStalenessS,
    priceRaw,
    priceScale,
    supply: Number(mint.data.readBigUInt64LE(36)) / 10 ** PRIME.decimals,
    backing: Number(tokenAmount(vault.data)) / 10 ** WYLDS.decimals,
    usdcVault: new PublicKey(mintVaultConfig.data.subarray(8, 40)),
  };
}

// PRIME a deposit mints, in base units: the program's own sum, assets × price_scale ÷ price, rounded down
export function primeFor(state: PrimeState, usdcRaw: bigint): bigint {
  return (usdcRaw * state.priceScale) / BigInt(state.priceRaw);
}

function amountData(name: string, raw: bigint): Buffer {
  const amount = Buffer.alloc(8);
  amount.writeBigUInt64LE(raw);
  return Buffer.concat([discriminator(name), amount]);
}

/**
 * The two deposit instructions and the token accounts they need. USDC moves in, wYLDS is minted one for one and staked
 * in the same transaction, so the wallet's wYLDS account ends where it started.
 */
export function primeDepositInstructions(state: PrimeState, usdcRaw: bigint, user: PublicKey): TransactionInstruction[] {
  const usdc = getAssociatedTokenAddressSync(new PublicKey(TOKENS.USDC.mint), user, true);
  const wylds = getAssociatedTokenAddressSync(new PublicKey(WYLDS.mint), user, true);
  const prime = getAssociatedTokenAddressSync(new PublicKey(PRIME.mint), user, true);
  const key = (pubkey: PublicKey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });
  return [
    createAssociatedTokenAccountIdempotentInstruction(user, wylds, user, new PublicKey(WYLDS.mint)),
    createAssociatedTokenAccountIdempotentInstruction(user, prime, user, new PublicKey(PRIME.mint)),
    new TransactionInstruction({
      programId: HASTRA_MINT_PROGRAM,
      data: amountData('deposit', usdcRaw),
      keys: [
        key(MINT_CONFIG),
        key(MINT_VAULT_CONFIG),
        key(state.usdcVault, true),
        key(new PublicKey(WYLDS.mint), true),
        key(MINT_AUTHORITY),
        key(user, false, true),
        key(usdc, true),
        key(wylds, true),
        key(TOKEN_PROGRAM_ID),
      ],
    }),
    new TransactionInstruction({
      programId: HASTRA_PRIME_PROGRAM,
      data: amountData('deposit', usdcRaw),
      keys: [
        key(STAKE_CONFIG),
        key(STAKE_VAULT_CONFIG),
        key(new PublicKey(PRIME_STAKE_VAULT), true),
        key(STAKE_VAULT_AUTHORITY),
        key(new PublicKey(PRIME.mint), true),
        key(new PublicKey(WYLDS.mint), true),
        key(STAKE_MINT_AUTHORITY),
        key(user, false, true),
        key(wylds, true),
        key(prime, true),
        key(STAKE_PRICE_CONFIG),
        key(TOKEN_PROGRAM_ID),
      ],
    }),
  ];
}

function describeHastraError(err: unknown, logs: string[]): string {
  const text = `${JSON.stringify(err)} ${logs.join(' ')}`;
  if (/insufficient lamports|no record of a prior credit/i.test(text)) return 'Not enough SOL. Keep SOL for network fees and the one-time token account rent.';
  if (/PriceTooStale/i.test(text)) return "Hastra's PRIME price is being updated. Try again in a few minutes.";
  if (/frozen|0x11\b/i.test(text)) return 'A token account in this wallet is frozen, so the deposit cannot go through.';
  if (/insufficient funds|0x1\b/i.test(text)) return 'Insufficient USDC balance for this deposit.';
  if (/paused/i.test(text)) return 'Hastra has paused deposits into PRIME. Try again later.';
  return 'Hastra rejected this deposit in simulation. Try a smaller amount or try again shortly.';
}

export interface PrimeDepositPlan {
  transaction: VersionedTransaction;
  lastValidBlockHeight: number;
  outAmount: string; // PRIME minted in simulation, UI units
}

export async function buildPrimeDeposit(connection: Connection, usdcRaw: bigint, user: PublicKey): Promise<PrimeDepositPlan> {
  const usdc = getAssociatedTokenAddressSync(new PublicKey(TOKENS.USDC.mint), user, true);
  const prime = getAssociatedTokenAddressSync(new PublicKey(PRIME.mint), user, true);
  const [state, usdcInfo, primeInfo] = await Promise.all([readPrime(connection), connection.getAccountInfo(usdc), connection.getAccountInfo(prime)]);
  if (state.priceAgeS > state.maxStalenessS) throw new DepositError("Hastra's PRIME price is being updated. Try again in a few minutes.", 503);
  if (tokenAmount(usdcInfo?.data) < usdcRaw) throw new DepositError('Insufficient USDC balance for this deposit.', 422);
  if (primeFor(state, usdcRaw) <= 0n) throw new DepositError('This amount is too small to mint any PRIME.', 422);

  const budget = await depositBudgetInstructions(connection, [prime, new PublicKey(PRIME_STAKE_VAULT)], HASTRA_COMPUTE_UNITS);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const transaction = compileMarked({ payer: user, recentBlockhash: blockhash, instructions: [...budget, ...primeDepositInstructions(state, usdcRaw, user)] });

  // Simulate to check the deposit and to read the PRIME it mints
  const simulation = await connection.simulateTransaction(transaction, {
    sigVerify: false,
    accounts: { encoding: 'base64', addresses: [prime.toBase58()] },
  });
  if (simulation.value.err) {
    const logs = simulation.value.logs ?? [];
    logger.warn(`Hastra PRIME deposit failed simulation: ${JSON.stringify(simulation.value.err)} ${logs.slice(-4).join(' | ')}`);
    throw new SimulationError(describeHastraError(simulation.value.err, logs), 422);
  }
  const after = simulation.value.accounts?.[0];
  const minted = after ? tokenAmount(Buffer.from(after.data[0], 'base64')) - tokenAmount(primeInfo?.data) : 0n;
  if (minted <= 0n) throw new SimulationError('Hastra rejected this deposit in simulation. Try a smaller amount or try again shortly.', 422);
  return { transaction, lastValidBlockHeight, outAmount: new Decimal(minted.toString()).div(1e6).toFixed() };
}

// PRIME a deposit would mint, in UI units, at the stored price
export async function quotePrimeDeposit(connection: Connection, usdcRaw: bigint): Promise<string> {
  const state = await readPrime(connection);
  return new Decimal(primeFor(state, usdcRaw).toString()).div(1e6).toFixed();
}
