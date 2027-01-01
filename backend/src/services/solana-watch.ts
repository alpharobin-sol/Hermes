import { Connection, PublicKey } from '@solana/web3.js';
import { HASTRA_MINT_PROGRAM, HASTRA_PRIME_PROGRAM } from './hastra';
import { logger } from '../utils/logger';
import { getRoute, HERMES_ROUTES, RouteConfig } from '../registry/routes';
import { connection, getRate, http } from './rates';
import { collateralExposure, collateralFastPricedAt, collateralMints, repriceCollateral } from './collateral';
import { dbReady, pool as db } from './db';
import {
  Finding,
  liftedAt,
  PROGRAM_PREFIX,
  runCollateralWatch,
  normalOf,
  openValueEvents,
  raiseEvent,
  Reading,
  setSubjectNamer,
  SOLANA_PREFIX,
  valueMoveFinding,
  WatchEvent,
} from './watch';

/**
 * THE SOLANA-WIDE WATCH (12 Dec 2026, the lessons of the Hylo exploit, part two)
 * Hylo wasn't a route Hermes listed, so Hermes's minute watch couldn't see hyloSOL's jump. It should have: the same
 * day Sanctum Infinity, which Hermes routes to, held 0.26% of its SOL in hyloSOL, priced it at its pool's live value
 * and still took it in. Every staking token on Solana sits in a stake pool account that holds its SOL and its supply
 * together, so one batched read sees all of them.
 *
 * Every hour Hermes lists every stake pool of the three stake pool programs (SPL, and Sanctum's multi-validator and
 * single-validator ones: about 1,700 pools on 12 Dec 2026) and keeps those holding 1,000 SOL or more, every pool whose
 * token Hermes routes to, every token Infinity holds and every token posted as collateral behind a lending route.
 * Every 15 seconds it reads:
 * - each kept pool's SOL, supply and epoch, in one call per 100 pools
 * - mSOL's price in Marinade's state, and INF's SOL and supply, so every staking route's own token is read as often
 * - Infinity's list of tokens (what it holds, whether it still takes each in, and which program prices each)
 * - the code of every program a route runs on (when each was last upgraded, and who may upgrade it)
 * - the market's price of the collateral that matters most behind each lending route
 * A value is checked like this:
 * - a jump of 0.25% or more between two readings (plus twice each crossed epoch's staking), at once, since the
 *   account is read whole. A move inside one epoch is the Hylo signature: a staking token's value moves only when its
 *   pool counts a new epoch.
 * - a fall of 0.05% or more, once the next reading holds it.
 * Hermes's own routes' tokens get their event at once, on the route (deposits paused). A token Hermes doesn't route to
 * gets its event under "sol:<mint>", and every route exposed to it gets an exposure event, by one rule for every
 * protocol (11 Dec's lesson, applied wherever a protocol takes a token in at its live value):
 * - a token a route takes in (Sanctum Infinity's tokens) or lets borrowers post as collateral (Kamino Lend, the Kamino
 *   vaults, Jupiter Lend, Project 0) that jumped inside one epoch pauses deposits into the route, whatever its share.
 * - any other move: an alert from 0.5% of the route, a pause from 5%.
 * Smaller exposure is recorded for the admin's intelligence report without an alert. A program's change is recorded
 * under "prog:<program>" for the admin.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export const STAKE_POOL_PROGRAMS: Record<string, string> = {
  SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy: 'SPL stake pool',
  SPMBzsVUuoHA4Jm6KunbsotaahvVikZs1JyTW6iJvbn: 'Sanctum multi-validator',
  SP12tWFxD9oJsVWNavTTBZvMbA6gkAmxtVgxdqvyvhY: 'Sanctum single-validator',
};
const POOL_SIZE = 611;
const MINT_OFFSET = 162; // the pool's mint, then its fee account and token program, then SOL, supply and epoch
const VALUE_OFFSET = 258; // total_lamports u64, pool_token_supply u64, last_update_epoch u64
const MIN_SOL = () => Number(process.env.SOLANA_WATCH_MIN_SOL) || 1_000;
export const FAST_MS = () => Math.max(5_000, Number(process.env.SOLANA_WATCH_MS) || 15_000);
const BATCH = 100;
export const EXPOSURE_ALERT_SHARE = 0.005;
export const EXPOSURE_HOLD_SHARE = 0.05;

const INFINITY_PROGRAM = new PublicKey('5ocnV1qiCgaQR8Jb8xWnVbApfaygJ8tNoZfgPwsgx9kx');
const [INFINITY_LIST] = PublicKey.findProgramAddressSync([Buffer.from('lst-state-list')], INFINITY_PROGRAM);
const LST_STATE_SIZE = 80; // input disabled at 0, its SOL value at 8, its mint at 16, its value calculator at 48
const INFINITY_ROUTE = HERMES_ROUTES.find((route) => route.source.kind === 'infinity');
const [INFINITY_STATE] = PublicKey.findProgramAddressSync([Buffer.from('state')], INFINITY_PROGRAM);

// Marinade's state: mSOL's supply (u64) at byte 504 and its price in SOL times 2^32 (u64) at byte 512, checked against
// Marinade's own SDK on 12 Dec 2026
const MARINADE_STATE = new PublicKey('8szGkuLTAux9XMgZ2vtY39jVSowEcpBfFfD8hXSEqdGC');
const MARINADE_PRICE_OFFSET = 512;
const MARINADE_ROUTE = HERMES_ROUTES.find((route) => route.source.kind === 'marinade');

// The programs Hermes's routes run on. A route's own stake pool program is added from the pool it reads; Infinity's
// price calculators are added from its list.
const UPGRADEABLE_LOADER = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const PROGRAMS: Record<string, string> = {
  ...STAKE_POOL_PROGRAMS,
  MarBmsSgKXdrN1egZf5sqe1TMai9K1rChYNDJgjq7aD: 'Marinade',
  '5ocnV1qiCgaQR8Jb8xWnVbApfaygJ8tNoZfgPwsgx9kx': 'Sanctum Infinity',
  KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD: 'Kamino Lend',
  KvauGMspG5k6rtzrqqn7WNn3oZdyKqLKwK2XWQ8FLjd: 'Kamino vaults',
  FarmsPZpWu9i7Kky8tPN37rs2TpmMrAZrC7S7vJa91Hr: 'Kamino farms',
  HFn8GnPADiny6XqUoWE8uRPPxb29ikn4yTuPa9MF2fWJ: 'Kamino Scope (prices)',
  jup3YeL8QhtSx1e253b2FDvsMNC87fDrgQZivbrndc9: 'Jupiter Lend',
  jupeiUmn818Jg1ekPURTpr4mFo29p46vygyykFJ3wZC: 'Jupiter Lend liquidity',
  MFv2hWf31Z9kbCa1snEPYctwafyhdvnV7FZnsebVacA: 'Project 0',
  [HASTRA_MINT_PROGRAM.toBase58()]: 'Hastra vault-mint',
  [HASTRA_PRIME_PROGRAM.toBase58()]: 'Hastra PRIME pool',
};

// Many RPCs refuse a program-wide query: Hermes's own first, then one that answers it
const gpaRpcs = (): Connection[] => {
  const extra = process.env.SOLANA_GPA_RPC_URL || process.env.PROJECT0_GPA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  return [connection, new Connection(extra, 'confirmed')];
};
// The 15-second reads: SOLANA_WATCH_RPC_URL, or Solana's public RPC (100 accounts a call, so about 3 calls a pass), off
// the main RPC's budget. If that fails, the main RPC, 10 accounts a call (PublicNode's most).
let fastRpc: Connection | null = null;
const fastConnection = () => (fastRpc ??= new Connection(process.env.SOLANA_WATCH_RPC_URL || 'https://api.mainnet-beta.solana.com', 'confirmed'));
const FALLBACK_BATCH = 10;

export interface WatchedPool {
  address: string;
  program: string; // which stake pool program
  mint: string;
  symbol: string;
  routeId: string | null; // the Hermes route whose token this is
  why: string[]; // why it is watched: "1,000 SOL or more", "Hermes route", "Infinity holds it", "collateral"
  sol: number; // SOL in the pool at the last reading
  value: number | null; // SOL per token at the last reading
  epoch: number | null;
  readAt: number | null;
}

interface BasketEntry {
  share: number; // of Infinity's SOL
  inputEnabled: boolean;
}

const pools = new Map<string, WatchedPool>(); // by pool address
const byMint = new Map<string, WatchedPool>();
const names = new Map<string, string>(); // mint to symbol
const last = new Map<string, Reading>(); // by pool address
const toConfirm = new Map<string, { base: Reading; kind: 'value-fall' }>();
let basket = new Map<string, BasketEntry>();
let basketAt = 0;
let basketError: string | null = null;
const calculators = new Map<string, number>(); // the programs that price Infinity's tokens, and how many each prices
let networkEpoch: number | null = null; // the newest epoch any pool counted: the epoch for a value with none of its own
const extras = new Map<string, { value: number | null; readAt: number | null; error: string | null }>(); // mSOL, INF
interface ProgramMark {
  slot: number; // when its code was last deployed
  authority: string | null; // who may upgrade it, null when no one can
}
const programMarks = new Map<string, ProgramMark & { readAt: number }>();
let programMarksLoaded = false;
let programError: string | null = null;
let collateralPriced = 0;
let discoveredAt = 0;
let discovery: { program: string; name: string; pools: number; watched: number }[] = [];
let discoveryError: string | null = null;
let lastPass: { at: number; ms: number; read: number; failed: number; error: string | null; via: string | null } | null = null;
let passes = 0;
let running = false;

const shortMint = (mint: string) => `${mint.slice(0, 4)}…${mint.slice(-4)}`;
const routeOfMint = (mint: string): RouteConfig | undefined => HERMES_ROUTES.find((route) => route.receipt?.mint === mint);
const percent = (value: number) => `${(value * 100).toFixed(Math.abs(value) >= 0.1 ? 1 : 2)}%`;
const usd = (value: number) => (value >= 1e6 ? `$${(value / 1e6).toFixed(2)}M` : value >= 1e3 ? `$${(value / 1e3).toFixed(1)}K` : `$${value.toFixed(0)}`);

export function symbolOf(mint: string): string {
  const pooled = byMint.get(mint)?.symbol;
  return routeOfMint(mint)?.receipt?.symbol ?? names.get(mint) ?? (pooled && pooled !== shortMint(mint) ? pooled : shortMint(mint));
}

export const programName = (program: string): string => PROGRAMS[program] ?? (calculators.has(program) ? `Sanctum price calculator ${shortMint(program)}` : shortMint(program));

setSubjectNamer((id) =>
  id.startsWith(SOLANA_PREFIX) ? symbolOf(id.slice(SOLANA_PREFIX.length)) : id.startsWith(PROGRAM_PREFIX) ? programName(id.slice(PROGRAM_PREFIX.length)) : null
);

// ---------- Sanctum Infinity's basket ----------

function parseBasket(data: Buffer): void {
  if (data.length % LST_STATE_SIZE !== 0) throw new Error('unexpected Infinity list');
  const count = data.length / LST_STATE_SIZE;
  let total = 0n;
  for (let i = 0; i < count; i++) total += data.readBigUInt64LE(i * LST_STATE_SIZE + 8);
  const next = new Map<string, BasketEntry>();
  const calcs = new Map<string, number>();
  for (let i = 0; i < count; i++) {
    const at = i * LST_STATE_SIZE;
    const mint = new PublicKey(data.subarray(at + 16, at + 48)).toBase58();
    const value = data.readBigUInt64LE(at + 8);
    next.set(mint, { share: total > 0n ? Number(value) / Number(total) : 0, inputEnabled: data[at] === 0 });
    const calculator = new PublicKey(data.subarray(at + 48, at + 80)).toBase58();
    calcs.set(calculator, (calcs.get(calculator) ?? 0) + 1);
  }
  // A token Infinity takes in that the watch doesn't read yet: list the pools again soon, not at the hour
  const unseen = [...next.keys()].some((mint) => !basket.has(mint) && !byMint.has(mint));
  if (unseen && basket.size > 0 && Date.now() - discoveredAt > 10 * MINUTE_MS) discoveredAt = 0;
  basket = next;
  calculators.clear();
  for (const [calculator, n] of calcs) calculators.set(calculator, n);
  basketAt = Date.now();
  basketError = null;
}

/**
 * mSOL's and INF's values and Infinity's list, in one call: the staking routes whose token isn't an SPL stake pool
 */
