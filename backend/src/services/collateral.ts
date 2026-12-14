import { Connection, PublicKey } from '@solana/web3.js';
import { logger } from '../utils/logger';
import { cached } from './cache';
import { connection, getRate, http } from './rates';
import { jupiterBase, jupiterHeaders } from './jupiter';
import { i80f48, PROJECT0_PROGRAM } from './project0';
import { HERMES_ROUTES, KAMINO_MAIN_MARKET, PROJECT0_GROUP, RouteConfig, TOKENS } from '../registry/routes';

/**
 * COLLATERAL (12 Dec 2026, after the Hylo exploit of 11 Dec)
 * What borrowers post against the reserve a lending route lends into, how much of it there is, and whether it still
 * holds the price the protocol values it at. Hylo lost 9.86M hyUSD because it valued hyloSOL at two prices that drifted
 * 13% apart within one epoch. A lending market that values collateral above what the market pays for it can lend more
 * than the collateral covers, and its lenders take the loss. On 12 Dec Project 0's group, which Hermes routes USDC
 * into, held about 114,000 hyUSD as collateral that it last priced at $0.998 while hyUSD traded near $0.85.
 *
 * Read from each protocol:
 * - Kamino Lend and Kamino vaults, every 10 minutes: what each market's reserves hold, at the price Kamino values it,
 *   from Kamino's API, and which collateral may borrow which reserve from the market's own reserve and market accounts
 *   on chain (each reserve's LTV, its e-mode groups and borrow limits), since Kamino's API leaves some out. Kamino's
 *   API answers for a market the chain can't be read for. A vault counts each market it lends to by its share of the
 *   vault.
 * - Jupiter Lend: its borrow vaults, every 10 minutes: the collateral each vault takes against the route's token.
 * - Project 0: every bank in the group on chain, every 30 minutes: what is deposited, whether it counts as collateral,
 *   and the oracle price the bank last used.
 * - The market's price of each, every minute: Jupiter's price API, for the largest 100 (with SOL's).
 *
 * Each item carries its share of the route's reserve: collateral worth 1.8% of the USDC in the bank. It is the most
 * that collateral could back, since not all of it borrows from this reserve. Hermes flags an item when:
 * - a dollar token trades 5% or more under $1
 * - a token that tracks SOL trades 5% or more under its usual price in SOL
 * - the protocol values it 5% or more above the market's price
 * The minute watch (services/watch.ts) alerts on a flagged item worth 0.5% or more of the route, and pauses new
 * deposits into the route at 5% or more.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const DEPEG_SHARE = 0.05; // a pegged token 5% off its peg
export const PRICE_GAP = 0.05; // the protocol's price 5% above the market's
const MAX_PRICED = 100; // collateral priced every minute, largest first
const MIN_PRICED_USD = 10_000; // smaller collateral isn't priced or shown
const SHOWN = 12; // items kept per route, besides flagged ones

const KAMINO_API = () => process.env.KAMINO_API_URL || 'https://api.kamino.finance';
const SOL_MINT = TOKENS.SOL.mint;

export type Peg = 'usd' | 'sol';

export interface CollateralItem {
  mint: string;
  symbol: string;
  depositedUsd: number; // collateral deposited where it may back the route's loans, at the market's price where read
  share: number; // depositedUsd over the route's reserve. Above 1 when the collateral is larger than the reserve.
  price: number | null; // the market's price now, USD (Jupiter)
  protocolPrice: number | null; // the price the protocol values it at, USD, when Hermes can read it
  peg: Peg | null; // what it should hold: a dollar, or its price in SOL
  flag: string | null; // why Hermes flags it right now, in words
}

export interface RouteCollateral {
  items: CollateralItem[]; // the largest, and every flagged one
  kinds: number; // every kind of collateral that may back the route's loans
  depositedUsd: number; // all of it together
  protocol: string; // who prices it: Kamino, Jupiter Lend, Project 0
  source: string;
  readAt: string; // ISO
}

// One kind of collateral as a protocol reports it
interface Backer {
  mint: string;
  symbol: string | null;
  amount: number | null; // tokens, when the protocol gives an amount rather than a value
  depositedUsd: number | null; // at the protocol's price, when it gives one
  protocolPrice: number | null;
  share?: number; // worked out by the source when the route lends to several reserves (vaults)
  estimateUsd?: number; // for ranking which to price, when the protocol's price is old
}

interface RouteBackers {
  reserveUsd: number | null; // null: from the route's rate when assembled
  backers: Backer[];
  protocol: string;
  source: string;
}

const lending = () => HERMES_ROUTES.filter((route) => ['kamino', 'kamino-vault', 'jupiter-lend', 'project0'].includes(route.source.kind));
const num = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

// ---------- Kamino ----------

interface KaminoReserve {
  mint: string;
  symbol: string;
  supply: number;
  supplyUsd: number;
}

type KaminoTerms = { reserve: string; mint: string; borrows: Map<string, number> }[];

interface KaminoMarket {
  reserves: Map<string, KaminoReserve>;
  // Each collateral reserve and the reserves it may borrow, with its LTV
  collateral: KaminoTerms;
  termsFrom: 'chain' | 'api'; // the market's own reserves on chain, or Kamino's API when the chain can't be read
}

// Kamino Lend's accounts, from Kamino's published IDL (klend 1.25): the parts that say which collateral may back which
// reserve's loans. A reserve is read in two slices: its head (its market and token) and its config.
const KAMINO_LEND = new PublicKey('KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD');
const RESERVE_HEAD = { offset: 32, length: 128 }; // lending_market at 32, liquidity.mint_pubkey at 128
const RESERVE_CONFIG = { offset: 4856, length: 912 }; // config.status to the end of the e-mode borrow limits
const CONFIG_LTV = 4872 - RESERVE_CONFIG.offset; // loan_to_value_pct (u8)
const CONFIG_LIQUIDATION = 4873 - RESERVE_CONFIG.offset; // liquidation_threshold_pct (u8)
const CONFIG_BORROW_LIMIT = 5024 - RESERVE_CONFIG.offset; // borrow_limit (u64)
const CONFIG_GROUPS = 5480 - RESERVE_CONFIG.offset; // elevation_groups ([u8; 20])
const CONFIG_NO_COLLATERAL_OUTSIDE = 5500 - RESERVE_CONFIG.offset; // disable_usage_as_coll_outside_emode (u8)
const CONFIG_BORROW_OUTSIDE = 5504 - RESERVE_CONFIG.offset; // borrow_limit_outside_elevation_group (u64)
const CONFIG_AGAINST_IN_GROUP = 5512 - RESERVE_CONFIG.offset; // borrow_limit_against_this_collateral_in_elevation_group ([u64; 32])
const MARKET_GROUPS = { offset: 200, length: 32 * 72 }; // lending_market.elevation_groups: 32 groups of 72 bytes
const MAX_KEYS = 10; // free RPCs cap a multiple-account read at 10

interface ReserveConfig {
  reserve: string;
  mint: string;
  ltv: number; // percent, outside e-mode
  borrowLimit: bigint;
  groups: number[]; // the e-mode groups it belongs to
  noCollateralOutside: boolean;
  borrowOutside: bigint;
  againstInGroup: bigint[]; // what may be borrowed against it in each group, by group id − 1
}

async function readSliced(keys: PublicKey[], dataSlice: { offset: number; length: number }) {
  const out = [];
  for (let i = 0; i < keys.length; i += MAX_KEYS) out.push(...(await connection.getMultipleAccountsInfo(keys.slice(i, i + MAX_KEYS), { dataSlice })));
  return out;
}

// Which collateral may back which reserve's loans, from the market's own reserves on chain (Kamino's API leaves some
// out: on 14 Dec 2026 it listed no collateral at all for Nysa's USDY market, and none of the $9.3M of long-tail staking
// tokens in Kamino's main market that may back SOL loans in its SOL e-mode group). The rules are Kamino Lend's:
// - outside e-mode: a reserve with an LTV above 0, not limited to e-mode, backs every reserve that may be borrowed
//   outside e-mode, at its own LTV
// - in an e-mode group: the group's members back the group's one debt reserve where the member allows borrowing
//   against it in that group, at the group's LTV
// A read that doesn't fit the layout throws, and the market's terms come from Kamino's API instead.
async function kaminoTermsOnChain(market: string, reserves: Map<string, KaminoReserve>): Promise<KaminoTerms> {
  const addresses = [...reserves.keys()];
  const keys = addresses.map((address) => new PublicKey(address));
  const [marketAccount, heads, configs] = await Promise.all([
    connection.getAccountInfo(new PublicKey(market), { dataSlice: MARKET_GROUPS }),
    readSliced(keys, RESERVE_HEAD),
    readSliced(keys, RESERVE_CONFIG),
  ]);
  if (!marketAccount?.owner.equals(KAMINO_LEND) || marketAccount.data.length !== MARKET_GROUPS.length) throw new Error(`Kamino market ${market} not readable`);
  const groups: { id: number; ltv: number; debt: string }[] = [];
  for (let i = 0; i < 32; i++) {
    const at = i * 72;
    const id = marketAccount.data[at + 2];
    if (!id) continue;
    const ltv = marketAccount.data[at + 3];
    const liquidation = marketAccount.data[at + 4];
    if (id > 32 || ltv > 100 || liquidation > 100) throw new Error(`Kamino market ${market}: unexpected e-mode group`);
    groups.push({ id, ltv, debt: new PublicKey(marketAccount.data.subarray(at + 8, at + 40)).toBase58() });
  }
  const read: ReserveConfig[] = addresses.map((reserve, i) => {
    const head = heads[i];
    const config = configs[i];
    if (!head?.owner.equals(KAMINO_LEND) || !config || head.data.length !== RESERVE_HEAD.length || config.data.length !== RESERVE_CONFIG.length) {
      throw new Error(`Kamino reserve ${reserve} not readable`);
    }
    // The head ties the reserve to this market and its token: a check that the layout still holds
    const inMarket = new PublicKey(head.data.subarray(0, 32)).toBase58();
    const mint = new PublicKey(head.data.subarray(96, 128)).toBase58();
    if (inMarket !== market || mint !== reserves.get(reserve)!.mint) throw new Error(`Kamino reserve ${reserve} doesn't match its market or token`);
    const data = config.data;
    const ltv = data[CONFIG_LTV];
    const liquidation = data[CONFIG_LIQUIDATION];
    if (ltv > 100 || liquidation > 100 || (ltv > 0 && liquidation < ltv)) throw new Error(`Kamino reserve ${reserve}: unexpected LTV`);
    const groupIds = [...data.subarray(CONFIG_GROUPS, CONFIG_GROUPS + 20)].filter((id) => id > 0);
    if (groupIds.some((id) => id > 32)) throw new Error(`Kamino reserve ${reserve}: unexpected e-mode group`);
    return {
      reserve,
      mint,
      ltv,
      borrowLimit: data.readBigUInt64LE(CONFIG_BORROW_LIMIT),
      groups: groupIds,
      noCollateralOutside: data[CONFIG_NO_COLLATERAL_OUTSIDE] !== 0,
      borrowOutside: data.readBigUInt64LE(CONFIG_BORROW_OUTSIDE),
      againstInGroup: Array.from({ length: 32 }, (_, g) => data.readBigUInt64LE(CONFIG_AGAINST_IN_GROUP + g * 8)),
    };
  });
  const terms: KaminoTerms = [];
  for (const collateral of read) {
    const borrows = new Map<string, number>();
    for (const debt of read) {
      if (debt.reserve === collateral.reserve) continue;
      let ltv = 0;
      if (collateral.ltv > 0 && !collateral.noCollateralOutside && debt.borrowLimit > 0n && debt.borrowOutside > 0n) ltv = collateral.ltv / 100;
      for (const group of groups) {
        if (group.debt !== debt.reserve || group.ltv <= 0 || !collateral.groups.includes(group.id)) continue;
        if (collateral.againstInGroup[group.id - 1] > 0n) ltv = Math.max(ltv, group.ltv / 100);
      }
      if (ltv > 0) borrows.set(debt.reserve, ltv);
    }
    if (borrows.size > 0) terms.push({ reserve: collateral.reserve, mint: collateral.mint, borrows });
  }
  return terms;
}

// The same from Kamino's API, used only when the chain can't be read
async function kaminoTermsFromApi(market: string, reserves: Map<string, KaminoReserve>): Promise<KaminoTerms> {
  const { data: terms } = await http.get(`${KAMINO_API()}/markets/collateral-reserves`, { params: { env: 'mainnet-beta', market } });
  if (!Array.isArray(terms?.collateralReserves)) throw new Error(`unexpected Kamino answer for market ${market}`);
  return (terms.collateralReserves as any[])
    .filter((entry) => !entry.hidden && entry.collateralReserve)
    .map((entry) => ({
      reserve: String(entry.collateralReserve),
      mint: String(entry.collateralMint ?? reserves.get(String(entry.collateralReserve))?.mint ?? ''),
      borrows: new Map<string, number>(
        (Array.isArray(entry.borrowReserveTerms) ? entry.borrowReserveTerms : [])
          .map((term: any): [string, number] => [String(term.reserve), Number(term.maxLtv)])
          .filter(([, ltv]: [string, number]) => ltv > 0)
      ),
    }));
}

async function readKaminoMarket(market: string): Promise<KaminoMarket> {
  // What each reserve holds, at the price Kamino values it, from Kamino's API
  const { data: metrics } = await http.get(`${KAMINO_API()}/kamino-market/${market}/reserves/metrics`, { params: { env: 'mainnet-beta' } });
  if (!Array.isArray(metrics)) throw new Error(`unexpected Kamino answer for market ${market}`);
  const reserves = new Map<string, KaminoReserve>();
  for (const row of metrics) {
    const supply = num(row.totalSupply);
    const supplyUsd = num(row.totalSupplyUsd);
    if (!row.reserve || !row.liquidityTokenMint || supply === null || supplyUsd === null) continue;
    reserves.set(String(row.reserve), { mint: String(row.liquidityTokenMint), symbol: String(row.liquidityToken ?? ''), supply, supplyUsd });
  }
  try {
    return { reserves, collateral: await kaminoTermsOnChain(market, reserves), termsFrom: 'chain' };
  } catch (error) {
    logger.warn(`Kamino collateral terms for ${market} from Kamino's API: ${error instanceof Error ? error.message : error}`);
    return { reserves, collateral: await kaminoTermsFromApi(market, reserves), termsFrom: 'api' };
  }
}

// What may back loans from one reserve: every collateral in its market that borrows it, at Kamino's price
function kaminoBackersOf(market: KaminoMarket, reserve: string, token: string): { reserveUsd: number; backers: Backer[] } | null {
  const own = market.reserves.get(reserve);
  if (!own) return null;
  const backers: Backer[] = [];
  for (const entry of market.collateral) {
    if (!entry.borrows.has(reserve)) continue;
    const row = market.reserves.get(entry.reserve);
    if (!row || row.mint === token || row.supplyUsd <= 0) continue;
    backers.push({
      mint: row.mint,
      symbol: row.symbol || null,
      amount: row.supply,
      depositedUsd: row.supplyUsd,
      protocolPrice: row.supply > 0 ? row.supplyUsd / row.supply : null,
    });
  }
  return { reserveUsd: own.supplyUsd, backers };
}

// Where a Kamino route's collateral terms came from: the markets' reserves on chain, or Kamino's API for any that
// couldn't be read. What each reserve holds comes from Kamino's API either way.
const kaminoSource = (markets: KaminoMarket[]) =>
  markets.length > 0 && markets.every((market) => market.termsFrom === 'chain') ? "Kamino's reserves on chain and Kamino's API" : "Kamino's API";

const kaminoBackers = cached(
  'Kamino collateral',
  async () => {
    const out = new Map<string, RouteBackers>();
    const markets = new Map<string, KaminoMarket>();
    const marketOf = async (address: string) => {
      if (!markets.has(address)) markets.set(address, await readKaminoMarket(address));
      return markets.get(address)!;
    };
    for (const route of lending()) {
      const token = TOKENS[route.token].mint;
      if (route.source.kind === 'kamino') {
        const market = await marketOf(KAMINO_MAIN_MARKET);
        const found = kaminoBackersOf(market, route.source.reserve, token);
        if (found) out.set(route.id, { ...found, protocol: 'Kamino', source: kaminoSource([market]) });
      } else if (route.source.kind === 'kamino-vault') {
        // The vault's reserves, each counted by its share of what the vault has lent
        const { data } = await http.get(`${KAMINO_API()}/kvaults/vaults/${route.source.vault}/allocations`);
        const allocations = (Array.isArray(data?.allocations) ? data.allocations : [])
          .map((a: any) => ({ reserve: String(a.reserve), market: String(a.market), usd: Number(a.suppliedUsd) }))
          .filter((a: { usd: number }) => a.usd > 0);
        const total = allocations.reduce((sum: number, a: { usd: number }) => sum + a.usd, 0);
        if (total <= 0) continue;
        const merged = new Map<string, Backer & { share: number }>();
        const counted = new Set<string>(); // a token's deposits in one market count once
        const read: KaminoMarket[] = [];
        for (const allocation of allocations) {
          const market = await marketOf(allocation.market);
          read.push(market);
          const found = kaminoBackersOf(market, allocation.reserve, token);
          if (!found || found.reserveUsd <= 0) continue;
          for (const backer of found.backers) {
            const item = merged.get(backer.mint) ?? { ...backer, depositedUsd: 0, amount: 0, share: 0 };
            if (!counted.has(`${allocation.market}:${backer.mint}`)) {
              counted.add(`${allocation.market}:${backer.mint}`);
              item.depositedUsd = (item.depositedUsd ?? 0) + (backer.depositedUsd ?? 0);
              item.amount = (item.amount ?? 0) + (backer.amount ?? 0);
            }
            item.share += (allocation.usd / total) * ((backer.depositedUsd ?? 0) / found.reserveUsd);
            merged.set(backer.mint, item);
          }
        }
        out.set(route.id, { reserveUsd: total, backers: [...merged.values()], protocol: 'Kamino', source: kaminoSource(read) });
      }
    }
    return out;
  },
  { ttlMs: 10 * MINUTE_MS, maxStaleMs: DAY_MS, retryAfterMs: 5 * MINUTE_MS }
);

// ---------- Jupiter Lend ----------

const jupiterLendBase = () => process.env.JUPITER_LEND_API_URL || jupiterBase('lend/v1');

const jupiterLendBackers = cached(
  'Jupiter Lend collateral',
  async () => {
    const url = `${jupiterLendBase()}/borrow/vaults`;
    const { data } = await http.get(url, { headers: jupiterHeaders(jupiterLendBase()) });
    if (!Array.isArray(data)) throw new Error('unexpected Jupiter Lend vaults');
    const out = new Map<string, RouteBackers>();
    for (const route of lending().filter((r) => r.source.kind === 'jupiter-lend')) {
      const token = TOKENS[route.token].mint;
      const merged = new Map<string, Backer>();
      for (const vault of data) {
        const supply = vault?.supplyToken;
        if (vault?.borrowToken?.address !== token || !supply?.address || supply.address === token) continue;
        const decimals = num(supply.decimals);
        const raw = num(vault.totalSupply);
        const price = num(supply.price);
        if (decimals === null || raw === null || raw <= 0) continue;
        const amount = raw / 10 ** decimals;
        const item = merged.get(supply.address) ?? { mint: String(supply.address), symbol: supply.symbol ? String(supply.symbol) : null, amount: 0, depositedUsd: 0, protocolPrice: null };
        item.amount = (item.amount ?? 0) + amount;
        item.depositedUsd = price !== null && price > 0 ? (item.depositedUsd ?? 0) + amount * price : item.depositedUsd;
        merged.set(supply.address, item);
      }
      out.set(route.id, { reserveUsd: null, backers: [...merged.values()], protocol: 'Jupiter Lend', source: "Jupiter Lend's API" });
    }
    return out;
  },
  { ttlMs: 10 * MINUTE_MS, maxStaleMs: DAY_MS, retryAfterMs: 5 * MINUTE_MS }
);

// ---------- Project 0 ----------

// Bank layout (services/project0.ts): mint at 8, decimals at 40, the asset share value at 80, total asset shares at
// 272, its weight as collateral at 296, its state at 608, the last oracle price and its time at 1408 and 1424
const BANK_SIZE = 3912;
const BANK_SLICE = 1432;
const BANK_STATE_OPERATIONAL = 1;
const BANK_STATE_REDUCE_ONLY = 2;
const PRICE_FRESH_MS = DAY_MS;

// Many RPCs refuse a program-wide query. Hermes's own RPC first, then Solana's public one.
const gpaRpcs = (): Connection[] => {
  const extra = process.env.PROJECT0_GPA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  return [connection, new Connection(extra, 'confirmed')];
};

const project0Banks = cached(
  'Project 0 collateral',
  async () => {
    let accounts: readonly { pubkey: PublicKey; account: { data: Buffer } }[] | null = null;
    let lastError: unknown = null;
    for (const rpc of gpaRpcs()) {
      try {
        accounts = await rpc.getProgramAccounts(PROJECT0_PROGRAM, {
          dataSlice: { offset: 0, length: BANK_SLICE },
          filters: [{ dataSize: BANK_SIZE }, { memcmp: { offset: 41, bytes: PROJECT0_GROUP } }],
        });
        break;
      } catch (error) {
        lastError = error;
      }
    }
    if (!accounts) throw lastError instanceof Error ? lastError : new Error('no RPC answered for Project 0 banks');
    const banks: { address: string; mint: string; amount: number; weight: number; state: number; price: number | null; priceAt: number | null }[] = [];
    for (const { pubkey, account } of accounts) {
      const data = account.data;
      if (data.length < BANK_SLICE) continue;
      const decimals = data[40];
      const amount = i80f48(data, 272).mul(i80f48(data, 80)).div(10 ** decimals).toNumber();
      const weight = i80f48(data, 296).toNumber();
      const price = i80f48(data, 1408).toNumber();
      const priceAt = Number(data.readBigInt64LE(1424)) * 1000;
      banks.push({
        address: pubkey.toBase58(),
        mint: new PublicKey(data.subarray(8, 40)).toBase58(),
        amount,
        weight,
        state: data[608],
        price: price > 0 && Number.isFinite(price) ? price : null,
        priceAt: priceAt > 0 ? priceAt : null,
      });
    }
    return banks;
  },
  { ttlMs: 30 * MINUTE_MS, maxStaleMs: DAY_MS, retryAfterMs: 10 * MINUTE_MS }
);

function project0Backers(): Map<string, RouteBackers> {
  const banks = project0Banks.peek();
  const out = new Map<string, RouteBackers>();
  if (!banks) return out;
  for (const route of lending().filter((r) => r.source.kind === 'project0')) {
    const token = TOKENS[route.token].mint;
    const backers = banks
      // Collateral: a weight above zero, deposits in it, a bank still open for withdrawals at least
      .filter((bank) => bank.mint !== token && bank.weight > 0 && bank.amount > 0 && (bank.state === BANK_STATE_OPERATIONAL || bank.state === BANK_STATE_REDUCE_ONLY))
      .map((bank) => {
        const fresh = bank.price !== null && bank.priceAt !== null && Date.now() - bank.priceAt < PRICE_FRESH_MS;
        return {
          mint: bank.mint,
          symbol: null,
          amount: bank.amount,
          depositedUsd: fresh ? bank.amount * bank.price! : null,
          protocolPrice: fresh ? bank.price : null,
          estimateUsd: bank.price !== null ? bank.amount * bank.price : 0,
        };
      });
    out.set(route.id, { reserveUsd: null, backers, protocol: 'Project 0', source: 'The Project 0 banks, on chain' });
  }
  return out;
}

// ---------- Names and prices ----------

const symbols = new Map<string, string>();

// Symbols for mints a protocol gives without one (Project 0), from Jupiter's token list, kept a day
const tokenSymbols = cached(
  'collateral symbols',
  async () => {
    const wanted = [...new Set([...(project0Banks.peek() ?? []).map((bank) => bank.mint)])].filter((mint) => !symbols.has(mint));
    for (let i = 0; i < wanted.length; i += 100) {
      const { data } = await http.get(`https://lite-api.jup.ag/tokens/v2/search`, { params: { query: wanted.slice(i, i + 100).join(',') } });
      for (const token of Array.isArray(data) ? data : []) if (token?.id && token?.symbol) symbols.set(String(token.id), String(token.symbol));
    }
    return symbols.size;
  },
  { ttlMs: DAY_MS, maxStaleMs: 7 * DAY_MS, retryAfterMs: 30 * MINUTE_MS }
);

interface PricePoint {
  at: number;
  usd: number;
  inSol: number | null;
}

const history = new Map<string, PricePoint[]>(); // a day per mint, a point a minute
const pegs = new Map<string, Peg | null>(); // once a token is seen holding a peg, it keeps it while the API runs
const dayAgo = new Map<string, { usd: number; inSol: number | null }>(); // from Jupiter's 24-hour change

async function readPrices(mints: string[]): Promise<void> {
  const ids = [...new Set([SOL_MINT, ...mints])];
  const url = jupiterBase('price/v3');
  const answer: Record<string, any> = {};
  for (let i = 0; i < ids.length; i += 50) {
    const { data } = await http.get(url, { params: { ids: ids.slice(i, i + 50).join(',') }, headers: jupiterHeaders(url) });
    Object.assign(answer, data ?? {});
  }
  const sol = num(answer[SOL_MINT]?.usdPrice);
  const solChange = num(answer[SOL_MINT]?.priceChange24h);
  const solDayAgo = sol && solChange !== null ? sol / (1 + solChange / 100) : null;
  const now = Date.now();
  for (const mint of ids) {
    const usd = num(answer[mint]?.usdPrice);
    if (usd === null || usd <= 0) continue;
    const inSol = sol ? usd / sol : null;
    const points = (history.get(mint) ?? []).filter((point) => now - point.at < DAY_MS);
    points.push({ at: now, usd, inSol });
    history.set(mint, points);
    const change = num(answer[mint]?.priceChange24h);
    if (change !== null && change > -100) {
      const before = usd / (1 + change / 100);
      dayAgo.set(mint, { usd: before, inSol: solDayAgo ? before / solDayAgo : null });
    }
  }
}

const median = (values: number[]) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

// A dollar token: its name says USD and it traded near $1 a day ago or over the day. A SOL token: its name ends in
// SOL and it traded at 0.9 to 2 SOL a day ago or over the day. Kept once seen, so a depeg doesn't erase the peg.
function pegOf(mint: string, symbol: string): Peg | null {
  if (pegs.get(mint)) return pegs.get(mint)!;
  const points = history.get(mint) ?? [];
  const before = dayAgo.get(mint);
  const usdNorm = median(points.map((p) => p.usd));
  const solNorm = median(points.map((p) => p.inSol).filter((v): v is number => v !== null));
  const nearDollar = (v: number | null | undefined) => v !== null && v !== undefined && v >= 0.97 && v <= 1.03;
  const nearSol = (v: number | null | undefined) => v !== null && v !== undefined && v >= 0.9 && v <= 2;
  let peg: Peg | null = null;
  if (/usd/i.test(symbol) && (nearDollar(before?.usd) || nearDollar(usdNorm))) peg = 'usd';
  else if (/sol$/i.test(symbol) && mint !== SOL_MINT && (nearSol(before?.inSol) || nearSol(solNorm))) peg = 'sol';
  if (peg) pegs.set(mint, peg);
  return peg;
}

const dollars = (v: number) => (v >= 100 ? `$${v.toFixed(0)}` : v >= 1 ? `$${v.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')}` : `$${v.toFixed(3)}`);
const pct = (v: number) => `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`;

/**
 * Why Hermes flags this collateral right now, or null
 */
