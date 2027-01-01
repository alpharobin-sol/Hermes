import { DirectDeposit, RouteConfig, holdsReceipt } from '../registry/routes';
import { cached } from './cache';
import { PRIORITY_FEE_CAP_LAMPORTS } from './compute-budget';
import { MAX_TIP_LAMPORTS } from './jito';
import { connection } from './rates';

/**
 * SOL HOLD-BACK
 * What a deposit needs in SOL besides the amount, per route: network fees, the token accounts it opens, and the
 * one-time accounts a protocol opens on a first deposit. A SOL deposit can use the rest of the balance. A USDC or USDT
 * deposit needs this much SOL in the wallet.
 *
 * Counted for a first deposit unless the wallet already holds the accounts a first deposit opens (services/wallet-reserve.ts).
 * Two limits, and the larger one holds:
 * - while the transaction runs: the accounts it opens, including a wrapped SOL account that a swap or a SOL lending
 *   deposit closes again before it ends, and the fees
 * - after it: the accounts that stay open, the fees, and the wallet's own minimum balance, which the network won't let
 *   a wallet go below
 * Simulated on 25 Oct from a wallet holding 0.0098 SOL: a Jupiter swap into JSOL went through keeping back 0.003 SOL
 * and failed at 0.00296, short of its second token account. The fees here add room for the priority fee cap.
 * What isn't spent stays in the wallet: the fee ceiling is about ten times what a deposit pays, and a wrapped SOL
 * account comes back in the same transaction.
 */

// Rent is set by the network and has changed before (5,080 lamports a byte on 25 Oct 2026, down from 6,960), so it is
// read from the chain. An account pays for its data and 128 bytes more.
const ACCOUNT_OVERHEAD = 128;
const TOKEN_ACCOUNT_BYTES = 165;
const rentPerByte = cached(
  'rent per byte',
  async () => (await connection.getMinimumBalanceForRentExemption(0)) / ACCOUNT_OVERHEAD / 1e9,
  { ttlMs: 60 * 60 * 1000, maxStaleMs: 7 * 24 * 60 * 60 * 1000 }
);

// The base fee (0.000005 SOL), a priority fee up to Hermes's 0.0002 SOL cap (services/compute-budget.ts) and, on a swap,
// Jito's tip up to its 0.0001 SOL cap (services/jito.ts): 0.000305 SOL at most. Hermes's swaps paid 0.000018 to
// 0.000026 SOL in all on 11 Dec. Until that day the priority cap was 0.001 SOL and this was 0.0012.
export const NETWORK_FEES = (5_000 + PRIORITY_FEE_CAP_LAMPORTS + MAX_TIP_LAMPORTS) / 1e9;

// Accounts a protocol opens on a first deposit, in bytes with each account's 128, measured by simulation on 25 Oct
const FIRST_DEPOSIT_BYTES: Partial<Record<DirectDeposit['kind'], number>> = {
  'kamino-lend': 5864, // the Kamino account: 0.0298 SOL for USDC and USDT, 0.0241 for SOL
  'kamino-vault': 1341, // the shares token account and the farm account: 0.0068 SOL
  project0: 2440, // the Project 0 account: 0.0124 SOL
};

// What one first deposit opens, in SOL: accounts that stay open after it, and accounts it opens and closes again
function accounts(route: RouteConfig, perByte: number): { stays: number; temporary: number } {
  const tokenAccount = (TOKEN_ACCOUNT_BYTES + ACCOUNT_OVERHEAD) * perByte;
  const wrapsSol = route.token === 'SOL';
  if (route.category === 'liquid-staking') {
    // the staking token's account, and wrapped SOL when Jupiter swaps
    return { stays: tokenAccount, temporary: tokenAccount };
  }
  if (route.direct?.kind === 'hastra') {
    // the PRIME account, and the wYLDS account the deposit passes through, left open and empty
    return { stays: 2 * tokenAccount, temporary: 0 };
  }
  if (route.direct?.kind === 'perena') {
    // the USD* account, opened by the SDK's idempotent create
    return { stays: tokenAccount, temporary: 0 };
  }
  if (route.direct?.kind === 'onre') {
    // the ONyc account, opened by OnRe's program
    return { stays: tokenAccount, temporary: 0 };
  }
  if (route.direct?.kind === 'jupiter-lend') {
    // the jl token's account
    return { stays: tokenAccount, temporary: wrapsSol ? tokenAccount : 0 };
  }
  if (route.direct) {
    return { stays: (FIRST_DEPOSIT_BYTES[route.direct.kind] ?? 0) * perByte, temporary: wrapsSol ? tokenAccount : 0 };
  }
  return { stays: 0, temporary: 0 };
}