async function readExtras(): Promise<Finding[]> {
  const keys = [MARINADE_STATE, INFINITY_STATE, INFINITY_LIST];
  const infMint = INFINITY_ROUTE?.receipt?.mint ? new PublicKey(INFINITY_ROUTE.receipt.mint) : null;
  if (infMint) keys.push(infMint);
  let infos: (import('@solana/web3.js').AccountInfo<Buffer> | null)[];
  try {
    infos = await fastConnection().getMultipleAccountsInfo(keys, 'confirmed');
  } catch {
    infos = await connection.getMultipleAccountsInfo(keys, 'confirmed');
  }
  const at = Date.now();
  const [marinade, infState, list, infMintInfo] = infos;
  try {
    if (!list) throw new Error('no Infinity list');
    parseBasket(list.data);
  } catch (error) {
    basketError = error instanceof Error ? error.message : String(error);
  }
  const epoch = networkEpoch ?? undefined;
  const found: Finding[] = [];
  const step = async (route: RouteConfig | undefined, address: string, value: number | null, error: string | null) => {
    if (!route?.receipt) return;
    extras.set(route.id, { value, readAt: value !== null ? at : extras.get(route.id)?.readAt ?? null, error });
    if (value === null) return;
    const apy = (await getRate(route.source).catch(() => undefined))?.apy;
    const finding = poolStep({ address, mint: route.receipt.mint, symbol: route.receipt.symbol, routeId: route.id }, { at, value, epoch }, apy);
    if (finding) {
      await raiseEvent(route.id, finding, at);
      found.push(finding);
    }
  };
  const marinadeValue =
    marinade && marinade.data.length >= MARINADE_PRICE_OFFSET + 8 ? Number(marinade.data.readBigUInt64LE(MARINADE_PRICE_OFFSET)) / 2 ** 32 : null;
  await step(MARINADE_ROUTE, MARINADE_STATE.toBase58(), marinadeValue && marinadeValue > 0 ? marinadeValue : null, marinadeValue ? null : "Marinade's state not read");
  let infValue: number | null = null;
  if (infState && infMintInfo && infState.data.length >= 8 && infMintInfo.data.length >= 45) {
    const supply = Number(infMintInfo.data.readBigUInt64LE(36)) / 10 ** infMintInfo.data[44];
    const sol = Number(infState.data.readBigUInt64LE(0)) / 1e9;
    if (supply > 0 && sol > 0) infValue = sol / supply;
  }
  await step(INFINITY_ROUTE, INFINITY_STATE.toBase58(), infValue, infValue ? null : "Infinity's pool not read");
  return found;
}

