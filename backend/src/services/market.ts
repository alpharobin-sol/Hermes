import { PublicKey } from '@solana/web3.js';
import { StakePoolLayout, ValidatorListLayout } from '@solana/spl-stake-pool';
import { logger } from '../utils/logger';
import { KAMINO_MAIN_MARKET, PROJECT0_GROUP, HERMES_ROUTES, RouteConfig, TOKENS } from '../registry/routes';
import { cached, Cached } from './cache';
import { dbReady, pool } from './db';
import { jupiterLendGet } from './jupiter';
import { BANK_STATES, readBank, readBankConfig } from './project0';
import { readPrime } from './hastra';
import { readOnre } from './onre';
import { readPerena } from './perena';
import { connection, http } from './rates';

/**
 * MARKET RISK
 * What each route's market looks like right now, read live, so the router and the Safety Score weigh more than APY.
 *
 * Terms: the room left under a deposit limit, borrowers' terms (the highest LTV any collateral gets against the
 * token, and where those loans are liquidated), the borrow limit, a withdrawal cap, and the protocol's cut.
 *
 * Backing: a check, from the chain, that what holders are owed is there.
 * - Stake pools: the validator list and the reserve hold the SOL the pool counts, every entry is current for the
 *   epoch, and no more tokens exist than the pool counts. Between an epoch's start and the pool's update the check
 *   waits instead of failing.
 * - Marinade: its stake, the SOL cooling down and its reserve, less unstake tickets, back mSOL's price.
 * - Sanctum Infinity: the SOL value it records for each token it holds adds up to its total.
 * - Kamino Lend: the reserve's vault holds the liquidity the reserve reports as free.
 * - Kamino vaults: the cTokens the vault holds, at each reserve's rate on chain, and its unlent tokens back its shares
 *   at the price Kamino reports.
 * - Every route: the value of a token or a share never falls. A fall means a loss was spread over holders, and the
 *   route shows it for 30 days.
 * A failed check takes 25 points off the Safety Score (services/safety.ts), which takes the route out of Top rated.
 *
 * Parameters: each market's settings (LTV, limits, fees, the rate curve, the price feed). Hermes keeps the latest
 * (market_params) and records every change with its date, before and after (market_changes), so a route shows what
 * changed and the people who hold or watch it get an alert.
 *
 * Read every 10 minutes. A source that fails keeps its last reading for a day; after that its routes show no market.
 */

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const LOSS_SHOWN_MS = 30 * DAY_MS;
const SOURCE_OPTIONS = { ttlMs: 10 * MINUTE_MS, maxStaleMs: DAY_MS, retryAfterMs: 5 * MINUTE_MS };
const KAMINO_API = () => process.env.KAMINO_API_URL || 'https://api.kamino.finance';
const KAMINO_LEND_PROGRAM = new PublicKey('KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD');
const U64_MAX = 0xffffffffffffffffn;
// A backing check fails only past these gaps, so rounding never reads as a shortfall
const SHORT_GAP = 1e-4;
const VAULT_SHORT_GAP = 1e-3; // a reserve's rate on chain lags its accrued interest until someone refreshes it

export interface Borrowers {
  ltv: number; // the highest share of their collateral's value borrowers may take, decimal
  liquidation: number; // where those loans are liquidated
  collateral: number; // kinds of collateral borrowers can post
  against: string | null; // the collateral that gets the highest LTV
}

export interface MarketTerms {
  depositLimit: number | null; // in the route's token. null: no limit
  depositRoom: number | null; // what is left under the limit
  borrowLimit: number | null;
  borrowers: Borrowers | null;
  withdrawalCap: { capacity: number; left: number; hours: number } | null; // the most that can leave per interval
  fee: { share: number; of: 'interest' | 'rewards' } | null; // the protocol's or pool's cut
}

export type BackingStatus = 'ok' | 'waiting' | 'short' | 'loss';

export interface Backing {
  status: BackingStatus;
  detail: string;
  source: string;
  checkedAt: string;
}

export interface RouteMarket {
  terms: MarketTerms;
  sources: string[]; // where the terms were read
  backing: Backing | null;
}

export interface MarketChange {
  at: string;
  label: string;
  before: string;
  after: string;
}

type ParamValue = string | number | null;
type Params = Record<string, ParamValue>;

interface TermsReading {
  terms: Partial<MarketTerms>;
  params: Params;
  source: string; // where the terms are read, for the route's Market section
}

interface BackingReading {
  status: 'ok' | 'waiting' | 'short';
  detail: string;
  source: string;
  // A value that only rises: SOL per staking token, or tokens per share
  mark?: { value: number; tolerance: number; subject: string; meaning: string };
}

interface Reading {
  terms?: TermsReading;
  backing?: BackingReading;
}

// ---------- Formatting ----------

// Drops trailing zeros after a decimal point: "1.50" reads 1.5, "200" stays 200
const trim = (text: string) => (text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text);

function compact(value: number): string {
  const abs = Math.abs(value);
  const short = (n: number) => trim(n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2));
  if (abs >= 1e9) return `${short(value / 1e9)}B`;
  if (abs >= 1e6) return `${short(value / 1e6)}M`;
  if (abs >= 1e4) return `${short(value / 1e3)}K`;
  return value.toLocaleString('en-US', { maximumFractionDigits: abs >= 100 ? 0 : 2 });
}

const percent = (share: number) => `${trim((share * 100).toFixed(2))}%`;
const fine = (share: number) => `${(share * 100).toPrecision(2)}%`;
const day = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

type Format = 'token' | 'percent' | 'count' | 'text' | 'hours' | 'seconds' | 'factor';

