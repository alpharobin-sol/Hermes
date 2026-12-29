import { Connection, PublicKey } from '@solana/web3.js';
import { TOKENS } from '../registry/routes';

/**
 * Pyth's USD prices, read from Pyth's price accounts on Solana (the Pyth Solana Receiver's PriceUpdateV2, the
 * sponsored feeds Pyth keeps updated), never from a web API. One batched read for every feed, kept 20 seconds.
 *
 * PriceUpdateV2: 8 bytes discriminator, write authority (32), verification level (1 byte Full, or 2 Partial),
 * then the feed id (32), price i64, conf u64, exponent i32, publish time i64.
 */

// Mint → Pyth's sponsored price account (checked 29 Dec 2026: each updated within the minute)
const FEEDS: Record<string, string> = {
  [TOKENS.SOL.mint]: '7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE', // SOL/USD
  [TOKENS.USDC.mint]: 'Dpw1EAVrSB1ibxiDQyTAW6Zip3J4Btk2x4SgApQCeFbX', // USDC/USD
  [TOKENS.USDT.mint]: 'HT2PLQBcG5EiCcNSaMHAjSgd9F98ecpATbk4Sk5oYuM', // USDT/USD
  [TOKENS.JupUSD.mint]: 'AqSwMCZYnEdnGoFCSLtWVnWf4xyCJuePcztmYWq8SBwp', // JUPUSD/USD
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: 'AxaxyeDT8JnWERSaTKvFXvPKkEdxnamKSqpWbsSjYg1g', // JITOSOL/USD
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: '5CKzb9j4ChgLUt8Gfm5CNGLN6khXKiqMbnGAW4cgXgxK', // MSOL/USD
  '5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm': 'Ceg5oePJv1a6RR541qKeQaTepvERA3i8SvyueX9tT8Sq', // INF/USD
};
const RECEIVER = 'rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ';
const MAX_AGE_S = 120; // an older price is left to Jupiter
const MAX_CONF = 0.01; // so is one whose confidence band is over 1% of it

export interface PythPrice {
  usd: number;
  conf: number; // the band, in USD
  publishedAt: number; // ms
}

let rpc: Connection | null = null;
const conn = () =>
  (rpc ??= new Connection(
    process.env.SOLANA_WATCH_RPC_URL || process.env.SOLANA_GPA_RPC_URL || 'https://api.mainnet-beta.solana.com',
    'confirmed'
  ));

let book: { at: number; prices: Map<string, PythPrice> } | null = null;
let reading: Promise<Map<string, PythPrice>> | null = null;

export const pythMints = (): string[] => Object.keys(FEEDS);

/** The parsed price in a PriceUpdateV2 account, or null when the data isn't one */
export function parsePriceUpdate(data: Buffer): PythPrice | null {
  if (data.length < 101) return null;
  const level = data[40];
  const at = 41 + (level === 0 ? 1 : 0) + 32;
  if (data.length < at + 28) return null;
  const exp = data.readInt32LE(at + 16);
  const usd = Number(data.readBigInt64LE(at)) * 10 ** exp;
  const conf = Number(data.readBigUInt64LE(at + 8)) * 10 ** exp;
  const publishedAt = Number(data.readBigInt64LE(at + 20)) * 1000;
  return usd > 0 && Number.isFinite(usd) ? { usd, conf, publishedAt } : null;
}

async function readAll(): Promise<Map<string, PythPrice>> {
  const mints = Object.keys(FEEDS);
  const infos = await conn().getMultipleAccountsInfo(mints.map((m) => new PublicKey(FEEDS[m])));
  const prices = new Map<string, PythPrice>();
  infos.forEach((info, i) => {
    if (!info || info.owner.toBase58() !== RECEIVER) return;
    const price = parsePriceUpdate(info.data as Buffer);
    if (price) prices.set(mints[i], price);
  });
  book = { at: Date.now(), prices };
  return prices;
}

/** Pyth's USD price for each mint that has a fresh, tight one */
export async function pythPrices(mints: string[]): Promise<Map<string, PythPrice>> {
  const wanted = mints.filter((m) => FEEDS[m]);
  const out = new Map<string, PythPrice>();
  if (!wanted.length) return out;
  let prices = book && Date.now() - book.at < 20_000 ? book.prices : null;
  if (!prices) {
    reading ??= readAll().finally(() => (reading = null));
    prices = await reading.catch(() => book?.prices ?? new Map<string, PythPrice>());
  }
  for (const mint of wanted) {
    const p = prices.get(mint);
    if (p && Date.now() - p.publishedAt < MAX_AGE_S * 1000 && p.conf / p.usd <= MAX_CONF) out.set(mint, p);
  }
  return out;
}
