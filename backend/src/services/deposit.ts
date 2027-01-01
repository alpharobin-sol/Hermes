import Decimal from 'decimal.js';
import { Connection, PublicKey } from '@solana/web3.js';
import { logger } from '../utils/logger';
import { solanaNetwork, SolanaNetwork } from '../config/runtime';
import { getRoute, depositCap, depositStatus, DirectDeposit, RouteConfig, routeDepositBlock, TokenInfo, TOKENS } from '../registry/routes';
import { buildStakePoolDeposit, quoteStakePoolDeposit, StakePoolTarget } from './stake-pool-deposit';
import { buildMarinadeDeposit, quoteMarinadeDeposit } from './marinade-deposit';
import { buildKaminoDeposit, KaminoDepositPlan } from './kamino-deposit';
import { buildJupiterLendDeposit, quoteJupiterLendDeposit } from './jupiter-lend-deposit';
import { buildKaminoVaultDeposit, KaminoVault, KaminoVaultDepositPlan } from './kamino-vault';
import { buildPrimeDeposit, quotePrimeDeposit } from './hastra';
import { buildOnreDeposit, quoteOnreDeposit } from './onre';
import { buildPerenaDeposit, quotePerenaDeposit } from './perena';
import { buildProject0Deposit, Project0Deposit, Project0DepositPlan } from './project0';
import { DepositError, SimulationError } from './errors';
import { buildSwap, quoteSwap, SwapQuote } from './swap';
import { walletSolReserve } from './wallet-reserve';
import { tipSol } from './jito';
import { expectedShortfall, swapSize } from './fills';
import { depositRoom } from './market';

/**
 * HERMES DEPOSIT ROUTER
 * Builds unsigned deposit transactions for the user's wallet to sign.
 * Hermes never holds funds: it quotes a route, returns the transaction, and the user signs it.
 * Only routes with a deposit status for the current network in the registry can be built.
 *
 * Mainnet:
 * - SOL -> liquid staking tokens. Routes with a direct deposit (Jito's stake pool, Marinade) quote it
 *   against the Jupiter swap API and build whichever gives more of the token. Other LSTs go through Jupiter.
 * - SOL, USDC, USDT -> Kamino Lend: supplied through Kamino's transaction API, held as a position in the
 *   user's Kamino account rather than a token in the wallet.
 * - USDC -> Kamino vaults (Steakhouse USDC): built by Kamino's transaction API too. The vault's shares are staked in
 *   its farm for the user, so nothing reaches the wallet either.
 * - USDC, USDT -> Project 0 (formerly marginfi): built by Hermes from the program's interface, into the wallet's own
 *   Project 0 account for that token. A position, not a token in the wallet.
 * - SOL, USDC, USDT -> Jupiter Lend Earn: built from Jupiter's deposit instruction, minting a jl token
 *   (jlWSOL, jlUSDC, jlUSDT) into the wallet. Quoted against a Jupiter swap to the same jl token.
 * Devnet (SOLANA_NETWORK=devnet): SOL -> stake pools that exist on devnet, deposited directly.
 */

export type DepositMethod = 'jupiter-swap' | 'direct';

const MAX_PRICE_IMPACT_PCT = Number(process.env.DEPOSIT_MAX_PRICE_IMPACT_PCT || 1);

// A swap must beat a direct deposit by at least this share (0.01%) to be built instead
const DIRECT_TIE_SHARE = 0.0001;

export interface DepositRequest {
  routeId: string;
  amount: string | number; // UI units, e.g. 1.5 SOL
  slippageBps?: number;
  userPublicKey?: string; // optional on quotes: lets lending quotes include one-time account rent
}

export interface DepositQuote {
  network: SolanaNetwork;
  routeId: string;
  method: DepositMethod;
  inputToken: TokenInfo;
  outputToken: TokenInfo;
  inAmount: string; // UI units
  outAmount: string; // UI units, expected
  minOutAmount: string; // UI units, after slippage
  priceImpactPct: number;
  slippageBps: number;
  routeLabels: string[];
  compared: { method: DepositMethod; label: string; outAmount: string }[]; // other paths quoted for this deposit
  beat?: { label: string; bps: number }; // the next best route Hermes checked and how much less it pays, in basis points
  position: string | null; // where a lending deposit is held (e.g. "Kamino Lend") when no token reaches the wallet
  setupCostSol: string | null; // one-time account rent in SOL, when known (lending quotes with a wallet)
  jitoTipSol?: number | null; // a swap's Jito tip (services/jito.ts)
}