export const infinityBasket = () => basket;

// ---------- Finding every pool ----------

async function readNames(mints: string[]): Promise<void> {
  const wanted = mints.filter((mint) => !names.has(mint) && !routeOfMint(mint));
  for (let i = 0; i < wanted.length; i += 100) {
    try {
      const { data } = await http.get('https://lite-api.jup.ag/tokens/v2/search', { params: { query: wanted.slice(i, i + 100).join(',') } });
      for (const token of Array.isArray(data) ? data : []) if (token?.id && token?.symbol) names.set(String(token.id), String(token.symbol));
    } catch (error) {
      logger.warn(`Solana watch: token names not read: ${error instanceof Error ? error.message : error}`);
      return;
    }
  }
}

/**
 * Every stake pool of the three programs, every hour: which to watch
 */
async function discover(): Promise<void> {
  if (Date.now() - discoveredAt < HOUR_MS) return;
  discoveredAt = Date.now();
  const found: { address: string; program: string; mint: string; sol: number }[] = [];
  const counts: typeof discovery = [];
  try {
    for (const [program, name] of Object.entries(STAKE_POOL_PROGRAMS)) {
      let accounts: readonly { pubkey: PublicKey; account: { data: Buffer } }[] | null = null;
      let lastError: unknown = null;
      for (const rpc of gpaRpcs()) {
        try {
          accounts = await rpc.getProgramAccounts(new PublicKey(program), {
            dataSlice: { offset: MINT_OFFSET, length: VALUE_OFFSET + 24 - MINT_OFFSET },
            filters: [{ dataSize: POOL_SIZE }],
          });
          break;
        } catch (error) {
          lastError = error;
        }
      }
      if (!accounts) throw lastError instanceof Error ? lastError : new Error(`no RPC listed ${name} pools`);
      for (const { pubkey, account } of accounts) {
        const data = account.data;
        if (data.length < VALUE_OFFSET + 24 - MINT_OFFSET) continue;
        const total = data.readBigUInt64LE(VALUE_OFFSET - MINT_OFFSET);
        found.push({ address: pubkey.toBase58(), program, mint: new PublicKey(data.subarray(0, 32)).toBase58(), sol: Number(total) / 1e9 });
      }
      counts.push({ program, name, pools: accounts.length, watched: 0 });
    }
  } catch (error) {
    discoveredAt = Date.now() - HOUR_MS + 5 * MINUTE_MS; // try again in 5 minutes
    discoveryError = error instanceof Error ? error.message : String(error);
    logger.warn(`Solana watch: stake pools not listed: ${discoveryError}`);
    return;
  }
  discoveryError = null;

  const routeMints = new Set(HERMES_ROUTES.flatMap((route) => (route.receipt ? [route.receipt.mint] : [])));
  const lent = new Set(collateralMints());
  const keep = new Map<string, WatchedPool>();
  for (const pool of found) {
    const why: string[] = [];
    if (pool.sol >= MIN_SOL()) why.push(`${MIN_SOL().toLocaleString('en-US')} SOL or more`);
    if (routeMints.has(pool.mint)) why.push('A Hermes route');
    if (basket.has(pool.mint)) why.push('Sanctum Infinity holds it');
    if (lent.has(pool.mint)) why.push('Collateral behind a lending route');
    if (!why.length) continue;
    const before = pools.get(pool.address);
    keep.set(pool.address, {
      address: pool.address,
      program: pool.program,
      mint: pool.mint,
      symbol: symbolOf(pool.mint),
      routeId: routeOfMint(pool.mint)?.id ?? null,
      why,
      sol: pool.sol,
      value: before?.value ?? null,
      epoch: before?.epoch ?? null,
      readAt: before?.readAt ?? null,
    });
  }
  await readNames([...keep.values()].map((pool) => pool.mint));
  pools.clear();
  byMint.clear();
  for (const pool of keep.values()) {
    pool.symbol = symbolOf(pool.mint);
    pools.set(pool.address, pool);
    // Two pools can share a mint only by mistake: the larger one is the token's
    const other = byMint.get(pool.mint);
    if (!other || other.sol < pool.sol) byMint.set(pool.mint, pool);
  }
  for (const count of counts) count.watched = [...keep.values()].filter((pool) => pool.program === count.program).length;
  discovery = counts;
  logger.info(`Solana watch: ${keep.size} of ${found.length} stake pools watched`);
}

