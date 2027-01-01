import Decimal from 'decimal.js';
import { PublicKey } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync, unpackAccount } from '@solana/spl-token';
import { logger } from '../utils/logger';
import { solanaNetwork } from '../config/runtime';
import { depositCap, depositStatus, getRoute, InputToken, RouteConfig, routeDepositBlock, TokenInfo, TOKENS, TOKENS_OFF_SITE, holdsReceipt } from '../registry/routes';
import { connection, getRate, tokenPrices } from './rates';
import { DepositError } from './errors';
import depositService, { DepositQuote, DepositTransaction } from './deposit';
import { buildSwap, quoteSwap, SwapQuote, beatOf } from './swap';
import { solReserve, swapSolReserve } from './sol-reserve';
import { tipSol } from './jito';
import { depositRoom } from './market';
import { landed } from './cross-token';
import { expectDeposited } from './fills';
import { DEPOSIT_NEVER_FITS_AFTER_SWAP, expectOne, fuseSwap, learnFit, positionDepositPart, ROUTE_TOLERANCE_BPS } from './fuse';

/**
 * PAY WITH (Engine III, capital routing, part one)
 * A deposit paid with a token other than the route's own: SOL into a USDC route, USDC into a SOL route. The amount
 * stays in the route's token, so the live quotes, caps and earnings read as before, and Hermes works out what to pay.
 *
 * - A route that puts a token in the wallet (staking tokens, Jupiter Lend's jl tokens): one Jupiter swap from what
 *   the wallet pays straight into that token. Jupiter's router reaches both (Jupiter Lend Earn is one of its venues).
 * - A position (Kamino Lend, Kamino vaults, Project 0): a swap into the route's token, then the deposit. In one
 *   transaction when both fit Solana's size limit (fuse.ts): the deposit puts in the swap's minimum, and what lands
 *   above it stays in the wallet. Measured on 7 Dec, a Project 0 or Kamino vault deposit fits beside a swap, Kamino
 *   Lend's doesn't. Otherwise two steps: the swap, then, once it lands, the plain deposit of what it paid into the
 *   wallet, read from the confirmed transaction like Reroute's step 2.
 *
 * Jupiter's Swap API V2 builds from an amount in (it ignores an exact amount out), so what to pay is sized from two
 * quotes: one at Jupiter's prices, then scaled so the swap returns about the amount asked. Step 2 deposits what landed,
 * up to the route's cap and room; anything over stays in the wallet. Every swap is built by the Engine II code: the
 * user pays and signs alone, it is simulated first, and Jupiter's swap instruction holds what lands to its minimum.
 */

export interface PayWithRequest {
  routeId: string;
  amount: string | number; // in the route's token: what goes into the route
  payWith: InputToken;
  userPublicKey?: string;
}

export interface PayPlan {
  token: TokenInfo; // what the wallet pays with
  amount: string; // UI units
  swapTo: TokenInfo; // what the swap buys: the route's token in the wallet (one step), or the route's own token
  swapOut: string; // expected, UI units
  swapMinOut: string; // after slippage
  value: string | null; // what the swap buys, in the route's token (a staking token at its pool value)
  cost: number | null; // share of what is paid lost on the way in, at Jupiter's prices. Negative: worth more.
  priceImpactPct: number;
  slippageBps: number;
  routeLabels: string[];
  beat?: { label: string; bps: number }; // the next best route Hermes checked and how much less it pays, in basis points
  steps: 1 | 2; // signatures: expected on a quote, built on a build
  jitoTipSol: number | null; // the swap's Jito tip (services/jito.ts)
  // A position paid for in one transaction: what the swap is expected to buy above the minimum the deposit puts in.
  // It stays in the wallet, in the route's token.
  leftover?: string | null;
}

export interface PayQuote extends DepositQuote {
  pay: PayPlan;
}

export interface PayTransaction extends DepositTransaction {
  quote: PayQuote;
  steps: 1 | 2; // 2: this is the swap, and finish builds the deposit once it lands
}

export interface PayFinish extends DepositTransaction {
  received: string; // what step 1 paid into the wallet, in the route's token
  kept: string | null; // what stayed in the wallet: over the cap or room, or SOL kept for fees and rent
}

