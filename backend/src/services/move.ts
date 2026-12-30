import Decimal from 'decimal.js';
import { PublicKey } from '@solana/web3.js';
import { logger } from '../utils/logger';
import { solanaNetwork } from '../config/runtime';
import { depositCap, depositStatus, getRoute, RouteConfig, TokenInfo, TOKENS } from '../registry/routes';
import { connection, getRate } from './rates';
import { DepositError } from './errors';
import { assertFeeSol } from './fee-sol';
import depositService, { DepositQuote, DepositTransaction } from './deposit';
import { buildSwap, quoteSwap, beatOf } from './swap';
import { solReserve } from './sol-reserve';
import { tipSol } from './jito';
import { BuiltExit, buildExit, quoteWithdrawal, WithdrawQuote } from './withdraw';
import { convert, costShare as costShareOf, down, heldSale, heldTokenValue, holdsToken, swapLanded, closeEmptied, HeldSale, walletBalance } from './cross-token';
import { swapSolReserve } from './sol-reserve';
import { SwapQuote } from './swap';
import {
  DEPOSIT_NEVER_FITS_AFTER_SWAP,
  expectOne,
  fuse,
  Fused,
  FuseLimits,
  FusePart,
  fuseSwap,
  keepBack,
  learnFit,
  positionDepositPart,
  TOKEN_ACCOUNT_RENT_LAMPORTS,
} from './fuse';
import { expectDeposited } from './fills';
import { depositable } from './pay-with';
// What a confirmed step paid into the wallet, read from its transaction: shared with Pay with and withdrawals
import { landed } from './cross-token';
export { landed };

/**
 * HERMES REROUTE (moves)
 * Moves a position from one route to another. Hermes proposes, the wallet signs. Mainnet.
 *
 * - Staking token to staking token: one Jupiter swap from one token to the other, one signature. Checked like a
 *   deposit swap: the user is the only signer, and Jupiter's swap instruction holds what lands to the quote's minimum.
 * - Anything with lending in it: two steps, each built and simulated by the same code as a plain withdrawal and a
 *   plain deposit. The withdrawal first. Once it lands, Hermes reads what it paid into the wallet from the confirmed
 *   transaction and builds the deposit of that amount. If the second step fails, the funds wait in the wallet.
 *
 * - Into a route for another token (Engine III): a withdrawal first when the old route is a position, one Jupiter swap
 *   between the two tokens, and a deposit last when the new route is a position. One to three signatures, each step
 *   after the first built from what the one before paid into the wallet (see cross-token.ts).
 *
 * One signature where it fits (Engine III, fuse.ts): the legs of a move (withdraw, swap, deposit) share a transaction
 * when they fit Solana's size limit, each leg paid from the one before inside it. `groups` says which legs each
 * signature carries: a quote's are what Hermes expects, a build's first group is what it built, and each later step is
 * planned again when it is built.
 *
 * The quote counts both ends in the old route's token (SOL for staking tokens, at their value in the pool; another
 * token at Jupiter's price), so the cost of the move and how long the higher APY takes to make it back are plain.
 */

export interface MoveRequest {
  from: string; // route id of the position
  to: string; // route id to move it into
  amount?: string | number; // in what leaves the position: staking tokens (JitoSOL), or the lent token
  all?: boolean; // the whole position
  userPublicKey: string;
}

export type MoveLeg = 'withdraw' | 'swap' | 'deposit';

export interface MoveQuote {
  from: string;
  to: string;
  kind: 'swap' | 'two-step' | 'cross'; // cross: into a route for another token
  steps: 1 | 2 | 3; // signatures: groups.length
  legs: MoveLeg[];
  groups: MoveLeg[][]; // the legs each signature carries, in order
  token: string; // the old route's token, what values are counted in: SOL, USDC or USDT
  toToken: string; // the new route's token
  inputToken: TokenInfo; // what leaves the position
  inAmount: string;
  outputToken: TokenInfo; // what the new route holds: its staking token, jl token, or the token itself
  outAmount: string; // expected
  minOutAmount: string;
  held: string; // the whole position, in inputToken
  valueIn: string; // what leaves is worth, in `token`
  valueOut: string; // what arrives is worth, in `toToken`
  cost: string; // valueIn - valueOut, in `token`. At or below zero when the move costs nothing.
  fromApy: number; // decimal
  toApy: number;
  extraPerYear: string; // what the new route earns in a year at today's APYs, minus what the old one would, in `token`
  breakEvenDays: number | null; // days until the extra APY makes back the cost. 0 with no cost, null when it earns less
  // or the move changes token (the price of what it holds then moves the value more than any APY)
  priceImpactPct: number;
  routeLabels: string[];
  beat?: { label: string; bps: number }; // the next best route Hermes checked and how much less it pays, in basis points
  rentBackSol: string | null; // a full Kamino exit closes the Kamino account and returns its rent
  available: string | null; // lending: what can leave the old route right now
  firstKaminoDeposit: boolean; // a deposit into Kamino Lend may pay one-time account rent, shown before step 2
  jitoTipSol: number | null; // Jito tips across the move's swaps (services/jito.ts), null without a swap
  // A build whose first signature deposits: the one-time rent of the accounts it opens, in SOL (null when none)
  setupCostSol?: string | null;
}

const rentSol = (fused: Fused) => (fused.rentLamports > 0n ? new Decimal(fused.rentLamports.toString()).div(1e9).toDecimalPlaces(6, Decimal.ROUND_UP).toFixed() : null);

export interface MoveTransaction {
  quote: MoveQuote;
  step: 1;
  steps: 1 | 2 | 3;
  through: number; // legs done once this step lands: what the next finish passes as `done`
  transaction: string; // base64 VersionedTransaction, unsigned
  lastValidBlockHeight: number;
}

export interface MoveFinish extends DepositTransaction {
  step: 2 | 3;
  steps: 2 | 3; // signatures in all, with this step's group as built and the rest as expected
  leg: 'swap' | 'deposit'; // the first leg this step carries
  legs: MoveLeg[]; // every leg it carries: a swap and the deposit after it in one transaction when they fit
  through: number;
  final: boolean; // the step that lands in the new route
  received: string; // what the step before paid into the wallet, in the token it paid
  kept: string | null; // SOL left in the wallet for fees and rent, when the wallet had little else
  value: string; // final: what lands in the new route is worth, in its token
}

