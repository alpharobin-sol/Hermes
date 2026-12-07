import bs58 from 'bs58';
import {
  AddressLookupTableAccount,
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import { logger } from '../utils/logger';
import { DepositError, SimulationError } from './errors';
import { createJupiterClient, JupiterLane } from './jupiter';

/**
 * SWAP ROUTER (Engine II, 7 Dec 2026)
 *
 * Every swap Hermes builds (SOL into a staking token, a staking token back to SOL, one staking token into another for
 * Reroute) and every swap quote it takes (exit costs, the Safety Score's exit, the price impact curves) comes from
 * Jupiter's Swap API V2 `/build`. Jupiter's router returns the swap's instructions and Hermes puts the transaction
 * together itself, so Hermes:
 * - makes the user the fee payer and the only signer, and checks it on the finished transaction
 * - simulates it before the wallet sees it, and sets the compute limit from that simulation
 * - caps the priority fee at 0.001 SOL (the SOL hold-back counts on that cap)
 * - takes Jupiter's real-time slippage estimate, never looser than 0.5% (the fixed figure Hermes used before)
 *
 * Why not `/order`, Jupiter's meta-aggregator (its router, DFlow, OKX and JupiterZ): measured on 7 Dec for all ten
 * staking tokens, in and out at 1 and 10 SOL, with JupiterZ excluded, it picked Jupiter's own router every time and
 * returned the same amount as `/build`. Its transactions are made for Jupiter's `/execute`, which sends them itself,
 * and by default it reaches JupiterZ, whose market maker signs too: the owner's rule keeps the user the only signer.
 */

const MAX_SLIPPAGE_BPS = 50;
const FIXED_SLIPPAGE_BPS = 50;
const MAX_PRIORITY_FEE_LAMPORTS = 1_000_000; // 0.001 SOL
const MAX_COMPUTE_UNITS = 1_400_000;
// A quote with no wallet still needs a taker on /build. The system program's address stands in: nothing is built for it.
const QUOTE_TAKER = '11111111111111111111111111111111';

const clients: Record<JupiterLane, ReturnType<typeof createJupiterClient>> = {
  user: createJupiterClient('swap/v2', { lane: 'user' }),
  background: createJupiterClient('swap/v2', { lane: 'background' }),
};

interface JupiterInstruction {
  programId: string;
  accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[];
  data: string; // base64
}

interface BuildResponse {
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string;
  slippageBps: number;
  priceImpactPct: string; // a ratio: "0.001" is 0.1%
  routePlan?: { percent?: number; swapInfo?: { label?: string } }[];
  computeBudgetInstructions?: JupiterInstruction[];
  setupInstructions?: JupiterInstruction[];
  swapInstruction: JupiterInstruction;
  cleanupInstruction?: JupiterInstruction | null;
  otherInstructions?: JupiterInstruction[];
  tipInstruction?: JupiterInstruction | null;
  addressesByLookupTableAddress?: Record<string, string[]> | null;
  blockhashWithMetadata: { blockhash: number[]; lastValidBlockHeight: number };
}

export interface SwapQuote {
  inputMint: string;
  outputMint: string;
  taker: string | null; // the wallet the instructions were built for, null for a quote alone
  inAmount: bigint;
  outAmount: bigint;
  minOutAmount: bigint; // after slippage
  slippageBps: number;
  priceImpactPct: number; // in percent
  routeLabels: string[];
  build: BuildResponse;
}

export interface BuiltSwap {
  transaction: string; // base64, unsigned
  lastValidBlockHeight: number;
  prioritizationFeeLamports: number;
}

/**
 * Quote a swap of `amount` (base units). With a taker, the quote carries the instructions to build it for that wallet.
 * `slippage: 'rtse'` takes Jupiter's real-time estimate, capped at 0.5%.
 */
export async function quoteSwap(
  inputMint: string,
  outputMint: string,
  amount: bigint,
  options: { taker?: string; lane?: JupiterLane; slippage?: 'rtse' | 'fixed' } = {}
): Promise<SwapQuote> {
  const lane = options.lane ?? 'user';
  const params = {
    inputMint,
    outputMint,
    amount: amount.toString(),
    taker: options.taker ?? QUOTE_TAKER,
    computeUnitPricePercentile: 'high',
  };
  let { data } = await clients[lane].get<BuildResponse>('/build', {
    params: { ...params, slippageBps: options.slippage === 'rtse' ? 'rtse' : FIXED_SLIPPAGE_BPS },
  });
  // The estimate looser than Hermes allows: build again at the cap
  if (options.slippage === 'rtse' && Number(data?.slippageBps) > MAX_SLIPPAGE_BPS) {
    ({ data } = await clients[lane].get<BuildResponse>('/build', { params: { ...params, slippageBps: MAX_SLIPPAGE_BPS } }));
  }
  if (!data?.outAmount || !data.swapInstruction) throw new DepositError('Jupiter returned no route for this swap. Try again shortly.', 502);
  return {
    inputMint,
    outputMint,
    taker: options.taker ?? null,
    inAmount: BigInt(data.inAmount),
    outAmount: BigInt(data.outAmount),
    minOutAmount: BigInt(data.otherAmountThreshold),
    slippageBps: Number(data.slippageBps),
    priceImpactPct: Math.abs(Number(data.priceImpactPct)) * 100,
    routeLabels: (data.routePlan || []).map((step) => step.swapInfo?.label).filter((label): label is string => !!label),
    build: data,
  };
}

function toInstruction(ix: JupiterInstruction): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(ix.programId),
    keys: ix.accounts.map((account) => ({ pubkey: new PublicKey(account.pubkey), isSigner: account.isSigner, isWritable: account.isWritable })),
    data: Buffer.from(ix.data, 'base64'),
  });
}

