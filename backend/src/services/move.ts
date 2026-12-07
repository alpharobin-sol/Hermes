import Decimal from 'decimal.js';
import { PublicKey } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync, unpackAccount } from '@solana/spl-token';
import { logger } from '../utils/logger';
import { solanaNetwork } from '../config/runtime';
import { depositCap, depositStatus, getRoute, RouteConfig, TokenInfo, TOKENS } from '../registry/routes';
import { connection, getRate } from './rates';
import { DepositError } from './errors';
import depositService, { DepositQuote, DepositTransaction } from './deposit';
import { buildSwap, quoteSwap } from './swap';
import { solReserve } from './sol-reserve';
import { tipSol } from './jito';
import { buildWithdrawal, quoteWithdrawal, WithdrawQuote } from './withdraw';
import { convert, down, heldSale, heldTokenValue, holdsToken, swapLanded, closeEmptied } from './cross-token';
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
  steps: 1 | 2 | 3;
  legs: MoveLeg[];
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
  rentBackSol: string | null; // a full Kamino exit closes the Kamino account and returns its rent
  available: string | null; // lending: what can leave the old route right now
  firstKaminoDeposit: boolean; // a deposit into Kamino Lend may pay one-time account rent, shown before step 2
  jitoTipSol: number | null; // Jito tips across the move's swaps (services/jito.ts), null without a swap
}

export interface MoveTransaction {
  quote: MoveQuote;
  step: 1;
  steps: 1 | 2 | 3;
  transaction: string; // base64 VersionedTransaction, unsigned
  lastValidBlockHeight: number;
}

export interface MoveFinish extends DepositTransaction {
  step: 2 | 3;
  steps: 2 | 3;
  leg: 'swap' | 'deposit';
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
  const account = getAssociatedTokenAddressSync(new PublicKey(input.mint), user, true, TOKEN_PROGRAM_ID);
  const info = await connection.getAccountInfo(account);
  const held = info ? unpackAccount(account, info, TOKEN_PROGRAM_ID).amount : 0n;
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
  const quote: MoveQuote = {
    from: from.id,
    to: to.id,
    kind: 'swap',
    steps: 1,
    legs: ['swap'],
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
    rentBackSol: null,
    available: null,
    firstKaminoDeposit: false,
    jitoTipSol: tipSol(swap.tipLamports),
  };
  return { quote, swap };
}

async function buildSwapMove(from: RouteConfig, to: RouteConfig, request: MoveRequest, user: PublicKey): Promise<MoveTransaction> {
  const { quote, swap } = await quoteSwapMove(from, to, request, user);
  // Many programs take part in a swap, so its instructions can't be allow-listed. Hermes puts the transaction
  // together with the user paying and signing alone, simulates it, and Jupiter's swap instruction holds what lands
  // to the quote's minimum on chain.
  const built = await buildSwap(
    swap,
    connection,
    () => `Swapping ${quote.inputToken.symbol} for ${quote.outputToken.symbol} failed in simulation. Try a smaller amount or try again shortly.`
  );
  logger.info(`Built move swap: ${quote.inAmount} ${quote.inputToken.symbol} -> ${quote.outputToken.symbol}`);
  // The tip the transaction carries: none when the route was too large for it
  const tipped = { ...quote, jitoTipSol: tipSol(built.tipLamports) };
  return { quote: tipped, step: 1, steps: 1, transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight };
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
  return {
    from: from.id,
    to: to.id,
    kind: 'two-step',
    steps: 2,
    legs: ['withdraw', 'deposit'],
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
  const { cost, extraPerYear } = economics(start.valueIn, await convert(arrives.valueOut, toToken, fromToken), fromApy, toApy);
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
    kind: 'cross',
    steps: legs.length as 1 | 2 | 3,
    legs,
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
    breakEvenDays: null,
    priceImpactPct: swap.priceImpactPct,
    routeLabels: [...(exit ? exit.routeLabels : []), ...swap.routeLabels],
    rentBackSol: exit ? exit.rentBackSol : close.rentBack ? close.rentBack.toFixed() : null,
    available: exit ? exit.available : null,
    firstKaminoDeposit: to.direct?.kind === 'kamino-lend',
    jitoTipSol: tipSol(swap.tipLamports),
  };
  return { quote, swap, close };
}

async function buildCross(from: RouteConfig, to: RouteConfig, request: MoveRequest, user: PublicKey): Promise<MoveTransaction> {
  const legs = crossLegs(from, to);
  const steps = legs.length as 1 | 2 | 3;
  if (legs[0] === 'withdraw') {
    const exit = await buildWithdrawal({ routeId: from.id, amount: request.amount, all: request.all, userPublicKey: request.userPublicKey });
    const { quote } = await crossQuote(from, to, request, user, exit.quote);
    logger.info(`Built cross move step 1 of ${steps}: ${exit.quote.inAmount} ${exit.quote.inputToken.symbol} out of ${from.id}, for ${to.id}`);
    return { quote, step: 1, steps, transaction: exit.transaction, lastValidBlockHeight: exit.lastValidBlockHeight };
  }
  const { quote, swap, close } = await crossQuote(from, to, request, user, null);
  const target = swapTarget(to);
  const built = await buildSwap(
    swap,
    connection,
    () => `Swapping ${from.receipt!.symbol} for ${target.symbol} failed in simulation. Try a smaller amount or try again shortly.`,
    { after: close.after }
  );
  logger.info(`Built cross move step 1 of ${steps}: ${quote.inAmount} ${quote.inputToken.symbol} of ${from.id} -> ${target.symbol}, for ${to.id}`);
  const tipped = { ...quote, jitoTipSol: tipSol(built.tipLamports) };
  return { quote: tipped, step: 1, steps, transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight };
}