// A move swaps into a new route, so it is held to the deposit's limit on price impact
const MAX_MOVE_IMPACT_PCT = Number(process.env.DEPOSIT_MAX_PRICE_IMPACT_PCT || 1);
// The first step must be recent: finishing a move is not a way to deposit an old withdrawal again
const FINISH_WINDOW_SECONDS = 30 * 60;


const raw = (amount: string | number, decimals: number) => BigInt(new Decimal(amount).mul(new Decimal(10).pow(decimals)).floor().toFixed(0));
const ui = (amount: bigint | string | number, decimals: number) => new Decimal(amount.toString()).div(new Decimal(10).pow(decimals)).toFixed();

function resolve(request: MoveRequest): { from: RouteConfig; to: RouteConfig; user: PublicKey } {
  if (solanaNetwork() !== 'mainnet-beta') throw new DepositError('Rerouting runs on mainnet only.', 422);
  const from = getRoute(request.from);
  const to = getRoute(request.to);
  if (!from || !depositStatus(from, 'mainnet-beta')) throw new DepositError(`Hermes can't reroute a position out of ${request.from}.`, 404);
  if (!to || !depositStatus(to, 'mainnet-beta')) throw new DepositError(`Hermes can't deposit into ${request.to}.`, 404);
  if (from.id === to.id) throw new DepositError('Pick a different route to reroute to.');
  if (!request.all && !(Number(request.amount) > 0)) throw new DepositError('Enter an amount to reroute.');
  return { from, to, user: new PublicKey(request.userPublicKey) };
}

const isSwap = (from: RouteConfig, to: RouteConfig) => from.category === 'liquid-staking' && to.category === 'liquid-staking';

// A jl token and a staking token for the same token (jlWSOL and JitoSOL): Jupiter's router reaches both, so one swap
// moves it, unless the withdrawal and the deposit leave at least 0.01% more of the new route's token
const heldPair = (from: RouteConfig, to: RouteConfig) => from.token === to.token && holdsToken(from) && holdsToken(to) && !isSwap(from, to);
const TWO_STEPS_EDGE = 1.0001;

// Which way a held pair moves: the swap, unless the two steps beat it. A swap that can't be quoted leaves the steps.
async function heldPairWay(from: RouteConfig, to: RouteConfig, request: MoveRequest, user: PublicKey): Promise<{ swap: MoveQuote | null; steps: MoveQuote | null }> {
  const [one, exit] = await Promise.all([
    crossQuote(from, to, request, user, null).then((quoted) => quoted.quote).catch(() => null),
    quoteWithdrawal({ routeId: from.id, amount: request.amount, all: request.all, userPublicKey: request.userPublicKey }),
  ]);
  const two = await twoStepQuote(from, to, exit).catch((error) => (one ? null : Promise.reject(error)));
  if (!one || (two && Number(two.outAmount) >= Number(one.outAmount) * TWO_STEPS_EDGE)) {
    logger.info(`Held pair ${from.id} -> ${to.id}: two steps (${two?.outAmount} against ${one?.outAmount ?? 'no swap'})`);
    return { swap: null, steps: two };
  }
  return { swap: one, steps: null };
}

async function apyOf(route: RouteConfig): Promise<number> {
  const rate = await getRate(route.source);
  if (!rate) throw new DepositError(`${route.name}'s rate is unavailable right now. Try again shortly.`, 503);
  return rate.apy;
}

// SOL per staking token, in its pool: what the token is worth
async function tokenValue(route: RouteConfig): Promise<Decimal> {
  const value = (await getRate(route.source))?.tokenValue;
  if (!value) throw new DepositError(`${route.receipt?.symbol ?? route.name}'s pool value is unavailable right now. Try again shortly.`, 503);
  return new Decimal(value);
}

function checkCap(to: RouteConfig, valueIn: Decimal) {
  const cap = depositCap(to, 'mainnet-beta');
  if (cap !== null && valueIn.gt(cap)) {
    throw new DepositError(`${to.name} is in beta: reroutes into it are limited to ${cap.toLocaleString('en-US')} ${to.token} each for now. Reroute a smaller amount.`, 422);
  }
}

// What the move costs and how long the new APY takes to make it back, both ends counted in the routes' token
function economics(valueIn: Decimal, valueOut: Decimal, fromApy: number, toApy: number) {
  const cost = valueIn.minus(valueOut);
  const extraPerYear = valueOut.mul(toApy).minus(valueIn.mul(fromApy));
  const breakEvenDays = extraPerYear.lte(0) ? null : cost.lte(0) ? 0 : Math.ceil(cost.div(extraPerYear).mul(365).toNumber());
  return { cost: cost.toFixed(9), extraPerYear: extraPerYear.toFixed(9), breakEvenDays };
}

// ---------- Staking token to staking token: one swap ----------