export interface DepositTransaction {
  quote: DepositQuote;
  transaction: string; // base64 VersionedTransaction, unsigned. The deposit itself (last of `transactions`)
  transactions: string[]; // every transaction to sign and send, in order
  lastValidBlockHeight: number;
  prioritizationFeeLamports: number;
}

export { DepositError };
export { assertUserOnlySigner } from './swap';

interface Candidate {
  quote: DepositQuote;
  swap?: SwapQuote; // Jupiter's route, with the instructions to build it when quoted for the wallet
}

export class DepositService {
  private connections: Partial<Record<SolanaNetwork, Connection>> = {};

  /**
   * Quote a deposit without building a transaction. `swap: false` leaves out the Jupiter swap path, for callers
   * that quote the swap themselves (the site's live quotes, from the visitor's browser).
   */
  async getQuote(request: DepositRequest, opts?: { swap?: boolean }): Promise<DepositQuote> {
    const route = this.resolveRoute(request);
    return (await this.bestCandidate(route, request, opts)).quote;
  }

  /**
   * Check a route and amount can be deposited (route known, deposits open, amount within the beta cap)
   */
  checkRoute(request: DepositRequest): RouteConfig {
    return this.resolveRoute(request);
  }

  /**
   * Whether the route has a direct deposit path (not a Jupiter swap) on this network
   */
  hasDirect(route: RouteConfig): boolean {
    return !!route.direct && directAvailable(route.direct, solanaNetwork());
  }

  /**
   * Quote a deposit and build the unsigned transaction for the user's wallet. A split checks the wallet's SOL for
   * all its parts at once, so it skips the check for one.
   */
  async buildTransaction(request: DepositRequest, userPublicKey: string, opts?: { skipSolCheck?: boolean }): Promise<DepositTransaction> {
    const route = this.resolveRoute(request);
    if (route.token === 'SOL' && !opts?.skipSolCheck) await this.checkSolBalance(route, request.amount, new PublicKey(userPublicKey));
    // The swap is quoted for this wallet, so its instructions can be built as they are
    const best = await this.bestCandidate(route, { ...request, userPublicKey });

    if (best.quote.method === 'direct') {
      return this.buildDirectTransaction(route, best.quote, userPublicKey);
    }
    return this.buildSwapTransaction(best, userPublicKey);
  }

  /**
   * The wallet's SOL on this network
   */
  async walletSol(userPublicKey: string): Promise<Decimal> {
    return new Decimal(await this.getConnection(solanaNetwork()).getBalance(new PublicKey(userPublicKey))).div(1e9);
  }

  /**
   * A SOL deposit leaves the route's hold-back in the wallet: the fees and the accounts the deposit opens, none for an
   * account the wallet already holds
   */
  private async checkSolBalance(route: RouteConfig, amount: string | number, user: PublicKey): Promise<void> {
    const network = solanaNetwork();
    const reserve = await walletSolReserve(route, user);
    if (reserve === null) throw new DepositError("Can't read the network's account rent right now. Try again shortly.", 503);
    const balance = new Decimal(await this.getConnection(network).getBalance(user)).div(1e9);
    if (new Decimal(amount).plus(reserve).gt(balance)) {
      const most = Decimal.max(0, balance.minus(reserve)).toDecimalPlaces(6, Decimal.ROUND_DOWN);
      const hint = network === 'devnet' ? ' Get devnet SOL at faucet.solana.com.' : '';
      throw new DepositError(
        `Not enough SOL: keep ${reserve} SOL for fees and the accounts this deposit opens. You can deposit up to ${most.toFixed()} SOL.${hint}`,
        422
      );
    }
  }