// Jupiter's compute unit price (micro-lamports), from its SetComputeUnitPrice instruction
function unitPrice(instructions: JupiterInstruction[] = []): number {
  for (const ix of instructions) {
    const data = Buffer.from(ix.data, 'base64');
    if (ix.programId === ComputeBudgetProgram.programId.toBase58() && data[0] === 3 && data.length >= 9) {
      return Number(data.readBigUInt64LE(1));
    }
  }
  return 0;
}

/**
 * Put a quoted swap together for its taker: compute budget, Jupiter's setup, swap and cleanup instructions, the user
 * paying and signing alone. Simulated before it is returned. `after` adds Hermes's own instructions at the end (closing
 * a token account the swap emptied), checked by the same simulation.
 */
export async function buildSwap(
  quote: SwapQuote,
  connection: Connection,
  describe: (logs: string[]) => string,
  extra: { after?: TransactionInstruction[] } = {}
): Promise<BuiltSwap> {
  if (!quote.taker) throw new Error('a swap is built only from a quote with its taker');
  const user = new PublicKey(quote.taker);
  const build = quote.build;
  const body = [
    ...(build.setupInstructions ?? []),
    build.swapInstruction,
    ...(build.cleanupInstruction ? [build.cleanupInstruction] : []),
    ...(build.otherInstructions ?? []),
  ]
    .map(toInstruction)
    .concat(extra.after ?? []);
  const tables = Object.entries(build.addressesByLookupTableAddress ?? {}).map(
    ([key, addresses]) =>
      new AddressLookupTableAccount({
        key: new PublicKey(key),
        state: {
          addresses: addresses.map((address) => new PublicKey(address)),
          deactivationSlot: BigInt('18446744073709551615'),
          lastExtendedSlot: 0,
          lastExtendedSlotStartIndex: 0,
        },
      })
  );
  const recentBlockhash = bs58.encode(Uint8Array.from(build.blockhashWithMetadata.blockhash));
  const price = unitPrice(build.computeBudgetInstructions);

  const assemble = (limit: number, microLamports: number) => {
    const message = new TransactionMessage({
      payerKey: user,
      recentBlockhash,
      instructions: [
        ComputeBudgetProgram.setComputeUnitLimit({ units: limit }),
        ...(microLamports > 0 ? [ComputeBudgetProgram.setComputeUnitPrice({ microLamports })] : []),
        ...body,
      ],
    }).compileToV0Message(tables);
    return new VersionedTransaction(message);
  };

  // Simulate with room to spare, then set the limit from what the swap used
  const trial = assemble(MAX_COMPUTE_UNITS, price);
  const simulation = await connection.simulateTransaction(trial, { sigVerify: false, replaceRecentBlockhash: true });
  if (simulation.value.err) {
    const logs = simulation.value.logs ?? [];
    logger.warn(`Swap failed simulation (${quote.inputMint} -> ${quote.outputMint}): ${JSON.stringify({ err: simulation.value.err, logs: logs.slice(-4) })}`);
    throw new SimulationError(describe(logs.concat(JSON.stringify(simulation.value.err))), 422);
  }
  const used = simulation.value.unitsConsumed ?? MAX_COMPUTE_UNITS;
  const limit = Math.min(MAX_COMPUTE_UNITS, Math.ceil(used * 1.2) + 2_000);
  const microLamports = Math.min(price, Math.floor((MAX_PRIORITY_FEE_LAMPORTS * 1_000_000) / limit));
  const transaction = assemble(limit, microLamports);

  let serialized: Buffer;
  try {
    serialized = Buffer.from(transaction.serialize());
  } catch {
    throw new DepositError('This swap route is too large for one transaction. Try again shortly or try a smaller amount.', 502);
  }
  // Hermes put it together, so this holds by construction. Checked anyway: the wallet signs it.
  assertUserOnlySigner(serialized.toString('base64'), user.toBase58());

  return {
    transaction: serialized.toString('base64'),
    lastValidBlockHeight: build.blockhashWithMetadata.lastValidBlockHeight,
    prioritizationFeeLamports: Math.ceil((microLamports * limit) / 1_000_000),
  };
}

// A transaction the user signs must need the user's signature and no one else's
export function assertUserOnlySigner(transaction: string | undefined, userPublicKey: string): void {
  if (!transaction) throw new DepositError('The swap provider is unavailable. Try again shortly.', 503);
  let parsed: VersionedTransaction;
  try {
    parsed = VersionedTransaction.deserialize(Buffer.from(transaction, 'base64'));
  } catch {
    throw new DepositError('The swap provider returned an unreadable transaction. Try again shortly.', 502);
  }
  const user = new PublicKey(userPublicKey);
  if (parsed.message.header.numRequiredSignatures !== 1 || !parsed.message.staticAccountKeys[0].equals(user)) {
    logger.warn(`Swap for ${userPublicKey} had unexpected signers`);
    throw new DepositError('The swap provider returned an unexpected transaction. Try again shortly.', 502);
  }
}