// What each parameter is called on the site, and how its value reads
const PARAMS: Record<string, { label: string; format: Format }> = {
  depositLimit: { label: 'Deposit limit', format: 'token' },
  borrowLimit: { label: 'Borrow limit', format: 'token' },
  borrowersLtv: { label: "Borrowers' highest LTV", format: 'percent' },
  borrowersLiquidation: { label: 'Liquidation at that LTV', format: 'percent' },
  collateralKinds: { label: 'Kinds of collateral', format: 'count' },
  collateralLtv: { label: 'LTV as collateral', format: 'percent' },
  collateralLiquidation: { label: 'Liquidation as collateral', format: 'percent' },
  borrowFactor: { label: 'Borrow factor', format: 'factor' },
  protocolFee: { label: "Protocol's cut of interest", format: 'percent' },
  withdrawalCap: { label: 'Withdrawal cap', format: 'token' },
  withdrawalCapHours: { label: 'Withdrawal cap period', format: 'hours' },
  liquidationBonus: { label: 'Liquidation bonus', format: 'text' },
  status: { label: 'Status', format: 'text' },
  oracle: { label: 'Price feed', format: 'text' },
  epochFee: { label: "Pool's cut of staking rewards", format: 'percent' },
  nextEpochFee: { label: "Pool's cut from next epoch", format: 'percent' },
  solDepositFee: { label: 'Deposit fee', format: 'percent' },
  solWithdrawalFee: { label: 'Withdrawal fee', format: 'percent' },
  depositAuthority: { label: 'Who can deposit', format: 'text' },
  rewardFee: { label: "Marinade's cut of staking rewards", format: 'percent' },
  stakingCap: { label: 'Staking cap', format: 'token' },
  paused: { label: 'Paused', format: 'text' },
  assetWeightInit: { label: 'Weight as collateral', format: 'percent' },
  liabilityWeightInit: { label: 'Collateral needed to borrow', format: 'percent' },
  liabilityWeightMaint: { label: 'Collateral where loans are liquidated', format: 'percent' },
  oracleMaxAge: { label: 'Oldest price accepted', format: 'seconds' },
  rateCurve: { label: 'Borrow rate curve', format: 'text' },
  performanceFee: { label: "Vault's cut of interest", format: 'percent' },
  managementFee: { label: 'Yearly management fee', format: 'percent' },
  reserves: { label: 'Reserves the vault can lend to', format: 'count' },
};

function formatParam(key: string, value: ParamValue, token: string): string {
  if (value === null || value === undefined) return 'none';
  const format = PARAMS[key]?.format ?? 'text';
  if (typeof value === 'string') return value;
  switch (format) {
    case 'token':
      return `${compact(value)} ${token}`;
    case 'percent':
      return percent(value);
    case 'count':
      return String(value);
    case 'hours':
      return value === 24 ? 'a day' : `${value} hours`;
    case 'seconds':
      return value >= 120 ? `${Math.round(value / 60)} minutes` : `${value} seconds`;
    case 'factor':
      return `${value}x`;
    default:
      return String(value);
  }
}

// ---------- Reading many accounts ----------

async function accounts(keys: PublicKey[]) {
  // Free RPCs cap a multiple-account read at 10
  const out = [];
  for (let i = 0; i < keys.length; i += 10) out.push(...(await connection.getMultipleAccountsInfo(keys.slice(i, i + 10))));
  return out;
}

const tokenAmount = (data: Buffer) => data.readBigUInt64LE(64); // an SPL token account's balance
const mintSupply = (data: Buffer) => data.readBigUInt64LE(36);
const toNumber = (raw: bigint, decimals: number) => Number(raw) / 10 ** decimals;
const feeShare = (fee: { numerator: { toString(): string }; denominator: { toString(): string } } | undefined) => {
  if (!fee) return null;
  const denominator = Number(fee.denominator.toString());
  return denominator > 0 ? Number(fee.numerator.toString()) / denominator : 0;
};

// ---------- Stake pools ----------

const STAKE_ACCOUNT_SIZE = 200;

// Keyed by pool address
const stakePools = cached(
  'stake pool markets',
  async () => {
    const routes = HERMES_ROUTES.filter((route) => route.source.kind === 'stake-pool');
    const addresses = [...new Set(routes.map((route) => (route.source.kind === 'stake-pool' ? route.source.pool : '')))];
    const [infos, epochInfo, rent] = await Promise.all([
      accounts(addresses.map((address) => new PublicKey(address))),
      connection.getEpochInfo(),
      connection.getMinimumBalanceForRentExemption(STAKE_ACCOUNT_SIZE),
    ]);
    const pools = infos.map((info) => (info ? StakePoolLayout.decode(info.data) : null));
    const extra = await accounts(pools.flatMap((p) => (p ? [p.reserveStake, p.poolMint] : [])));
    const out = new Map<string, Reading>();
    let next = 0;
    for (const [i, p] of pools.entries()) {
      if (!p) continue;
      const reserveInfo = extra[next++];
      const mintInfo = extra[next++];
      const listInfo = await connection.getAccountInfo(p.validatorList);
      if (!reserveInfo || !mintInfo || !listInfo) continue;
      const route = routes.find((r) => r.source.kind === 'stake-pool' && r.source.pool === addresses[i])!;
      const symbol = route.receipt?.symbol ?? 'the token';
      const list = (ValidatorListLayout.decode(listInfo.data) as { validators: { activeStakeLamports: unknown; transientStakeLamports: unknown; lastUpdateEpoch: unknown }[] }).validators;

      const total = BigInt(p.totalLamports.toString());
      const supply = BigInt(p.poolTokenSupply.toString());
      const staked = list.reduce((sum, v) => sum + BigInt(String(v.activeStakeLamports)) + BigInt(String(v.transientStakeLamports)), 0n);
      const reserve = BigInt(reserveInfo.lamports) > BigInt(rent) ? BigInt(reserveInfo.lamports) - BigInt(rent) : 0n;
      const held = staked + reserve;
      const minted = mintSupply(mintInfo.data);
      const behind = list.filter((v) => Number(String(v.lastUpdateEpoch)) < epochInfo.epoch).length;
      const poolEpoch = Number(p.lastUpdateEpoch.toString());
      const sol = (raw: bigint) => compact(toNumber(raw, 9));

      let backing: BackingReading;
      const base = { source: 'The stake pool, its validators and reserve, on chain' };
      if (poolEpoch < epochInfo.epoch || behind > 0) {
        const late = epochInfo.epoch - poolEpoch;
        backing = {
          ...base,
          status: 'waiting',
          detail: `The pool hasn't counted epoch ${epochInfo.epoch} yet (${list.length - behind} of ${list.length} validators done${late > 1 ? `, ${late} epochs behind` : ''}). Hermes checks again once it has.`,
        };
      } else if (total > held && Number(total - held) / Number(total) > SHORT_GAP) {
        backing = {
          ...base,
          status: 'short',
          detail: `The pool counts ${sol(total)} SOL behind ${symbol}, but its ${list.length} validators and reserve hold ${sol(held)} SOL: ${sol(total - held)} SOL less.`,
        };
      } else if (minted > supply && Number(minted - supply) / Number(supply) > 1e-6) {
        backing = {
          ...base,
          status: 'short',
          detail: `${compact(toNumber(minted, 9))} ${symbol} exist, ${compact(toNumber(minted - supply, 9))} more than the pool counts.`,
        };
      } else {
        backing = {
          ...base,
          status: 'ok',
          detail: `The pool's ${list.length === 1 ? 'validator' : `${list.length} validators`} and its reserve hold ${sol(held)} SOL, all the SOL it counts behind ${symbol}, and no more ${symbol} exist than it counts. Checked at epoch ${epochInfo.epoch}.`,
        };
      }
      if (supply > 0n) {
        backing.mark = {
          value: Number(total) / Number(supply),
          tolerance: 1e-7,
          subject: `${symbol}'s SOL value`,
          meaning: 'A staking token loses value only when its pool loses SOL.',
        };
      }

      const epochFee = feeShare(p.epochFee);
      const nextFee = feeShare(p.nextEpochFee);
      out.set(addresses[i], {
        backing,
        terms: {
          source: "The stake pool's account, on chain",
          terms: { fee: epochFee !== null ? { share: epochFee, of: 'rewards' } : null },
          params: {
            epochFee,
            nextEpochFee: nextFee !== null && nextFee !== epochFee ? nextFee : null,
            solDepositFee: feeShare(p.solDepositFee),
            solWithdrawalFee: feeShare(p.solWithdrawalFee),
            depositAuthority: p.solDepositAuthority ? 'approved depositors only' : 'anyone',
          },
        },
      });
    }
    return out;
  },
  SOURCE_OPTIONS
);