  /**
   * The registry route, if Hermes can deposit into it on the current network and the amount is allowed
   */
  private resolveRoute(request: DepositRequest): RouteConfig {
    const network = solanaNetwork();
    const route = getRoute(request.routeId);
    if (!route) {
      throw new DepositError(`Unknown route: ${request.routeId}`, 404);
    }
    const status = depositStatus(route, network);
    if (!status) {
      throw new DepositError(`${route.name} deposits are not available in Hermes on ${network} yet`, 422);
    }
    // Paused or delisted from the admin, its token off the site, or every deposit paused: withdrawals stay open
    const blocked = routeDepositBlock(route);
    if (blocked) throw new DepositError(blocked, 423);

    const amount = new Decimal(request.amount);
    if (amount.mul(new Decimal(10).pow(TOKENS[route.token].decimals)).floor().lte(0)) {
      throw new DepositError('Amount is too small');
    }
    const cap = depositCap(route, network);
    if (cap !== null && amount.gt(cap)) {
      throw new DepositError(`${route.name} is in beta: deposits are limited to ${cap.toLocaleString('en-US')} ${route.token} each for now.`, 422);
    }
    // A lending reserve or vault near its deposit limit refuses more. Liquid staking can still be bought on Jupiter.
    const room = route.category === 'lending' ? depositRoom(route.id) : null;
    if (room !== null && amount.gt(room)) {
      const left = new Decimal(room).toDecimalPlaces(TOKENS[route.token].decimals, Decimal.ROUND_DOWN);
      throw new DepositError(
        left.lte(0)
          ? `${route.name} is at its deposit limit. It takes no more deposits until some leave or ${route.protocol} raises the limit.`
          : `${route.name} is near its deposit limit: it can take ${left.toFixed()} ${route.token} more.`,
        422
      );
    }
    return route;
  }

  /**
   * Quote every path the route has on this network and keep the one that returns the most
   */
  private async bestCandidate(route: RouteConfig, request: DepositRequest, opts?: { swap?: boolean }): Promise<Candidate> {
    const network = solanaNetwork();
    const paths: Promise<Candidate>[] = [];

    if (route.direct && directAvailable(route.direct, network)) {
      paths.push(this.quoteDirect(route, request, network));
    }
    // Jupiter has no devnet routes
    if (network === 'mainnet-beta' && route.receipt && opts?.swap !== false) paths.push(this.quoteSwap(route, request));

    if (paths.length === 0) {
      throw new DepositError(`${route.name} has no deposit path on ${network}`, 422);
    }

    const results = await Promise.allSettled(paths);
    const candidates = results
      .filter((result): result is PromiseFulfilledResult<Candidate> => result.status === 'fulfilled')
      .map((result) => result.value);

    if (candidates.length === 0) {
      // Prefer an error written for the user (price impact, stale pool) over a raw one
      const errors = results.map((result) => (result as PromiseRejectedResult).reason);
      throw errors.find((error) => error instanceof DepositError) ?? errors[0];
    }
    for (const result of results) {
      if (result.status === 'rejected') logger.info(`Deposit path skipped for ${route.id}: ${result.reason?.message ?? result.reason}`);
    }

    // What each path is expected to land: a direct deposit what it quotes, a swap its quote less what Hermes's own
    // swaps of this pair and size (or this path of venues) fell short on average, once there are enough (Engine IV)
    const expected = new Map<Candidate, Decimal>();
    for (const candidate of candidates) {
      let out = new Decimal(candidate.quote.outAmount);
      const swap = candidate.swap;
      if (swap) {
        const size = await swapSize(swap.inputMint, swap.outputMint, swap.inAmount, swap.outAmount).catch(() => 'unpriced' as const);
        const shortfall = await expectedShortfall(swap.inputMint, swap.outputMint, size, swap.routeLabels).catch(() => null);
        if (shortfall) out = out.mul(1 - shortfall.bps / 10_000);
      }
      expected.set(candidate, out);
    }
    const landing = (candidate: Candidate) => expected.get(candidate)!;
    candidates.sort((a, b) => landing(b).cmp(landing(a)));
    // A direct deposit has no slippage. Keep it when a swap leads by less than DIRECT_TIE_SHARE.
    const direct = candidates.find((candidate) => candidate.quote.method === 'direct');
    if (direct && direct !== candidates[0]) {
      const lead = landing(candidates[0]).minus(landing(direct)).div(landing(candidates[0]));
      if (lead.lt(DIRECT_TIE_SHARE)) candidates.splice(0, 0, ...candidates.splice(candidates.indexOf(direct), 1));
    }
    const [best, ...others] = candidates;
    best.quote.compared = others.map((other) => ({
      method: other.quote.method,
      label: other.quote.method === 'jupiter-swap' ? (other.quote.routeLabels[0] === 'DFlow' ? 'DFlow' : 'Jupiter') : other.quote.routeLabels[0],
      outAmount: other.quote.outAmount,
    }));
    // The swap's other router, priced at the same moment (services/swap.ts): one more path Hermes checked
    for (const candidate of candidates) {
      const swap = candidate.swap;
      if (!swap?.alt || swap.alt.outAmount <= 0n || swap.outAmount <= 0n) continue;
      // In UI units, scaled from the swap's own quote
      const altOut = new Decimal(candidate.quote.outAmount).mul(swap.alt.outAmount.toString()).div(swap.outAmount.toString());
      if (altOut.lt(best.quote.outAmount)) best.quote.compared.push({ method: 'jupiter-swap', label: swap.alt.label, outAmount: altOut.toFixed() });
    }
    return best;
  }