const MAX_PAY_IMPACT_PCT = Number(process.env.DEPOSIT_MAX_PRICE_IMPACT_PCT || 1);
// The first step must be recent: finishing is not a way to deposit an old swap again
const FINISH_WINDOW_SECONDS = 30 * 60;
// Max asks for the whole balance. Sized from a quote a moment later, the payment can come out a hair over it: within
// this share it is paid from what is there.
const BALANCE_TOLERANCE = new Decimal(0.005);

const raw = (amount: Decimal.Value, decimals: number) => BigInt(new Decimal(amount).mul(new Decimal(10).pow(decimals)).floor().toFixed(0));
const ui = (amount: bigint | string | number, decimals: number) => new Decimal(amount.toString()).div(new Decimal(10).pow(decimals)).toFixed();
const down = (amount: Decimal, decimals: number) => amount.toDecimalPlaces(decimals, Decimal.ROUND_DOWN);

// One swap when Jupiter's router reaches what the route holds in the wallet, a swap and a deposit for a position
const oneSwap = (route: RouteConfig) => holdsReceipt(route);

// Whether a position's swap and deposit are expected to share one transaction: learned from the last build of the same
// kind (fuse.ts), before that from the 7 Dec measurements (Project 0 and Kamino vaults fit, Kamino Lend doesn't)
const fuseKey = (route: RouteConfig, pay: TokenInfo) => `pay:${route.id}:${pay.symbol}`;
const canFuse = (route: RouteConfig) => !!route.direct && !DEPOSIT_NEVER_FITS_AFTER_SWAP.has(route.direct.kind);
function expectedSteps(route: RouteConfig, pay: TokenInfo): 1 | 2 {
  if (oneSwap(route)) return 1;
  return canFuse(route) && expectOne(fuseKey(route, pay), true) ? 1 : 2;
}

/**
 * For /api/yields: how a deposit into the route goes when paid with another token, and the SOL it keeps back when paid
 * in SOL (the swap's share, and for two steps the deposit's own). Null where Pay with doesn't run (devnet).
 */
export function payWithTerms(
  route: RouteConfig,
  network: string,
  swapReserve: number | null,
  routeReserve: number | null
): { steps: 1 | 2; solReserve: number | null } | null {
  if (network !== 'mainnet-beta' || !depositStatus(route, 'mainnet-beta')) return null;
  const steps = expectedSteps(route, TOKENS[route.token === 'SOL' ? 'USDC' : 'SOL']);
  // A position keeps its own hold-back beside the swap's, in one transaction or two: it opens the same accounts
  const reserve =
    swapReserve === null ? null : oneSwap(route) ? swapReserve : routeReserve === null ? null : Math.ceil((swapReserve + routeReserve) * 1e4) / 1e4;
  return { steps, solReserve: reserve };
}

function resolveTokens(routeId: string, payWith: InputToken): { route: RouteConfig; token: TokenInfo; pay: TokenInfo; steps: 1 | 2; direct: boolean } {
  if (solanaNetwork() !== 'mainnet-beta') throw new DepositError('Paying with another token runs on mainnet only.', 422);
  const route = getRoute(routeId);
  if (!route || !depositStatus(route, 'mainnet-beta')) throw new DepositError(`Hermes can't deposit into ${routeId}.`, 404);
  const blocked = routeDepositBlock(route);
  if (blocked) throw new DepositError(blocked, 423);
  const pay = TOKENS[payWith];
  if (!pay || TOKENS_OFF_SITE.has(payWith)) throw new DepositError(`Hermes doesn't take ${payWith} for deposits right now.`);
  if (payWith === route.token) throw new DepositError(`${route.name} takes ${route.token}: deposit it as it is.`);
  return { route, token: TOKENS[route.token], pay, steps: expectedSteps(route, pay), direct: oneSwap(route) };
}

// The most the route takes in one deposit: the beta cap, and for lending the room under its deposit limit
export function depositable(route: RouteConfig, amount: Decimal): Decimal {
  const cap = depositCap(route, 'mainnet-beta');
  const room = route.category === 'lending' ? depositRoom(route.id) : null;
  let most = amount;
  if (cap !== null) most = Decimal.min(most, cap);
  if (room !== null) most = Decimal.min(most, Decimal.max(0, room));
  return down(most, TOKENS[route.token].decimals);
}