// ---------- The programs routes run on ----------

/** Every program a route runs on, with the routes on each, for the program watch and the admin */
export function routePrograms(route: RouteConfig): string[] {
  const out: string[] = [];
  switch (route.source.kind) {
    case 'stake-pool': {
      const pool = pools.get(route.source.pool);
      out.push(pool?.program ?? 'SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy');
      break;
    }
    case 'marinade':
      out.push('MarBmsSgKXdrN1egZf5sqe1TMai9K1rChYNDJgjq7aD');
      break;
    case 'infinity':
      out.push('5ocnV1qiCgaQR8Jb8xWnVbApfaygJ8tNoZfgPwsgx9kx', ...calculators.keys());
      break;
    case 'kamino':
      out.push('KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD', 'HFn8GnPADiny6XqUoWE8uRPPxb29ikn4yTuPa9MF2fWJ');
      break;
    case 'kamino-vault':
      out.push(
        'KvauGMspG5k6rtzrqqn7WNn3oZdyKqLKwK2XWQ8FLjd',
        'KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD',
        'FarmsPZpWu9i7Kky8tPN37rs2TpmMrAZrC7S7vJa91Hr',
        'HFn8GnPADiny6XqUoWE8uRPPxb29ikn4yTuPa9MF2fWJ'
      );
      break;
    case 'jupiter-lend':
      out.push('jup3YeL8QhtSx1e253b2FDvsMNC87fDrgQZivbrndc9', 'jupeiUmn818Jg1ekPURTpr4mFo29p46vygyykFJ3wZC');
      break;
    case 'project0':
      out.push('MFv2hWf31Z9kbCa1snEPYctwafyhdvnV7FZnsebVacA');
      break;
    case 'hastra':
      out.push(HASTRA_MINT_PROGRAM.toBase58(), HASTRA_PRIME_PROGRAM.toBase58());
      break;
    case 'onre':
      out.push('onreuGhHHgVzMWSkj2oQDLDtvvGvoepBPkqyaubFcwe');
      break;
    case 'perena':
      out.push('save8RQVPMWNTzU18t3GBvBkN9hT7jsGjiCQ28FpD9H');
      break;
  }
  return out;
}