async function quoteSwapMove(from: RouteConfig, to: RouteConfig, request: MoveRequest, user: PublicKey) {
  const input = from.receipt!;
  const output = to.receipt!;
  const balance = await walletBalance(input.mint, user);
  const held = balance.amount;
  const amount = request.all ? held : raw(request.amount!, input.decimals);
  if (held <= 0n) throw new DepositError(`This wallet holds no ${input.symbol}.`, 422);
  if (amount > held) throw new DepositError(`This wallet holds ${ui(held, input.decimals)} ${input.symbol}.`, 422);

  const [fromValue, toValue, fromApy, toApy] = await Promise.all([tokenValue(from), tokenValue(to), apyOf(from), apyOf(to)]);
  const inAmount = ui(amount, input.decimals);
  const valueIn = new Decimal(inAmount).mul(fromValue);
  checkCap(to, valueIn);

  const swap = await quoteSwap(input.mint, output.mint, amount, { taker: user.toBase58(), slippage: 'rtse' });
  const priceImpactPct = swap.priceImpactPct;
  if (priceImpactPct > MAX_MOVE_IMPACT_PCT) {
    throw new DepositError(`Price impact is ${priceImpactPct.toFixed(2)}% swapping ${input.symbol} for ${output.symbol}. Try a smaller amount.`, 422);
  }
  const outAmount = ui(swap.outAmount, output.decimals);
  const valueOut = new Decimal(outAmount).mul(toValue);
  // Moving all of it empties the token account: it closes in the same transaction and its rent comes back
  const close = closeEmptied(from, user, balance, amount);
  const quote: MoveQuote = {
    from: from.id,
    to: to.id,
    kind: 'swap',
    steps: 1,
    legs: ['swap'],
    groups: [['swap']],
    token: from.token,
    toToken: to.token,
    inputToken: input,
    inAmount,
    outputToken: output,
    outAmount,
    minOutAmount: ui(swap.minOutAmount, output.decimals),
    held: ui(held, input.decimals),
    valueIn: valueIn.toFixed(9),
    valueOut: valueOut.toFixed(9),
    fromApy,
    toApy,
    ...economics(valueIn, valueOut, fromApy, toApy),
    priceImpactPct,
    routeLabels: swap.routeLabels,
    beat: beatOf(swap),
    rentBackSol: close.rentBack ? close.rentBack.toFixed() : null,
    available: null,
    firstKaminoDeposit: false,
    jitoTipSol: tipSol(swap.tipLamports),
  };
  return { quote, swap, close };
}

async function buildSwapMove(from: RouteConfig, to: RouteConfig, request: MoveRequest, user: PublicKey): Promise<MoveTransaction> {
  const { quote, swap, close } = await quoteSwapMove(from, to, request, user);
  // Many programs take part in a swap, so its instructions can't be allow-listed. Hermes puts the transaction
  // together with the user paying and signing alone, simulates it, and Jupiter's swap instruction holds what lands
  // to the quote's minimum on chain.
  const built = await buildSwap(
    swap,
    connection,
    () => `Swapping ${quote.inputToken.symbol} for ${quote.outputToken.symbol} failed in simulation. Try a smaller amount or try again shortly.`,
    { after: close.after }
  );
  logger.info(`Built move swap: ${quote.inAmount} ${quote.inputToken.symbol} -> ${quote.outputToken.symbol}`);
  // The tip the transaction carries: none when the route was too large for it
  const tipped = { ...quote, jitoTipSol: tipSol(built.tipLamports) };
  return { quote: tipped, step: 1, steps: 1, through: 1, transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight };
}

// ---------- Two steps: withdraw, then deposit what landed ----------

async function twoStepQuote(from: RouteConfig, to: RouteConfig, exit: WithdrawQuote): Promise<MoveQuote> {
  const [fromApy, toApy] = await Promise.all([apyOf(from), apyOf(to)]);
  // Staking tokens leave at their pool value, lent tokens at face value
  if (from.category === 'liquid-staking' && !exit.value) {
    throw new DepositError(`${exit.inputToken.symbol}'s pool value is unavailable right now. Try again shortly.`, 503);
  }
  const valueIn = new Decimal(from.category === 'liquid-staking' ? exit.value! : exit.inAmount);
  checkCap(to, valueIn);
  // No wallet on this quote: the funds are not in the wallet until step 1 lands, so nothing can be checked yet
  const entry: DepositQuote = await depositService.getQuote({ routeId: to.id, amount: exit.outAmount });
  const valueOut = to.category === 'liquid-staking' ? new Decimal(entry.outAmount).mul(await tokenValue(to)) : new Decimal(entry.inAmount);
  const legs: MoveLeg[] = ['withdraw', 'deposit'];
  const groups = planGroups(from, to, legs);
  return {
    from: from.id,
    to: to.id,
    kind: 'two-step',
    steps: groups.length as 1 | 2,
    legs,
    groups,
    token: from.token,
    toToken: to.token,
    inputToken: exit.inputToken,
    inAmount: exit.inAmount,
    outputToken: entry.outputToken,
    outAmount: entry.outAmount,
    minOutAmount: entry.minOutAmount,
    held: exit.held,
    valueIn: valueIn.toFixed(9),
    valueOut: valueOut.toFixed(9),
    fromApy,
    toApy,
    ...economics(valueIn, valueOut, fromApy, toApy),
    priceImpactPct: Math.max(exit.priceImpactPct, entry.priceImpactPct),
    routeLabels: [...exit.routeLabels, ...entry.routeLabels],
    rentBackSol: exit.rentBackSol,
    available: exit.available,
    firstKaminoDeposit: to.direct?.kind === 'kamino-lend',
    // A staking token leaves by a swap, and a deposit may arrive by one: each pays its own tip
    jitoTipSol: (exit.jitoTipSol ?? 0) + (entry.jitoTipSol ?? 0) || null,
  };
}

// ---------- Across tokens: withdraw first, one swap, deposit last ----------

// A withdrawal first out of a position, one swap between the two tokens, a deposit last into a position
export function crossLegs(from: RouteConfig, to: RouteConfig): MoveLeg[] {
  return [...(holdsToken(from) ? [] : (['withdraw'] as MoveLeg[])), 'swap', ...(holdsToken(to) ? [] : (['deposit'] as MoveLeg[]))];
}

// What the swap buys: the new route's token in the wallet, or its own token for the deposit after
const swapTarget = (to: RouteConfig): TokenInfo => (holdsToken(to) ? to.receipt! : TOKENS[to.token]);

// ---------- One signature where the legs fit ----------

const POSITION_DEPOSITS = new Set(['kamino-lend', 'kamino-vault', 'project0']);
// A withdrawal whose instructions can go before another leg (withdraw.ts: SOL out of Jupiter Lend may land wrapped)
const exitChains = (from: RouteConfig) =>
  ['kamino', 'kamino-vault', 'project0'].includes(from.source.kind) || (from.source.kind === 'jupiter-lend' && from.token !== 'SOL');

