import Decimal from 'decimal.js';
import { PublicKey, TransactionInstruction } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID, createCloseAccountInstruction, getAssociatedTokenAddressSync, unpackAccount } from '@solana/spl-token';
import { InputToken, RouteConfig, TokenInfo, TOKENS, TOKENS_OFF_SITE } from '../registry/routes';
import { connection, getRate, http, tokenPrices } from './rates';
import { DepositError } from './errors';
import { jlTokenValue } from './jupiter-lend-deposit';
import { buildSwap, BuiltSwap, quoteSwap, SwapQuote } from './swap';
import { swapSolReserve } from './sol-reserve';

/**
 * CROSS-TOKEN CAPITAL ROUTING (Engine III, part two, 7 Dec 2026)
 * The way out and across, as Pay with is the way in: a withdrawal paid out in another token (Kamino Lend USDC straight
 * to SOL), and a Reroute into a route for another token (Kamino Lend USDC to JitoSOL).
 *
 * A route's position is one of two kinds:
 * - a token in the wallet that Jupiter's router trades: staking tokens, and Jupiter Lend's jl tokens (Jupiter Lend Earn
 *   is one of the router's venues, so it redeems a jl token on the way). It swaps as it is.
 * - a record in the protocol's accounts (Kamino Lend, Kamino vaults, Project 0), which only the protocol's own
 *   withdrawal turns back into tokens, and only its own deposit can make.
 * So a move takes one swap between two tokens in the wallet, a withdrawal first out of a record, and a deposit last
 * into one. Every step after the first is built from what the step before paid into the wallet, read from its
 * confirmed transaction.
 *
 * Costs are Hermes's own measure: what leaves, at its value (a staking token at its pool value, a jl token at its share
 * rate, a lent token at face), against what lands, both at Jupiter's USD prices. Jupiter's own price impact figure reads
 * jl tokens against a USD price that lags their share rate (a plain jlWSOL redeem showed 1.23% on 7 Dec), so it isn't used.
 */

// The tokens a withdrawal can pay out in, and a Reroute can move between: what the app offers
export const RECEIVE_TOKENS: InputToken[] = (['SOL', 'USDC', 'USDT', 'JupUSD'] as InputToken[]).filter((token) => !TOKENS_OFF_SITE.has(token));

export const holdsToken = (route: RouteConfig): boolean => route.category === 'liquid-staking' || route.direct?.kind === 'jupiter-lend';

export const raw = (amount: Decimal.Value, decimals: number) => BigInt(new Decimal(amount).mul(new Decimal(10).pow(decimals)).floor().toFixed(0));
export const ui = (amount: bigint | string | number, decimals: number) => new Decimal(amount.toString()).div(new Decimal(10).pow(decimals)).toFixed();
export const down = (amount: Decimal, decimals: number) => amount.toDecimalPlaces(decimals, Decimal.ROUND_DOWN);

/**
 * What one of the route's tokens in the wallet is worth in the route's own token: a staking token's SOL in its pool,
 * a jl token's share of what was lent
 */
export async function heldTokenValue(route: RouteConfig): Promise<Decimal> {
  if (route.direct?.kind === 'jupiter-lend') return jlTokenValue(TOKENS[route.token]);
  const value = (await getRate(route.source))?.tokenValue;
  if (!value) throw new DepositError(`${route.receipt?.symbol ?? route.name}'s pool value is unavailable right now. Try again shortly.`, 503);
  return new Decimal(value);
}

async function usd(token: TokenInfo): Promise<number> {
  const price = (await tokenPrices.get())?.get(token.symbol as InputToken);
  if (!price) throw new DepositError(`${token.symbol}'s price is unavailable right now. Try again shortly.`, 503);
  return price;
}

// What `amount` of one token is worth in another, at Jupiter's prices
export async function convert(amount: Decimal, from: TokenInfo, to: TokenInfo): Promise<Decimal> {
  if (from.mint === to.mint) return amount;
  const [fromPrice, toPrice] = await Promise.all([usd(from), usd(to)]);
  return amount.mul(fromPrice).div(toPrice);
}

// The share of `valueIn` (in `from`) lost when `valueOut` (in `to`) lands, at Jupiter's prices. Negative: worth more.
export async function costShare(valueIn: Decimal, from: TokenInfo, valueOut: Decimal, to: TokenInfo): Promise<number> {
  if (valueIn.lte(0)) return 0;
  return new Decimal(1).minus((await convert(valueOut, to, from)).div(valueIn)).toNumber();
}

export async function walletBalance(mint: string, user: PublicKey): Promise<{ account: PublicKey; amount: bigint; lamports: number | null; program: PublicKey | null }> {
  const account = getAssociatedTokenAddressSync(new PublicKey(mint), user, true, TOKEN_PROGRAM_ID);
  const info = await connection.getAccountInfo(account);
  if (!info) return { account, amount: 0n, lamports: null, program: null };
  return { account, amount: unpackAccount(account, info, info.owner).amount, lamports: info.lamports, program: info.owner };
}