// The programs the routes Hermes offers run on, and Infinity's price calculators
const watchedPrograms = (): string[] => [...new Set([...HERMES_ROUTES.flatMap((route) => routePrograms(route)), ...calculators.keys()])];
const programData = new Map<string, PublicKey>();
const programDataOf = (program: string): PublicKey => {
  let found = programData.get(program);
  if (!found) {
    [found] = PublicKey.findProgramAddressSync([new PublicKey(program).toBuffer()], UPGRADEABLE_LOADER);
    programData.set(program, found);
  }
  return found;
};

async function loadProgramMarks(): Promise<void> {
  if (programMarksLoaded) return;
  programMarksLoaded = true;
  if (!db || !(await dbReady())) return;
  try {
    const { rows } = await db.query(`select value from app_settings where key = 'program_marks'`);
    if (!rows.length) return;
    const stored = JSON.parse(rows[0].value) as Record<string, ProgramMark>;
    for (const [program, mark] of Object.entries(stored)) {
      if (!programMarks.has(program)) programMarks.set(program, { ...mark, readAt: 0 });
    }
  } catch (error) {
    logger.warn(`Program marks not read: ${error instanceof Error ? error.message : error}`);
  }
}

async function saveProgramMarks(): Promise<void> {
  if (!db || !(await dbReady())) return;
  const value = JSON.stringify(Object.fromEntries([...programMarks].map(([program, mark]) => [program, { slot: mark.slot, authority: mark.authority }])));
  await db
    .query(`insert into app_settings (key, value) values ('program_marks', $1) on conflict (key) do update set value = excluded.value`, [value])
    .catch((error) => logger.warn(`Program marks not saved: ${error instanceof Error ? error.message : error}`));
}

/**
 * What one program's change means, in words, or null when nothing changed
 */
export function programFinding(program: string, before: ProgramMark | null, after: ProgramMark): Finding | null {
  if (!before) return null;
  const name = programName(program);
  const routes = HERMES_ROUTES.filter((route) => routePrograms(route).includes(program)).map((route) => (route.name.endsWith(route.token) ? route.name : `${route.name} ${route.token}`));
  const on = routes.length ? ` Routes on it: ${routes.join(', ')}.` : '';
  if (after.slot !== before.slot) {
    return {
      kind: 'program',
      title: `${name}'s program was upgraded`,
      detail: `Its code was deployed again at slot ${after.slot.toLocaleString('en-US')} (last at slot ${before.slot.toLocaleString('en-US')}).${on} Protocols upgrade often: check the protocol's announcement before anything else.`,
      reason: `${name}'s program was upgraded`,
      measured: after.slot - before.slot,
      normal: null,
      threshold: 0,
      hold: false,
    };
  }
  if (after.authority !== before.authority) {
    const who = (key: string | null) => (key ? shortMint(key) : 'no one');
    return {
      kind: 'program',
      title: after.authority ? `Who may upgrade ${name}'s program changed` : `${name}'s program can no longer be upgraded`,
      detail: `Its upgrade authority went from ${who(before.authority)} to ${who(after.authority)}.${on}`,
      reason: `${name}'s upgrade authority changed`,
      measured: 0,
      normal: null,
      threshold: 0,
      hold: false,
    };
  }
  return null;
}

/**
 * When each program's code was last deployed and who may upgrade it, in one call (the first 45 bytes of each program's
 * data account). A change is recorded under "prog:<program>" for the admin.
 */
async function readPrograms(): Promise<void> {
  await loadProgramMarks();
  const programs = watchedPrograms();
  const keys = programs.map(programDataOf);
  const config = { dataSlice: { offset: 0, length: 45 }, commitment: 'confirmed' as const };
  let infos: (import('@solana/web3.js').AccountInfo<Buffer> | null)[];
  try {
    infos = await fastConnection().getMultipleAccountsInfo(keys, config);
  } catch {
    infos = [];
    for (let i = 0; i < keys.length; i += FALLBACK_BATCH) infos.push(...(await connection.getMultipleAccountsInfo(keys.slice(i, i + FALLBACK_BATCH), config)));
  }
  const at = Date.now();
  let changed = false;
  let missing = 0;
  for (const [i, info] of infos.entries()) {
    const program = programs[i];
    // ProgramData: tag 3 (u32), the slot it was last deployed (u64), then an optional upgrade authority
    if (!info || info.data.length < 13 || info.data.readUInt32LE(0) !== 3) {
      missing += 1;
      continue;
    }
    const mark: ProgramMark = {
      slot: Number(info.data.readBigUInt64LE(4)),
      authority: info.data[12] === 1 && info.data.length >= 45 ? new PublicKey(info.data.subarray(13, 45)).toBase58() : null,
    };
    const before = programMarks.get(program) ?? null;
    programMarks.set(program, { ...mark, readAt: at });
    if (!before || before.slot !== mark.slot || before.authority !== mark.authority) changed = true;
    const finding = programFinding(program, before, mark);
    if (finding) await raiseEvent(`${PROGRAM_PREFIX}${program}`, finding, at);
  }
  programError = missing ? `${missing} program${missing === 1 ? '' : 's'} not read` : null;
  if (changed) await saveProgramMarks();
}

