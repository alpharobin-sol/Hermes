import axios from 'axios';
import Decimal from 'decimal.js';
import {
  AddressLookupTableAccount,
  ComputeBudgetProgram,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import {
  NATIVE_MINT,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createCloseAccountInstruction,
  getAssociatedTokenAddressSync,
  unpackAccount,
} from '@solana/spl-token';
import { logger } from '../utils/logger';
import { solanaNetwork } from '../config/runtime';
import { depositStatus, getRoute, InputToken, KAMINO_MAIN_MARKET, pricedReceipt, RouteConfig, TokenInfo, TOKENS } from '../registry/routes';
import { connection, getRate } from './rates';
import { createJupiterClient } from './jupiter';
import { buildSwap, quoteSwap, beatOf } from './swap';
import { tipSol } from './jito';
import { DepositError, SimulationError } from './errors';
import { assertKaminoOnly, loadLookupTables } from './kamino-deposit';
import { JUPITER_LEND_PROGRAM, tokenAmount } from './jupiter-lend-deposit';
import { budgetInstructions, depositBudgetInstructions, priorityFeeMicroLamports, unitsNeeded } from './compute-budget';
import { compileMarked } from './hermes-mark';
import { kaminoDeposit, kaminoVaultShares } from './portfolio';
import { compileVault, KAMINO_VAULT_COMPUTE_UNITS, KaminoVault, kaminoVaultInstructions } from './kamino-vault';
import { expectOne, FusePart, fuseSwap, keepBack, learnFit } from './fuse';
import { closeInstruction, Project0Deposit, project0Position, withdrawInstruction } from './project0';
import { closeEmptied, costShare, down, heldSale, holdsToken, landed, RECEIVE_TOKENS, swapLanded, walletBalance } from './cross-token';
import { assertFeeSol, feeSol, lacksSol, noSolError } from './fee-sol';
import { buildPerenaWithdraw, readPerena, USD_STAR } from './perena';

/**
 * HERMES WITHDRAWALS
 * Builds unsigned withdrawal transactions for positions in Hermes's routes, for the user's wallet to sign. Mainnet.
 *
 * - Liquid staking: swap the token back to SOL on Jupiter at the market price. The quote carries what the tokens
 *   are worth in their pool, so the exit cost is plain. Checked like a deposit swap: the user is the only signer,
 *   and Jupiter's swap instruction holds the SOL received to the quote's minimum.
 * - Kamino Lend: Kamino's transaction API builds it, the one the Kamino app uses, from the wallet's main Kamino
 *   account. Checked like a Kamino deposit (only the programs it uses, no top-level token transfer, wrapped SOL only
 *   between the user's own accounts), then simulated: SOL must not leave the wallet beyond fees.
 * - Jupiter Lend: Jupiter's withdraw instruction, or for the whole position its redeem instruction (every jl token,
 *   no dust) and a close of the emptied jl account, its rent back. Jupiter Lend's program only and the user the only
 *   signer, like the deposit.
 * - Kamino vaults: Kamino's transaction API unstakes the shares and redeems them for the token. Checked like the
 *   vault's deposit: this vault, this farm, the shares asked for, and the user's own token accounts only.
 * - Project 0: Hermes builds the withdrawal from the program's interface, out of the wallet's own Project 0 account
 *   for that token. The whole position also closes the account, which returns its rent.
 *
 * Lending withdrawals are limited by what the reserve can pay out right now, so the quote says how much that is.
 * Every withdrawal is simulated before the user signs it, and what lands is read from the simulation.
 *
 * Into another token (`receive`, Engine III): a staking token or a jl token swaps straight into it on Jupiter, one
 * signature. Kamino Lend, Kamino vaults and Project 0 withdraw and then swap what the withdrawal pays out: in one
 * transaction when both fit (fuse.ts, one signature), else the swap is built from the withdrawal's confirmed
 * transaction (two signatures, see cross-token.ts).
 */

export interface WithdrawRequest {
  routeId: string;
  amount?: string | number; // liquid staking: tokens to sell (JitoSOL). Lending: the route's token to take out.
  all?: boolean; // the whole position
  receive?: InputToken; // the token to land in the wallet, when not the route's own
  userPublicKey: string;
}

export interface WithdrawQuote {
  routeId: string;
  // jupiter-swap: one swap out of a token in the wallet. direct: the protocol's own withdrawal. withdraw-swap: the
  // protocol's withdrawal, then a swap of what it paid out into another token: one transaction when both fit (steps 1),
  // else two signatures. A quote's steps are what Hermes expects, the build's are what it built.
  method: 'jupiter-swap' | 'direct' | 'withdraw-swap';
  steps: 1 | 2;
  inputToken: TokenInfo; // what leaves the position: the staking token, or the lent token
  outputToken: TokenInfo; // what lands in the wallet
  inAmount: string; // UI units
  outAmount: string; // UI units, expected
  minOutAmount: string; // UI units, the least that lands
  priceImpactPct: number;
  slippageBps: number;
  routeLabels: string[];
  beat?: { label: string; bps: number }; // the next best route Hermes checked and how much less it pays, in basis points
  value: string | null; // staking tokens: what they are worth in their pool, in SOL, so the exit cost shows
  held: string; // the whole position, in inputToken
  available: string | null; // lending: what the reserve can pay out right now, in the route's token
  position: string | null; // lending: "Kamino Lend", "Jupiter Lend", "Project 0" or the vault's name
  rentBackSol: string | null; // a full Kamino, Project 0 or Jupiter Lend exit closes the account and returns its rent, in SOL
  withdrawn: string | null; // withdraw-swap: what step 1 pays out, in the route's token
  cost: number | null; // into another token: the share of the value lost at Jupiter's prices (negative: worth more)
  jitoTipSol: number | null; // a swap's Jito tip (services/jito.ts), null without a swap
  // withdraw-swap in one transaction: what stays in the wallet in the route's token. The swap sells all but a hair of
  // what the withdrawal pays out (fuse.ts), so a rounding unit can't make it fail.
  leftover?: string | null;
}

export interface WithdrawTransaction {
  quote: WithdrawQuote;
  transaction: string; // base64 VersionedTransaction, unsigned
  lastValidBlockHeight: number;
}

// A protocol's withdrawal with its own instructions, so a swap or a deposit can follow it in one transaction (fuse.ts).
// Internal: the instructions never go out in an API answer.
export type BuiltExit = WithdrawTransaction & { part: FusePart | null };

// Step 2 of a withdrawal into another token: the swap of what step 1 paid out
export interface WithdrawFinish {
  transaction: string;
  lastValidBlockHeight: number;
  received: string; // what step 1 paid into the wallet, in the route's token
  swapped: string; // what the swap sells of it
  kept: string | null; // SOL left in the wallet for fees, when it held little else
  outputToken: TokenInfo;
  outAmount: string; // expected
  minOutAmount: string;
  cost: number;
  routeLabels: string[];
  beat?: { label: string; bps: number }; // the next best route Hermes checked and how much less it pays, in basis points
  jitoTipSol: number | null;
}

const MAX_EXIT_IMPACT_PCT = Number(process.env.WITHDRAW_MAX_PRICE_IMPACT_PCT || 3);
// The second step must be recent: finishing is not a way to swap an old withdrawal
const FINISH_WINDOW_SECONDS = 30 * 60;
// SOL a withdrawal may take beyond the network fee: a token account for what lands (about 0.002 SOL)
const MAX_SETUP_SOL = 0.01;
// Measured by simulation: a Kamino withdrawal with reserve and account refreshes uses about 150k compute units
const KAMINO_WITHDRAW_UNITS = 400_000;
const JUPITER_LEND_WITHDRAW_UNITS = 200_000;
// Measured by simulation: a Project 0 withdrawal with its health check, or a full one with the account's close
const PROJECT0_WITHDRAW_UNITS = 200_000;

const lendApi = createJupiterClient('lend/v1', { override: process.env.JUPITER_LEND_API_URL });
const kaminoApi = axios.create({ baseURL: process.env.KAMINO_API_URL || 'https://api.kamino.finance', timeout: 20000 });

const raw = (amount: Decimal.Value, decimals: number) => BigInt(new Decimal(amount).mul(new Decimal(10).pow(decimals)).floor().toFixed(0));
const ui = (amount: bigint | string | number, decimals: number) => new Decimal(amount.toString()).div(new Decimal(10).pow(decimals)).toFixed();
const host = (url: string) => new URL(url).host.replace(/^www\./, '');

function resolve(request: WithdrawRequest): { route: RouteConfig; user: PublicKey; receive: TokenInfo | null } {
  if (solanaNetwork() !== 'mainnet-beta') throw new DepositError('Withdrawals run on mainnet only.', 422);
  const route = getRoute(request.routeId);
  if (!route || !depositStatus(route, 'mainnet-beta')) throw new DepositError(`Hermes can't withdraw from ${request.routeId}.`, 404);
  if (!request.all && !(Number(request.amount) > 0)) throw new DepositError('Enter an amount to withdraw.');
  // Its own token is a plain withdrawal
  if (request.receive && request.receive !== route.token && !RECEIVE_TOKENS.includes(request.receive)) {
    throw new DepositError(`Hermes doesn't pay withdrawals out in ${request.receive} right now.`);
  }
  const receive = request.receive && request.receive !== route.token ? TOKENS[request.receive] : null;
  return { route, user: new PublicKey(request.userPublicKey), receive };
}

async function tokenBalance(account: PublicKey): Promise<bigint> {
  const info = await connection.getAccountInfo(account);
  return info ? unpackAccount(account, info, TOKEN_PROGRAM_ID).amount : 0n;
}

// ---------- Liquid staking: swap back to SOL ----------

async function quoteStaked(route: RouteConfig, request: WithdrawRequest, user: PublicKey) {
  const receipt = route.receipt!;
  // What the token sells into: SOL for a staking token, the route's own token for PRIME
  const sol = TOKENS[route.token];
  const balance = await walletBalance(receipt.mint, user);
  const held = balance.amount;
  const amount = request.all ? held : raw(request.amount!, receipt.decimals);
  if (held <= 0n) throw new DepositError(`This wallet holds no ${receipt.symbol}.`, 422);
  if (amount > held) throw new DepositError(`This wallet holds ${ui(held, receipt.decimals)} ${receipt.symbol}.`, 422);

  const swap = await quoteSwap(receipt.mint, sol.mint, amount, { taker: user.toBase58(), slippage: 'rtse' });
  const priceImpactPct = swap.priceImpactPct;
  if (priceImpactPct > MAX_EXIT_IMPACT_PCT) {
    throw new DepositError(
      `Price impact is ${priceImpactPct.toFixed(2)}% selling ${receipt.symbol}. Try a smaller amount, or ${pricedReceipt(route) ? 'redeem' : 'unstake'} at ${host(route.website)}.`,
      422
    );
  }
  const tokenValue = (await getRate(route.source))?.tokenValue;
  const inAmount = ui(amount, receipt.decimals);
  // Selling all of it empties the token account: it closes in the same transaction and its rent comes back
  const close = closeEmptied(route, user, balance, amount);
  const quote: WithdrawQuote = {
    routeId: route.id,
    method: 'jupiter-swap',
    steps: 1,
    inputToken: receipt,
    outputToken: sol,
    inAmount,
    outAmount: ui(swap.outAmount, sol.decimals),
    minOutAmount: ui(swap.minOutAmount, sol.decimals),
    priceImpactPct,
    slippageBps: swap.slippageBps,
    routeLabels: swap.routeLabels,
    beat: beatOf(swap),
    value: tokenValue ? new Decimal(inAmount).mul(tokenValue).toFixed(9) : null,
    held: ui(held, receipt.decimals),
    available: null,
    position: null,
    rentBackSol: close.rentBack ? close.rentBack.toFixed() : null,
    withdrawn: null,
    cost: null,
    jitoTipSol: tipSol(swap.tipLamports),
  };
  return { quote, swap, close };
}

async function buildStaked(route: RouteConfig, request: WithdrawRequest, user: PublicKey): Promise<WithdrawTransaction> {
  const { quote, swap, close } = await quoteStaked(route, request, user);
  // Many programs take part in a swap, so its instructions can't be allow-listed. Hermes puts the transaction
  // together with the user paying and signing alone, simulates it, and Jupiter's swap instruction holds the SOL
  // received to the quote's minimum on chain.
  const built = await buildSwap(swap, connection, () => `Selling ${quote.inputToken.symbol} failed in simulation. Try a smaller amount or try again shortly.`, {
    after: close.after,
  });
  logger.info(`Built withdrawal swap: ${quote.inAmount} ${quote.inputToken.symbol} -> ${quote.outputToken.symbol}${close.after.length ? ', account closed' : ''}`);
  // The tip the transaction carries: none when the route was too large for it
  return { quote: { ...quote, jitoTipSol: tipSol(built.tipLamports) }, transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight };
}

// ---------- Lending ----------

// What the reserve can pay out right now, in the route's token, from its live rate
async function availableNow(route: RouteConfig): Promise<number | null> {
  const rate = await getRate(route.source);
  if (rate?.deposits === undefined) return null;
  if (rate.utilization !== undefined) return rate.deposits * Math.max(0, 1 - rate.utilization);
  if (rate.withdrawable !== undefined) return rate.deposits * rate.withdrawable;
  return null;
}

function lendingQuote(route: RouteConfig, amount: string, held: string, available: number | null, label: string): WithdrawQuote {
  const token = TOKENS[route.token];
  return {
    routeId: route.id,
    method: 'direct',
    steps: 1,
    inputToken: token,
    outputToken: token,
    inAmount: amount,
    outAmount: amount,
    minOutAmount: amount,
    priceImpactPct: 0,
    slippageBps: 0,
    routeLabels: [label],
    value: null,
    held,
    available: available === null ? null : new Decimal(available).toDecimalPlaces(token.decimals, Decimal.ROUND_DOWN).toFixed(),
    position: label,
    rentBackSol: null,
    withdrawn: null,
    cost: null,
    jitoTipSol: null,
  };
}

function checkAmount(route: RouteConfig, amount: Decimal, held: Decimal, available: number | null, label: string) {
  const token = TOKENS[route.token];
  if (held.lte(0)) throw new DepositError(`This wallet has no ${token.symbol} in ${label}.`, 422);
  if (amount.gt(held)) throw new DepositError(`This wallet has ${held.toFixed()} ${token.symbol} in ${label}.`, 422);
  if (available !== null && amount.gt(available)) {
    throw new DepositError(
      `Only ${new Decimal(available).toDecimalPlaces(token.decimals, Decimal.ROUND_DOWN).toFixed()} ${token.symbol} can leave ${label} right now: the rest is lent out. Try a smaller amount or try later.`,
      422
    );
  }
}

/**
 * Simulate a withdrawal, then read what lands in the wallet and the SOL it costs beyond the network fee.
 * SOL lands as SOL, unless `wrapped`: then it lands as wrapped SOL in the wallet's own wrapped SOL account.
 */
async function simulateWithdrawal(
  transaction: VersionedTransaction,
  user: PublicKey,
  token: TokenInfo,
  describe: (logs: string[]) => string,
  wrapped = false
) {
  const isSol = token.mint === TOKENS.SOL.mint && !wrapped;
  const tokenAccount = getAssociatedTokenAddressSync(new PublicKey(token.mint), user, true);
  const [lamportsBefore, tokenBefore, simulation, fee] = await Promise.all([
    connection.getBalance(user),
    isSol ? Promise.resolve(0n) : tokenBalance(tokenAccount),
    connection.simulateTransaction(transaction, {
      sigVerify: false,
      accounts: { encoding: 'base64', addresses: isSol ? [user.toBase58()] : [user.toBase58(), tokenAccount.toBase58()] },
    }),
    connection.getFeeForMessage(transaction.message),
  ]);
  if (simulation.value.err) {
    const logs = simulation.value.logs ?? [];
    logger.warn(`${token.symbol} withdrawal failed simulation: ${JSON.stringify(simulation.value.err)} ${logs.slice(-4).join(' | ')}`);
    // The wallet couldn't pay the fee: say what to send, not "try a smaller amount" (services/fee-sol.ts)
    if (lacksSol(simulation.value.err, logs)) throw noSolError(await feeSol(user, [token.mint]), 'withdrawing');
    throw new SimulationError(describe(logs), 422);
  }
  const lamportsAfter = simulation.value.accounts?.[0]?.lamports;
  if (lamportsAfter == null || fee.value == null) throw new DepositError('The withdrawal could not be checked. Try again shortly.', 503);
  const solChange = BigInt(lamportsAfter) - BigInt(lamportsBefore) + BigInt(fee.value);
  const tokenAfter = isSol ? 0n : tokenAmount(Buffer.from(simulation.value.accounts?.[1]?.data?.[0] ?? '', 'base64'));
  const received = isSol ? solChange : tokenAfter - tokenBefore;
  // Beyond the fee, SOL may only go to a token account for what lands. More than that is not a withdrawal.
  const solCost = isSol ? 0n : -solChange;
  if (received <= 0n || solCost > BigInt(MAX_SETUP_SOL * 1e9)) {
    logger.warn(`${token.symbol} withdrawal for ${user.toBase58()} refused: received ${received}, SOL cost ${solCost}`);
    throw new DepositError('The withdrawal service returned an unexpected transaction. Try again shortly.', 502);
  }
  // Network fee aside: what lands in `token`, and the wallet's SOL change (a closed account's rent shows here)
  return { received: new Decimal(ui(received, token.decimals)), solChange: new Decimal(ui(solChange, 9)) };
}

async function quoteKamino(route: RouteConfig, request: WithdrawRequest, user: PublicKey) {
  const token = TOKENS[route.token];
  if (route.source.kind !== 'kamino') throw new Error('not a Kamino route');
  const [{ amount: heldNumber }, available] = await Promise.all([kaminoDeposit(user.toBase58(), route.source.reserve), availableNow(route)]);
  const held = new Decimal(heldNumber).toDecimalPlaces(token.decimals, Decimal.ROUND_DOWN);
  const amount = request.all ? held : new Decimal(request.amount!).toDecimalPlaces(token.decimals, Decimal.ROUND_DOWN);
  checkAmount(route, amount, held, available, 'Kamino Lend');
  return lendingQuote(route, amount.toFixed(), held.toFixed(), available, 'Kamino Lend');
}

function describeKaminoWithdrawal(logs: string[], token: TokenInfo, amount: string): string {
  const text = logs.join(' ');
  if (/insufficient lamports|no record of a prior credit/i.test(text)) return 'Not enough SOL for the network fee.';
  // Loans in the same Kamino account hold part of the deposit as collateral. Kamino logs how much value can leave.
  const limit = text.match(/max_withdraw_value=([\d.]+) withdraw_value=([\d.]+)/);
  if (/WithdrawTooLarge/.test(text) && limit && Number(limit[2]) > 0) {
    const most = new Decimal(amount).mul(Number(limit[1])).div(Number(limit[2])).toDecimalPlaces(token.decimals, Decimal.ROUND_DOWN);
    return `Your Kamino loans hold part of this deposit as collateral. You can withdraw up to about ${most.toFixed()} ${token.symbol} now, or repay at app.kamino.finance first.`;
  }
  if (/NetValueRemainingTooSmall|WorseLTV|Unhealthy|LiquidationThreshold|BorrowLimit|LTV/i.test(text)) {
    return 'This withdrawal would leave your Kamino loans under-covered. Repay at app.kamino.finance first.';
  }
  if (/InsufficientLiquidity|liquidity/i.test(text)) {
    return `Kamino's ${token.symbol} reserve can't pay this out right now: it is lent out. Try a smaller amount or try later.`;
  }
  return 'Kamino rejected this withdrawal in simulation. Try a smaller amount or try again shortly.';
}

/**
 * Kamino's withdrawal instructions, checked, with their lookup tables and no compute budget: for a plain withdrawal,
 * or to go before a swap or a deposit in one transaction (Engine III)
 */
export async function kaminoWithdrawInstructions(
  user: PublicKey,
  reserve: string,
  token: TokenInfo,
  amount: string
): Promise<{ instructions: TransactionInstruction[]; lookupTables: AddressLookupTableAccount[] }> {
  let encoded: string | undefined;
  try {
    const { data } = await kaminoApi.post('/ktx/klend/withdraw', { wallet: user.toBase58(), market: KAMINO_MAIN_MARKET, reserve, amount });
    encoded = data?.transaction;
  } catch (error) {
    const detail = axios.isAxiosError(error) ? `${error.response?.status ?? ''} ${JSON.stringify(error.response?.data ?? error.message)}` : error;
    logger.warn(`Kamino withdraw API failed: ${detail}`);
  }
  if (!encoded) throw new DepositError("Kamino's withdrawal service is unavailable. Try again shortly.", 503);

  const kaminoTransaction = VersionedTransaction.deserialize(Buffer.from(encoded, 'base64'));
  if (kaminoTransaction.message.header.numRequiredSignatures !== 1 || !kaminoTransaction.message.staticAccountKeys[0].equals(user)) {
    logger.warn(`Kamino withdraw API returned a transaction with unexpected signers for ${user.toBase58()}`);
    throw new DepositError("Kamino's withdrawal service returned an unexpected transaction. Try again shortly.", 502);
  }
  const lookupTables = await loadLookupTables(connection, kaminoTransaction);
  const message = TransactionMessage.decompile(kaminoTransaction.message, { addressLookupTableAccounts: lookupTables });
  const instructions = message.instructions.filter((ix) => !ix.programId.equals(ComputeBudgetProgram.programId));
  assertKaminoOnly(instructions, user, token, 'withdrawal');
  return { instructions, lookupTables };
}

async function buildKamino(route: RouteConfig, request: WithdrawRequest, user: PublicKey): Promise<BuiltExit> {
  const quote = await quoteKamino(route, request, user);
  const token = TOKENS[route.token];
  if (route.source.kind !== 'kamino') throw new Error('not a Kamino route');
  const reserve = route.source.reserve;

  // The whole position asks for a little more than Kamino's hourly exchange rate shows: Kamino caps a request at
  // the deposit, so nothing is left behind from interest earned since
  const amount = request.all
    ? new Decimal(quote.held).mul(1.001).toDecimalPlaces(token.decimals, Decimal.ROUND_DOWN).toFixed()
    : quote.inAmount;
  const { instructions, lookupTables } = await kaminoWithdrawInstructions(user, reserve, token, amount);
  const [microLamports, { blockhash, lastValidBlockHeight }] = await Promise.all([
    priorityFeeMicroLamports(connection, [new PublicKey(reserve)]),
    connection.getLatestBlockhash('confirmed'),
  ]);
  // Kamino refreshes every reserve the account holds first, so a large account can need more than the usual limit
  const compile = (units: number) =>
    compileMarked({ payer: user, recentBlockhash: blockhash, instructions: [...budgetInstructions(units, microLamports), ...instructions], lookupTables });
  const transaction = compile(await unitsNeeded(connection, compile, KAMINO_WITHDRAW_UNITS));
  const { received, solChange } = await simulateWithdrawal(transaction, user, token, (logs) => describeKaminoWithdrawal(logs, token, amount));
  // Emptying the account closes it, which returns the rent paid on the first deposit. Shown apart from the withdrawal.
  const isSol = token.mint === TOKENS.SOL.mint;
  const rentBack = !request.all ? new Decimal(0) : Decimal.max(0, isSol ? received.minus(quote.held) : solChange);
  const withdrawn = isSol ? received.minus(rentBack) : received;
  logger.info(`Built Kamino withdrawal: ${withdrawn.toFixed()} ${token.symbol}${rentBack.gt(0) ? `, ${rentBack.toFixed()} SOL rent back` : ''}`);
  return {
    quote: {
      ...quote,
      outAmount: withdrawn.toFixed(),
      minOutAmount: withdrawn.toFixed(),
      rentBackSol: rentBack.gt(0.00001) ? rentBack.toFixed() : null,
    },
    transaction: Buffer.from(transaction.serialize()).toString('base64'),
    lastValidBlockHeight,
    part: { instructions, tables: lookupTables },
  };
}

// The wallet's shares in the vault and what one share is worth, in the route's token
async function vaultPosition(route: RouteConfig, user: PublicKey) {
  const vault = route.direct as KaminoVault;
  const [shares, rate] = await Promise.all([kaminoVaultShares(user.toBase58()), getRate(route.source)]);
  if (!rate?.tokenValue) throw new DepositError(`${route.name}'s share value is unavailable right now. Try again shortly.`, 503);
  // Kamino reports staked shares with more decimals than the shares token has
  const held = new Decimal(shares.get(vault.vault) ?? 0).toDecimalPlaces(vault.shares.decimals, Decimal.ROUND_DOWN);
  return { vault, shares: held, perShare: new Decimal(rate.tokenValue) };
}

async function quoteVault(route: RouteConfig, request: WithdrawRequest, user: PublicKey) {
  const token = TOKENS[route.token];
  const [position, available] = await Promise.all([vaultPosition(route, user), availableNow(route)]);
  const held = position.shares.mul(position.perShare).toDecimalPlaces(token.decimals, Decimal.ROUND_DOWN);
  const amount = request.all ? held : new Decimal(request.amount!).toDecimalPlaces(token.decimals, Decimal.ROUND_DOWN);
  checkAmount(route, amount, held, available, route.name);
  return { quote: lendingQuote(route, amount.toFixed(), held.toFixed(), available, route.name), position };
}

async function buildVault(route: RouteConfig, request: WithdrawRequest, user: PublicKey): Promise<BuiltExit> {
  const { quote, position } = await quoteVault(route, request, user);
  const token = TOKENS[route.token];
  // Kamino redeems shares. The whole position is every share, part of it the shares the amount is worth.
  const shares = request.all
    ? position.shares
    : Decimal.min(position.shares, new Decimal(quote.inAmount).div(position.perShare).toDecimalPlaces(position.vault.shares.decimals, Decimal.ROUND_DOWN));
  const { instructions, lookupTables } = await kaminoVaultInstructions(
    connection,
    position.vault,
    token,
    user,
    'withdrawal',
    shares.toFixed(),
    raw(shares.toFixed(), position.vault.shares.decimals),
    shares.eq(position.shares)
  );
  const budget = await depositBudgetInstructions(connection, [new PublicKey(position.vault.vault)], KAMINO_VAULT_COMPUTE_UNITS);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const transaction = compileVault(user, blockhash, budget, instructions, lookupTables);
  const { received } = await simulateWithdrawal(transaction, user, token, (logs) =>
    /insufficient lamports|no record of a prior credit/i.test(logs.join(' '))
      ? 'Not enough SOL for the network fee.'
      : `${route.name} can't pay this out right now: its reserves are lent out. Try a smaller amount or try later.`
  );
  logger.info(`Built Kamino vault withdrawal: ${shares.toFixed()} shares of ${route.id} for ${received.toFixed()} ${token.symbol}`);
  return {
    quote: { ...quote, outAmount: received.toFixed(), minOutAmount: received.toFixed() },
    transaction: Buffer.from(transaction.serialize()).toString('base64'),
    lastValidBlockHeight,
    part: { instructions, tables: lookupTables },
  };
}

// Perena USD*: the shares sit in the wallet and come out through Perena's vault, at its price less its burn fee
async function perenaPosition(user: PublicKey) {
  const account = getAssociatedTokenAddressSync(new PublicKey(USD_STAR.mint), user, true);
  const [info, state] = await Promise.all([connection.getAccountInfo(account), readPerena(connection)]);
  const raw = info && info.data.length >= 72 ? info.data.readBigUInt64LE(64) : 0n;
  return { raw, shares: new Decimal(raw.toString()).div(1e6), state };
}

async function quotePerena(route: RouteConfig, request: WithdrawRequest, user: PublicKey) {
  const token = TOKENS[route.token];
  const [position, available] = await Promise.all([perenaPosition(user), availableNow(route)]);
  const perShare = new Decimal(position.state.price).mul(1 - position.state.burnFeeBps / 10_000);
  const held = position.shares.mul(perShare).toDecimalPlaces(token.decimals, Decimal.ROUND_DOWN);
  const amount = request.all ? held : new Decimal(request.amount!).toDecimalPlaces(token.decimals, Decimal.ROUND_DOWN);
  checkAmount(route, amount, held, available, route.name);
  return { quote: lendingQuote(route, amount.toFixed(), held.toFixed(), available, route.name), position, perShare };
}

async function buildPerena(route: RouteConfig, request: WithdrawRequest, user: PublicKey): Promise<BuiltExit> {
  const { quote, position, perShare } = await quotePerena(route, request, user);
  const shares = request.all
    ? position.raw
    : BigInt(Decimal.min(position.shares, new Decimal(quote.inAmount).div(perShare)).mul(1e6).floor().toFixed(0));
  const plan = await buildPerenaWithdraw(connection, shares, user);
  logger.info(`Built Perena USD* withdrawal: ${shares} raw USD* for ${plan.outAmount} USDC`);
  return {
    quote: { ...quote, outAmount: plan.outAmount, minOutAmount: plan.outAmount },
    transaction: Buffer.from(plan.transaction.serialize()).toString('base64'),
    lastValidBlockHeight: plan.lastValidBlockHeight,
    part: { instructions: plan.instructions, tables: plan.tables },
  };
}

async function quoteProject0(route: RouteConfig, request: WithdrawRequest, user: PublicKey) {
  const token = TOKENS[route.token];
  const direct = route.direct as Project0Deposit;
  const [{ bank, position }, available] = await Promise.all([project0Position(connection, direct, token, user), availableNow(route)]);
  if (position.borrows) throw new DepositError('This wallet borrows from the Project 0 account Hermes uses. Manage it at app.0.xyz.', 422);
  const held = new Decimal(ui(position.amount.toFixed(0), token.decimals));
  const amount = request.all ? held : new Decimal(request.amount!).toDecimalPlaces(token.decimals, Decimal.ROUND_DOWN);
  checkAmount(route, amount, held, available, 'Project 0');
  return { quote: lendingQuote(route, amount.toFixed(), held.toFixed(), available, 'Project 0'), bank, position };
}

async function buildProject0(route: RouteConfig, request: WithdrawRequest, user: PublicKey): Promise<BuiltExit> {
  const { quote, bank, position } = await quoteProject0(route, request, user);
  const token = TOKENS[route.token];
  const direct = route.direct as Project0Deposit;
  const all = request.all || new Decimal(quote.inAmount).gte(quote.held);
  const destination = getAssociatedTokenAddressSync(new PublicKey(token.mint), user, true);
  const instructions = [
    createAssociatedTokenAccountIdempotentInstruction(user, destination, user, new PublicKey(token.mint)),
    withdrawInstruction(direct, bank, position.account, user, destination, all ? null : raw(quote.inAmount, token.decimals)),
    // An emptied account closes, so its rent comes back. One that holds something else stays open.
    ...(all && !position.others ? [closeInstruction(position.account, user)] : []),
  ];
  const budget = await depositBudgetInstructions(connection, [new PublicKey(direct.bank)], PROJECT0_WITHDRAW_UNITS);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const transaction = compileMarked({ payer: user, recentBlockhash: blockhash, instructions: [...budget, ...instructions] });
  const { received, solChange } = await simulateWithdrawal(transaction, user, token, (logs) => {
    const text = logs.join(' ');
    if (/insufficient lamports|no record of a prior credit/i.test(text)) return 'Not enough SOL for the network fee.';
    // The bank's vault can't cover the transfer: the rest of the deposits are lent out
    if (/insufficient funds|liquidity/i.test(text)) {
      return `Project 0's ${token.symbol} bank can't pay this out right now: it is lent out. Try a smaller amount or try later.`;
    }
    return 'Project 0 rejected this withdrawal in simulation. Try again shortly, or manage it at app.0.xyz.';
  });
  const rentBack = all && !position.others ? Decimal.max(0, solChange) : new Decimal(0);
  logger.info(`Built Project 0 withdrawal: ${received.toFixed()} ${token.symbol}${rentBack.gt(0) ? `, ${rentBack.toFixed()} SOL rent back` : ''}`);
  return {
    quote: { ...quote, outAmount: received.toFixed(), minOutAmount: received.toFixed(), rentBackSol: rentBack.gt(0.00001) ? rentBack.toFixed() : null },
    transaction: Buffer.from(transaction.serialize()).toString('base64'),
    lastValidBlockHeight,
    part: { instructions, tables: [] },
  };
}

async function jupiterLendPosition(route: RouteConfig, user: PublicKey) {
  const { data } = await lendApi.get('/earn/positions', { params: { users: user.toBase58() } });
  const position = (Array.isArray(data) ? data : []).find((p: any) => p.token?.address === route.receipt!.mint);
  return { shares: BigInt(position?.shares ?? 0), underlying: BigInt(position?.underlyingAssets ?? 0) };
}

async function quoteJupiterLend(route: RouteConfig, request: WithdrawRequest, user: PublicKey) {
  const token = TOKENS[route.token];
  const [position, available] = await Promise.all([jupiterLendPosition(route, user), availableNow(route)]);
  const held = new Decimal(ui(position.underlying, token.decimals));
  const amount = request.all ? held : new Decimal(request.amount!).toDecimalPlaces(token.decimals, Decimal.ROUND_DOWN);
  checkAmount(route, amount, held, available, 'Jupiter Lend');
  return { quote: lendingQuote(route, amount.toFixed(), held.toFixed(), available, 'Jupiter Lend'), position };
}

async function fetchJupiterLendInstructions(path: string, body: object, user: PublicKey): Promise<TransactionInstruction[]> {
  let rawInstructions: any[] | undefined;
  try {
    const { data } = await lendApi.post(path, body);
    rawInstructions = data?.instructions;
  } catch (error) {
    const detail = axios.isAxiosError(error) ? `${error.response?.status ?? ''} ${JSON.stringify(error.response?.data ?? error.message)}` : error;
    logger.warn(`Jupiter Lend withdraw API failed: ${detail}`);
  }
  if (!Array.isArray(rawInstructions) || rawInstructions.length === 0) {
    throw new DepositError("Jupiter Lend's withdrawal service is unavailable. Try again shortly.", 503);
  }
  return rawInstructions.map((ix) => {
    const programId = new PublicKey(ix.programId);
    const keys = (ix.accounts ?? []).map((account: any) => ({
      pubkey: new PublicKey(account.pubkey),
      isSigner: Boolean(account.isSigner),
      isWritable: Boolean(account.isWritable),
    }));
    // Only the Jupiter Lend program, and no signer but the user's wallet
    if (!programId.equals(JUPITER_LEND_PROGRAM) || keys.some((key: { pubkey: PublicKey; isSigner: boolean }) => key.isSigner && !key.pubkey.equals(user))) {
      logger.warn(`Jupiter Lend withdraw API returned an unexpected instruction for ${user.toBase58()}: ${programId.toBase58()}`);
      throw new DepositError("Jupiter Lend's withdrawal service returned an unexpected transaction. Try again shortly.", 502);
    }
    return new TransactionInstruction({ programId, keys, data: Buffer.from(ix.data ?? '', 'base64') });
  });
}

async function buildJupiterLend(route: RouteConfig, request: WithdrawRequest, user: PublicKey): Promise<BuiltExit> {
  const { quote, position } = await quoteJupiterLend(route, request, user);
  const token = TOKENS[route.token];
  const isSol = token.mint === NATIVE_MINT.toBase58();
  const assetAccount = getAssociatedTokenAddressSync(new PublicKey(token.mint), user, true);
  const receiptAccount = getAssociatedTokenAddressSync(new PublicKey(route.receipt!.mint), user, true);

  // The whole position redeems every jl token, so no dust is left. Part of it withdraws an amount of the token.
  const [withdrawal, assetInfo, receiptInfo] = await Promise.all([
    request.all
      ? fetchJupiterLendInstructions('/earn/redeem-instructions', { asset: token.mint, signer: user.toBase58(), shares: position.shares.toString() }, user)
      : fetchJupiterLendInstructions('/earn/withdraw-instructions', { asset: token.mint, signer: user.toBase58(), amount: raw(quote.inAmount, token.decimals).toString() }, user),
    connection.getAccountInfo(assetAccount),
    connection.getAccountInfo(receiptAccount),
  ]);
  // It must burn from and pay into the wallet's own token accounts
  const touched = withdrawal.flatMap((ix) => ix.keys.map((key) => key.pubkey));
  if (!touched.some((key) => key.equals(assetAccount)) || !touched.some((key) => key.equals(receiptAccount))) {
    logger.warn(`Jupiter Lend withdrawal for ${user.toBase58()} does not use the wallet's token accounts`);
    throw new DepositError("Jupiter Lend's withdrawal service returned an unexpected transaction. Try again shortly.", 502);
  }

  const setup = [createAssociatedTokenAccountIdempotentInstruction(user, assetAccount, user, new PublicKey(token.mint))];
  // SOL lands as wrapped SOL. A wrapped SOL account made here is closed after, so SOL arrives as SOL.
  const cleanup = isSol && !assetInfo ? [createCloseAccountInstruction(assetAccount, user, user)] : [];
  // Everything out redeems every jl token the account holds, so it closes too and its rent comes back, the way a full
  // Kamino or Project 0 exit does. Only when the account holds exactly what is redeemed: a close fails on any left.
  const closeReceipt = request.all && receiptInfo !== null && tokenAmount(receiptInfo.data) === position.shares;
  if (closeReceipt) cleanup.push(createCloseAccountInstruction(receiptAccount, user, user, [], receiptInfo.owner));
  const rentBack = closeReceipt ? new Decimal(ui(BigInt(receiptInfo.lamports), 9)) : new Decimal(0);
  const budget = await depositBudgetInstructions(connection, [receiptAccount], JUPITER_LEND_WITHDRAW_UNITS);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const transaction = compileMarked({ payer: user, recentBlockhash: blockhash, instructions: [...budget, ...setup, ...withdrawal, ...cleanup] });
  // A wrapped SOL account the wallet already had stays open, so SOL lands in it as wrapped SOL
  const { received } = await simulateWithdrawal(
    transaction,
    user,
    token,
    (logs) =>
      /insufficient lamports|no record of a prior credit/i.test(logs.join(' '))
        ? 'Not enough SOL for the network fee.'
        : `Jupiter Lend can't pay this out right now. Try a smaller amount or try later.`,
    isSol && !!assetInfo
  );
  // SOL that lands as SOL includes the closed account's rent. That is shown on its own.
  const withdrawn = isSol && !assetInfo ? received.minus(rentBack) : received;
  logger.info(`Built Jupiter Lend withdrawal: ${withdrawn.toFixed()} ${token.symbol}${rentBack.gt(0) ? `, ${rentBack.toFixed()} SOL rent back` : ''}`);
  return {
    quote: { ...quote, outAmount: withdrawn.toFixed(), minOutAmount: withdrawn.toFixed(), rentBackSol: rentBack.gt(0) ? rentBack.toFixed() : null },
    transaction: Buffer.from(transaction.serialize()).toString('base64'),
    lastValidBlockHeight,
    // SOL out of Jupiter Lend may land wrapped, so only other tokens share a transaction with what follows
    part: isSol ? null : { instructions: [...setup, ...withdrawal, ...cleanup], tables: [] },
  };
}

// ---------- Into another token ----------

/**
 * A staking token or a jl token sold straight into `receive`. Staking tokens are counted in the token itself
 * (JitoSOL), Jupiter Lend in the token lent, as for a plain withdrawal.
 */
async function quoteHeldSwap(route: RouteConfig, request: WithdrawRequest, user: PublicKey, receive: TokenInfo) {
  const receipt = route.receipt!;
  const token = TOKENS[route.token];
  const { held, amount, value, inAmount, heldAmount, inputToken } = await heldSale(route, request, user);
  const swap = await quoteSwap(receipt.mint, receive.mint, amount, { taker: user.toBase58(), slippage: 'rtse' });
  const outAmount = ui(swap.outAmount, receive.decimals);
  const cost = await costShare(value, token, new Decimal(outAmount), receive);
  if (cost * 100 > MAX_EXIT_IMPACT_PCT) {
    throw new DepositError(
      `Selling ${receipt.symbol} for ${receive.symbol} would lose ${(cost * 100).toFixed(2)}% at market prices. Try a smaller amount, or withdraw as ${token.symbol}.`,
      422
    );
  }
  const close = closeEmptied(route, user, held, amount);
  const quote: WithdrawQuote = {
    routeId: route.id,
    method: 'jupiter-swap',
    steps: 1,
    inputToken,
    outputToken: receive,
    inAmount,
    outAmount,
    minOutAmount: ui(swap.minOutAmount, receive.decimals),
    priceImpactPct: swap.priceImpactPct,
    slippageBps: swap.slippageBps,
    routeLabels: swap.routeLabels,
    beat: beatOf(swap),
    value: down(value, token.decimals).toFixed(),
    held: heldAmount,
    available: null,
    position: null,
    rentBackSol: close.rentBack ? close.rentBack.toFixed() : null,
    withdrawn: null,
    cost,
    jitoTipSol: tipSol(swap.tipLamports),
  };
  return { quote, swap, close };
}

async function buildHeldSwap(route: RouteConfig, request: WithdrawRequest, user: PublicKey, receive: TokenInfo): Promise<WithdrawTransaction> {
  const { quote, swap, close } = await quoteHeldSwap(route, request, user, receive);
  const symbol = route.receipt!.symbol;
  const built = await buildSwap(swap, connection, () => `Selling ${symbol} for ${receive.symbol} failed in simulation. Try a smaller amount or try again shortly.`, {
    after: close.after,
  });
  logger.info(`Built withdrawal swap: ${quote.inAmount} ${quote.inputToken.symbol} of ${route.id} -> ${receive.symbol}`);
  return { quote: { ...quote, jitoTipSol: tipSol(built.tipLamports) }, transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight };
}

// Whether a withdrawal and a swap into `receive` are expected to fit one transaction. Measured on 7 Dec: Project 0's
// withdrawal and a swap fit with the best route (950 to 1,187 bytes of 1,232), Kamino Lend's with a 30-account route
// (1,229 bytes); a Kamino vault's redeem reaches into several markets and isn't counted on until a build fits it.
const fuseKey = (route: RouteConfig, receive: TokenInfo) => `withdraw:${route.id}:${receive.symbol}`;
const expectFused = (route: RouteConfig, receive: TokenInfo) =>
  expectOne(fuseKey(route, receive), route.source.kind === 'project0' || route.source.kind === 'kamino');

// What the protocol's withdrawal pays out, then the swap of it into `receive`, quoted with no wallet: it isn't there yet
async function withSwap(route: RouteConfig, exit: WithdrawQuote, receive: TokenInfo, steps: 1 | 2 = expectFused(route, receive) ? 1 : 2): Promise<WithdrawQuote> {
  const token = TOKENS[route.token];
  const withdrawn = raw(exit.outAmount, token.decimals);
  const sold = steps === 1 ? keepBack(withdrawn) : withdrawn;
  const swap = await quoteSwap(token.mint, receive.mint, sold, { slippage: 'rtse' });
  const outAmount = ui(swap.outAmount, receive.decimals);
  // The cost is what the swap sells against what lands: the hair a single transaction keeps back stays in the wallet
  const cost = await costShare(new Decimal(ui(sold, token.decimals)), token, new Decimal(outAmount), receive);
  if (cost * 100 > MAX_EXIT_IMPACT_PCT) {
    throw new DepositError(
      `Swapping ${token.symbol} for ${receive.symbol} would lose ${(cost * 100).toFixed(2)}% at market prices. Try a smaller amount, or withdraw as ${token.symbol}.`,
      422
    );
  }
  return {
    ...exit,
    method: 'withdraw-swap',
    steps,
    outputToken: receive,
    outAmount,
    minOutAmount: ui(swap.minOutAmount, receive.decimals),
    priceImpactPct: swap.priceImpactPct,
    slippageBps: swap.slippageBps,
    routeLabels: swap.routeLabels,
    beat: beatOf(swap),
    withdrawn: exit.outAmount,
    // One transaction sells all but a hair of what the withdrawal pays out; that hair stays in the wallet
    leftover: steps === 1 ? ui(withdrawn - sold, token.decimals) : null,
    cost,
    jitoTipSol: tipSol(swap.tipLamports),
  };
}

/**
 * The protocol's withdrawal and the swap of what it pays out, in one transaction: the swap sells all but a hair of
 * what the withdrawal paid out in simulation. Null when they don't fit, or when a smaller route would cost more than a
 * second signature does (fuse.ts); the caller then builds the two steps. `fits` is null when the chain failed for
 * another reason, so nothing is learned from it.
 */
async function withdrawAndSwap(
  route: RouteConfig,
  exit: BuiltExit,
  user: PublicKey,
  receive: TokenInfo
): Promise<{ built: WithdrawTransaction | null; fits: boolean | null }> {
  if (!exit.part) return { built: null, fits: null };
  const token = TOKENS[route.token];
  const withdrawn = raw(exit.quote.outAmount, token.decimals);
  const sell = keepBack(withdrawn);
  if (sell <= 0n) return { built: null, fits: null };
  try {
    const result = await fuseSwap({
      user,
      inputMint: token.mint,
      outputMint: receive.mint,
      amount: sell,
      around: async () => ({
        before: [exit.part!],
        after: [],
        // Nothing the wallet held may leave: the swap sells only what the withdrawal paid out. SOL goes only to fees,
        // the tip and a token account for what lands.
        limits: { spend: [], watch: [token.mint, receive.mint], solSpend: 0n, maxRentLamports: BigInt(Math.round(MAX_SETUP_SOL * 1e9)) },
      }),
      describe: () => `Withdrawing and swapping for ${receive.symbol} failed in simulation. Try a smaller amount or try again shortly.`,
      simulate: true,
    });
    if (!result) return { built: null, fits: false };
    const { fused, swap } = result;
    const outAmount = ui(swap.outAmount, receive.decimals);
    const cost = await costShare(new Decimal(exit.quote.outAmount), token, new Decimal(outAmount), receive);
    if (cost * 100 > MAX_EXIT_IMPACT_PCT) {
      throw new DepositError(
        `Swapping ${token.symbol} for ${receive.symbol} would lose ${(cost * 100).toFixed(2)}% at market prices. Try a smaller amount, or withdraw as ${token.symbol}.`,
        422
      );
    }
    const quote: WithdrawQuote = {
      ...exit.quote,
      method: 'withdraw-swap',
      steps: 1,
      outputToken: receive,
      outAmount,
      minOutAmount: ui(swap.minOutAmount, receive.decimals),
      priceImpactPct: swap.priceImpactPct,
      slippageBps: swap.slippageBps,
      routeLabels: swap.routeLabels,
      beat: beatOf(swap),
      withdrawn: exit.quote.outAmount,
      cost,
      jitoTipSol: tipSol(fused.tipLamports),
      leftover: ui(withdrawn - sell, token.decimals),
    };
    logger.info(`Built withdrawal in one transaction: ${exit.quote.outAmount} ${token.symbol} of ${route.id} -> ${receive.symbol}`);
    return { built: { quote, transaction: fused.transaction, lastValidBlockHeight: fused.lastValidBlockHeight }, fits: true };
  } catch (error) {
    // A cost over the cap is the answer, not a reason to try two steps
    if (error instanceof DepositError && error.status === 422 && /would lose/.test(error.message)) throw error;
    logger.warn(`One-signature withdrawal for ${route.id} -> ${receive.symbol} fell back to two steps: ${error instanceof Error ? error.message : error}`);
    return { built: null, fits: null };
  }
}

/**
 * Step 2 of a withdrawal into another token: the swap of what step 1 paid into the wallet, read from its confirmed
 * transaction. SOL keeps the swap's own fees and accounts when the wallet holds little else.
 */
export async function finishWithdrawal(request: WithdrawRequest & { signature: string }): Promise<WithdrawFinish> {
  const { route, user, receive } = resolve(request);
  if (!receive || holdsToken(route)) throw new DepositError('This withdrawal is a single transaction. There is no second step.');
  const token = TOKENS[route.token];
  await assertFeeSol(user, [receive.mint], 1, 'the swap');
  const { amount: received, blockTime } = await landed(
    request.signature,
    user,
    token,
    'The withdrawal failed on chain, so nothing left your position and there is nothing to swap.'
  );
  if (blockTime && Date.now() / 1000 - blockTime > FINISH_WINDOW_SECONDS) {
    throw new DepositError(`The withdrawal is more than 30 minutes old. Swap the ${token.symbol} on Jupiter instead.`, 422);
  }
  const done = await swapLanded({
    user,
    from: token,
    to: receive,
    received,
    maxCostPct: MAX_EXIT_IMPACT_PCT,
    describe: () => `Swapping ${token.symbol} for ${receive.symbol} failed in simulation. The ${token.symbol} is in your wallet: try again shortly.`,
  });
  logger.info(`Built withdrawal step 2: ${done.amount.toFixed()} ${token.symbol} of ${route.id} -> ${receive.symbol}`);
  return {
    transaction: done.built.transaction,
    lastValidBlockHeight: done.built.lastValidBlockHeight,
    received: received.toFixed(),
    swapped: done.amount.toFixed(),
    kept: done.kept ? done.kept.toFixed() : null,
    outputToken: receive,
    outAmount: done.outAmount,
    minOutAmount: done.minOutAmount,
    cost: done.cost,
    routeLabels: done.swap.routeLabels,
    beat: beatOf(done.swap),
    jitoTipSol: tipSol(done.built.tipLamports),
  };
}

// ---------- Entry points ----------

/**
 * The wallet pays every fee, so a withdrawal from a wallet with no SOL can't go through. Refused first, with what to
 * send, from the least it needs: the base fee, and an account for what lands when the wallet doesn't hold one (wrapped
 * SOL when a staking token is sold for SOL, opened and closed again). Kamino's own transaction may not open one, so
 * only the fee counts there. A simulation that still fails for SOL says the same (simulateWithdrawal, swap.ts).
 */
function solFloor(route: RouteConfig, user: PublicKey, receive: TokenInfo | null) {
  const own = route.source.kind === 'kamino' || route.source.kind === 'kamino-vault' ? [] : [TOKENS[route.token].mint];
  const lands = receive ? (holdsToken(route) ? [receive.mint] : [...own, receive.mint]) : own;
  return assertFeeSol(user, lands, 1, 'withdrawing');
}

async function quoteOwn(route: RouteConfig, request: WithdrawRequest, user: PublicKey): Promise<WithdrawQuote> {
  if (route.category === 'liquid-staking' || pricedReceipt(route)) return (await quoteStaked(route, request, user)).quote;
  if (route.source.kind === 'kamino') return quoteKamino(route, request, user);
  if (route.source.kind === 'kamino-vault') return (await quoteVault(route, request, user)).quote;
  if (route.source.kind === 'project0') return (await quoteProject0(route, request, user)).quote;
  if (route.source.kind === 'jupiter-lend') return (await quoteJupiterLend(route, request, user)).quote;
  if (route.source.kind === 'perena') return (await quotePerena(route, request, user)).quote;
  throw new DepositError(`Hermes can't withdraw from ${route.name} yet.`, 422);
}

// The protocol's withdrawal with its instructions, for Reroute to chain a swap or a deposit after it (move.ts)
export async function buildExit(request: WithdrawRequest): Promise<BuiltExit> {
  const { route, user } = resolve(request);
  return buildOwn(route, request, user);
}

const withoutPart = ({ part: _part, ...built }: BuiltExit): WithdrawTransaction => built;

async function buildOwn(route: RouteConfig, request: WithdrawRequest, user: PublicKey): Promise<BuiltExit> {
  if (route.category === 'liquid-staking' || pricedReceipt(route)) return { ...(await buildStaked(route, request, user)), part: null };
  if (route.source.kind === 'kamino') return buildKamino(route, request, user);
  if (route.source.kind === 'kamino-vault') return buildVault(route, request, user);
  if (route.source.kind === 'project0') return buildProject0(route, request, user);
  if (route.source.kind === 'jupiter-lend') return buildJupiterLend(route, request, user);
  if (route.source.kind === 'perena') return buildPerena(route, request, user);
  throw new DepositError(`Hermes can't withdraw from ${route.name} yet.`, 422);
}

export async function quoteWithdrawal(request: WithdrawRequest): Promise<WithdrawQuote> {
  const { route, user, receive } = resolve(request);
  await solFloor(route, user, receive);
  if (!receive) return quoteOwn(route, request, user);
  if (holdsToken(route)) return (await quoteHeldSwap(route, request, user, receive)).quote;
  return withSwap(route, await quoteOwn(route, request, user), receive);
}

/**
 * The transaction to sign first: the whole withdrawal, or for a position paid out in another token, the withdrawal and
 * the swap in one transaction when they fit, else the protocol's withdrawal (step 1 of 2)
 */
export async function buildWithdrawal(request: WithdrawRequest): Promise<WithdrawTransaction> {
  const { route, user, receive } = resolve(request);
  await solFloor(route, user, receive);
  if (!receive) return withoutPart(await buildOwn(route, request, user));
  if (holdsToken(route)) return buildHeldSwap(route, request, user, receive);
  const exit = await buildOwn(route, request, user);
  const one = await withdrawAndSwap(route, exit, user, receive);
  if (one.fits !== null) learnFit(fuseKey(route, receive), one.fits);
  if (one.built) return one.built;
  const plain = withoutPart(exit);
  return { ...plain, quote: await withSwap(route, plain.quote, receive, 2) };
}