// Whether a run of legs can share a transaction at all: a withdrawal that chains, a deposit into a position whose
// deposit Hermes builds as instructions, and after a swap only one that fits beside it (not Kamino Lend's)
function canGroup(from: RouteConfig, to: RouteConfig, group: MoveLeg[]): boolean {
  if (group.length < 2) return true;
  if (group[0] === 'withdraw' && !exitChains(from)) return false;
  if (group.includes('deposit')) {
    const kind = to.direct?.kind;
    if (!kind || !POSITION_DEPOSITS.has(kind)) return false;
    if (group.includes('swap') && DEPOSIT_NEVER_FITS_AFTER_SWAP.has(kind)) return false;
  }
  return true;
}

// Measured on 7 Dec: two legs fit (a Project 0 withdrawal and a deposit, 856 to 1,039 bytes; a Kamino Lend withdrawal
// and a swap, 1,229), three only at the edge (1,230), and a Kamino vault's redeem isn't counted on
const groupPrior = (from: RouteConfig, group: MoveLeg[]) => group.length < 3 && !(group[0] === 'withdraw' && from.source.kind === 'kamino-vault');
const groupKey = (from: RouteConfig, to: RouteConfig, group: MoveLeg[]) => `move:${group.join('+')}:${from.id}>${to.id}`;
// A build tries a run unless the last build of the same kind found it doesn't fit
const worthTrying = (from: RouteConfig, to: RouteConfig, group: MoveLeg[]) => canGroup(from, to, group) && expectOne(groupKey(from, to, group), true);

/**
 * The signatures a move is expected to take from leg `done` on: at each step, the longest run of legs Hermes expects to
 * fit in one transaction
 */
export function planGroups(from: RouteConfig, to: RouteConfig, legs: MoveLeg[], done = 0): MoveLeg[][] {
  const groups: MoveLeg[][] = [];
  for (let i = done; i < legs.length; ) {
    let size = legs.length - i;
    while (size > 1) {
      const group = legs.slice(i, i + size);
      if (canGroup(from, to, group) && expectOne(groupKey(from, to, group), groupPrior(from, group))) break;
      size--;
    }
    groups.push(legs.slice(i, i + size));
    i += size;
  }
  return groups;
}

// Where a run of legs starts: the old route's withdrawal, a sale of the token the wallet holds, or what a confirmed step
// paid into the wallet
type GroupStart =
  | { kind: 'exit'; exit: BuiltExit }
  | { kind: 'held'; sale: HeldSale; close: ReturnType<typeof closeEmptied> }
  | { kind: 'landed'; token: TokenInfo; amount: bigint };

interface GroupBuilt {
  fused: Fused;
  swap: SwapQuote | null;
  deposited: Decimal | null; // what the deposit puts in, in the new route's token
}

const MAX_SWAP_RENT_LAMPORTS = 10_000_000n; // a swap alone opens at most a token account or two for what lands

/**
 * A run of legs in one transaction, each paid from the one before: a swap sells all but a hair of what a withdrawal pays
 * out, a deposit puts in a swap's minimum (or all but a hair of a withdrawal). The checks are fuse.ts's: no token the
 * wallet held leaves beyond what the move sells, and SOL only for fees, the tip and rent. Null when it doesn't fit.
 */
async function fuseGroup(from: RouteConfig, to: RouteConfig, user: PublicKey, group: MoveLeg[], start: GroupStart): Promise<GroupBuilt | null> {
  const fromToken = TOKENS[from.token];
  const toToken = TOKENS[to.token];
  const before: FusePart[] = [];
  const after: FusePart[] = [];
  let input: TokenInfo;
  let amount: bigint;
  let spend: FuseLimits['spend'] = [];
  let solSpend = 0n;
  if (start.kind === 'exit') {
    if (!start.exit.part) return null;
    before.push(start.exit.part);
    input = fromToken;
    amount = keepBack(raw(start.exit.quote.outAmount, fromToken.decimals));
  } else if (start.kind === 'held') {
    input = from.receipt!;
    amount = start.sale.amount;
    spend = [{ mint: input.mint, amount }];
    if (start.close.after.length) after.push({ instructions: start.close.after, tables: [] });
  } else {
    input = start.token;
    amount = start.amount;
    if (input.mint === TOKENS.SOL.mint) solSpend = amount;
    else spend = [{ mint: input.mint, amount }];
  }
  if (amount <= 0n) return null;
  const watch = [...new Set([input.mint, fromToken.mint, toToken.mint, swapTarget(to).mint])];
  const depositing = group.includes('deposit');
  const describe = () => `Rerouting into ${to.name} failed in simulation. Try a smaller amount or try again shortly.`;

  if (!group.includes('swap')) {
    // A withdrawal and a deposit of the same token
    const deposited = down(depositable(to, new Decimal(ui(amount, input.decimals))), toToken.decimals);
    const deposit = await positionDepositPart(to, raw(deposited.toFixed(), toToken.decimals), user);
    if (!deposit) return null;
    const fused = await fuse(user, [...before, deposit.part], { spend, watch, solSpend, maxRentLamports: deposit.maxRentLamports }, describe, { simulate: true });
    return fused ? { fused, swap: null, deposited } : null;
  }

  let deposited: Decimal | null = null;
  const result = await fuseSwap({
    user,
    inputMint: input.mint,
    outputMint: swapTarget(to).mint,
    amount,
    around: async (swap) => {
      let maxRentLamports = MAX_SWAP_RENT_LAMPORTS;
      const parts = [...after];
      if (depositing) {
        deposited = depositable(to, new Decimal(ui(swap.minOutAmount, toToken.decimals)));
        const deposit = await positionDepositPart(to, raw(deposited.toFixed(), toToken.decimals), user);
        if (!deposit) return null;
        parts.push(deposit.part);
        maxRentLamports = deposit.maxRentLamports + TOKEN_ACCOUNT_RENT_LAMPORTS;
      }
      return { before, after: parts, limits: { spend, watch, solSpend, maxRentLamports } };
    },
    describe,
    simulate: true,
  });
  // What the deposit takes of the swap's output, so the fill counts it as landed (Engine IV)
  const took = deposited as Decimal | null; // set inside around()
  if (result && depositing && took) expectDeposited(result.swap.build.swapInstruction, raw(took.toFixed(), toToken.decimals));
  return result ? { fused: result.fused, swap: result.swap, deposited } : null;
}