  private async quoteDirect(route: RouteConfig, request: DepositRequest, network: SolanaNetwork): Promise<Candidate> {
    const direct = route.direct!;
    const connection = this.getConnection(network);

    if (direct.kind === 'kamino-lend') {
      const token = TOKENS[route.token];
      const amount = toUiAmount(request.amount, token.decimals);
      // With a wallet, build the deposit now: it checks the balance and measures the one-time account rent
      const plan = request.userPublicKey
        ? await this.buildKaminoPlan(route, amount, new PublicKey(request.userPublicKey))
        : null;
      return {
        quote: {
          ...this.positionQuote(route, network, amount),
          setupCostSol: plan?.setupCostSol ?? null,
        },
      };
    }

    if (direct.kind === 'kamino-vault') {
      const amount = toUiAmount(request.amount, TOKENS[route.token].decimals);
      // With a wallet, build the deposit now: it checks the balance and measures the one-time account rent
      const plan = request.userPublicKey
        ? await this.buildVaultPlan(route, amount, new PublicKey(request.userPublicKey))
        : null;
      return { quote: { ...this.positionQuote(route, network, amount), setupCostSol: plan?.setupCostSol ?? null } };
    }

    if (direct.kind === 'project0') {
      const amount = toUiAmount(request.amount, TOKENS[route.token].decimals);
      // With a wallet, build the deposit now: it checks the balance and measures the account's one-time rent
      const plan = request.userPublicKey
        ? await this.buildProject0Plan(route, amount, new PublicKey(request.userPublicKey))
        : null;
      return { quote: { ...this.positionQuote(route, network, amount), setupCostSol: plan?.setupCostSol ?? null } };
    }

    if (direct.kind === 'jupiter-lend' || direct.kind === 'hastra' || direct.kind === 'onre' || direct.kind === 'perena') {
      const token = TOKENS[route.token];
      const receipt = route.receipt!;
      const raw = new Decimal(request.amount).mul(new Decimal(10).pow(token.decimals)).floor();
      const outAmount =
        direct.kind === 'hastra'
          ? await quotePrimeDeposit(connection, BigInt(raw.toFixed(0)))
          : direct.kind === 'onre'
          ? await quoteOnreDeposit(connection, BigInt(raw.toFixed(0)))
          : direct.kind === 'perena'
          ? await quotePerenaDeposit(connection, BigInt(raw.toFixed(0)))
          : (await quoteJupiterLendDeposit(token, raw)).div(new Decimal(10).pow(receipt.decimals)).toFixed();
      return {
        quote: {
          network,
          routeId: route.id,
          method: 'direct',
          inputToken: token,
          outputToken: receipt,
          inAmount: raw.div(new Decimal(10).pow(token.decimals)).toFixed(),
          outAmount,
          // Minted at Jupiter Lend's share rate, there is no slippage
          minOutAmount: outAmount,
          priceImpactPct: 0,
          slippageBps: 0,
          routeLabels: [directLabel(route)],
          compared: [],
          position: null,
          setupCostSol: null,
        },
      };
    }

    const lamports = toLamports(request.amount);
    let outAmount: string;
    if (direct.kind === 'spl-stake-pool') {
      const quote = await quoteStakePoolDeposit(connection, stakePoolTarget(route, direct.pool), lamports);
      // Mainnet pools are updated by their operator early each epoch. Until then, use Jupiter.
      if (quote.poolUpdateNeeded && network === 'mainnet-beta') {
        throw new DepositError(`The ${route.receipt!.symbol} stake pool is between epochs. Try again in a few minutes.`, 503);
      }
      outAmount = quote.outAmount;
    } else {
      outAmount = await quoteMarinadeDeposit(connection, lamports);
    }

    return {
      quote: {
        network,
        routeId: route.id,
        method: 'direct',
        inputToken: TOKENS.SOL,
        outputToken: route.receipt!,
        inAmount: lamports.div(1e9).toFixed(),
        outAmount,
        // Direct deposits mint at the protocol's own rate, there is no slippage
        minOutAmount: outAmount,
        priceImpactPct: 0,
        slippageBps: 0,
        routeLabels: [`${directLabel(route)}${network === 'devnet' ? ' (devnet)' : ''}`],
        compared: [],
        position: null,
        setupCostSol: null,
      },
    };
  }