// ---------- Marinade ----------

const marinade = cached(
  'Marinade market',
  async (): Promise<Reading> => {
    const { Marinade, MarinadeConfig } = await import('@marinade.finance/marinade-ts-sdk');
    const { state } = await new Marinade(new MarinadeConfig({ connection })).getMarinadeState();
    const n = (value: { toString(): string }) => BigInt(value.toString());
    const backed =
      n(state.validatorSystem.totalActiveBalance) +
      n(state.stakeSystem.delayedUnstakeCoolingDown) +
      n(state.emergencyCoolingDown) +
      n(state.availableReserveBalance) -
      n(state.circulatingTicketBalance);
    const supply = n(state.msolSupply);
    const price = Number(n(state.msolPrice)) / 2 ** 32;
    const perToken = Number(backed) / Number(supply);
    const mint = await connection.getAccountInfo(state.msolMint);
    if (!mint || !(supply > 0n) || !(price > 0)) throw new Error('no Marinade state');
    const minted = mintSupply(mint.data);
    const source = "Marinade's program, on chain";

    let backing: BackingReading;
    if (perToken < price * (1 - SHORT_GAP)) {
      backing = {
        status: 'short',
        source,
        detail: `Marinade's stake, the SOL cooling down and its reserve, less unstake tickets, hold ${compact(toNumber(backed, 9))} SOL: ${perToken.toFixed(6)} SOL behind each mSOL, below its price of ${price.toFixed(6)}.`,
      };
    } else if (minted > supply && Number(minted - supply) / Number(supply) > 1e-6) {
      backing = { status: 'short', source, detail: `${compact(toNumber(minted, 9))} mSOL exist, more than the ${compact(toNumber(supply, 9))} Marinade counts.` };
    } else {
      backing = {
        status: 'ok',
        source,
        detail: `Marinade's stake, the SOL cooling down and its reserve, less unstake tickets, hold ${compact(toNumber(backed, 9))} SOL: ${perToken.toFixed(4)} SOL behind each mSOL, its price.`,
      };
    }
    backing.mark = { value: price, tolerance: 1e-7, subject: "mSOL's SOL value", meaning: 'A staking token loses value only when its pool loses SOL.' };

    const cap = n(state.stakingSolCap);
    const rewardFee = state.rewardFee.basisPoints / 10_000;
    const staked = n(state.validatorSystem.totalActiveBalance) + n(state.stakeSystem.delayedUnstakeCoolingDown) + n(state.availableReserveBalance);
    return {
      backing,
      terms: {
        source,
        terms: {
          fee: { share: rewardFee, of: 'rewards' },
          depositLimit: cap === U64_MAX ? null : toNumber(cap, 9),
          depositRoom: cap === U64_MAX ? null : Math.max(0, toNumber(cap - staked, 9)),
        },
        params: { rewardFee, stakingCap: cap === U64_MAX ? null : toNumber(cap, 9), paused: state.paused ? 'yes' : 'no' },
      },
    };
  },
  SOURCE_OPTIONS
);

// ---------- Sanctum Infinity ----------

const INFINITY_PROGRAM = new PublicKey('5ocnV1qiCgaQR8Jb8xWnVbApfaygJ8tNoZfgPwsgx9kx');
const [INFINITY_STATE] = PublicKey.findProgramAddressSync([Buffer.from('state')], INFINITY_PROGRAM);
const [INFINITY_LIST] = PublicKey.findProgramAddressSync([Buffer.from('lst-state-list')], INFINITY_PROGRAM);
const LST_STATE_SIZE = 80;

const infinity = cached(
  'Sanctum Infinity market',
  async (): Promise<Reading> => {
    const [state, list] = await accounts([INFINITY_STATE, INFINITY_LIST]);
    if (!state || !list || state.data.length < 232 || list.data.length % LST_STATE_SIZE !== 0) throw new Error('unexpected Infinity accounts');
    const mint = await connection.getAccountInfo(new PublicKey(state.data.subarray(144, 176)));
    if (!mint) throw new Error('no INF mint');
    const total = state.data.readBigUInt64LE(0);
    const withheld = state.data.readBigUInt64LE(216); // yield not released yet
    const protocolFee = state.data.readBigUInt64LE(224); // Sanctum's fee, not holders'
    const count = list.data.length / LST_STATE_SIZE;
    let sum = 0n;
    for (let i = 0; i < count; i++) sum += list.data.readBigUInt64LE(i * LST_STATE_SIZE + 8);
    const supply = mintSupply(mint.data);
    const source = "Sanctum Infinity's pool, on chain";

    const gap = total > sum ? Number(total - sum) / Number(total) : 0;
    const backing: BackingReading =
      gap > SHORT_GAP
        ? {
            status: 'short',
            source,
            detail: `The tokens Infinity holds are worth ${compact(toNumber(sum, 9))} SOL, ${compact(toNumber(total - sum, 9))} SOL less than the ${compact(toNumber(total, 9))} it counts.`,
          }
        : {
            status: 'ok',
            source,
            detail: `The SOL value Infinity records for each of the ${count} staking tokens it holds adds up to its total, ${compact(toNumber(total, 9))} SOL.`,
          };
    if (supply > 0n) {
      backing.mark = {
        value: Number(total - withheld - protocolFee) / Number(supply),
        tolerance: 1e-7,
        subject: "INF's SOL value",
        meaning: 'INF loses value only when a token it holds does.',
      };
    }
    return { backing, terms: { source, terms: {}, params: { paused: state.data[13] ? 'yes' : 'no' } } };
  },
  SOURCE_OPTIONS
);

// ---------- Kamino Lend ----------

