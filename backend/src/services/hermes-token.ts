import { Connection, PublicKey } from '@solana/web3.js';
import { cached } from './cache';
import { connection, http } from './rates';
import { burnHistory, burnWallet } from '../admin/burn';
import { HERMES_MINT } from './hermes-mint';

export { HERMES_MINT };

/**
 * $HERMES, HERMES'S TOKEN ON SOLANA (the site's /token page, owner's ask on 14 Dec 2026: "Build the /token page like
 * Gloam's")
 * Everything on the page is read live, each from its own source, and a part whose source fails is left out:
 * - the mint, on chain: supply, decimals, and whether anyone can mint more or freeze a holder's tokens (10 minutes)
 * - the market, from Jupiter's token API (keyless lite-api): price, market cap, holders, the day's moves (a minute)
 * - where it trades, from DEX Screener's public list (2 minutes)
 * - who holds it, on chain: every token account for the mint in one getProgramAccounts call, owners merged, pools named
 *   by their program's authority (10 minutes)
 * - burns, from the burn wallet's own record (admin/burn.ts), when BURN_WALLET is set
 * Public data only: no wallet of a visitor, nothing stored. Never in /v1.
 */

const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

// The programs whose authority holds a pool's tokens: Bags launches on Meteora's Dynamic Bonding Curve and graduates to
// a Meteora DAMM v2 pool. Each is the PDA ["pool_authority"] under its program (checked on 14 Dec 2026).
const POOL_AUTHORITIES: Record<string, { kind: TokenHolderKind; name: string }> = {
  FhVo3mqL8PW5pH5U2CN4XE33DokiyZnUwuGpH2hmHLuM: { kind: 'launch-pool', name: 'Bags launch pool' },
  HLnpSz9h2S4hiLQ43rnSD9XkcUThA7B8hQMKmDaiTLcC: { kind: 'pool', name: 'Meteora pool' },
};

export interface TokenChainFacts {
  program: 'token' | 'token-2022';
  decimals: number;
  supply: number; // tokens
  supplyRaw: string;
  mintAuthority: string | null; // null: no one can mint more
  freezeAuthority: string | null; // null: no one can freeze a holder's tokens
  readAt: string;
}

export interface TokenMarket {
  source: 'Jupiter';
  name: string;
  symbol: string;
  priceUsd: number | null;
  marketCapUsd: number | null;
  liquidityUsd: number | null;
  holders: number | null;
  change24h: number | null; // a share: 0.138 is 13.8% up
  volume24hUsd: number | null;
  buys24h: number | null;
  sells24h: number | null;
  launchpad: string | null; // Jupiter's name for it, e.g. "bags.fun"
  launchedAt: string | null; // when its first pool opened
  graduatedAt: string | null; // when it left the launch curve for an open pool, null while still on the curve
  readAt: string;
}

export interface TokenPool {
  dex: string; // DEX Screener's id, e.g. "bags", "meteora"
  address: string;
  url: string;
  quote: string; // the other token's symbol
  priceUsd: number | null;
  liquidityUsd: number | null; // null on a launch curve, which DEX Screener doesn't size
  volume24hUsd: number | null;
  openedAt: string | null;
}

export type TokenHolderKind = 'launch-pool' | 'pool' | 'program' | 'burn' | 'wallet';

export interface TokenHolder {
  rank: number;
  owner: string;
  kind: TokenHolderKind;
  name: string | null; // a pool's name, or Hermes's burn wallet
  amount: number;
  share: number; // of the supply, 0.12 = 12%
}

export interface TokenHolders {
  count: number; // owners holding any
  inPools: number; // share of the supply in pools and on the launch curve
  top: TokenHolder[];
  readAt: string;
}

export interface TokenBurn {
  signature: string;
  at: string | null;
  amount: number;
}

export interface TokenBurns {
  wallet: string;
  total: number;
  records: TokenBurn[];
}

export interface HermesToken {
  mint: string;
  chain: TokenChainFacts | null;
  market: TokenMarket | null;
  pools: TokenPool[] | null;
  holders: TokenHolders | null;
  burns: TokenBurns | null;
}

const num = (value: unknown): number | null => {
  const n = Number(value);
  return value !== null && value !== undefined && value !== '' && Number.isFinite(n) ? n : null;
};
const positive = (value: unknown): number | null => {
  const n = num(value);
  return n !== null && n > 0 ? n : null;
};
const isoOrNull = (value: unknown): string | null => {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const at = new Date(value);
  return Number.isFinite(at.getTime()) ? at.toISOString() : null;
};

// ---------- The mint, on chain ----------