/**
 * A staking token or a jl token sold whole leaves its account empty, so it closes in the same transaction and its rent
 * comes back, the way a full Kamino, Project 0 or Jupiter Lend exit does. Nothing to close by hand. (Staking tokens kept
 * their empty account until 11 Dec 2026.)
 */
export function closeEmptied(
  route: RouteConfig,
  user: PublicKey,
  held: Awaited<ReturnType<typeof walletBalance>>,
  sold: bigint
): { after: TransactionInstruction[]; rentBack: Decimal | null } {
  const ownAccount = route.category === 'liquid-staking' || route.direct?.kind === 'jupiter-lend';
  if (!ownAccount || sold !== held.amount || !held.program || held.lamports === null) return { after: [], rentBack: null };
  return {
    after: [createCloseAccountInstruction(held.account, user, user, [], held.program)],
    rentBack: new Decimal(ui(BigInt(held.lamports), 9)),
  };
}

export interface LandedSwap {
  swap: SwapQuote;
  built: BuiltSwap;
  amount: Decimal; // what is swapped, in `from`
  kept: Decimal | null; // SOL left in the wallet for fees and accounts, when the wallet held little else
  outAmount: string; // expected, UI units of `to`
  minOutAmount: string;
  cost: number; // share of the value lost at Jupiter's prices
}

/**
 * The swap of what a step paid into the wallet: all of it, or for SOL what is left once `keepSol` stays for the fees
 * and accounts of the swap and anything after it, when the wallet holds little else
 */
export async function swapLanded(opts: {
  user: PublicKey;
  from: TokenInfo;
  to: TokenInfo;
  received: Decimal;
  keepSol?: number; // beyond the swap's own share: a deposit that follows
  // What one `to` is worth in a token Jupiter prices, when `to` is a route's token (a staking token, a jl token)
  toValue?: { per: Decimal; token: TokenInfo };
  maxCostPct: number;
  describe: (logs: string[]) => string;
}): Promise<LandedSwap> {
  const { user, from, to, received } = opts;
  const swapReserve = await swapSolReserve();
  if (swapReserve === null) throw new DepositError("Can't read the network's account rent right now. Try again shortly.", 503);
  const keep = new Decimal(swapReserve).plus(opts.keepSol ?? 0).toDecimalPlaces(4, Decimal.ROUND_UP);
  const lamports = new Decimal(await connection.getBalance(user)).div(1e9);

  let amount = down(received, from.decimals);
  if (from.mint === TOKENS.SOL.mint) {
    const spendable = lamports.minus(keep);
    if (spendable.lt(amount)) amount = down(Decimal.max(0, spendable), 9);
  } else if (lamports.lt(keep)) {
    throw new DepositError(`Keep ${keep.toFixed()} SOL in the wallet for the swap's fees and accounts. It has ${lamports.toFixed()} SOL.`, 422);
  }
  if (amount.lte(0)) throw new DepositError(`Not enough SOL left for the swap's fees and accounts. The ${from.symbol} is in your wallet.`, 422);

  const swap = await quoteSwap(from.mint, to.mint, raw(amount, from.decimals), { taker: user.toBase58(), slippage: 'rtse' });
  const outAmount = ui(swap.outAmount, to.decimals);
  const cost = opts.toValue
    ? await costShare(amount, from, new Decimal(outAmount).mul(opts.toValue.per), opts.toValue.token)
    : await costShare(amount, from, new Decimal(outAmount), to);
  if (cost * 100 > opts.maxCostPct) {
    throw new DepositError(
      `Swapping ${from.symbol} for ${to.symbol} would lose ${(cost * 100).toFixed(2)}% at market prices right now. The ${from.symbol} is in your wallet: try again shortly.`,
      422
    );
  }
  const built = await buildSwap(swap, connection, opts.describe);
  const kept = received.minus(amount);
  return { swap, built, amount, kept: kept.gt(0) ? kept : null, outAmount, minOutAmount: ui(swap.minOutAmount, to.decimals), cost };
}

/**
 * What step 1 paid into the wallet, read from the confirmed transaction, and when it landed. SOL counts the wallet's
 * change with the fee added back and the rent of any account the transaction closed taken out (a Kamino account on a
 * full exit): that rent was never part of the position. Tokens count the wallet's own balance change of that mint.
 */