// Kamino reserve account (klend 1.28.1): the lending market at byte 32, the liquidity mint at 128, its vault at 160
const RESERVE = {
  market: 32,
  mint: 128,
  supplyVault: 160,
  available: 224, // u64: liquidity free to withdraw
  borrowed: 232, // u128, scaled by 2^60
  decimals: 272, // u64
  protocolFees: 344, // u128s, scaled by 2^60
  referrerFees: 360,
  pendingReferrerFees: 376,
  collateralSupply: 2592, // u64: the reserve's cTokens in circulation
  depositLimit: 5016, // u64 base units
  borrowLimit: 5024,
} as const;

const u128 = (data: Buffer, offset: number) => data.readBigUInt64LE(offset) + (data.readBigUInt64LE(offset + 8) << 64n);

interface KaminoReserve {
  decimals: number;
  available: bigint;
  supply: number; // tokens deposited, UI units
  cTokenValue: number; // tokens per cToken
  vault: PublicKey;
  depositLimit: bigint;
  borrowLimit: bigint;
}

function readReserve(info: { owner: PublicKey; data: Buffer }, mint?: string): KaminoReserve {
  const data = info.data;
  if (!info.owner.equals(KAMINO_LEND_PROGRAM) || data.length < RESERVE.borrowLimit + 8) throw new Error('not a Kamino reserve');
  if (mint && new PublicKey(data.subarray(RESERVE.mint, RESERVE.mint + 32)).toBase58() !== mint) throw new Error('unexpected reserve layout');
  const decimals = Number(data.readBigUInt64LE(RESERVE.decimals));
  const available = data.readBigUInt64LE(RESERVE.available);
  // Liquidity owed to depositors: free plus borrowed, less fees owed to Kamino and referrers. 2^60 scaling dropped in
  // two steps so the number keeps its precision.
  const scaled = u128(data, RESERVE.borrowed) - u128(data, RESERVE.protocolFees) - u128(data, RESERVE.referrerFees) - u128(data, RESERVE.pendingReferrerFees);
  const owed = Number(available) + Number(scaled >> 30n) / 2 ** 30;
  const cTokens = Number(data.readBigUInt64LE(RESERVE.collateralSupply));
  return {
    decimals,
    available,
    supply: owed / 10 ** decimals,
    cTokenValue: cTokens > 0 ? owed / cTokens : 1,
    vault: new PublicKey(data.subarray(RESERVE.supplyVault, RESERVE.supplyVault + 32)),
    depositLimit: data.readBigUInt64LE(RESERVE.depositLimit),
    borrowLimit: data.readBigUInt64LE(RESERVE.borrowLimit),
  };
}

const kaminoRoutes = () => HERMES_ROUTES.filter((route) => route.source.kind === 'kamino');
const kaminoReserveOf = (route: RouteConfig) => (route.source.kind === 'kamino' ? route.source.reserve : '');

// Keyed by reserve address: each main market reserve on chain, with its vault's balance
const kaminoChain = cached(
  'Kamino reserves on chain',
  async () => {
    const routes = kaminoRoutes();
    const infos = await accounts(routes.map((route) => new PublicKey(kaminoReserveOf(route))));
    const reserves = infos.map((info, i) => {
      if (!info) throw new Error('reserve not found');
      if (new PublicKey(info.data.subarray(RESERVE.market, RESERVE.market + 32)).toBase58() !== KAMINO_MAIN_MARKET) throw new Error('reserve in another market');
      return readReserve(info, TOKENS[routes[i].token].mint);
    });
    const vaults = await accounts(reserves.map((reserve) => reserve.vault));
    const out = new Map<string, Reading>();
    reserves.forEach((reserve, i) => {
      const route = routes[i];
      const token = route.token;
      const vault = vaults[i];
      if (!vault) return;
      const inVault = tokenAmount(vault.data);
      const amount = (raw: bigint) => `${compact(toNumber(raw, reserve.decimals))} ${token}`;
      const source = 'The Kamino reserve and its vault, on chain';
      const backing: BackingReading =
        inVault < reserve.available
          ? {
              status: 'short',
              source,
              detail: `The reserve reports ${amount(reserve.available)} free to withdraw, but its vault holds ${amount(inVault)}.`,
            }
          : {
              status: 'ok',
              source,
              detail: `The reserve's vault holds the ${amount(reserve.available)} it reports as free to withdraw. The rest is lent to borrowers.`,
            };
      backing.mark = {
        value: reserve.cTokenValue,
        tolerance: 1e-9,
        subject: 'A share of the reserve',
        meaning: 'A share loses value only when a loss is spread over depositors.',
      };
      const limit = reserve.depositLimit === U64_MAX ? null : toNumber(reserve.depositLimit, reserve.decimals);
      const borrowLimit = reserve.borrowLimit === U64_MAX ? null : toNumber(reserve.borrowLimit, reserve.decimals);
      out.set(kaminoReserveOf(route), {
        backing,
        terms: {
          source: 'The Kamino reserve, on chain',
          terms: { depositLimit: limit, depositRoom: limit === null ? null : Math.max(0, limit - reserve.supply), borrowLimit },
          params: { depositLimit: limit, borrowLimit },
        },
      });
    });
    return out;
  },
  SOURCE_OPTIONS
);