const mintFacts = cached<TokenChainFacts>(
  '$HERMES mint',
  async () => {
    const info = await connection.getParsedAccountInfo(new PublicKey(HERMES_MINT), 'confirmed');
    const account = info.value;
    const parsed = (account?.data as any)?.parsed;
    if (!account || parsed?.type !== 'mint') throw new Error('The $HERMES mint did not read as a mint');
    const owner = account.owner.toBase58();
    if (owner !== TOKEN_PROGRAM && owner !== TOKEN_2022_PROGRAM) throw new Error(`The $HERMES mint is owned by ${owner}`);
    const decimals = Number(parsed.info.decimals);
    const supplyRaw = String(parsed.info.supply);
    return {
      program: owner === TOKEN_PROGRAM ? 'token' : 'token-2022',
      decimals,
      supply: Number(BigInt(supplyRaw)) / 10 ** decimals,
      supplyRaw,
      mintAuthority: parsed.info.mintAuthority ?? null,
      freezeAuthority: parsed.info.freezeAuthority ?? null,
      readAt: new Date().toISOString(),
    };
  },
  { ttlMs: 10 * 60_000, maxStaleMs: 24 * 60 * 60_000, retryAfterMs: 60_000 }
);

// ---------- The market, from Jupiter ----------

const market = cached<TokenMarket>(
  '$HERMES market (Jupiter)',
  async () => {
    const response = await http.get('https://lite-api.jup.ag/tokens/v2/search', { params: { query: HERMES_MINT }, timeout: 10_000 });
    const token = (Array.isArray(response.data) ? response.data : []).find((entry: { id?: string }) => entry?.id === HERMES_MINT);
    if (!token) throw new Error('Jupiter did not list $HERMES');
    const price = positive(token.usdPrice);
    const day = token.stats24h ?? {};
    const buyVolume = num(day.buyVolume);
    const sellVolume = num(day.sellVolume);
    const change = num(day.priceChange);
    return {
      source: 'Jupiter',
      name: String(token.name || 'Hermes').trim(),
      symbol: String(token.symbol || 'HERMES').trim(),
      priceUsd: price,
      // A market cap only beside a price, so it never reads from an old one
      marketCapUsd: price ? positive(token.mcap ?? token.fdv) : null,
      liquidityUsd: positive(token.liquidity),
      holders: positive(token.holderCount),
      change24h: change === null ? null : change / 100,
      volume24hUsd: buyVolume === null && sellVolume === null ? null : (buyVolume ?? 0) + (sellVolume ?? 0),
      buys24h: num(day.numBuys),
      sells24h: num(day.numSells),
      launchpad: typeof token.launchpad === 'string' && token.launchpad ? token.launchpad : null,
      launchedAt: isoOrNull(token.firstPool?.createdAt ?? token.createdAt),
      graduatedAt: isoOrNull(token.graduatedAt),
      readAt: new Date().toISOString(),
    };
  },
  { ttlMs: 60_000, maxStaleMs: 10 * 60_000, retryAfterMs: 30_000 }
);

// ---------- Where it trades, from DEX Screener ----------

const pools = cached<TokenPool[]>(
  '$HERMES pools (DEX Screener)',
  async () => {
    const response = await http.get(`https://api.dexscreener.com/token-pairs/v1/solana/${HERMES_MINT}`, { timeout: 10_000 });
    const pairs = (Array.isArray(response.data) ? response.data : []) as any[];
    return pairs
      .filter((pair) => pair?.chainId === 'solana' && typeof pair.pairAddress === 'string' && (pair.baseToken?.address === HERMES_MINT || pair.quoteToken?.address === HERMES_MINT))
      .map((pair): TokenPool => {
        const quote = pair.baseToken?.address === HERMES_MINT ? pair.quoteToken : pair.baseToken;
        return {
          dex: String(pair.dexId || 'unknown'),
          address: pair.pairAddress,
          url: typeof pair.url === 'string' && pair.url.startsWith('https://dexscreener.com/') ? pair.url : `https://dexscreener.com/solana/${pair.pairAddress}`,
          quote: String(quote?.symbol || '').trim() || 'another token',
          // DEX Screener's price is of the base token: only HERMES's own when HERMES is the base
          priceUsd: pair.baseToken?.address === HERMES_MINT ? positive(pair.priceUsd) : null,
          liquidityUsd: positive(pair.liquidity?.usd),
          volume24hUsd: num(pair.volume?.h24),
          openedAt: positive(pair.pairCreatedAt) ? new Date(Number(pair.pairCreatedAt)).toISOString() : null,
        };
      })
      .sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0) || (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0));
  },
  { ttlMs: 2 * 60_000, maxStaleMs: 30 * 60_000, retryAfterMs: 60_000 }
);

// ---------- Who holds it, on chain ----------