export function flagFor(item: { symbol: string; price: number | null; protocolPrice: number | null; peg: Peg | null; inSol: number | null; solNorm: number | null }, protocol: string): string | null {
  const reasons: string[] = [];
  const { symbol, price, protocolPrice, peg } = item;
  if (price !== null && peg === 'usd' && price <= 1 - DEPEG_SHARE) reasons.push(`${symbol} trades at ${dollars(price)}, ${pct(1 - price)} under $1.`);
  if (peg === 'sol' && item.inSol !== null && item.solNorm !== null && item.inSol <= item.solNorm * (1 - DEPEG_SHARE))
    reasons.push(`${symbol} trades ${pct(1 - item.inSol / item.solNorm)} under its usual price in SOL.`);
  if (price !== null && protocolPrice !== null && protocolPrice >= price * (1 + PRICE_GAP))
    reasons.push(`${protocol} values it at ${dollars(protocolPrice)}, ${pct(protocolPrice / price - 1)} above the market's ${dollars(price)}.`);
  return reasons.length ? reasons.join(' ') : null;
}

// ---------- Putting it together ----------

const routeCollaterals = new Map<string, RouteCollateral>();
// Every priced item per route, not only those shown, for the Solana-wide watch's exposure (services/solana-watch.ts)
const allItems = new Map<string, { items: CollateralItem[]; readAt: number; protocol: string }>();