async function prices(pay: TokenInfo, token: TokenInfo): Promise<{ pay: number; token: number }> {
  const all = await tokenPrices.get();
  const payPrice = all?.get(pay.symbol as InputToken);
  const tokenPrice = all?.get(token.symbol as InputToken);
  if (!payPrice || !tokenPrice) throw new DepositError(`${pay.symbol} and ${token.symbol} prices are unavailable right now. Try again shortly.`, 503);
  return { pay: payPrice, token: tokenPrice };
}

/**
 * What to pay, in base units, for about `amount` of the route's token: a first quote at Jupiter's prices, then scaled
 * by what it returned. Jupiter's own prices put both quotes on the same market.
 */
async function sizePayment(token: TokenInfo, pay: TokenInfo, amount: Decimal): Promise<bigint> {
  const price = await prices(pay, token);
  const want = raw(amount, token.decimals);
  const guess = raw(amount.mul(price.token).div(price.pay), pay.decimals);
  if (want <= 0n || guess <= 0n) throw new DepositError('Amount is too small');
  const first = await quoteSwap(pay.mint, token.mint, guess, { slippage: 'rtse' });
  if (first.outAmount <= 0n) throw new DepositError(`Jupiter has no route from ${pay.symbol} to ${token.symbol} right now.`, 503);
  return (guess * want + first.outAmount - 1n) / first.outAmount;
}

// What one receipt token is worth in the route's token: a staking token's pool value, a jl token's share rate
async function receiptValue(route: RouteConfig, amount: Decimal): Promise<Decimal | null> {
  const value = (await getRate(route.source))?.tokenValue;
  if (value) return new Decimal(value);
  if (!depositService.hasDirect(route)) return null;
  try {
    const direct = await depositService.getQuote({ routeId: route.id, amount: amount.toFixed() }, { swap: false });
    return Number(direct.outAmount) > 0 ? new Decimal(direct.inAmount).div(direct.outAmount) : null;
  } catch {
    return null;
  }
}

/**
 * The SOL a payment keeps in the wallet: the swap's fees and accounts, and for two steps paid in SOL, the deposit's own
 * hold-back too. Paid in a token, the wallet needs the swap's share of SOL beside it.
 */
async function checkBalance(route: RouteConfig, token: TokenInfo, pay: TokenInfo, steps: 1 | 2, payRaw: bigint, amount: Decimal, user: PublicKey): Promise<bigint> {
  const swapReserve = await swapSolReserve();
  // A position paid in SOL keeps its own hold-back too, in one transaction or two
  const routeReserve = steps === 2 && pay.mint === TOKENS.SOL.mint ? await solReserve(route) : 0;
  if (swapReserve === null || routeReserve === null) throw new DepositError("Can't read the network's account rent right now. Try again shortly.", 503);
  const keep = new Decimal(swapReserve).plus(routeReserve).toDecimalPlaces(4, Decimal.ROUND_UP);
  const lamports = BigInt(await connection.getBalance(user));

  let held: bigint;
  if (pay.mint === TOKENS.SOL.mint) {
    held = lamports - raw(keep, 9);
  } else {
    if (lamports < raw(keep, 9)) {
      throw new DepositError(`Keep ${keep.toFixed()} SOL in the wallet for the swap's fees and accounts. It has ${ui(lamports, 9)} SOL.`, 422);
    }
    const account = getAssociatedTokenAddressSync(new PublicKey(pay.mint), user, true, TOKEN_PROGRAM_ID);
    const info = await connection.getAccountInfo(account);
    held = info ? unpackAccount(account, info, TOKEN_PROGRAM_ID).amount : 0n;
  }
  if (payRaw <= held) return payRaw;
  // A payment sized a hair over the balance is paid from what is there
  if (held > 0n && new Decimal(payRaw.toString()).lte(new Decimal(held.toString()).mul(BALANCE_TOLERANCE.plus(1)))) return held;

  // Shown rounded: what it costs up, what can go in down
  const places = (info: TokenInfo) => (info.decimals === 9 ? 4 : 2);
  const cost = new Decimal(ui(payRaw, pay.decimals)).toDecimalPlaces(places(pay), Decimal.ROUND_UP).toFixed();
  const most = held > 0n ? amount.mul(held.toString()).div(payRaw.toString()).toDecimalPlaces(places(token), Decimal.ROUND_DOWN) : new Decimal(0);
  const kept = pay.mint === TOKENS.SOL.mint ? `, and ${keep.toFixed()} SOL stays in the wallet for fees and the accounts it opens` : '';
  throw new DepositError(
    `Not enough ${pay.symbol}: this deposit costs about ${cost} ${pay.symbol}${kept}.` +
      (most.gt(0) ? ` You can deposit about ${most.toFixed()} ${token.symbol} with yours.` : ''),
    422
  );
}