// ---------- The 15-second pass ----------

/**
 * One pool's new reading against its last: a finding for the route, or for "sol:<mint>"
 */
export function poolStep(pool: Pick<WatchedPool, 'address' | 'mint' | 'symbol' | 'routeId'>, reading: Reading, apy?: number): Finding | null {
  const before = last.get(pool.address);
  // A node behind the chain answered with an epoch already passed: not a reading
  if (before?.epoch !== undefined && reading.epoch !== undefined && reading.epoch < before.epoch) return null;
  last.set(pool.address, reading);
  const route = pool.routeId ? getRoute(pool.routeId) : undefined;
  const subject = { name: route?.receipt?.symbol ?? pool.symbol, unit: 'SOL', staking: true };
  const normal = pool.routeId ? normalOf(pool.routeId) : null;

  const waiting = toConfirm.get(pool.address);
  if (waiting) {
    toConfirm.delete(pool.address);
    const held = valueMoveFinding(subject, waiting.base, reading, normal, apy);
    if (held) return held; // the fall held, or the value now stands above where it was: both read whole
    return null; // the fall didn't hold: one reading out of step
  }
  if (!before) return null;
  const found = valueMoveFinding(subject, before, reading, normal, apy);
  if (!found) return null;
  // The pool's SOL and supply sit in one account read whole, so a jump is real at once. A fall waits for the next.
  if (found.kind === 'value-jump') return found;
  toConfirm.set(pool.address, { base: before, kind: 'value-fall' });
  return null;
}

type Slice = (import('@solana/web3.js').AccountInfo<Buffer> | null)[];

// One batch of pools' SOL, supply and epoch: the watch RPC, else the main one 10 at a time
async function readSlices(keys: PublicKey[]): Promise<{ infos: Slice; via: 'watch' | 'main' }> {
  const config = { dataSlice: { offset: VALUE_OFFSET, length: 24 }, commitment: 'confirmed' as const };
  try {
    return { infos: await fastConnection().getMultipleAccountsInfo(keys, config), via: 'watch' };
  } catch (error) {
    const parts: Slice[] = [];
    for (let i = 0; i < keys.length; i += FALLBACK_BATCH * 3) {
      parts.push(
        ...(await Promise.all(
          [0, 1, 2]
            .map((k) => keys.slice(i + k * FALLBACK_BATCH, i + (k + 1) * FALLBACK_BATCH))
            .filter((chunk) => chunk.length)
            .map((chunk) => connection.getMultipleAccountsInfo(chunk, config))
        ))
      );
    }
    return { infos: parts.flat(), via: 'main' };
  }
}

async function readPools(): Promise<{ read: number; failed: number; error: string | null; via: string | null }> {
  const list = [...pools.values()];
  let read = 0;
  let failed = 0;
  let error: string | null = null;
  let via: string | null = null;
  for (let i = 0; i < list.length; i += BATCH) {
    const chunk = list.slice(i, i + BATCH);
    let infos: Slice;
    try {
      const answer = await readSlices(chunk.map((pool) => new PublicKey(pool.address)));
      infos = answer.infos;
      via = via === null || via === answer.via ? answer.via : 'both';
    } catch (e) {
      failed += chunk.length;
      error = e instanceof Error ? e.message : String(e);
      continue;
    }
    const at = Date.now();
    for (const [j, info] of infos.entries()) {
      const pool = chunk[j];
      if (!info || info.data.length < 24) {
        failed += 1;
        continue;
      }
      const total = info.data.readBigUInt64LE(0);
      const supply = info.data.readBigUInt64LE(8);
      const epoch = Number(info.data.readBigUInt64LE(16));
      if (supply === 0n) continue;
      if (networkEpoch === null || epoch > networkEpoch) networkEpoch = epoch;
      read += 1;
      const value = Number(total) / Number(supply);
      Object.assign(pool, { sol: Number(total) / 1e9, value, epoch, readAt: at });
      const route = pool.routeId ? getRoute(pool.routeId) : undefined;
      const apy = route ? (await getRate(route.source).catch(() => undefined))?.apy : undefined;
      const finding = poolStep(pool, { at, value, epoch }, apy);
      if (!finding) continue;
      if (pool.routeId) await raiseEvent(pool.routeId, finding, at);
      else await raiseEvent(`${SOLANA_PREFIX}${pool.mint}`, { ...finding, hold: false }, at);
    }
  }
  return { read, failed, error, via };
}

/**
 * Read every watched pool once, then link every open value event to the routes exposed to it. Every 15 seconds.
 */
export async function runSolanaWatch(): Promise<void> {
  if (running) return;
  running = true;
  const started = Date.now();
  try {
    // Infinity's list before the first listing of pools, so every token it holds is kept
    if (!basketAt) await readExtras().catch(() => undefined);
    await discover();
    const result = await readPools();
    // mSOL, INF and Infinity's list after the pools, so the epoch they're read in is known
    await readExtras().catch((error) => logger.warn(`Solana watch: mSOL and INF not read: ${error instanceof Error ? error.message : error}`));
    await readPrograms().catch((error) => {
      programError = error instanceof Error ? error.message : String(error);
    });
    lastPass = { at: started, ms: Date.now() - started, ...result };
    passes += 1;
    await syncExposure();
    collateralPriced = await repriceCollateral(EXPOSURE_ALERT_SHARE);
    if (collateralPriced) await runCollateralWatch();
  } catch (error) {
    lastPass = { at: started, ms: Date.now() - started, read: 0, failed: pools.size, error: error instanceof Error ? error.message : String(error), via: null };
    logger.warn(`Solana watch failed: ${lastPass.error}`);
  } finally {
    running = false;
  }
}