  // A lending deposit: the amount goes into the protocol as is and stays the same token
  private positionQuote(route: RouteConfig, network: SolanaNetwork, amount: string): DepositQuote {
    const token = TOKENS[route.token];
    return {
      network,
      routeId: route.id,
      method: 'direct',
      inputToken: token,
      outputToken: token,
      inAmount: amount,
      outAmount: amount,
      minOutAmount: amount,
      priceImpactPct: 0,
      slippageBps: 0,
      routeLabels: [directLabel(route)],
      compared: [],
      position: route.name,
      setupCostSol: null,
    };
  }

  private buildKaminoPlan(route: RouteConfig, amount: string, user: PublicKey): Promise<KaminoDepositPlan> {
    const direct = route.direct as Extract<DirectDeposit, { kind: 'kamino-lend' }>;
    return buildKaminoDeposit(this.getConnection('mainnet-beta'), {
      market: direct.market,
      reserve: direct.reserve,
      token: TOKENS[route.token],
      amount,
      user,
    });
  }

  private buildVaultPlan(route: RouteConfig, amount: string, user: PublicKey): Promise<KaminoVaultDepositPlan> {
    const token = TOKENS[route.token];
    const raw = BigInt(new Decimal(amount).mul(new Decimal(10).pow(token.decimals)).floor().toFixed(0));
    return buildKaminoVaultDeposit(this.getConnection('mainnet-beta'), route.direct as KaminoVault, token, raw, user);
  }

  private buildProject0Plan(route: RouteConfig, amount: string, user: PublicKey): Promise<Project0DepositPlan> {
    const token = TOKENS[route.token];
    const raw = BigInt(new Decimal(amount).mul(new Decimal(10).pow(token.decimals)).floor().toFixed(0));
    return buildProject0Deposit(this.getConnection('mainnet-beta'), route.direct as Project0Deposit, token, raw, user);
  }