// Try a run of legs, learn whether it fit, and leave a failure for any other reason to the steps
async function tryGroup(from: RouteConfig, to: RouteConfig, user: PublicKey, group: MoveLeg[], start: GroupStart): Promise<GroupBuilt | null> {
  try {
    const built = await fuseGroup(from, to, user, group, start);
    if (start.kind !== 'exit' || start.exit.part) learnFit(groupKey(from, to, group), built !== null);
    return built;
  } catch (error) {
    logger.warn(`One-signature reroute ${group.join('+')} ${from.id} -> ${to.id} fell back to steps: ${error instanceof Error ? error.message : error}`);
    return null;
  }
}

/**
 * The quote for a move across tokens. `exit` is the old route's own withdrawal when the move starts with one (built
 * when the move is built); otherwise the move starts with a swap of the token the wallet holds, quoted for the wallet.
 */
async function crossQuote(from: RouteConfig, to: RouteConfig, request: MoveRequest, user: PublicKey, exit: WithdrawQuote | null) {
  const legs = crossLegs(from, to);
  const fromToken = TOKENS[from.token];
  const toToken = TOKENS[to.token];
  const target = swapTarget(to);

  let start: { inputToken: TokenInfo; inAmount: string; held: string; valueIn: Decimal; swapIn: TokenInfo; swapRaw: bigint };
  let close: ReturnType<typeof closeEmptied> = { after: [], rentBack: null };
  if (exit) {
    start = {
      inputToken: exit.inputToken,
      inAmount: exit.inAmount,
      held: exit.held,
      valueIn: new Decimal(exit.inAmount), // a lent token leaves at face value
      swapIn: fromToken,
      swapRaw: raw(exit.outAmount, fromToken.decimals),
    };
  } else {
    const sale = await heldSale(from, request, user);
    start = { inputToken: sale.inputToken, inAmount: sale.inAmount, held: sale.heldAmount, valueIn: sale.value, swapIn: from.receipt!, swapRaw: sale.amount };
    close = closeEmptied(from, user, sale.held, sale.amount);
  }

  // The new route's own checks (deposits open, its beta cap, the room left) on what arrives
  depositService.checkRoute({ routeId: to.id, amount: down(await convert(start.valueIn, fromToken, toToken), toToken.decimals).toFixed() });

  const swap = await quoteSwap(start.swapIn.mint, target.mint, start.swapRaw, { taker: exit ? undefined : user.toBase58(), slippage: 'rtse' });
  const swapped = new Decimal(ui(swap.outAmount, target.decimals));
  let arrives: { outputToken: TokenInfo; outAmount: string; minOutAmount: string; valueOut: Decimal };
  if (holdsToken(to)) {
    arrives = { outputToken: target, outAmount: swapped.toFixed(), minOutAmount: ui(swap.minOutAmount, target.decimals), valueOut: swapped.mul(await heldTokenValue(to)) };
  } else {
    // No wallet on this quote: what the swap buys isn't in the wallet until it lands, so the deposit is checked then
    const entry: DepositQuote = await depositService.getQuote({ routeId: to.id, amount: depositable(to, swapped).toFixed() });
    arrives = { outputToken: entry.outputToken, outAmount: entry.outAmount, minOutAmount: entry.minOutAmount, valueOut: new Decimal(entry.inAmount) };
  }

  const [fromApy, toApy] = await Promise.all([apyOf(from), apyOf(to)]);
  // Both ends in the old route's token, the new one at Jupiter's prices
  const { cost, extraPerYear, breakEvenDays } = economics(start.valueIn, await convert(arrives.valueOut, toToken, fromToken), fromApy, toApy);
  const sameToken = from.token === to.token;
  const share = start.valueIn.gt(0) ? new Decimal(cost).div(start.valueIn).toNumber() : 0;
  if (share * 100 > MAX_MOVE_IMPACT_PCT) {
    throw new DepositError(
      `Rerouting ${start.inputToken.symbol} into ${to.name} would lose ${(share * 100).toFixed(2)}% at market prices right now. Try a smaller amount.`,
      422
    );
  }
  const quote: MoveQuote = {
    from: from.id,
    to: to.id,
    // The same token (a jl token and a staking token): one swap, like staking token to staking token
    kind: sameToken ? 'swap' : 'cross',
    steps: planGroups(from, to, legs).length as 1 | 2 | 3,
    legs,
    groups: planGroups(from, to, legs),
    token: from.token,
    toToken: to.token,
    inputToken: start.inputToken,
    inAmount: start.inAmount,
    outputToken: arrives.outputToken,
    outAmount: arrives.outAmount,
    minOutAmount: arrives.minOutAmount,
    held: start.held,
    valueIn: start.valueIn.toFixed(9),
    valueOut: arrives.valueOut.toFixed(9),
    cost,
    fromApy,
    toApy,
    extraPerYear,
    // Days to make the cost back mean little when the token changes: its price moves the value more than any APY
    breakEvenDays: sameToken ? breakEvenDays : null,
    priceImpactPct: swap.priceImpactPct,
    routeLabels: [...(exit ? exit.routeLabels : []), ...swap.routeLabels],
    beat: beatOf(swap),
    rentBackSol: exit ? exit.rentBackSol : close.rentBack ? close.rentBack.toFixed() : null,
    available: exit ? exit.available : null,
    firstKaminoDeposit: to.direct?.kind === 'kamino-lend',
    jitoTipSol: tipSol(swap.tipLamports),
  };
  return { quote, swap, close };
}

// A quote's groups once the first signature is built: what it carries, then the rest as expected
function afterFirst(quote: MoveQuote, from: RouteConfig, to: RouteConfig, first: MoveLeg[]): MoveQuote {
  const groups = [first, ...planGroups(from, to, quote.legs, first.length)];
  return { ...quote, groups, steps: groups.length as 1 | 2 | 3 };
}