/**
 * Read what is due and work out every lending route's collateral. Runs from the minute watch.
 */
export async function refreshCollateral(): Promise<void> {
  const [kamino, jupiter] = await Promise.all([kaminoBackers.get(), jupiterLendBackers.get(), project0Banks.get()]);
  void tokenSymbols.get();
  const all = new Map<string, RouteBackers>([...(kamino ?? new Map()), ...(jupiter ?? new Map()), ...project0Backers()]);
  if (all.size === 0) return;

  // The largest collateral is priced every minute
  const size = (backer: Backer) => backer.depositedUsd ?? backer.estimateUsd ?? 0;
  const ranked = [...all.values()]
    .flatMap((route) => route.backers)
    .filter((backer) => size(backer) >= MIN_PRICED_USD)
    .sort((a, b) => size(b) - size(a));
  const mints = [...new Set(ranked.map((backer) => backer.mint))].slice(0, MAX_PRICED);
  try {
    await readPrices(mints);
  } catch (error) {
    logger.warn(`Collateral prices failed: ${error instanceof Error ? error.message : error}`);
  }
  await buildItems(all);
}

const FAST_PRICED = 50; // one price call
let fastPricedAt = 0;

/**
 * The collateral that matters most, priced again between the minute's reads: every item worth `minShare` or more of a
 * route, and every flagged one, up to 50 tokens in one price call. Runs from the Solana-wide watch's 15-second pass.
 * Returns how many tokens were priced.
 */