// Many RPCs refuse a program-wide query (PublicNode among them): Hermes's own first, then one that answers it, as the
// Solana-wide watch does
const gpaRpcs = (): Connection[] => {
  const extra = process.env.SOLANA_GPA_RPC_URL || process.env.PROJECT0_GPA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  return [connection, new Connection(extra, 'confirmed')];
};

const isOnCurve = (address: string): boolean => {
  try {
    return PublicKey.isOnCurve(new PublicKey(address).toBytes());
  } catch {
    return true;
  }
};

const holders = cached<TokenHolders>(
  '$HERMES holders (chain)',
  async () => {
    const facts = await mintFacts.get();
    if (!facts) throw new Error('The mint did not read, so holders wait');
    const program = new PublicKey(facts.program === 'token' ? TOKEN_PROGRAM : TOKEN_2022_PROGRAM);
    // Only the owner (32 bytes from 32) and the amount (8 bytes from 64) of each account
    const filters = [
      ...(facts.program === 'token' ? [{ dataSize: 165 }] : []),
      { memcmp: { offset: 0, bytes: HERMES_MINT } },
    ];
    let accounts: Awaited<ReturnType<Connection['getProgramAccounts']>> | null = null;
    let lastError: unknown = null;
    for (const rpc of gpaRpcs()) {
      try {
        accounts = await rpc.getProgramAccounts(program, { commitment: 'confirmed', dataSlice: { offset: 32, length: 40 }, filters });
        break;
      } catch (error) {
        lastError = error;
      }
    }
    if (!accounts) throw lastError instanceof Error ? lastError : new Error('No RPC listed the $HERMES accounts');

    const byOwner = new Map<string, bigint>();
    for (const { account } of accounts) {
      const data = account.data as Buffer;
      if (data.length < 40) continue;
      const amount = data.readBigUInt64LE(32);
      if (amount === 0n) continue;
      const owner = new PublicKey(data.subarray(0, 32)).toBase58();
      byOwner.set(owner, (byOwner.get(owner) ?? 0n) + amount);
    }
    const supply = BigInt(facts.supplyRaw);
    if (supply === 0n) throw new Error('The $HERMES supply read as zero');
    const scale = 10 ** facts.decimals;
    const burn = burnWallet();
    const shareOf = (amount: bigint) => Number((amount * 1_000_000n) / supply) / 1_000_000;

    const sorted = [...byOwner.entries()].sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0));
    const describe = (owner: string): { kind: TokenHolderKind; name: string | null } => {
      const pool = POOL_AUTHORITIES[owner];
      if (pool) return { kind: pool.kind, name: pool.name };
      if (burn && owner === burn) return { kind: 'burn', name: 'Hermes burn wallet' };
      // Off the curve: a program's address, which no key can sign for
      if (!isOnCurve(owner)) return { kind: 'program', name: null };
      return { kind: 'wallet', name: null };
    };
    let pooled = 0n;
    for (const [owner, amount] of sorted) {
      const kind = describe(owner).kind;
      if (kind === 'launch-pool' || kind === 'pool') pooled += amount;
    }
    return {
      count: sorted.length,
      inPools: shareOf(pooled),
      top: sorted.slice(0, 10).map(([owner, amount], i) => ({
        rank: i + 1,
        owner,
        ...describe(owner),
        amount: Number(amount) / scale,
        share: shareOf(amount),
      })),
      readAt: new Date().toISOString(),
    };
  },
  { ttlMs: 10 * 60_000, maxStaleMs: 6 * 60 * 60_000, retryAfterMs: 2 * 60_000 }
);

// ---------- Burns, from the burn wallet's record ----------

async function burns(): Promise<TokenBurns | null> {
  const { wallet, records } = await burnHistory();
  if (!wallet || !records) return null;
  const mine = records
    .filter((record) => record.mint === HERMES_MINT)
    .map((record) => ({ signature: record.signature, at: record.at, amount: Number(record.amountUi) }))
    .filter((record) => Number.isFinite(record.amount) && record.amount > 0);
  if (!mine.length) return null;
  return { wallet, total: mine.reduce((sum, record) => sum + record.amount, 0), records: mine.slice(0, 20) };
}

const settle = async <T>(work: Promise<T | undefined>): Promise<T | null> => {
  try {
    return (await work) ?? null;
  } catch {
    return null;
  }
};

export async function hermesToken(): Promise<HermesToken> {
  const [chain, marketNow, poolsNow, holdersNow, burnsNow] = await Promise.all([
    settle(mintFacts.get()),
    settle(market.get()),
    settle(pools.get()),
    settle(holders.get()),
    settle(burns()),
  ]);
  return {
    mint: HERMES_MINT,
    chain,
    market: marketNow,
    pools: poolsNow && poolsNow.length ? poolsNow : null,
    holders: holdersNow,
    burns: burnsNow,
  };
}