async function buildCross(from: RouteConfig, to: RouteConfig, request: MoveRequest, user: PublicKey): Promise<MoveTransaction> {
  const legs = crossLegs(from, to);
  if (legs[0] === 'withdraw') {
    const exit = await buildExit({ routeId: from.id, amount: request.amount, all: request.all, userPublicKey: request.userPublicKey });
    const { quote } = await crossQuote(from, to, request, user, exit.quote);
    // The longest run of legs that fits, from the withdrawal on
    for (let size = legs.length; size > 1; size--) {
      const group = legs.slice(0, size);
      if (!worthTrying(from, to, group)) continue;
      const built = await tryGroup(from, to, user, group, { kind: 'exit', exit });
      if (!built) continue;
      const planned = afterFirst(quote, from, to, group);
      logger.info(`Built cross move ${group.join('+')} in one transaction: ${exit.quote.inAmount} ${exit.quote.inputToken.symbol} of ${from.id}, for ${to.id}`);
      return {
        quote: {
          ...planned,
          routeLabels: [...exit.quote.routeLabels, ...(built.swap?.routeLabels ?? [])],
          jitoTipSol: tipSol(built.fused.tipLamports),
          setupCostSol: group.includes('deposit') ? rentSol(built.fused) : null,
        },
        step: 1,
        steps: planned.steps,
        through: size,
        transaction: built.fused.transaction,
        lastValidBlockHeight: built.fused.lastValidBlockHeight,
      };
    }
    const planned = afterFirst(quote, from, to, ['withdraw']);
    logger.info(`Built cross move step 1 of ${planned.steps}: ${exit.quote.inAmount} ${exit.quote.inputToken.symbol} out of ${from.id}, for ${to.id}`);
    return { quote: planned, step: 1, steps: planned.steps, through: 1, transaction: exit.transaction, lastValidBlockHeight: exit.lastValidBlockHeight };
  }
  const { quote, swap, close } = await crossQuote(from, to, request, user, null);
  const target = swapTarget(to);
  if (legs.length > 1 && worthTrying(from, to, legs)) {
    // A sale of the token the wallet holds and the deposit of what it buys, in one transaction
    const sale = await heldSale(from, request, user);
    const built = await tryGroup(from, to, user, legs, { kind: 'held', sale, close: closeEmptied(from, user, sale.held, sale.amount) });
    if (built) {
      const planned = afterFirst(quote, from, to, legs);
      logger.info(`Built cross move swap+deposit in one transaction: ${quote.inAmount} ${quote.inputToken.symbol} of ${from.id}, for ${to.id}`);
      return {
        quote: { ...planned, routeLabels: built.swap?.routeLabels ?? quote.routeLabels, jitoTipSol: tipSol(built.fused.tipLamports), setupCostSol: rentSol(built.fused) },
        step: 1,
        steps: 1,
        through: legs.length,
        transaction: built.fused.transaction,
        lastValidBlockHeight: built.fused.lastValidBlockHeight,
      };
    }
  }
  const built = await buildSwap(
    swap,
    connection,
    () => `Swapping ${from.receipt!.symbol} for ${target.symbol} failed in simulation. Try a smaller amount or try again shortly.`,
    { after: close.after }
  );
  const planned = afterFirst(quote, from, to, ['swap']);
  logger.info(`Built cross move step 1 of ${planned.steps}: ${quote.inAmount} ${quote.inputToken.symbol} of ${from.id} -> ${target.symbol}, for ${to.id}`);
  const tipped = { ...planned, jitoTipSol: tipSol(built.tipLamports) };
  return { quote: tipped, step: 1, steps: planned.steps, through: 1, transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight };
}

/**
 * The step after one that landed, in a move across tokens: the swap of what a withdrawal paid in, or the deposit of
 * what the swap bought
 */
