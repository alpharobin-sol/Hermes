import { Connection, PublicKey } from '@solana/web3.js';
import { logger } from '../utils/logger';
import { ROUTES, TOKENS } from '../registry/routes';
import { jupiterPrices } from './jupiter-prices';
import { pythPrices } from './pyth';

/**
 * A token's DEX pools read from the chain itself: which pools exist (a program-wide search of each DEX for pools
 * holding the token against SOL, USDC or USDT, once a day), and what each holds and prices the token at (the pool's
 * own account and its vaults, every few minutes). Volume isn't kept on chain, so it isn't read here.
 *
 * Layouts are each DEX's published program accounts, checked against live pools on 29 Dec 2026:
 * Orca Whirlpool, Raydium CLMM and CPMM, Meteora DLMM, DAMM v1 (dynamic AMM) and DAMM v2 (cp-amm).
 */

const WSOL = TOKENS.SOL.mint;
const USDC = TOKENS.USDC.mint;
const USDT = TOKENS.USDT.mint;

type Price =
  | { kind: 'sqrt'; at: number } // u128 Q64.64 square root of B per A, in raw units
  | { kind: 'bin'; active: number; step: number } // Meteora DLMM: (1 + step / 10,000) ^ active, Y per X in raw units
  | { kind: 'reserves' } // constant product: the vaults' ratio
  | { kind: 'none' }; // a curve the vaults alone don't price (DAMM v1's stable pools)

interface Dex {
  id: string; // shown through dexName: "Orca", "Raydium CLMM"
  program: string;
  size: number;
  mintA: number;
  mintB: number;
  vaultA: number;
  vaultB: number;
  price: Price;
  meteoraVaults?: boolean; // DAMM v1: the vaults are Meteora vaults, the pool holds their LP tokens
}