// Keyed by reserve address: Kamino's API for the reserve's settings and the collateral its borrowers post
const kaminoTerms = cached(
  'Kamino market terms',
  async () => {
    const routes = kaminoRoutes();
    const { data: collateral } = await http.get(`${KAMINO_API()}/markets/collateral-reserves`, { params: { market: KAMINO_MAIN_MARKET, env: 'mainnet-beta' } });
    const markets: any[] = Array.isArray(collateral?.collateralReserves) ? collateral.collateralReserves : [];
    const out = new Map<string, Reading>();
    for (const route of routes) {
      const reserve = kaminoReserveOf(route);
      const { data: stats } = await http.get(`${KAMINO_API()}/reserves/${reserve}/stats`, { params: { env: 'mainnet-beta' } });
      if (stats?.token !== TOKENS[route.token].mint) throw new Error(`unexpected Kamino stats for ${route.id}`);

      // Borrowers' terms: every collateral that may borrow this token, its LTV over the borrow factor
      const terms = markets
        .filter((market) => !market.hidden)
        .flatMap((market) =>
          (Array.isArray(market.borrowReserveTerms) ? market.borrowReserveTerms : [])
            .filter((term: any) => term.reserve === reserve && Number(term.maxLtv) > 0)
            .map((term: any) => {
              const factor = Number(term.borrowFactor) || 1;
              return {
                ltv: Number(term.maxLtv) / factor,
                liquidation: Number(term.liquidationLtv) / factor,
                name: String(market.name ?? '').replace(/ Borrow Market$/, ''),
                collateral: String(market.collateralReserve),
              };
            })
        )
        .filter((term) => Number.isFinite(term.ltv) && Number.isFinite(term.liquidation))
        .sort((a, b) => b.ltv - a.ltv || b.liquidation - a.liquidation);
      const kinds = new Set(terms.map((term) => term.collateral)).size;
      const top = terms[0];
      const borrowers: Borrowers | null = top ? { ltv: top.ltv, liquidation: top.liquidation, collateral: kinds, against: top.name || null } : null;

      // The cap on withdrawals of deposits per interval. No interval: no cap. (klend's withdrawal_cap_operations.rs)
      const cap = stats.limits?.depositWithdrawalCap;
      const interval = Number(cap?.intervalLengthSeconds);
      const capacity = Number(cap?.capacity);
      let withdrawalCap: MarketTerms['withdrawalCap'] = null;
      if (interval > 0 && Number.isFinite(capacity)) {
        const elapsed = Date.now() - Date.parse(cap.lastIntervalStartTimestamp) >= interval * 1000;
        const used = elapsed ? 0 : Number(cap.currentTotal) || 0;
        withdrawalCap = { capacity: Math.max(0, capacity), left: Math.max(0, capacity - used), hours: interval / 3600 };
      }

      const take = Number(stats.protocolTakeRatePct);
      const feed = Array.isArray(stats.oracle?.priceChain) ? stats.oracle.priceChain.map((link: any) => link?.name).filter(Boolean).join(', ') : null;
      out.set(reserve, {
        terms: {
          source: "Kamino's API",
          terms: { borrowers, withdrawalCap, fee: Number.isFinite(take) ? { share: take / 100, of: 'interest' } : null },
          params: {
            borrowersLtv: borrowers?.ltv ?? null,
            borrowersLiquidation: borrowers?.liquidation ?? null,
            collateralKinds: kinds,
            collateralLtv: Number(stats.maxLTV),
            collateralLiquidation: Number(stats.liqLTV),
            borrowFactor: Number(stats.borrowFactor),
            protocolFee: Number.isFinite(take) ? take / 100 : null,
            withdrawalCap: withdrawalCap?.capacity ?? null,
            withdrawalCapHours: withdrawalCap?.hours ?? null,
            liquidationBonus: `${percent(Number(stats.minLiquidationBonus))} to ${percent(Number(stats.maxLiquidationBonus))}`,
            status: String(stats.status ?? ''),
            oracle: feed || null,
          },
        },
      });
    }
    return out;
  },
  SOURCE_OPTIONS
);

// ---------- Kamino vaults ----------

const NO_RESERVE = '11111111111111111111111111111111';

// Keyed by vault address. The vault's state from Kamino's API, each reserve it holds cTokens in from the chain.
const kaminoVaults = cached(
  'Kamino vault markets',
  async () => {
    const vaults = [...new Set(HERMES_ROUTES.flatMap((route) => (route.source.kind === 'kamino-vault' ? [route.source.vault] : [])))];
    const out = new Map<string, Reading>();
    for (const vault of vaults) {
      const route = HERMES_ROUTES.find((r) => r.source.kind === 'kamino-vault' && r.source.vault === vault)!;
      const [{ data: info }, { data: metrics }] = await Promise.all([
        http.get(`${KAMINO_API()}/kvaults/vaults/${vault}`),
        http.get(`${KAMINO_API()}/kvaults/vaults/${vault}/metrics`),
      ]);
      const state = info?.state;
      if (!state || state.tokenMint !== TOKENS[route.token].mint) throw new Error(`unexpected Kamino vault ${vault}`);
      const decimals = Number(state.tokenMintDecimals);
      const shareDecimals = Number(state.sharesMintDecimals);
      const allocations = (Array.isArray(state.vaultAllocationStrategy) ? state.vaultAllocationStrategy : []).filter(
        (a: any) => a.reserve && a.reserve !== NO_RESERVE
      );
      const held = allocations.filter((a: any) => BigInt(String(a.ctokenAllocation ?? '0')) > 0n);
      const reserveInfos = await accounts(held.map((a: any) => new PublicKey(a.reserve)));
      let lent = 0; // base units of the token
      reserveInfos.forEach((reserveInfo, i) => {
        if (!reserveInfo) throw new Error('vault reserve not found');
        const reserve = readReserve(reserveInfo, state.tokenMint);
        lent += Number(held[i].ctokenAllocation) * reserve.cTokenValue;
      });
      const unlent = Number(state.tokenAvailable);
      const pendingFees = Number(state.pendingFees);
      const shares = Number(state.sharesIssued) / 10 ** shareDecimals;
      const backed = (unlent + lent - pendingFees) / 10 ** decimals;
      const perShare = shares > 0 ? backed / shares : NaN;
      const reported = Number(metrics?.tokensPerShare);
      if (!Number.isFinite(perShare) || !(reported > 0)) throw new Error(`no share value for ${vault}`);
      const source = "Kamino's vault API, and each reserve on chain";
      const token = route.token;

      const backing: BackingReading =
        perShare < reported * (1 - VAULT_SHORT_GAP)
          ? {
              status: 'short',
              source,
              detail: `The vault's cTokens and unlent ${token} back ${perShare.toFixed(4)} ${token} a share, below the ${reported.toFixed(4)} Kamino reports.`,
            }
          : {
              status: 'ok',
              source,
              detail: `The vault's cTokens in ${held.length} ${held.length === 1 ? 'reserve' : 'reserves'} and its unlent ${token} are worth ${compact(backed)} ${token}: ${perShare.toFixed(4)} ${token} a share, what Kamino reports.`,
            };
      backing.mark = { value: reported, tolerance: 1e-4, subject: 'A vault share', meaning: 'A share loses value only when the vault loses what it lent.' };

      const cap = Number(state.depositCap);
      const limit = cap > 0 ? cap / 10 ** decimals : null;
      const performanceFee = Number(state.performanceFeeBps) / 10_000;
      out.set(vault, {
        backing,
        terms: {
          source: "Kamino's vault API",
          terms: {
            depositLimit: limit,
            depositRoom: limit === null ? null : Math.max(0, limit - backed),
            fee: { share: performanceFee, of: 'interest' },
          },
          params: {
            depositLimit: limit,
            performanceFee,
            managementFee: Number(state.managementFeeBps) / 10_000,
            reserves: allocations.length,
          },
        },
      });
    }
    return out;
  },
  SOURCE_OPTIONS
);

// ---------- Project 0 ----------

function rateCurve(curve: { utilization: number; rate: number }[] | null): string | null {
  if (!curve) return null;
  return curve.map((point) => `${percent(point.rate)} at ${percent(point.utilization)}`).join(', ');
}