async function finishCross(
  from: RouteConfig,
  to: RouteConfig,
  request: MoveRequest & { signature: string; step?: number; done?: number },
  user: PublicKey
): Promise<MoveFinish> {
  const legs = crossLegs(from, to);
  const step = request.step ?? 2;
  // Legs done so far: one a step, unless steps carried more than one
  const done = request.done ?? step - 1;
  if (legs.length === 1) throw new DepositError('This reroute is a single swap. There is no second step.');
  if (step < 2 || step > 3 || done < 1 || done >= legs.length) throw new DepositError(`This reroute has ${legs.length} legs, and ${done} are done.`);
  const leg = legs[done] as 'swap' | 'deposit';
  const fromToken = TOKENS[from.token];
  const toToken = TOKENS[to.token];
  // A swap follows a withdrawal of the old route's token, a deposit follows a swap into the new route's token
  const paidIn = leg === 'swap' ? fromToken : toToken;
  const { amount: received, blockTime } = await landed(
    request.signature,
    user,
    paidIn,
    `Step ${step - 1} failed on chain, so there is nothing to carry on with.`
  );
  if (blockTime && Date.now() / 1000 - blockTime > FINISH_WINDOW_SECONDS) {
    throw new DepositError(`Step ${step - 1} is more than 30 minutes old. Carry on from the app instead: the ${paidIn.symbol} is in your wallet.`, 422);
  }
  // Signatures in all once this step carries `through` legs: the ones signed, this one, and the rest as expected
  const total = (through: number) => (step + planGroups(from, to, legs, through).length) as 2 | 3;

  if (leg === 'swap') {
    const target = swapTarget(to);
    const depositAfter = done + 1 < legs.length;
    // A deposit after it in another token keeps its own SOL back: its fees and the accounts it opens
    let keepSol = 0;
    if (depositAfter && toToken.mint !== TOKENS.SOL.mint) {
      const reserve = await solReserve(to);
      if (reserve === null) throw new DepositError("Can't read the network's account rent right now. Try again shortly.", 503);
      keepSol = reserve;
    }
    if (depositAfter && worthTrying(from, to, ['swap', 'deposit'])) {
      const fused = await finishInOne(from, to, user, received, keepSol, step, legs.length);
      if (fused) return { ...fused, steps: total(legs.length) };
    }
    const per = holdsToken(to) ? await heldTokenValue(to) : null;
    const swapped = await swapLanded({
      user,
      from: fromToken,
      to: target,
      received,
      keepSol,
      toValue: per ? { per, token: toToken } : undefined,
      maxCostPct: MAX_MOVE_IMPACT_PCT,
      describe: () => `Swapping ${fromToken.symbol} for ${target.symbol} failed in simulation. The ${fromToken.symbol} is in your wallet: try again shortly.`,
    });
    const value = per ? new Decimal(swapped.outAmount).mul(per) : new Decimal(swapped.outAmount);
    logger.info(`Built cross move step ${step}: ${swapped.amount.toFixed()} ${fromToken.symbol} -> ${target.symbol}, for ${to.id}`);
    return {
      step: step as 2 | 3,
      steps: total(done + 1),
      received: received.toFixed(),
      leg,
      legs: ['swap'],
      through: done + 1,
      final: !depositAfter,
      kept: swapped.kept ? swapped.kept.toFixed() : null,
      value: down(value, toToken.decimals).toFixed(),
      quote: {
        network: 'mainnet-beta',
        routeId: to.id,
        method: 'jupiter-swap',
        inputToken: fromToken,
        inAmount: swapped.amount.toFixed(),
        outputToken: target,
        outAmount: swapped.outAmount,
        minOutAmount: swapped.minOutAmount,
        priceImpactPct: swapped.swap.priceImpactPct,
        slippageBps: swapped.swap.slippageBps,
        routeLabels: swapped.swap.routeLabels,
        beat: beatOf(swapped.swap),
        compared: [],
        position: null,
        setupCostSol: null,
        jitoTipSol: tipSol(swapped.built.tipLamports),
      },
      transaction: swapped.built.transaction,
      transactions: [swapped.built.transaction],
      lastValidBlockHeight: swapped.built.lastValidBlockHeight,
      prioritizationFeeLamports: swapped.built.prioritizationFeeLamports,
    };
  }

  // The deposit of what the swap bought, up to the new route's cap and room. SOL keeps its hold-back.
  let amount = depositable(to, received);
  if (toToken.mint === TOKENS.SOL.mint) {
    const reserve = await solReserve(to);
    if (reserve === null) throw new DepositError("Can't read the network's account rent right now. Try again shortly.", 503);
    const spendable = new Decimal(await connection.getBalance(user)).div(1e9).minus(reserve);
    if (spendable.lt(amount)) amount = down(Decimal.max(0, spendable), 9);
  }
  if (amount.lte(0)) throw new DepositError(`Not enough SOL left for the deposit's fees and accounts. The ${toToken.symbol} is in your wallet.`, 422);
  const kept = received.minus(amount);
  const deposit = await depositService.buildTransaction({ routeId: to.id, amount: amount.toFixed() }, user.toBase58());
  logger.info(`Built cross move step ${step}: ${amount.toFixed()} ${toToken.symbol} into ${to.id}`);
  return {
    ...deposit,
    step: step as 2 | 3,
    steps: step as 2 | 3,
    received: received.toFixed(),
    leg,
    legs: ['deposit'],
    through: legs.length,
    final: true,
    kept: kept.gt(0) ? kept.toFixed() : null,
    value: amount.toFixed(),
  };
}

/**
 * A step that swaps what a withdrawal paid in and deposits what the swap buys, in one transaction. SOL keeps the fees and
 * accounts of the swap and the deposit when the wallet holds little else, as the two steps would. Null when they don't
 * fit, or the chain fails for another reason: the swap is then built alone.
 */
async function finishInOne(
  from: RouteConfig,
  to: RouteConfig,
  user: PublicKey,
  received: Decimal,
  keepSol: number,
  step: number,
  legCount: number
): Promise<Omit<MoveFinish, 'steps'> | null> {
  const fromToken = TOKENS[from.token];
  const toToken = TOKENS[to.token];
  let amount = down(received, fromToken.decimals);
  if (fromToken.mint === TOKENS.SOL.mint) {
    const swapReserve = await swapSolReserve();
    const toReserve = await solReserve(to);
    if (swapReserve === null || toReserve === null) return null;
    const keep = new Decimal(swapReserve).plus(Math.max(keepSol, toReserve)).toDecimalPlaces(4, Decimal.ROUND_UP);
    const spendable = new Decimal(await connection.getBalance(user)).div(1e9).minus(keep);
    if (spendable.lt(amount)) amount = down(Decimal.max(0, spendable), 9);
  }
  if (amount.lte(0)) return null;
  const built = await tryGroup(from, to, user, ['swap', 'deposit'], { kind: 'landed', token: fromToken, amount: raw(amount.toFixed(), fromToken.decimals) });
  if (!built || !built.swap || !built.deposited) return null;
  const swapped = new Decimal(ui(built.swap.outAmount, toToken.decimals));
  const cost = await costShareOf(amount, fromToken, swapped, toToken);
  if (cost * 100 > MAX_MOVE_IMPACT_PCT) return null;
  const kept = received.minus(amount);
  const rent = Number(built.fused.rentLamports) / 1e9;
  logger.info(`Built cross move step ${step} swap+deposit in one transaction: ${amount.toFixed()} ${fromToken.symbol} into ${to.id}`);
  return {
    step: step as 2 | 3,
    received: received.toFixed(),
    leg: 'swap',
    legs: ['swap', 'deposit'],
    through: legCount,
    final: true,
    kept: kept.gt(0) ? kept.toFixed() : null,
    value: built.deposited.toFixed(),
    quote: {
      network: 'mainnet-beta',
      routeId: to.id,
      method: 'jupiter-swap',
      inputToken: toToken,
      inAmount: built.deposited.toFixed(),
      outputToken: toToken,
      outAmount: built.deposited.toFixed(),
      minOutAmount: built.deposited.toFixed(),
      priceImpactPct: built.swap.priceImpactPct,
      slippageBps: built.swap.slippageBps,
      routeLabels: built.swap.routeLabels,
      beat: beatOf(built.swap),
      compared: [],
      position: null,
      setupCostSol: rent > 0 ? new Decimal(rent).toDecimalPlaces(6, Decimal.ROUND_UP).toFixed() : null,
      jitoTipSol: tipSol(built.fused.tipLamports),
    },
    transaction: built.fused.transaction,
    transactions: [built.fused.transaction],
    lastValidBlockHeight: built.fused.lastValidBlockHeight,
    prioritizationFeeLamports: built.fused.prioritizationFeeLamports,
  };
}