  private async quoteSwap(route: RouteConfig, request: DepositRequest): Promise<Candidate> {
    const inputToken: TokenInfo = TOKENS[route.token];
    const outputToken = route.receipt!;
    const rawAmount = BigInt(new Decimal(request.amount).mul(new Decimal(10).pow(inputToken.decimals)).floor().toFixed(0));
    const swap = await quoteSwap(inputToken.mint, outputToken.mint, rawAmount, { taker: request.userPublicKey, slippage: 'rtse' });
    const toUi = (raw: bigint, decimals: number) => new Decimal(raw.toString()).div(new Decimal(10).pow(decimals)).toFixed();

    // Thin LST pools can cost more on entry than months of yield
    if (swap.priceImpactPct > MAX_PRICE_IMPACT_PCT) {
      throw new DepositError(
        `Price impact is ${swap.priceImpactPct.toFixed(2)}% for ${outputToken.symbol}. Try a smaller amount or another route.`,
        422
      );
    }

    return {
      swap,
      quote: {
        network: 'mainnet-beta',
        routeId: route.id,
        method: 'jupiter-swap',
        inputToken,
        outputToken,
        inAmount: toUi(swap.inAmount, inputToken.decimals),
        outAmount: toUi(swap.outAmount, outputToken.decimals),
        minOutAmount: toUi(swap.minOutAmount, outputToken.decimals),
        priceImpactPct: swap.priceImpactPct,
        slippageBps: swap.slippageBps,
        routeLabels: swap.routeLabels,
        compared: [],
        position: null,
        setupCostSol: null,
        jitoTipSol: tipSol(swap.tipLamports),
      },
    };
  }

  private async buildSwapTransaction(candidate: Candidate, userPublicKey: string): Promise<DepositTransaction> {
    const { quote } = candidate;
    // Quoted without this wallet (it shouldn't be): quote again for it
    const swap =
      candidate.swap?.taker === userPublicKey
        ? candidate.swap
        : await quoteSwap(quote.inputToken.mint, quote.outputToken.mint, BigInt(new Decimal(quote.inAmount).mul(new Decimal(10).pow(quote.inputToken.decimals)).toFixed(0)), {
            taker: userPublicKey,
            slippage: 'rtse',
          });
    // The swap routes through many programs, so its instructions can't be allow-listed the way a single-protocol
    // deposit can. What Hermes can check: the user pays and is the only signer, the transaction simulates, and the
    // amount received is held to the quote's minimum on chain by Jupiter's own swap instruction.
    const built = await buildSwap(swap, this.getConnection('mainnet-beta'), (logs) => describeSimulationError(logs.join('\n')));

    logger.info(`Built swap deposit: ${quote.inAmount} ${quote.inputToken.symbol} -> ${quote.outputToken.symbol}`);

    return {
      // The tip the transaction carries: none when the route was too large for it
      quote: { ...quote, jitoTipSol: tipSol(built.tipLamports) },
      transaction: built.transaction,
      transactions: [built.transaction],
      lastValidBlockHeight: built.lastValidBlockHeight,
      prioritizationFeeLamports: built.prioritizationFeeLamports,
    };
  }