// Keyed by bank address
const project0 = cached(
  'Project 0 markets',
  async () => {
    const routes = HERMES_ROUTES.filter((route) => route.source.kind === 'project0');
    const banks = routes.map((route) => (route.source.kind === 'project0' ? route.source.bank : ''));
    const infos = await accounts(banks.map((bank) => new PublicKey(bank)));
    const out = new Map<string, Reading>();
    infos.forEach((info, i) => {
      if (!info) return;
      const route = routes[i];
      const bank = readBank(info.owner, info.data, PROJECT0_GROUP);
      if (bank.mint !== TOKENS[route.token].mint) return;
      const config = readBankConfig(info.data);
      const source = 'The Project 0 bank, on chain';
      const closed = config.state === 3;
      const backing: BackingReading = closed
        ? { status: 'short', source, detail: 'Project 0 closed this bank after a loss larger than what it held.' }
        : {
            status: 'ok',
            source,
            detail: `The bank is ${(BANK_STATES[config.state] ?? 'in an unknown state').toLowerCase()}. Hermes checks a share of it never falls in value: a fall would mean a loss spread over depositors.`,
          };
      backing.mark = {
        value: bank.assetShareValue.toNumber(),
        tolerance: 1e-9,
        subject: 'A share of the bank',
        meaning: 'A share loses value only when a loss is spread over depositors.',
      };
      const limit = config.depositLimit > 0n ? toNumber(config.depositLimit, bank.decimals) : null;
      const borrowLimit = config.borrowLimit > 0n ? toNumber(config.borrowLimit, bank.decimals) : null;
      const deposits = bank.deposits.toNumber();
      out.set(banks[i], {
        backing,
        terms: {
          source: 'The Project 0 bank, on chain',
          terms: { depositLimit: limit, depositRoom: limit === null ? null : Math.max(0, limit - deposits), borrowLimit },
          params: {
            depositLimit: limit,
            borrowLimit,
            assetWeightInit: Number(config.assetWeightInit.toFixed(6)),
            liabilityWeightInit: Number(config.liabilityWeightInit.toFixed(6)),
            liabilityWeightMaint: Number(config.liabilityWeightMaint.toFixed(6)),
            oracleMaxAge: config.oracleMaxAge,
            rateCurve: rateCurve(config.curve),
            status: BANK_STATES[config.state] ?? `state ${config.state}`,
          },
        },
      });
    });
    return out;
  },
  SOURCE_OPTIONS
);

// ---------- Jupiter Lend ----------


// Keyed by token mint: what a jl token is worth, from Jupiter Lend's earn API
const jupiterLendEarn = cached(
  'Jupiter Lend share values',
  async () => {
    const data = await jupiterLendGet('earn/tokens');
    const out = new Map<string, Reading>();
    for (const token of Array.isArray(data) ? data : []) {
      const route = HERMES_ROUTES.find((r) => r.source.kind === 'jupiter-lend' && r.source.mint === token.assetAddress);
      const assets = Number(token.totalAssets);
      const supply = Number(token.totalSupply);
      if (!route || !(assets > 0) || !(supply > 0)) continue;
      const value = assets / supply;
      const symbol = route.receipt?.symbol ?? String(token.symbol);
      out.set(route.source.kind === 'jupiter-lend' ? route.source.mint : '', {
        backing: {
          status: 'ok',
          source: "Jupiter Lend's API",
          detail: `Each ${symbol} is worth ${value.toFixed(6)} ${route.token}. Hermes checks that never falls: a fall would mean a loss spread over depositors.`,
          mark: { value, tolerance: 1e-9, subject: `A ${symbol}`, meaning: 'A jl token loses value only when a loss is spread over depositors.' },
        },
      });
    }
    return out;
  },
  SOURCE_OPTIONS
);

// Keyed by token mint: the borrow vaults that lend the token, and the collateral each takes
const jupiterLendBorrowers = cached(
  'Jupiter Lend borrowers',
  async () => {
    const data = await jupiterLendGet('borrow/vaults');
    const vaults: any[] = Array.isArray(data) ? data : [];
    const out = new Map<string, Reading>();
    for (const route of HERMES_ROUTES.filter((r) => r.source.kind === 'jupiter-lend')) {
      const mint = TOKENS[route.token].mint;
      // collateralFactor and liquidationThreshold are per mille: 800 is 80%
      const terms = vaults
        .filter((vault) => vault?.borrowToken?.address === mint)
        .map((vault) => ({
          ltv: Number(vault.collateralFactor) / 1000,
          liquidation: Number(vault.liquidationThreshold) / 1000,
          name: String(vault.supplyToken?.symbol ?? ''),
          collateral: String(vault.supplyToken?.address ?? ''),
        }))
        .filter((term) => term.ltv > 0 && term.ltv < 1 && term.liquidation > 0 && term.liquidation <= 1)
        .sort((a, b) => b.ltv - a.ltv || b.liquidation - a.liquidation);
      const kinds = new Set(terms.map((term) => term.collateral)).size;
      const top = terms[0];
      const borrowers: Borrowers | null = top ? { ltv: top.ltv, liquidation: top.liquidation, collateral: kinds, against: top.name || null } : null;
      out.set(mint, {
        terms: {
          source: "Jupiter Lend's API",
          terms: { borrowers },
          params: { borrowersLtv: borrowers?.ltv ?? null, borrowersLiquidation: borrowers?.liquidation ?? null, collateralKinds: kinds },
        },
      });
    }
    return out;
  },
  SOURCE_OPTIONS
);

// Hastra's PRIME pool: the wYLDS in its vault against what PRIME holders are owed at the stored price. Rewards are
// minted into the vault before a new price counts them, so the vault holds at least what PRIME is worth. The price, the
// value PRIME compounds on, only rises.
const hastra = cached(
  'Hastra PRIME market',
  async (): Promise<Reading> => {
    const state = await readPrime(connection);
    const owed = state.supply * state.price;
    const source = 'the PRIME pool on chain';
    const backing: BackingReading =
      state.backing < owed * (1 - 0.001)
        ? {
            status: 'short',
            source,
            detail: `The PRIME pool holds ${compact(state.backing)} wYLDS, less than the ${compact(owed)} wYLDS its ${compact(state.supply)} PRIME are worth at ${state.price.toFixed(4)} wYLDS each.`,
          }
        : {
            status: 'ok',
            source,
            detail: `The PRIME pool holds ${compact(state.backing)} wYLDS, at least the ${compact(owed)} wYLDS its ${compact(state.supply)} PRIME are worth at ${state.price.toFixed(4)} wYLDS each.`,
          };
    backing.mark = { value: state.price, tolerance: 1e-6, subject: 'PRIME', meaning: "PRIME's price falls only when the loans behind it lose value." };
    return { backing, terms: { source, terms: {}, params: { price: state.price, maxStalenessS: state.maxStalenessS } } };
  },
  SOURCE_OPTIONS
);