// The swap for a payment, and the deposit quote it leads to
async function plan(
  route: RouteConfig,
  token: TokenInfo,
  pay: TokenInfo,
  steps: 1 | 2,
  payRaw: bigint,
  amount: Decimal,
  taker?: string
): Promise<{ quote: PayQuote; swap: SwapQuote }> {
  const direct = oneSwap(route);
  const swapTo = direct ? route.receipt! : token;
  const swap = await quoteSwap(pay.mint, swapTo.mint, payRaw, { taker, slippage: 'rtse' });
  if (swap.priceImpactPct > MAX_PAY_IMPACT_PCT) {
    throw new DepositError(`Price impact is ${swap.priceImpactPct.toFixed(2)}% swapping ${pay.symbol} for ${swapTo.symbol}. Try a smaller amount.`, 422);
  }
  const swapOut = ui(swap.outAmount, swapTo.decimals);
  const swapMinOut = ui(swap.minOutAmount, swapTo.decimals);

  let deposit: DepositQuote;
  let value: Decimal | null;
  if (direct) {
    const per = await receiptValue(route, amount);
    value = per ? new Decimal(swapOut).mul(per) : null;
    deposit = {
      network: 'mainnet-beta',
      routeId: route.id,
      method: 'jupiter-swap',
      inputToken: token,
      inAmount: down(value ?? amount, token.decimals).toFixed(),
      outputToken: swapTo,
      outAmount: swapOut,
      minOutAmount: swapMinOut,
      priceImpactPct: swap.priceImpactPct,
      slippageBps: swap.slippageBps,
      routeLabels: swap.routeLabels,
      beat: beatOf(swap),
      compared: [],
      position: null,
      setupCostSol: null,
    };
  } else {
    value = new Decimal(swapOut);
    // In one transaction the deposit puts in the swap's minimum. In two, what the swap paid in, checked at step 2.
    deposit = await depositService.getQuote({
      routeId: route.id,
      amount: depositable(route, steps === 1 ? Decimal.min(swapMinOut, amount) : value).toFixed(),
    });
  }

  let cost: number | null = null;
  if (value) {
    const price = await prices(pay, token);
    const paid = new Decimal(ui(payRaw, pay.decimals)).mul(price.pay);
    if (paid.gt(0)) cost = new Decimal(1).minus(value.mul(price.token).div(paid)).toNumber();
  }

  return {
    swap,
    quote: {
      ...deposit,
      pay: {
        token: pay,
        amount: ui(payRaw, pay.decimals),
        swapTo,
        swapOut,
        swapMinOut,
        value: value ? down(value, token.decimals).toFixed() : null,
        cost,
        priceImpactPct: swap.priceImpactPct,
        slippageBps: swap.slippageBps,
        routeLabels: swap.routeLabels,
        beat: beatOf(swap),
        steps,
        jitoTipSol: tipSol(swap.tipLamports),
        leftover: !direct && steps === 1 && value ? down(value.minus(deposit.inAmount), token.decimals).toFixed() : null,
      },
    },
  };
}

/**
 * What a deposit of `amount` (the route's token) costs paid with another token, and what it buys
 */
export async function quotePayWith(request: PayWithRequest): Promise<PayQuote> {
  const { route, token, pay, steps } = resolveTokens(request.routeId, request.payWith);
  // The route's own checks (deposits open, the beta cap, the room left) on the amount asked
  depositService.checkRoute({ routeId: route.id, amount: request.amount });
  const amount = new Decimal(request.amount);
  const payRaw = await sizePayment(token, pay, amount);
  const planned = await plan(route, token, pay, steps, payRaw, amount);
  if (oneSwap(route) || steps === 2) return planned.quote;
  // In one transaction the deposit puts in at most the swap's minimum, so the payment grows as it is built
  const scaled = padded(payRaw, planned.swap.slippageBps);
  return (await plan(route, token, pay, steps, scaled, amount)).quote;
}