export async function repriceCollateral(minShare: number): Promise<number> {
  const all = new Map<string, RouteBackers>([...(kaminoBackers.peek() ?? new Map()), ...(jupiterLendBackers.peek() ?? new Map()), ...project0Backers()]);
  if (all.size === 0 || allItems.size === 0) return 0;
  const material = [...allItems.values()]
    .flatMap((route) => route.items)
    .filter((item) => item.mint !== SOL_MINT && (item.share >= minShare || item.flag))
    .sort((a, b) => b.share - a.share);
  const mints = [...new Set(material.map((item) => item.mint))].slice(0, FAST_PRICED);
  if (!mints.length) return 0;
  try {
    await readPrices(mints);
    fastPricedAt = Date.now();
  } catch (error) {
    logger.warn(`Collateral prices (fast) failed: ${error instanceof Error ? error.message : error}`);
    return 0;
  }
  await buildItems(all);
  return mints.length;
}

export const collateralFastPricedAt = () => fastPricedAt;

async function buildItems(all: Map<string, RouteBackers>): Promise<void> {
  for (const config of lending()) {
    const found = all.get(config.id);
    if (!found) continue;
    const rate = await getRate(config.source);
    const reserveUsd = found.reserveUsd ?? rate?.tvl ?? null;
    if (!reserveUsd || reserveUsd <= 0) continue;
    const items: CollateralItem[] = [];
    for (const backer of found.backers) {
      const points = history.get(backer.mint);
      const latest = points?.[points.length - 1];
      const fresh = latest && Date.now() - latest.at < 5 * MINUTE_MS ? latest : null;
      const price = fresh?.usd ?? null;
      // At the market's price wherever Hermes has it: a protocol's own price is what a flag questions
      const repriced = price !== null && backer.protocolPrice !== null && backer.protocolPrice > 0 ? price / backer.protocolPrice : null;
      const depositedUsd =
        backer.amount !== null && backer.amount > 0 && price !== null
          ? backer.amount * price
          : backer.depositedUsd !== null
            ? backer.depositedUsd * (repriced ?? 1)
            : null;
      if (depositedUsd === null || depositedUsd < MIN_PRICED_USD) continue;
      const symbol = backer.symbol || symbols.get(backer.mint) || `${backer.mint.slice(0, 4)}…${backer.mint.slice(-4)}`;
      const peg = pegOf(backer.mint, symbol);
      const solNorm = Math.max(
        median((points ?? []).map((p) => p.inSol).filter((v): v is number => v !== null)) ?? 0,
        dayAgo.get(backer.mint)?.inSol ?? 0
      );
      const flag = flagFor({ symbol, price, protocolPrice: backer.protocolPrice, peg, inSol: fresh?.inSol ?? null, solNorm: solNorm > 0 ? solNorm : null }, found.protocol);
      items.push({
        mint: backer.mint,
        symbol,
        depositedUsd,
        share: backer.share !== undefined ? backer.share * (repriced ?? 1) : depositedUsd / reserveUsd,
        price,
        protocolPrice: backer.protocolPrice,
        peg,
        flag,
      });
    }
    items.sort((a, b) => b.depositedUsd - a.depositedUsd);
    allItems.set(config.id, { items, readAt: Date.now(), protocol: found.protocol });
    const shown = items.filter((item, i) => i < SHOWN || item.flag);
    routeCollaterals.set(config.id, {
      items: shown,
      kinds: items.length,
      depositedUsd: items.reduce((sum, item) => sum + item.depositedUsd, 0),
      protocol: found.protocol,
      source: `${found.source}, priced with Jupiter's price API`,
      readAt: new Date().toISOString(),
    });
  }
}