  private async buildDirectTransaction(route: RouteConfig, quote: DepositQuote, userPublicKey: string): Promise<DepositTransaction> {
    const direct = route.direct!;
    const network = quote.network;
    const user = new PublicKey(userPublicKey);

    // Kamino's builder checks the balance and simulates itself
    if (direct.kind === 'kamino-lend') {
      const plan = await this.buildKaminoPlan(route, quote.inAmount, user);
      const transaction = Buffer.from(plan.transaction.serialize()).toString('base64');
      logger.info(`Built Kamino Lend deposit: ${quote.inAmount} ${route.token}, one-time rent ${plan.setupCostSol} SOL`);
      return {
        quote: { ...quote, setupCostSol: plan.setupCostSol },
        transaction,
        transactions: [transaction],
        lastValidBlockHeight: plan.lastValidBlockHeight,
        prioritizationFeeLamports: 0,
      };
    }

    // The vault builder checks the transaction and simulates it
    if (direct.kind === 'kamino-vault') {
      const plan = await this.buildVaultPlan(route, quote.inAmount, user);
      const transaction = Buffer.from(plan.transaction.serialize()).toString('base64');
      logger.info(`Built Kamino vault deposit: ${quote.inAmount} ${route.token} into ${route.id}, one-time rent ${plan.setupCostSol} SOL`);
      return {
        quote: { ...quote, setupCostSol: plan.setupCostSol },
        transaction,
        transactions: [transaction],
        lastValidBlockHeight: plan.lastValidBlockHeight,
        prioritizationFeeLamports: 0,
      };
    }

    // The Project 0 builder simulates the deposit itself
    if (direct.kind === 'project0') {
      const plan = await this.buildProject0Plan(route, quote.inAmount, user);
      const transaction = Buffer.from(plan.transaction.serialize()).toString('base64');
      logger.info(`Built Project 0 deposit: ${quote.inAmount} ${route.token}, one-time rent ${plan.setupCostSol} SOL`);
      return {
        quote: { ...quote, setupCostSol: plan.setupCostSol },
        transaction,
        transactions: [transaction],
        lastValidBlockHeight: plan.lastValidBlockHeight,
        prioritizationFeeLamports: 0,
      };
    }

    // The PRIME builder checks the balance and the pool's price, and simulates itself
    if (direct.kind === 'hastra') {
      const token = TOKENS[route.token];
      const plan = await buildPrimeDeposit(
        this.getConnection('mainnet-beta'),
        BigInt(new Decimal(quote.inAmount).mul(new Decimal(10).pow(token.decimals)).floor().toFixed(0)),
        user
      );
      const transaction = Buffer.from(plan.transaction.serialize()).toString('base64');
      logger.info(`Built Hastra PRIME deposit: ${quote.inAmount} USDC -> ${plan.outAmount} PRIME`);
      return {
        quote: { ...quote, outAmount: plan.outAmount, minOutAmount: plan.outAmount },
        transaction,
        transactions: [transaction],
        lastValidBlockHeight: plan.lastValidBlockHeight,
        prioritizationFeeLamports: 0,
      };
    }

    // The USD* builder checks the SDK's instructions and Perena's price, and simulates itself
    if (direct.kind === 'perena') {
      const token = TOKENS[route.token];
      const plan = await buildPerenaDeposit(
        this.getConnection('mainnet-beta'),
        BigInt(new Decimal(quote.inAmount).mul(new Decimal(10).pow(token.decimals)).floor().toFixed(0)),
        user
      );
      const transaction = Buffer.from(plan.transaction.serialize()).toString('base64');
      logger.info(`Built Perena USD* deposit: ${quote.inAmount} USDC -> ${plan.outAmount} USD*`);
      return {
        quote: { ...quote, outAmount: plan.outAmount, minOutAmount: plan.outAmount },
        transaction,
        transactions: [transaction],
        lastValidBlockHeight: plan.lastValidBlockHeight,
        prioritizationFeeLamports: 0,
      };
    }

    // The ONyc builder checks the balance, the offer and OnRe's price, and simulates itself
    if (direct.kind === 'onre') {
      const token = TOKENS[route.token];
      const plan = await buildOnreDeposit(
        this.getConnection('mainnet-beta'),
        BigInt(new Decimal(quote.inAmount).mul(new Decimal(10).pow(token.decimals)).floor().toFixed(0)),
        user
      );
      const transaction = Buffer.from(plan.transaction.serialize()).toString('base64');
      logger.info(`Built OnRe ONyc deposit: ${quote.inAmount} USDC -> ${plan.outAmount} ONyc`);
      return {
        quote: { ...quote, outAmount: plan.outAmount, minOutAmount: plan.outAmount },
        transaction,
        transactions: [transaction],
        lastValidBlockHeight: plan.lastValidBlockHeight,
        prioritizationFeeLamports: 0,
      };
    }

    // Jupiter Lend's builder checks the balance and simulates itself
    if (direct.kind === 'jupiter-lend') {
      const token = TOKENS[route.token];
      const plan = await buildJupiterLendDeposit(this.getConnection('mainnet-beta'), {
        asset: token,
        receipt: route.receipt!,
        amount: new Decimal(quote.inAmount).mul(new Decimal(10).pow(token.decimals)).floor(),
        user,
      });
      const transaction = Buffer.from(plan.transaction.serialize()).toString('base64');
      logger.info(`Built Jupiter Lend deposit: ${quote.inAmount} ${route.token} -> ${plan.outAmount} ${route.receipt!.symbol}`);
      return {
        // The jl tokens the simulation minted
        quote: { ...quote, outAmount: plan.outAmount, minOutAmount: plan.outAmount },
        transaction,
        transactions: [transaction],
        lastValidBlockHeight: plan.lastValidBlockHeight,
        prioritizationFeeLamports: 0,
      };
    }

    // The SOL balance was checked against the route's hold-back before quoting
    const lamports = toLamports(quote.inAmount);
    const connection = this.getConnection(network);

    const plan = direct.kind === 'spl-stake-pool'
      ? await buildStakePoolDeposit(connection, stakePoolTarget(route, direct.pool), lamports, user, {
          allowPoolUpdate: network === 'devnet',
          priorityFee: network === 'mainnet-beta',
        })
      : await buildMarinadeDeposit(connection, lamports, user).then((marinade) => ({
          ...marinade,
          transactions: [marinade.transaction],
        }));

    // Later transactions depend on earlier ones landing first, so only the first can be simulated now
    const simulation = await connection.simulateTransaction(plan.transactions[0], { sigVerify: false });
    if (simulation.value.err) {
      const details = JSON.stringify({ err: simulation.value.err, logs: simulation.value.logs?.slice(-4) });
      logger.warn(`Direct deposit failed simulation (${route.id}, ${network}): ${details}`);
      throw new SimulationError(describeSimulationError(details), 422);
    }

    const transactions = plan.transactions.map((tx) => Buffer.from(tx.serialize()).toString('base64'));
    logger.info(`Built direct deposit on ${network}: ${quote.inAmount} SOL -> ${route.receipt!.symbol} in ${transactions.length} transaction(s)`);

    return {
      // The protocol's rate when the transaction was built
      quote: { ...quote, outAmount: plan.outAmount, minOutAmount: plan.outAmount },
      transaction: transactions[transactions.length - 1],
      transactions,
      lastValidBlockHeight: plan.lastValidBlockHeight,
      prioritizationFeeLamports: 0,
    };
  }