export function startSolanaWatch(): NodeJS.Timeout {
  void runSolanaWatch();
  return setInterval(() => void runSolanaWatch(), FAST_MS());
}

// ---------- Exposure ----------

export interface Exposure {
  routeId: string;
  name: string;
  how: 'infinity' | 'collateral';
  share: number; // of the route
  depositedUsd: number | null;
  inputEnabled: boolean | null; // Infinity: whether it still takes the token in
  action: 'pause' | 'alert' | 'record'; // what the rule does for a sign on this token
}

/** The mint a value event is about: a route's token, or "sol:<mint>" */
function mintOf(event: Pick<WatchEvent, 'routeId'>): string | null {
  if (event.routeId.startsWith(SOLANA_PREFIX)) return event.routeId.slice(SOLANA_PREFIX.length);
  return getRoute(event.routeId)?.receipt?.mint ?? null;
}

/**
 * Every Hermes route exposed to a token, and what a sign on it does there
 */
export function exposureOf(mint: string, sign: { kind: string; inEpoch?: boolean } | null, selfRouteId: string | null = null): Exposure[] {
  const out: Exposure[] = [];
  const level = (share: number): Exposure['action'] => (share >= EXPOSURE_HOLD_SHARE ? 'pause' : share >= EXPOSURE_ALERT_SHARE ? 'alert' : 'record');
  // The Hylo signature: a value pushed up inside one epoch. Any protocol that takes the token in, or lets borrowers post
  // it, at that value can be drained the way Hylo was, so the route pauses whatever its share.
  const pushed = sign?.kind === 'value-jump' && sign.inEpoch === true;
  const entry = basket.get(mint);
  if (INFINITY_ROUTE && entry && INFINITY_ROUTE.id !== selfRouteId) {
    const pumped = pushed && entry.inputEnabled;
    out.push({
      routeId: INFINITY_ROUTE.id,
      name: INFINITY_ROUTE.name,
      how: 'infinity',
      share: entry.share,
      depositedUsd: null,
      inputEnabled: entry.inputEnabled,
      action: pumped ? 'pause' : level(entry.share),
    });
  }
  for (const found of collateralExposure(mint)) {
    if (found.routeId === selfRouteId) continue;
    out.push({
      routeId: found.routeId,
      name: getRoute(found.routeId)?.name ?? found.routeId,
      how: 'collateral',
      share: found.share,
      depositedUsd: found.depositedUsd,
      inputEnabled: null,
      action: pushed ? 'pause' : level(found.share),
    });
  }
  return out.sort((a, b) => b.share - a.share);
}

/**
 * The exposure event a sign on a token raises on one route, or null when it is only recorded
 */
export function exposureFinding(source: Pick<WatchEvent, 'kind' | 'title' | 'detail' | 'measured' | 'inEpoch'>, symbol: string, exposure: Exposure): Finding | null {
  if (exposure.action === 'record') return null;
  const route = getRoute(exposure.routeId);
  if (!route) return null;
  const moved = source.kind === 'value-jump' ? `jumped ${percent(source.measured)}${source.inEpoch ? ' inside one epoch' : ''}` : `fell ${percent(-source.measured)}`;
  const first = source.detail.match(/^.*?\.(?=\s|$)/)?.[0] ?? source.detail;
  if (exposure.how === 'infinity') {
    const live =
      source.kind === 'value-jump' && exposure.inputEnabled
        ? ` Sanctum Infinity values each staking token it holds at its pool's live value and still takes ${symbol} in, the way Hylo valued hyloSOL, so a pushed value can be swapped into Infinity for more SOL than the token is worth.`
        : ` Infinity's own value moves with ${symbol}'s.`;
    return {
      kind: 'exposure',
      title: `${symbol}, a token Sanctum Infinity holds, ${moved}`,
      detail: `${first}${live} ${symbol} is ${percent(exposure.share)} of the SOL in Infinity.`,
      reason: `${symbol}, a token Infinity holds, ${moved}`,
      measured: exposure.share,
      normal: null,
      threshold: exposure.action === 'pause' && exposure.share < EXPOSURE_HOLD_SHARE ? 0 : EXPOSURE_ALERT_SHARE,
      hold: exposure.action === 'pause',
    };
  }
  const why =
    source.kind === 'value-jump'
      ? source.inEpoch
        ? `${route.name} lets borrowers post it, so a value pushed up inside one epoch lets them borrow more than it is worth, the way Hylo was drained.`
        : 'A lending market that values it at its pool\'s value lets borrowers take more against it while that value is pushed up, the way Hylo was drained.'
      : 'A loan backed by it can go bad if its value doesn\'t come back.';
  return {
    kind: 'exposure',
    title: `${symbol}, collateral in ${route.name}, ${moved}`,
    detail: `${first} Borrowers have ${usd(exposure.depositedUsd ?? 0)} of it posted where it can back loans of the ${route.token} in ${route.name}, ${percent(exposure.share)} of it. ${why}`,
    reason: `${symbol}, posted as collateral against its loans, ${moved}`,
    measured: exposure.share,
    normal: null,
    threshold: exposure.action === 'pause' && exposure.share < EXPOSURE_HOLD_SHARE ? 0 : EXPOSURE_ALERT_SHARE,
    hold: exposure.action === 'pause',
  };
}