/**
 * The step after one that landed, in a move across tokens: the swap of what a withdrawal paid in, or the deposit of
 * what the swap bought
 */
async function finishCross(from: RouteConfig, to: RouteConfig, request: MoveRequest & { signature: string; step?: number }, user: PublicKey): Promise<MoveFinish> {
  const legs = crossLegs(from, to);
  const step = request.step ?? 2;
  if (step < 2 || step > legs.length) throw new DepositError(legs.length === 1 ? 'This reroute is a single swap. There is no second step.' : `This reroute has ${legs.length} steps.`);
  const leg = legs[step - 1] as 'swap' | 'deposit';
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
  const base = { step: step as 2 | 3, steps: legs.length as 2 | 3, received: received.toFixed() };

  if (leg === 'swap') {
    const target = swapTarget(to);
    const depositAfter = step < legs.length;
    // A deposit after it in another token keeps its own SOL back: its fees and the accounts it opens
    let keepSol = 0;
    if (depositAfter && toToken.mint !== TOKENS.SOL.mint) {
      const reserve = await solReserve(to);
      if (reserve === null) throw new DepositError("Can't read the network's account rent right now. Try again shortly.", 503);
      keepSol = reserve;
    }
    const per = holdsToken(to) ? await heldTokenValue(to) : null;
    const done = await swapLanded({
      user,
      from: fromToken,
      to: target,
      received,
      keepSol,
      toValue: per ? { per, token: toToken } : undefined,
      maxCostPct: MAX_MOVE_IMPACT_PCT,
      describe: () => `Swapping ${fromToken.symbol} for ${target.symbol} failed in simulation. The ${fromToken.symbol} is in your wallet: try again shortly.`,
    });
    const value = per ? new Decimal(done.outAmount).mul(per) : new Decimal(done.outAmount);
    logger.info(`Built cross move step ${step} of ${legs.length}: ${done.amount.toFixed()} ${fromToken.symbol} -> ${target.symbol}, for ${to.id}`);
    return {
      ...base,
      leg,
      final: !depositAfter,
      kept: done.kept ? done.kept.toFixed() : null,
      value: down(value, toToken.decimals).toFixed(),
      quote: {
        network: 'mainnet-beta',
        routeId: to.id,
        method: 'jupiter-swap',
        inputToken: fromToken,
        inAmount: done.amount.toFixed(),
        outputToken: target,
        outAmount: done.outAmount,
        minOutAmount: done.minOutAmount,
        priceImpactPct: done.swap.priceImpactPct,
        slippageBps: done.swap.slippageBps,
        routeLabels: done.swap.routeLabels,
        compared: [],
        position: null,
        setupCostSol: null,
        jitoTipSol: tipSol(done.built.tipLamports),
      },
      transaction: done.built.transaction,
      transactions: [done.built.transaction],
      lastValidBlockHeight: done.built.lastValidBlockHeight,
      prioritizationFeeLamports: done.built.prioritizationFeeLamports,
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
  logger.info(`Built cross move step ${step} of ${legs.length}: ${amount.toFixed()} ${toToken.symbol} into ${to.id}`);
  return { ...deposit, ...base, leg, final: true, kept: kept.gt(0) ? kept.toFixed() : null, value: amount.toFixed() };
}

// ---------- Entry points ----------

export async function quoteMove(request: MoveRequest): Promise<MoveQuote> {
  const { from, to, user } = resolve(request);
  if (from.token !== to.token) {
    const exit = holdsToken(from) ? null : await quoteWithdrawal({ routeId: from.id, amount: request.amount, all: request.all, userPublicKey: request.userPublicKey });
    return (await crossQuote(from, to, request, user, exit)).quote;
  }
  if (isSwap(from, to)) return (await quoteSwapMove(from, to, request, user)).quote;
  const exit = await quoteWithdrawal({ routeId: from.id, amount: request.amount, all: request.all, userPublicKey: request.userPublicKey });
  return twoStepQuote(from, to, exit);
}

/**
 * The transaction to sign first: the whole move for a swap, or its first step (a withdrawal, or a swap before a deposit)
 */
export async function buildMove(request: MoveRequest): Promise<MoveTransaction> {
  const { from, to, user } = resolve(request);
  if (from.token !== to.token) return buildCross(from, to, request, user);
  if (isSwap(from, to)) return buildSwapMove(from, to, request, user);
  const exit = await buildWithdrawal({ routeId: from.id, amount: request.amount, all: request.all, userPublicKey: request.userPublicKey });
  const quote = await twoStepQuote(from, to, exit.quote);
  logger.info(`Built move step 1: ${exit.quote.inAmount} ${exit.quote.inputToken.symbol} out of ${from.id}, for ${to.id}`);
  return { quote, step: 1, steps: 2, transaction: exit.transaction, lastValidBlockHeight: exit.lastValidBlockHeight };
}

/**
 * Step 2 of a two-step move: the deposit of what step 1 paid into the wallet. SOL keeps the new route's hold-back
 * (its fees and the accounts its deposit opens) when the wallet holds little else.
 */
export async function finishMove(request: MoveRequest & { signature: string; step?: number }): Promise<MoveFinish> {
  const { from, to, user } = resolve(request);
  if (from.token !== to.token) return finishCross(from, to, request, user);
  if (isSwap(from, to)) throw new DepositError('This reroute is a single swap. There is no second step.');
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
    final: true,
    received: received.toFixed(),
    kept: kept && kept.gt(0) ? kept.toFixed() : null,
    value: deposit.quote.inAmount,
  };
}