// Prices move between the quote and the build, by a basis point or two
const DRIFT_BPS = 2;

/**
 * In one transaction the deposit puts in at most the swap's minimum, so the payment grows by the swap's slippage, a
 * smaller route's shortfall (fuse.ts takes one within ROUTE_TOLERANCE_BPS of the best) and the drift: the amount asked
 * goes in, and what the swap buys above it stays in the wallet
 */
const padded = (payRaw: bigint, slippageBps: number) =>
  (payRaw * 10_000n) / BigInt(Math.max(1, 10_000 - slippageBps - ROUTE_TOLERANCE_BPS - DRIFT_BPS));

/**
 * A position paid for in one transaction: the swap into the route's token, then the deposit of the swap's minimum.
 * Null when they don't fit, or when a smaller route would cost more than a second signature (fuse.ts). `fits` is null
 * when the chain failed for another reason, so nothing is learned from it.
 */
async function swapAndDeposit(
  route: RouteConfig,
  token: TokenInfo,
  pay: TokenInfo,
  payRaw: bigint,
  amount: Decimal,
  user: PublicKey
): Promise<{ built: PayTransaction | null; fits: boolean | null }> {
  try {
    // The payment grows within the balance (padded above): the amount asked goes in, and what the swap buys above it
    // stays in the wallet
    const first = await plan(route, token, pay, 1, payRaw, amount, user.toBase58());
    const scaled = padded(payRaw, first.swap.slippageBps);
    const paid = scaled > payRaw ? await checkBalance(route, token, pay, 2, scaled, amount, user).catch(() => payRaw) : payRaw;
    payRaw = paid;
    const best = paid === scaled ? (await plan(route, token, pay, 1, paid, amount, user.toBase58())).swap : first.swap;
    let depositRaw = 0n;
    const result = await fuseSwap({
      user,
      inputMint: pay.mint,
      outputMint: token.mint,
      amount: payRaw,
      best,
      around: async (swap) => {
        depositRaw = raw(depositable(route, Decimal.min(ui(swap.minOutAmount, token.decimals), amount)), token.decimals);
        const deposit = await positionDepositPart(route, depositRaw, user);
        if (!deposit) return null;
        const paysSol = pay.mint === TOKENS.SOL.mint;
        return {
          before: [],
          after: [deposit.part],
          // The payment leaves, nothing else the wallet held: the deposit puts in only what the swap brought
          limits: {
            spend: paysSol ? [] : [{ mint: pay.mint, amount: payRaw }],
            watch: [pay.mint, token.mint],
            solSpend: paysSol ? payRaw : 0n,
            maxRentLamports: deposit.maxRentLamports,
          },
        };
      },
      describe: () => `Swapping ${pay.symbol} and depositing into ${route.name} failed in simulation. Try a smaller amount or try again shortly.`,
      simulate: true,
    });
    if (!result) return { built: null, fits: false };
    const { fused, swap } = result;
    // What the deposit takes of the swap's output, so the fill counts it as landed (Engine IV)
    expectDeposited(swap.build.swapInstruction, depositRaw);
    const { quote } = await plan(route, token, pay, 1, payRaw, new Decimal(ui(depositRaw, token.decimals)), user.toBase58());
    const swapOut = ui(swap.outAmount, token.decimals);
    const inAmount = ui(depositRaw, token.decimals);
    const rent = Number(fused.rentLamports) / 1e9;
    logger.info(`Built pay-with in one transaction: ${quote.pay.amount} ${pay.symbol} -> ${inAmount} ${token.symbol} into ${route.id}`);
    return {
      fits: true,
      built: {
        quote: {
          ...quote,
          inAmount,
          setupCostSol: rent > 0 ? new Decimal(rent).toDecimalPlaces(6, Decimal.ROUND_UP).toFixed() : null,
          pay: {
            ...quote.pay,
            swapOut,
            swapMinOut: ui(swap.minOutAmount, token.decimals),
            priceImpactPct: swap.priceImpactPct,
            slippageBps: swap.slippageBps,
            routeLabels: swap.routeLabels,
            beat: beatOf(swap),
            steps: 1,
            jitoTipSol: tipSol(fused.tipLamports),
            leftover: down(new Decimal(swapOut).minus(inAmount), token.decimals).toFixed(),
          },
        },
        steps: 1,
        transaction: fused.transaction,
        transactions: [fused.transaction],
        lastValidBlockHeight: fused.lastValidBlockHeight,
        prioritizationFeeLamports: fused.prioritizationFeeLamports,
      },
    };
  } catch (error) {
    logger.warn(`One-signature pay-with into ${route.id} fell back to two steps: ${error instanceof Error ? error.message : error}`);
    return { built: null, fits: null };
  }
}