const DEXES: Dex[] = [
  { id: 'orca', program: 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc', size: 653, mintA: 101, mintB: 181, vaultA: 133, vaultB: 213, price: { kind: 'sqrt', at: 65 } },
  { id: 'raydium-clmm', program: 'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK', size: 1544, mintA: 73, mintB: 105, vaultA: 137, vaultB: 169, price: { kind: 'sqrt', at: 253 } },
  { id: 'raydium-cpmm', program: 'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C', size: 637, mintA: 168, mintB: 200, vaultA: 72, vaultB: 104, price: { kind: 'reserves' } },
  { id: 'meteora-dlmm', program: 'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo', size: 904, mintA: 88, mintB: 120, vaultA: 152, vaultB: 184, price: { kind: 'bin', active: 76, step: 80 } },
  { id: 'meteora-damm-v2', program: 'cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG', size: 1112, mintA: 168, mintB: 200, vaultA: 232, vaultB: 264, price: { kind: 'sqrt', at: 456 } },
  // DAMM v1: vaults at 104 and 136 are Meteora vault accounts; the pool's LP in each at 168 and 200
  { id: 'meteora', program: 'Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB', size: 944, mintA: 40, mintB: 72, vaultA: 104, vaultB: 136, price: { kind: 'none' }, meteoraVaults: true },
];

export interface ChainPool {
  address: string;
  dex: string;
  mintA: string;
  mintB: string;
  amountA: number; // in whole tokens
  amountB: number;
  priceBPerA: number | null; // whole tokens of B for one of A
}

// Program-wide searches need an RPC that answers them (Helius, Solana's public RPC); reads take 100 accounts a call
const rpc = (() => {
  let c: Connection | null = null;
  return () =>
    (c ??= new Connection(
      process.env.SOLANA_GPA_RPC_URL || process.env.PROJECT0_GPA_RPC_URL || process.env.SOLANA_HISTORY_RPC_URL || 'https://api.mainnet-beta.solana.com',
      'confirmed'
    ));
})();

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const key = (data: Buffer, at: number) => new PublicKey(data.subarray(at, at + 32)).toBase58();

const found = new Map<string, { at: number; pools: { address: string; dex: Dex }[] }>();
const finding = new Map<string, Promise<{ address: string; dex: Dex }[]>>();
const FIND_MS = 24 * 3600_000;

/** Every pool of the six DEXes holding `mint` against SOL, USDC or USDT, searched once a day */
async function findPools(mint: string): Promise<{ address: string; dex: Dex }[]> {
  const hit = found.get(mint);
  if (hit && Date.now() - hit.at < FIND_MS) return hit.pools;
  const running = finding.get(mint);
  if (running) return running;
  const task = (async () => {
    const others = [WSOL, USDC, USDT].filter((other) => other !== mint);
    const pools: { address: string; dex: Dex }[] = [];
    let failed = 0;
    for (const dex of DEXES) {
      for (const other of others) {
        for (const [a, b] of [[mint, other], [other, mint]]) {
          try {
            const accounts = await rpc().getProgramAccounts(new PublicKey(dex.program), {
              dataSlice: { offset: 0, length: 0 },
              filters: [{ dataSize: dex.size }, { memcmp: { offset: dex.mintA, bytes: a } }, { memcmp: { offset: dex.mintB, bytes: b } }],
            });
            for (const account of accounts) pools.push({ address: account.pubkey.toBase58(), dex });
          } catch (error) {
            failed++;
            logger.warn(`Pool search on ${dex.id} failed: ${error instanceof Error ? error.message : String(error)}`);
          }
          await pause(150);
        }
      }
    }
    // A search with any part refused keeps what an earlier full search found, if it found more
    if (failed && hit && hit.pools.length > pools.length) {
      found.set(mint, { at: Date.now() - FIND_MS + 3600_000, pools: hit.pools }); // try again in an hour
      return hit.pools;
    }
    if (failed && !pools.length) throw new Error(`Pool search for ${mint} failed`);
    found.set(mint, { at: failed ? Date.now() - FIND_MS + 3600_000 : Date.now(), pools });
    return pools;
  })().finally(() => finding.delete(mint));
  finding.set(mint, task);
  return task;
}

async function accounts(addresses: string[]): Promise<Map<string, Buffer>> {
  const unique = [...new Set(addresses)];
  const out = new Map<string, Buffer>();
  for (let i = 0; i < unique.length; i += 100) {
    const slice = unique.slice(i, i + 100);
    const infos = await rpc().getMultipleAccountsInfo(slice.map((a) => new PublicKey(a)));
    infos.forEach((info, j) => {
      if (info) out.set(slice[j], info.data as Buffer);
    });
  }
  return out;
}

const u64 = (data: Buffer | undefined, at: number) => (data && data.length >= at + 8 ? Number(data.readBigUInt64LE(at)) : 0);
const u128 = (data: Buffer, at: number) => Number(data.readBigUInt64LE(at + 8)) * 2 ** 64 + Number(data.readBigUInt64LE(at));

const read = new Map<string, { at: number; pools: ChainPool[] }>();
const READ_MS = 3 * 60_000;

/** What each of a token's pools holds and prices it at, read from the chain (kept 3 minutes) */
export async function chainPools(mint: string): Promise<ChainPool[]> {
  const hit = read.get(mint);
  if (hit && Date.now() - hit.at < READ_MS) return hit.pools;
  try {
    const listed = await findPools(mint);
    const poolData = await accounts(listed.map((p) => p.address));
    const parts: { address: string; dex: Dex; data: Buffer; mintA: string; mintB: string; vaultA: string; vaultB: string }[] = [];
    for (const { address, dex } of listed) {
      const data = poolData.get(address);
      if (!data || data.length < dex.size) continue;
      parts.push({ address, dex, data, mintA: key(data, dex.mintA), mintB: key(data, dex.mintB), vaultA: key(data, dex.vaultA), vaultB: key(data, dex.vaultB) });
    }
    const mints = [...new Set(parts.flatMap((p) => [p.mintA, p.mintB]))];
    const second = await accounts([...parts.flatMap((p) => [p.vaultA, p.vaultB]), ...mints]);
    // DAMM v1: a Meteora vault's total (u64 at 11) and its LP mint (at 115), whose supply (u64 at 36) the pool's LP is a share of
    const lpMints = parts.filter((p) => p.dex.meteoraVaults).flatMap((p) => [p.vaultA, p.vaultB].map((v) => second.get(v)).filter(Boolean).map((v) => key(v as Buffer, 115)));
    const lpPools = parts.filter((p) => p.dex.meteoraVaults).flatMap((p) => [key(p.data, 168), key(p.data, 200)]);
    const third = lpMints.length ? await accounts([...lpMints, ...lpPools]) : new Map<string, Buffer>();
    const decimals = (m: string) => second.get(m)?.[44] ?? null;

    const pools: ChainPool[] = [];
    for (const p of parts) {
      const decA = decimals(p.mintA);
      const decB = decimals(p.mintB);
      if (decA === null || decB === null) continue;
      let rawA: number;
      let rawB: number;
      if (p.dex.meteoraVaults) {
        const share = (vault: string, lpAccount: string) => {
          const v = second.get(vault);
          if (!v) return 0;
          const supply = u64(third.get(key(v, 115)), 36);
          return supply ? (u64(third.get(lpAccount), 64) / supply) * u64(v, 11) : 0;
        };
        rawA = share(p.vaultA, key(p.data, 168));
        rawB = share(p.vaultB, key(p.data, 200));
      } else {
        rawA = u64(second.get(p.vaultA), 64);
        rawB = u64(second.get(p.vaultB), 64);
      }
      const amountA = rawA / 10 ** decA;
      const amountB = rawB / 10 ** decB;
      let priceBPerA: number | null = null;
      const price = p.dex.price;
      if (price.kind === 'sqrt') priceBPerA = (u128(p.data, price.at) / 2 ** 64) ** 2 * 10 ** (decA - decB);
      else if (price.kind === 'bin') priceBPerA = (1 + p.data.readUInt16LE(price.step) / 10_000) ** p.data.readInt32LE(price.active) * 10 ** (decA - decB);
      else if (price.kind === 'reserves' && amountA > 0) priceBPerA = amountB / amountA;
      if (priceBPerA !== null && !(priceBPerA > 0 && Number.isFinite(priceBPerA))) priceBPerA = null;
      pools.push({ address: p.address, dex: p.dex.id, mintA: p.mintA, mintB: p.mintB, amountA, amountB, priceBPerA });
    }
    read.set(mint, { at: Date.now(), pools });
    return pools;
  } catch (error) {
    if (hit) return hit.pools;
    throw error;
  }
}

const SYMBOLS: Record<string, string> = Object.fromEntries([
  ...Object.values(TOKENS).map((t) => [t.mint, t.symbol]),
  ...ROUTES.flatMap((r) => (r.receipt ? [[r.receipt.mint, r.receipt.symbol]] : [])),
]);
export const symbolOf = (mint: string): string | null => SYMBOLS[mint] ?? null;

/** USD prices for the mints: Pyth's on chain where it has one, else Jupiter's shared price read */
export async function usdOf(mints: string[]): Promise<Map<string, number>> {
  const [book, pyth] = await Promise.all([
    jupiterPrices(mints).catch(() => ({}) as Record<string, Record<string, unknown>>),
    pythPrices(mints).catch(() => new Map<string, { usd: number }>()),
  ]);
  const out = new Map<string, number>();
  for (const mint of mints) {
    const usd = pyth.get(mint)?.usd ?? Number(book[mint]?.usdPrice);
    if (usd > 0) out.set(mint, usd);
  }
  return out;
}