/**
 * Every open value jump or fall, on a route's token or any staking token, raised on the routes exposed to it. The
 * exposure event is dated by the sign's last reading, so it closes a day after the sign does, and a hold an operator
 * lifted stays lifted until a new sign.
 */
export async function syncExposure(): Promise<void> {
  for (const event of openValueEvents()) {
    const mint = mintOf(event);
    if (!mint) continue;
    const selfRouteId = event.routeId.startsWith(SOLANA_PREFIX) ? null : event.routeId;
    for (const exposure of exposureOf(mint, event, selfRouteId)) {
      const finding = exposureFinding(event, symbolOf(mint), exposure);
      if (!finding) continue;
      if (event.lastAt <= liftedAt(exposure.routeId)) continue;
      await raiseEvent(exposure.routeId, finding, event.lastAt);
    }
  }
}

// ---------- Reading it ----------

export interface SolanaWatchReport {
  everyMs: number;
  minSol: number;
  programs: { program: string; name: string; pools: number; watched: number }[];
  watched: number;
  discoveredAt: string | null;
  discoveryError: string | null;
  basket: { tokens: number; readAt: string | null; error: string | null };
  lastPass: { at: string; ms: number; read: number; failed: number; error: string | null; via: string | null } | null;
  passes: number;
  pools: (Omit<WatchedPool, 'readAt'> & { programName: string; readAt: string | null; infinityShare: number | null })[];
  // The staking routes whose token isn't an SPL stake pool, read in the same pass
  tokens: { routeId: string; name: string; symbol: string; value: number | null; readAt: string | null; error: string | null }[];
  // The code of every program a route runs on
  code: { program: string; name: string; slot: number | null; authority: string | null; readAt: string | null; routes: string[] }[];
  programError: string | null;
  // Collateral priced in the pass, and when
  collateral: { priced: number; pricedAt: string | null };
}

export function solanaWatchReport(): SolanaWatchReport {
  return {
    everyMs: FAST_MS(),
    minSol: MIN_SOL(),
    programs: discovery,
    watched: pools.size,
    discoveredAt: discoveredAt && !discoveryError ? new Date(discoveredAt).toISOString() : null,
    discoveryError,
    basket: { tokens: basket.size, readAt: basketAt ? new Date(basketAt).toISOString() : null, error: basketError },
    lastPass: lastPass ? { ...lastPass, at: new Date(lastPass.at).toISOString() } : null,
    passes,
    pools: [...pools.values()]
      .sort((a, b) => b.sol - a.sol)
      .map((pool) => ({
        ...pool,
        programName: STAKE_POOL_PROGRAMS[pool.program] ?? pool.program,
        readAt: pool.readAt ? new Date(pool.readAt).toISOString() : null,
        infinityShare: basket.get(pool.mint)?.share ?? null,
      })),
    tokens: [MARINADE_ROUTE, INFINITY_ROUTE].flatMap((route) => {
      if (!route?.receipt) return [];
      const read = extras.get(route.id);
      return [
        {
          routeId: route.id,
          name: route.name,
          symbol: route.receipt.symbol,
          value: read?.value ?? null,
          readAt: read?.readAt ? new Date(read.readAt).toISOString() : null,
          error: read?.error ?? null,
        },
      ];
    }),
    code: watchedPrograms().map((program) => {
      const mark = programMarks.get(program);
      return {
        program,
        name: programName(program),
        slot: mark?.slot ?? null,
        authority: mark?.authority ?? null,
        readAt: mark?.readAt ? new Date(mark.readAt).toISOString() : null,
        routes: HERMES_ROUTES.filter((route) => routePrograms(route).includes(program)).map((route) => route.id),
      };
    }),
    programError,
    collateral: { priced: collateralPriced, pricedAt: collateralFastPricedAt() ? new Date(collateralFastPricedAt()).toISOString() : null },
  };
}

/** The pool a token is read from, when watched */
export const watchedPoolOf = (mint: string): WatchedPool | null => byMint.get(mint) ?? null;

/** For tests: forget the readings, and set the basket and pools by hand */
export function resetSolanaWatchForTests(setup?: { basket?: Map<string, BasketEntry>; pools?: WatchedPool[] }): void {
  last.clear();
  toConfirm.clear();
  pools.clear();
  byMint.clear();
  if (setup?.basket) {
    basket = setup.basket;
    basketAt = Date.now();
  }
  for (const pool of setup?.pools ?? []) {
    pools.set(pool.address, pool);
    byMint.set(pool.mint, pool);
  }
  if (setup?.pools) discoveredAt = Date.now();
  programMarks.clear();
  programMarksLoaded = true;
}

/** For tests: one program read, as readPrograms reads it */
export async function programStepForTests(program: string, mark: ProgramMark): Promise<Finding | null> {
  const before = programMarks.get(program) ?? null;
  programMarks.set(program, { ...mark, readAt: Date.now() });
  const finding = programFinding(program, before, mark);
  if (finding) await raiseEvent(`${PROGRAM_PREFIX}${program}`, finding);
  return finding;
}