  private getConnection(network: SolanaNetwork): Connection {
    if (!this.connections[network]) {
      const url = network === 'devnet'
        ? process.env.DEVNET_RPC_URL || 'https://api.devnet.solana.com'
        : process.env.SOLANA_RPC_URL || 'https://solana-rpc.publicnode.com';
      this.connections[network] = new Connection(url, 'confirmed');
    }
    return this.connections[network]!;
  }
}

function stakePoolTarget(route: RouteConfig, pool: string): StakePoolTarget {
  return { symbol: route.receipt!.symbol, pool, mint: route.receipt!.mint };
}

// SPL stake pools exist on devnet at the same address (Jito). Marinade and lending deposits are mainnet only.
function directAvailable(direct: DirectDeposit, network: SolanaNetwork): boolean {
  return direct.kind === 'spl-stake-pool' || network === 'mainnet-beta';
}

function directLabel(route: RouteConfig): string {
  switch (route.direct?.kind) {
    case 'marinade':
      return 'Marinade liquid staking';
    case 'kamino-lend':
      return 'Kamino Lend main market';
    case 'kamino-vault':
      return route.curator ? `Kamino vault, curated by ${route.curator}` : 'Kamino vault';
    case 'project0':
      return 'Project 0 main pool';
    case 'jupiter-lend':
      return 'Jupiter Lend Earn';
    case 'hastra':
      return 'Hastra PRIME pool';
    case 'onre':
      return "OnRe's ONyc offer";
    case 'perena':
      return "Perena's USD* vault";
    default:
      return `${route.name} stake pool`;
  }
}

function toLamports(amount: string | number): Decimal {
  return new Decimal(amount).mul(1e9).floor();
}

// The amount cut to the token's decimals, in UI units
function toUiAmount(amount: string | number, decimals: number): string {
  return new Decimal(amount).toDecimalPlaces(decimals, Decimal.ROUND_DOWN).toFixed();
}

function describeSimulationError(simulationError: any): string {
  const message = typeof simulationError === 'string' ? simulationError : JSON.stringify(simulationError);
  if (/insufficient|no record of a prior credit/i.test(message)) {
    return 'Insufficient balance for this deposit (remember to leave SOL for fees)';
  }
  return 'Transaction failed simulation. Try a smaller amount or a higher slippage.';
}

export default new DepositService();