/**
 * A lending route's collateral as last worked out, or null (liquid staking, or nothing read yet)
 */
export function routeCollateral(routeId: string): RouteCollateral | null {
  const found = routeCollaterals.get(routeId);
  // Older than 30 minutes: the minute watch has stopped reading it, so it isn't shown as current
  if (!found || Date.now() - Date.parse(found.readAt) > 30 * MINUTE_MS) return null;
  return found;
}

/**
 * Where a token is posted as collateral that may back a lending route's loans, and its share of the route, from the
 * last read (30 minutes at most). Every priced item of $10,000 or more, not only those shown.
 */
export function collateralExposure(mint: string): { routeId: string; protocol: string; symbol: string; share: number; depositedUsd: number }[] {
  const out: { routeId: string; protocol: string; symbol: string; share: number; depositedUsd: number }[] = [];
  for (const [routeId, found] of allItems) {
    if (Date.now() - found.readAt > 30 * MINUTE_MS) continue;
    const item = found.items.find((i) => i.mint === mint);
    if (item) out.push({ routeId, protocol: found.protocol, symbol: item.symbol, share: item.share, depositedUsd: item.depositedUsd });
  }
  return out;
}

/** Every token posted as collateral behind a lending route, for the Solana-wide watch to read */
export function collateralMints(): string[] {
  return [...new Set([...allItems.values()].flatMap((found) => found.items.map((item) => item.mint)))];
}

export function isLendingRoute(route: RouteConfig): boolean {
  return lending().some((r) => r.id === route.id);
}