// ---------- Entry points ----------

// The account a move opens for sure when the wallet doesn't hold one: the new route's token (mSOL, jlUSDC). A first
// deposit into a position opens more, which its own build counts (the hold-back).
const landsIn = (to: RouteConfig) => (holdsToken(to) && to.receipt ? [to.receipt.mint] : []);

export async function quoteMove(request: MoveRequest): Promise<MoveQuote> {
  const { from, to, user } = resolve(request);
  // The wallet pays every fee: a wallet with no SOL is told what to send before anything is built (services/fee-sol.ts)
  await assertFeeSol(user, landsIn(to), 1, 'this reroute');
  if (from.token !== to.token) {
    const exit = holdsToken(from) ? null : await quoteWithdrawal({ routeId: from.id, amount: request.amount, all: request.all, userPublicKey: request.userPublicKey });
    return (await crossQuote(from, to, request, user, exit)).quote;
  }
  if (isSwap(from, to)) return (await quoteSwapMove(from, to, request, user)).quote;
  if (heldPair(from, to)) {
    const way = await heldPairWay(from, to, request, user);
    return (way.swap ?? way.steps)!;
  }
  const exit = await quoteWithdrawal({ routeId: from.id, amount: request.amount, all: request.all, userPublicKey: request.userPublicKey });
  return twoStepQuote(from, to, exit);
}

/**
 * The transaction to sign first: the whole move for a swap, or its first step (a withdrawal, or a swap before a deposit)
 */
export async function buildMove(request: MoveRequest): Promise<MoveTransaction> {
  const { from, to, user } = resolve(request);
  await assertFeeSol(user, landsIn(to), 1, 'this reroute');
  if (from.token !== to.token) return buildCross(from, to, request, user);
  if (isSwap(from, to)) return buildSwapMove(from, to, request, user);
  if (heldPair(from, to) && (await heldPairWay(from, to, request, user)).swap) return buildCross(from, to, request, user);
  const exit = await buildExit({ routeId: from.id, amount: request.amount, all: request.all, userPublicKey: request.userPublicKey });
  const quote = await twoStepQuote(from, to, exit.quote);
  const both: MoveLeg[] = ['withdraw', 'deposit'];
  if (worthTrying(from, to, both)) {
    // The withdrawal and the deposit of all but a hair of what it pays out, in one transaction
    const built = await tryGroup(from, to, user, both, { kind: 'exit', exit });
    if (built) {
      logger.info(`Built move in one transaction: ${exit.quote.inAmount} ${exit.quote.inputToken.symbol} of ${from.id} into ${to.id}`);
      return {
        quote: { ...afterFirst(quote, from, to, both), outAmount: built.deposited?.toFixed() ?? quote.outAmount, setupCostSol: rentSol(built.fused) },
        step: 1,
        steps: 1,
        through: 2,
        transaction: built.fused.transaction,
        lastValidBlockHeight: built.fused.lastValidBlockHeight,
      };
    }
  }
  const planned = afterFirst(quote, from, to, ['withdraw']);
  logger.info(`Built move step 1: ${exit.quote.inAmount} ${exit.quote.inputToken.symbol} out of ${from.id}, for ${to.id}`);
  return { quote: planned, step: 1, steps: 2, through: 1, transaction: exit.transaction, lastValidBlockHeight: exit.lastValidBlockHeight };
}

/**
 * Step 2 of a two-step move: the deposit of what step 1 paid into the wallet. SOL keeps the new route's hold-back
 * (its fees and the accounts its deposit opens) when the wallet holds little else.
 */
export async function finishMove(request: MoveRequest & { signature: string; step?: number; done?: number }): Promise<MoveFinish> {
  const { from, to, user } = resolve(request);
  if (from.token !== to.token) return finishCross(from, to, request, user);
  if (isSwap(from, to)) throw new DepositError('This reroute is a single swap. There is no second step.');
  // A held pair moved in two steps: the deposit of what the withdrawal paid in, below
  const token = TOKENS[to.token];
  const { amount: received, blockTime } = await landed(request.signature, user, token);
  if (blockTime && Date.now() / 1000 - blockTime > FINISH_WINDOW_SECONDS) {
    throw new DepositError('Step 1 is more than 30 minutes old. Deposit the funds from the app instead.', 422);
  }

  let amount = received;
  let kept: Decimal | null = null;
  if (token.mint === TOKENS.SOL.mint) {
    // The new route's hold-back: its fees and the accounts its deposit opens
    const reserve = await solReserve(to);
    if (reserve === null) throw new DepositError("Can't read the network's account rent right now. Try again shortly.", 503);
    const spendable = new Decimal(await connection.getBalance(user)).div(1e9).minus(reserve);
    if (spendable.lt(amount)) {
      amount = Decimal.max(0, spendable).toDecimalPlaces(9, Decimal.ROUND_DOWN);
      kept = received.minus(amount);
    }
  }
  if (amount.lte(0)) throw new DepositError(`Not enough SOL left for the network fee. The ${token.symbol} from step 1 is in your wallet.`, 422);

  const deposit = await depositService.buildTransaction({ routeId: to.id, amount: amount.toFixed() }, user.toBase58());
  logger.info(`Built move step 2: ${amount.toFixed()} ${token.symbol} into ${to.id}${kept ? ` (${kept.toFixed()} kept for fees)` : ''}`);
  return {
    ...deposit,
    step: 2,
    steps: 2,
    leg: 'deposit',
    legs: ['deposit'],
    through: 2,
    final: true,
    received: received.toFixed(),
    kept: kept && kept.gt(0) ? kept.toFixed() : null,
    value: deposit.quote.inAmount,
  };
}