/**
 * The transaction to sign first: the whole deposit when it is one swap or a swap and a deposit that fit together, or
 * the swap (step 1 of 2)
 */
export async function buildPayWith(request: PayWithRequest & { userPublicKey: string }): Promise<PayTransaction> {
  const { route, token, pay, direct } = resolveTokens(request.routeId, request.payWith);
  depositService.checkRoute({ routeId: route.id, amount: request.amount });
  const user = new PublicKey(request.userPublicKey);
  const amount = new Decimal(request.amount);
  const sized = await sizePayment(token, pay, amount);
  const payRaw = await checkBalance(route, token, pay, direct ? 1 : 2, sized, amount, user);
  if (!direct && canFuse(route)) {
    const one = await swapAndDeposit(route, token, pay, payRaw, amount, user);
    if (one.fits !== null) learnFit(fuseKey(route, pay), one.fits);
    if (one.built) return one.built;
  }
  const steps = direct ? 1 : 2;
  const { quote, swap } = await plan(route, token, pay, steps, payRaw, amount, user.toBase58());
  const built = await buildSwap(
    swap,
    connection,
    () => `Swapping ${pay.symbol} for ${quote.pay.swapTo.symbol} failed in simulation. Try a smaller amount or try again shortly.`
  );
  logger.info(`Built pay-with ${steps === 1 ? 'deposit' : 'step 1'}: ${quote.pay.amount} ${pay.symbol} -> ${quote.pay.swapTo.symbol} for ${route.id}`);
  return {
    // The tip the transaction carries: none when the route was too large for it
    quote: { ...quote, pay: { ...quote.pay, jitoTipSol: tipSol(built.tipLamports) } },
    steps,
    transaction: built.transaction,
    transactions: [built.transaction],
    lastValidBlockHeight: built.lastValidBlockHeight,
    prioritizationFeeLamports: built.prioritizationFeeLamports,
  };
}

/**
 * Step 2: the deposit of what the swap paid into the wallet, up to the route's cap and room. A SOL deposit keeps the
 * route's hold-back when the wallet holds little else.
 */
export async function finishPayWith(request: PayWithRequest & { userPublicKey: string; signature: string }): Promise<PayFinish> {
  const { route, token, direct } = resolveTokens(request.routeId, request.payWith);
  if (direct) throw new DepositError('This deposit is a single swap. There is no second step.');
  const user = new PublicKey(request.userPublicKey);
  const { amount: received, blockTime } = await landed(
    request.signature,
    user,
    token,
    `The swap failed on chain, so nothing left your wallet and there is nothing to deposit.`
  );
  if (blockTime && Date.now() / 1000 - blockTime > FINISH_WINDOW_SECONDS) {
    throw new DepositError(`The swap is more than 30 minutes old. Deposit the ${token.symbol} from the app instead.`, 422);
  }

  let amount = depositable(route, received);
  if (token.mint === TOKENS.SOL.mint) {
    const reserve = await solReserve(route);
    if (reserve === null) throw new DepositError("Can't read the network's account rent right now. Try again shortly.", 503);
    const spendable = new Decimal(await connection.getBalance(user)).div(1e9).minus(reserve);
    if (spendable.lt(amount)) amount = down(Decimal.max(0, spendable), 9);
  }
  if (amount.lte(0)) {
    throw new DepositError(`Not enough SOL left for the deposit's fees and accounts. The ${token.symbol} from the swap is in your wallet.`, 422);
  }
  const kept = received.minus(amount);

  const deposit = await depositService.buildTransaction({ routeId: route.id, amount: amount.toFixed() }, user.toBase58());
  logger.info(`Built pay-with step 2: ${amount.toFixed()} ${token.symbol} into ${route.id}${kept.gt(0) ? ` (${kept.toFixed()} kept)` : ''}`);
  return { ...deposit, received: received.toFixed(), kept: kept.gt(0) ? kept.toFixed() : null };
}
