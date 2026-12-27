import axios from 'axios';
import bs58 from 'bs58';
import { PublicKey } from '@solana/web3.js';
import { logger } from '../utils/logger';
import { connection } from './rates';

/**
 * DFLOW, A SECOND SWAP ROUTER (owner's ask, 27 Dec 2026: "Start with DFlow and OKX")
 *
 * Every swap a wallet will sign is quoted on Jupiter's router and on DFlow's at the same slippage, and Hermes builds
 * whichever pays out more (a tie stays with Jupiter). DFlow's own Trading API (`/quote`, `/swap-instructions`) returns
 * the swap's instructions in the same shape as Jupiter's, so Hermes still puts the transaction together itself: the user
 * the fee payer and only signer, simulated, the compute budget set from the simulation, the priority fee capped, the
 * Jito tip and DontFront marker last (services/swap.ts). DFlow's market makers never sign: its routes here are AMMs and
 * order books (Manifest, Whirlpools, Raydium, Meteora, BisonFi and more).
 *
 * Measured on 27 Dec against Jupiter at the same moment (24 quotes): staking tokens tied to the unit; SOL to USDC
 * DFlow paid 0.02 to 1.8 bps more at 1 to 50 SOL; USDC to SOL and USDC to JitoSOL went either way by under 0.5 bps.
 *
 * `DFLOW_API_KEY` uses DFlow's production endpoint; without it, its public dev endpoint (rate-limited).
 * `DFLOW_ROUTING=off` turns it off. Any failure, slow answer or 429 leaves the swap on Jupiter.
 */

const KEY = process.env.DFLOW_API_KEY?.trim() || '';
const BASE = process.env.DFLOW_API_URL?.trim() || (KEY ? 'https://quote-api.dflow.net' : 'https://dev-quote-api.dflow.net');
const TIMEOUT_MS = 3_000;
let pausedUntil = 0;

export function dflowOn(): boolean {
  return process.env.DFLOW_ROUTING !== 'off' && Date.now() >= pausedUntil;
}

interface DflowInstruction {
  programId: string;
  accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[];
  data: string;
}

interface DflowQuote {
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string;
  slippageBps: number;
  priceImpactPct: string;
  routePlan?: { venue?: string }[];
}

interface DflowInstructions {
  computeBudgetInstructions?: DflowInstruction[];
  setupInstructions?: DflowInstruction[];
  swapInstruction: DflowInstruction;
  cleanupInstructions?: DflowInstruction[];
  otherInstructions?: DflowInstruction[];
  addressLookupTableAddresses?: string[];
  blockhashWithMetadata: { blockhash: string; lastValidBlockHeight: number };
}

// The same shape services/swap.ts reads from Jupiter's /build
export interface DflowBuild {
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string;
  slippageBps: number;
  priceImpactPct: string;
  routePlan: { swapInfo: { label: string } }[];
  computeBudgetInstructions: DflowInstruction[];
  setupInstructions: DflowInstruction[];
  swapInstruction: DflowInstruction;
  cleanupInstruction: DflowInstruction | null;
  otherInstructions: DflowInstruction[];
  addressesByLookupTableAddress: Record<string, string[]>;
  blockhashWithMetadata: { blockhash: number[]; lastValidBlockHeight: number };
}

const http = axios.create({ baseURL: BASE, timeout: TIMEOUT_MS, headers: KEY ? { 'x-api-key': KEY } : {} });

async function lookupTables(addresses: string[]): Promise<Record<string, string[]>> {
  if (addresses.length === 0) return {};
  const infos = await Promise.all(addresses.map((address) => connection.getAddressLookupTable(new PublicKey(address))));
  const tables: Record<string, string[]> = {};
  infos.forEach((info, i) => {
    if (!info.value) throw new Error(`lookup table ${addresses[i]} not found`);
    tables[addresses[i]] = info.value.state.addresses.map((key) => key.toBase58());
  });
  return tables;
}

/**
 * What DFlow's router pays out for a swap, quote only: asked at the same time as Jupiter's build, so it adds no wait.
 * Its instructions are fetched (dflowBuild) only when it pays more. Null on any failure.
 */
export async function dflowOut(inputMint: string, outputMint: string, amount: bigint): Promise<bigint | null> {
  if (!dflowOn()) return null;
  try {
    const { data } = await http.get<DflowQuote>('/quote', { params: { inputMint, outputMint, amount: amount.toString(), slippageBps: 50 } });
    return data?.outAmount ? BigInt(data.outAmount) : null;
  } catch (error) {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    if (status === 429) pausedUntil = Date.now() + 60_000;
    return null;
  }
}

/**
 * DFlow's route for a wallet's swap at the given slippage, with its instructions, or null (no route, DFlow off, slow or
 * refusing). `priorityLevel` follows Hermes's own fee level (Engine IV); the fee is capped again when the swap is built.
 */
export async function dflowBuild(
  inputMint: string,
  outputMint: string,
  amount: bigint,
  taker: string,
  slippageBps: number,
  priorityLevel: string,
  maxLamports: number
): Promise<DflowBuild | null> {
  if (!dflowOn()) return null;
  try {
    const { data: quote } = await http.get<DflowQuote>('/quote', {
      params: { inputMint, outputMint, amount: amount.toString(), slippageBps },
    });
    if (!quote?.outAmount) return null;
    const { data: ix } = await http.post<DflowInstructions>('/swap-instructions', {
      userPublicKey: taker,
      quoteResponse: quote,
      dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: { priorityLevelWithMaxLamports: { priorityLevel: priorityLevel === 'veryHigh' ? 'veryHigh' : 'high', maxLamports } },
    });
    if (!ix?.swapInstruction || !ix.blockhashWithMetadata?.blockhash) return null;
    const cleanup = ix.cleanupInstructions ?? [];
    return {
      inAmount: quote.inAmount,
      outAmount: quote.outAmount,
      otherAmountThreshold: quote.otherAmountThreshold,
      slippageBps: Number(quote.slippageBps),
      priceImpactPct: quote.priceImpactPct ?? '0',
      // The router first, so the review reads "DFlow via Manifest" and fills count DFlow's paths apart
      routePlan: ['DFlow', ...(quote.routePlan ?? []).map((step) => step.venue).filter((v): v is string => !!v)].map((label) => ({ swapInfo: { label } })),
      computeBudgetInstructions: ix.computeBudgetInstructions ?? [],
      setupInstructions: ix.setupInstructions ?? [],
      swapInstruction: ix.swapInstruction,
      cleanupInstruction: cleanup[0] ?? null,
      otherInstructions: [...cleanup.slice(1), ...(ix.otherInstructions ?? [])],
      addressesByLookupTableAddress: await lookupTables(ix.addressLookupTableAddresses ?? []),
      blockhashWithMetadata: {
        blockhash: Array.from(bs58.decode(ix.blockhashWithMetadata.blockhash)),
        lastValidBlockHeight: ix.blockhashWithMetadata.lastValidBlockHeight,
      },
    };
  } catch (error) {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    if (status === 429) pausedUntil = Date.now() + 60_000;
    logger.warn(`DFlow quote failed (${inputMint} -> ${outputMint}): ${status ?? (error as Error).message}`);
    return null;
  }
}