// ---------- Per route ----------

// OnRe's ONyc: its collateral (reinsurance trust accounts in Bermuda) is held off chain, which Hermes can't read. What
// the chain shows: the USDC offer is open, and ONyc's NAV, the value it compounds on, only rises.
const onre = cached(
  'OnRe ONyc market',
  async (): Promise<Reading> => {
    const state = await readOnre(connection);
    const source = "OnRe's market stats on chain";
    const backing: BackingReading = {
      status: 'ok',
      source,
      detail: `ONyc is worth ${state.nav.toFixed(4)} USDC each by OnRe's NAV, ${compact(state.supply)} ONyc in all. Its collateral is held off chain in a Bermuda reinsurance trust, which Hermes can't check: Hermes watches that the NAV never falls.`,
    };
    backing.mark = { value: state.nav, tolerance: 1e-6, subject: 'ONyc', meaning: "ONyc's NAV falls only when OnRe's reinsurance takes a loss." };
    return { backing, terms: { source, terms: {}, params: { nav: state.nav, open: state.open ? 1 : 0, feeBps: state.feeBps } } };
  },
  SOURCE_OPTIONS
);

// Perena's USD*: most of what backs it (delta-neutral positions on exchanges, lending, tokenized assets) is off chain,
// which Hermes can't check. What Hermes reads: the vault's share price, which only rises, and its fees.
const perena = cached(
  'Perena USD* vault',
  async (): Promise<Reading> => {
    const state = await readPerena(connection);
    const source = "Perena's API and vault on chain";
    const backing: BackingReading = {
      status: 'ok',
      source,
      detail: `USD* is worth ${state.price.toFixed(4)} USDC each by Perena's price, ${compact(state.supply)} USD* in all. The vault holds ${compact(state.cash)} USDC itself; the rest sits in positions Perena runs, much of it off chain, which Hermes can't check: Hermes watches that the price never falls.`,
    };
    backing.mark = { value: state.price, tolerance: 1e-6, subject: 'USD*', meaning: "USD*'s price falls only when Perena's positions take a loss." };
    return { backing, terms: { source, terms: {}, params: { price: state.price, mintFeeBps: state.mintFeeBps, burnFeeBps: state.burnFeeBps } } };
  },
  SOURCE_OPTIONS
);

const SOURCES: Cached<unknown>[] = [stakePools, marinade, infinity, kaminoChain, kaminoTerms, kaminoVaults, project0, jupiterLendEarn, jupiterLendBorrowers, hastra, onre, perena];

// The readings behind a route, newest of each source within a day
function readingsFor(route: RouteConfig): (Reading | undefined)[] {
  const source = route.source;
  switch (source.kind) {
    case 'stake-pool':
      return [stakePools.peek()?.get(source.pool)];
    case 'marinade':
      return [marinade.peek()];
    case 'infinity':
      return [infinity.peek()];
    case 'kamino':
      return [kaminoChain.peek()?.get(source.reserve), kaminoTerms.peek()?.get(source.reserve)];
    case 'kamino-vault':
      return [kaminoVaults.peek()?.get(source.vault)];
    case 'project0':
      return [project0.peek()?.get(source.bank)];
    case 'jupiter-lend':
      return [jupiterLendEarn.peek()?.get(source.mint), jupiterLendBorrowers.peek()?.get(source.mint)];
    case 'hastra':
      return [hastra.peek()];
    case 'onre':
      return [onre.peek()];
    case 'perena':
      return [perena.peek()];
    default:
      return [];
  }
}

/**
 * Whether Hermes checks this route's backing. Only DefiLlama-sourced routes are left out.
 */
export function backingApplies(route: RouteConfig): boolean {
  return route.source.kind !== 'defillama';
}

// ---------- Marks: values that only rise ----------

interface Mark {
  peak: number;
  since: number; // when Hermes began checking
  lossAt: number | null;
  lossShare: number | null;
}

const marks = new Map<string, Mark>();
const dirtyMarks = new Set<string>();
let marksLoaded = false;

async function loadMarks(): Promise<void> {
  if (marksLoaded || !(await dbReady())) return;
  try {
    const { rows } = await pool!.query(`select route_id, peak, since, loss_at, loss_share from market_marks`);
    for (const row of rows) {
      const stored: Mark = {
        peak: Number(row.peak),
        since: new Date(row.since).getTime(),
        lossAt: row.loss_at ? new Date(row.loss_at).getTime() : null,
        lossShare: row.loss_share === null ? null : Number(row.loss_share),
      };
      const current = marks.get(row.route_id);
      // A reading taken before the database answered: keep the higher peak and the earlier start
      marks.set(row.route_id, current ? { ...stored, peak: Math.max(stored.peak, current.peak), since: Math.min(stored.since, current.since) } : stored);
    }
    marksLoaded = true;
  } catch (error) {
    logger.warn(`Couldn't read market marks: ${error instanceof Error ? error.message : error}`);
  }
}

function applyMark(routeId: string, value: number, tolerance: number): Mark {
  const now = Date.now();
  let mark = marks.get(routeId);
  if (!mark) {
    mark = { peak: value, since: now, lossAt: null, lossShare: null };
    marks.set(routeId, mark);
    dirtyMarks.add(routeId);
  } else if (value < mark.peak * (1 - tolerance)) {
    mark.lossAt = now;
    mark.lossShare = 1 - value / mark.peak;
    mark.peak = value;
    dirtyMarks.add(routeId);
    logger.warn(`Market: ${routeId} value fell ${(mark.lossShare * 100).toFixed(4)}%`);
  } else if (value > mark.peak) {
    mark.peak = value;
    dirtyMarks.add(routeId);
  }
  return mark;
}

async function saveMarks(): Promise<void> {
  if (dirtyMarks.size === 0 || !(await dbReady())) return;
  for (const routeId of [...dirtyMarks]) {
    const mark = marks.get(routeId)!;
    try {
      await pool!.query(
        `insert into market_marks (route_id, peak, since, loss_at, loss_share) values ($1, $2, to_timestamp($3 / 1000.0), to_timestamp($4 / 1000.0), $5)
         on conflict (route_id) do update set peak = excluded.peak, loss_at = excluded.loss_at, loss_share = excluded.loss_share`,
        [routeId, mark.peak, mark.since, mark.lossAt, mark.lossShare]
      );
      dirtyMarks.delete(routeId);
    } catch (error) {
      logger.warn(`Couldn't save the market mark for ${routeId}: ${error instanceof Error ? error.message : error}`);
      return;
    }
  }
}

// ---------- Parameters and their changes ----------

const storedParams = new Map<string, Params>();
let paramsLoaded = false;