const roundUp = (sol: number) => Math.ceil(sol * 1e4) / 1e4;

// The parts of a hold-back, so the app can show what Max keeps back and why. Whichever limit holds sets the parts:
// while it runs, the accounts it opens (one of them closed again before it ends) and the fees; after it, the accounts
// that stay, the fees and the wallet's minimum.
export type ReservePartKind = 'token-account' | 'protocol-accounts' | 'swap-account' | 'fees' | 'wallet-minimum';
export interface SolReserveDetail {
  total: number; // the parts added up, rounded up to 0.0001 SOL
  // `opened`: the wallet already holds this account, so the deposit pays nothing for it (sol 0)
  parts: { kind: ReservePartKind; sol: number; opened?: boolean }[];
}

/**
 * What a deposit into the route keeps back in SOL, part by part: a first deposit, or with `opened` a wallet that already
 * holds the accounts a first deposit opens for good. null while the network's rent can't be read.
 */
export async function solReserveDetail(route: RouteConfig, opened = false): Promise<SolReserveDetail | null> {
  const perByte = await rentPerByte.get();
  if (!perByte) return null;
  const walletMinimum = ACCOUNT_OVERHEAD * perByte; // the least a wallet may hold
  const first = accounts(route, perByte);
  const stays = opened ? 0 : first.stays;
  const temporary = first.temporary;
  const during = stays + temporary + NETWORK_FEES;
  const after = stays + NETWORK_FEES + walletMinimum;
  const ownTokenAccount = holdsReceipt(route);
  const exact = (sol: number) => Math.round(sol * 1e9) / 1e9;
  const parts: SolReserveDetail['parts'] = [];
  const kind = ownTokenAccount ? 'token-account' : 'protocol-accounts';
  if (opened && first.stays > 0) parts.push({ kind, sol: 0, opened: true });
  else if (stays > 0) parts.push({ kind, sol: exact(stays) });
  if (during >= after) {
    if (temporary > 0) parts.push({ kind: 'swap-account', sol: exact(temporary) });
  } else {
    parts.push({ kind: 'wallet-minimum', sol: exact(walletMinimum) });
  }
  parts.push({ kind: 'fees', sol: exact(NETWORK_FEES) });
  return { total: roundUp(Math.max(during, after)), parts };
}

/**
 * SOL the route keeps back from a SOL deposit, or needs in the wallet for a USDC or USDT deposit, rounded up to
 * 0.0001 SOL. null while the network's rent can't be read.
 */
export async function solReserve(route: RouteConfig): Promise<number | null> {
  return (await solReserveDetail(route))?.total ?? null;
}

/**
 * The same for a split: deposits sent one after another, so the accounts each opens for good add up, while a
 * temporary account (wrapped SOL) is closed before the next part opens its own. Each part pays its own fees.
 */
export async function splitSolReserve(routes: RouteConfig[]): Promise<number | null> {
  const perByte = await rentPerByte.get();
  if (!perByte) return null;
  const walletMinimum = ACCOUNT_OVERHEAD * perByte;
  const each = routes.map((route) => accounts(route, perByte));
  const stays = each.reduce((sum, part) => sum + part.stays, 0);
  const temporary = Math.max(0, ...each.map((part) => part.temporary));
  const fees = NETWORK_FEES * routes.length;
  return roundUp(Math.max(stays + temporary + fees, stays + fees + walletMinimum));
}

/**
 * A Jupiter swap paid from the wallet (Pay with): the token account of what it buys, which stays when the wallet had
 * none, a wrapped SOL account it opens and closes again, and the fees.
 */
export async function swapSolReserve(): Promise<number | null> {
  const perByte = await rentPerByte.get();
  if (!perByte) return null;
  const walletMinimum = ACCOUNT_OVERHEAD * perByte;
  const tokenAccount = (TOKEN_ACCOUNT_BYTES + ACCOUNT_OVERHEAD) * perByte;
  return roundUp(Math.max(2 * tokenAccount + NETWORK_FEES, tokenAccount + NETWORK_FEES + walletMinimum));
}