export async function landed(
  signature: string,
  user: PublicKey,
  token: TokenInfo,
  failed = 'Step 1 failed on chain, so nothing left the position and there is nothing to deposit.'
): Promise<{ amount: Decimal; blockTime: number | null }> {
  // Read raw, so a version 1 transaction (newer wallets and swaps send them) parses like any other
  const { data } = await http.post(connection.rpcEndpoint, {
    jsonrpc: '2.0',
    id: 1,
    method: 'getTransaction',
    params: [signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }],
  });
  const tx = data?.result;
  if (!tx?.meta) throw new DepositError('Hermes cannot see step 1 on chain yet. Try again in a few seconds.', 409);
  if (tx.meta.err) throw new DepositError(failed, 422);
  const keys: string[] = (tx.transaction?.message?.accountKeys ?? []).map((key: any) => (typeof key === 'string' ? key : key.pubkey));
  if (keys[0] !== user.toBase58()) throw new DepositError('Step 1 was not signed by this wallet.', 422);
  const blockTime: number | null = tx.blockTime ?? null;
  const owned = (balances: any[] | undefined) => (balances ?? []).filter((b) => b.owner === user.toBase58() && b.mint === token.mint);

  if (token.mint === TOKENS.SOL.mint) {
    const pre: number[] = tx.meta.preBalances ?? [];
    const post: number[] = tx.meta.postBalances ?? [];
    let change = BigInt(post[0]) - BigInt(pre[0]) + BigInt(tx.meta.fee ?? 0);
    for (let i = 1; i < pre.length; i++) if (pre[i] > 0 && post[i] === 0) change -= BigInt(pre[i]);
    if (change <= 0n) {
      throw new DepositError(
        owned(tx.meta.postTokenBalances).length > 0
          ? 'Step 1 paid out wrapped SOL. Unwrap it in your wallet, then deposit it from the app.'
          : 'Step 1 paid no SOL into this wallet.',
        422
      );
    }
    return { amount: new Decimal(ui(change, 9)), blockTime };
  }
  const sum = (balances: any[] | undefined) => owned(balances).reduce((total, b) => total + BigInt(b.uiTokenAmount?.amount ?? 0), 0n);
  const change = sum(tx.meta.postTokenBalances) - sum(tx.meta.preTokenBalances);
  if (change <= 0n) throw new DepositError(`Step 1 paid no ${token.symbol} into this wallet.`, 422);
  return { amount: new Decimal(ui(change, token.decimals)), blockTime };
}

export interface HeldSale {
  held: Awaited<ReturnType<typeof walletBalance>>; // the wallet's account of the route's token
  amount: bigint; // what is sold, in the route's token in the wallet (JitoSOL, jlUSDC), base units
  per: Decimal; // what one is worth in the route's own token
  value: Decimal; // what is sold is worth, in the route's own token
  inAmount: string; // as typed: staking tokens in the token itself, Jupiter Lend in the token lent
  heldAmount: string; // the whole position, in the same units
  inputToken: TokenInfo; // those units
}

/**
 * What a sale of the route's token in the wallet takes: the whole position, or the amount typed. Staking tokens are
 * typed in the token itself (JitoSOL), Jupiter Lend in the token lent (USDC), as for a plain withdrawal.
 */
export async function heldSale(route: RouteConfig, request: { amount?: string | number; all?: boolean }, user: PublicKey): Promise<HeldSale> {
  const receipt = route.receipt!;
  const token = TOKENS[route.token];
  const staking = route.category === 'liquid-staking';
  const [held, per] = await Promise.all([walletBalance(receipt.mint, user), heldTokenValue(route)]);
  if (held.amount <= 0n) throw new DepositError(staking ? `This wallet holds no ${receipt.symbol}.` : `This wallet has no ${token.symbol} in ${route.name}.`, 422);
  const units = new Decimal(ui(held.amount, receipt.decimals));
  const heldAmount = staking ? units.toFixed() : down(units.mul(per), token.decimals).toFixed();
  let amount: bigint;
  if (request.all) amount = held.amount;
  else if (staking) amount = raw(request.amount!, receipt.decimals);
  else {
    // A jl token's worth in the token lent, cut to its decimals: a typed amount within a unit of the whole is the whole
    const shares = raw(new Decimal(request.amount!).div(per), receipt.decimals);
    amount = shares > held.amount && shares - held.amount <= 1n ? held.amount : shares;
  }
  if (amount <= 0n) throw new DepositError('Amount is too small');
  if (amount > held.amount) {
    throw new DepositError(staking ? `This wallet holds ${heldAmount} ${receipt.symbol}.` : `This wallet has ${heldAmount} ${token.symbol} in ${route.name}.`, 422);
  }
  const sold = new Decimal(ui(amount, receipt.decimals));
  const value = sold.mul(per);
  return {
    held,
    amount,
    per,
    value,
    inAmount: staking ? sold.toFixed() : down(value, token.decimals).toFixed(),
    heldAmount,
    inputToken: staking ? receipt : token,
  };
}