async function loadParams(): Promise<boolean> {
  if (paramsLoaded) return true;
  if (!(await dbReady())) return false;
  try {
    const { rows } = await pool!.query(`select route_id, params from market_params`);
    for (const row of rows) storedParams.set(row.route_id, row.params as Params);
    paramsLoaded = true;
    return true;
  } catch (error) {
    logger.warn(`Couldn't read market parameters: ${error instanceof Error ? error.message : error}`);
    return false;
  }
}

const same = (a: ParamValue, b: ParamValue) => JSON.stringify(a) === JSON.stringify(b);

// Record what changed since the last reading. A parameter Hermes reads for the first time isn't a change.
async function recordParams(routeId: string, params: Params): Promise<void> {
  if (!(await loadParams())) return;
  const previous = storedParams.get(routeId);
  const merged: Params = { ...(previous ?? {}), ...params };
  if (previous && Object.keys(params).every((key) => key in previous && same(previous[key], params[key]))) return;
  const changes = previous ? Object.keys(params).filter((key) => key in previous && !same(previous[key], params[key])) : [];
  try {
    for (const key of changes) {
      await pool!.query(`insert into market_changes (route_id, key, before, after) values ($1, $2, $3, $4)`, [
        routeId,
        key,
        JSON.stringify(previous![key]),
        JSON.stringify(params[key]),
      ]);
    }
    await pool!.query(
      `insert into market_params (route_id, params, updated_at) values ($1, $2, now())
       on conflict (route_id) do update set params = excluded.params, updated_at = now()`,
      [routeId, JSON.stringify(merged)]
    );
    storedParams.set(routeId, merged);
    if (changes.length) logger.info(`Market: ${routeId} changed ${changes.join(', ')}`);
  } catch (error) {
    logger.warn(`Couldn't record market parameters for ${routeId}: ${error instanceof Error ? error.message : error}`);
  }
}

function wordChange(row: { changed_at: Date; key: string; before: string; after: string }, token: string): MarketChange {
  return {
    at: new Date(row.changed_at).toISOString(),
    label: PARAMS[row.key]?.label ?? row.key,
    before: formatParam(row.key, JSON.parse(row.before), token),
    after: formatParam(row.key, JSON.parse(row.after), token),
  };
}

/**
 * A route's recorded parameter changes, newest first, worded for the site
 */
export async function marketChanges(route: RouteConfig, days = 90): Promise<MarketChange[] | null> {
  if (!(await dbReady())) return null;
  const { rows } = await pool!.query(
    `select changed_at, key, before, after from market_changes
     where route_id = $1 and changed_at > now() - make_interval(days => $2) order by changed_at desc limit 50`,
    [route.id, days]
  );
  return rows.map((row) => wordChange(row, route.token));
}

/**
 * When Hermes began keeping this route's parameters, for "no changes since"
 */
export async function marketTrackedSince(routeId: string): Promise<string | null> {
  if (!(await dbReady())) return null;
  const { rows } = await pool!.query(`select since from market_params where route_id = $1`, [routeId]);
  return rows[0]?.since ? new Date(rows[0].since).toISOString() : null;
}

// ---------- The snapshot ----------

const snapshot = new Map<string, RouteMarket>();
const processed = new WeakSet<object>();

function emptyTerms(): MarketTerms {
  return { depositLimit: null, depositRoom: null, borrowLimit: null, borrowers: null, withdrawalCap: null, fee: null };
}

async function build(): Promise<void> {
  await loadMarks();
  for (const route of HERMES_ROUTES) {
    const readings = readingsFor(route).filter((reading): reading is Reading => !!reading);
    if (readings.length === 0) {
      snapshot.delete(route.id);
      continue;
    }
    const terms = emptyTerms();
    const params: Params = {};
    const sources: string[] = [];
    let backing: Backing | null = null;
    for (const reading of readings) {
      if (reading.terms) {
        Object.assign(terms, reading.terms.terms);
        Object.assign(params, reading.terms.params);
        if (!sources.includes(reading.terms.source)) sources.push(reading.terms.source);
      }
      if (reading.backing) {
        const b = reading.backing;
        let status: BackingStatus = b.status;
        let detail = b.detail;
        if (b.mark) {
          // Each reading counts once, not once a minute
          const mark = processed.has(b) ? marks.get(route.id) : applyMark(route.id, b.mark.value, b.mark.tolerance);
          processed.add(b);
          if (mark?.lossAt && Date.now() - mark.lossAt < LOSS_SHOWN_MS && status !== 'short') {
            status = 'loss';
            detail = `${b.mark.subject} fell ${fine(mark.lossShare ?? 0)} on ${day(mark.lossAt)}. ${b.mark.meaning}`;
          }
        }
        backing = { status, detail, source: b.source, checkedAt: new Date().toISOString() };
      }
    }
    snapshot.set(route.id, { terms, sources, backing });

    // Parameters: recorded when a source brings a new reading
    const fresh = readings.filter((reading) => reading.terms && !processed.has(reading.terms));
    if (fresh.length > 0) {
      for (const reading of fresh) processed.add(reading.terms!);
      if (Object.keys(params).length > 0) await recordParams(route.id, params);
    }
  }
  await saveMarks();
}

let refreshing: Promise<void> | null = null;

/**
 * Read every source that is due (each every 10 minutes) and rebuild each route's market. Cheap when nothing is due.
 */
export function refreshMarkets(): Promise<void> {
  if (refreshing) return refreshing;
  const run: Promise<void> = (async () => {
    for (const source of SOURCES) await source.get();
    await build();
  })()
    .catch((error) => {
      logger.warn(`Market refresh failed: ${error instanceof Error ? error.message : error}`);
    })
    .finally(() => {
      refreshing = null;
    });
  refreshing = run;
  return run;
}

/**
 * The route's market right now, or null while nothing has been read for it
 */
export function routeMarket(routeId: string): RouteMarket | null {
  return snapshot.get(routeId) ?? null;
}

/**
 * The route's backing check, for the Safety Score
 */
export function routeBacking(routeId: string): Backing | null {
  return snapshot.get(routeId)?.backing ?? null;
}

/**
 * Room left under the route's deposit limit, in its token, or null for no limit (or none read)
 */
export function depositRoom(routeId: string): number | null {
  return snapshot.get(routeId)?.terms.depositRoom ?? null;
}

/**
 * Parameter changes recorded for a route since `since`, for alerts
 */
export async function changesSince(route: RouteConfig, since: Date): Promise<MarketChange[]> {
  if (!(await dbReady())) return [];
  const { rows } = await pool!.query(
    `select changed_at, key, before, after from market_changes where route_id = $1 and changed_at > $2 order by changed_at`,
    [route.id, since]
  );
  return rows.map((row) => wordChange(row, route.token));
}
