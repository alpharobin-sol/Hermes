import { PublicKey } from '@solana/web3.js';
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { connection } from './rates';
import { cached } from './cache';
import { DepositError } from './errors';

/**
 * SOL FOR THE NETWORK FEE
 * Solana takes every transaction's fee in SOL from the wallet that signs it, and on Hermes that is always the user's
 * wallet. A wallet with no SOL can't sign anything, so a withdrawal or a Reroute out of a position fails before it
 * starts. Until 13 Dec 2026 Hermes only learned that from a failed simulation and said "Try a smaller amount", which
 * no amount fixes: a tester's wallet held 0.0111 JitoSOL and 0 SOL, after a swap elsewhere spent its last SOL.
 *
 * Now Hermes reads the wallet's SOL first and says how much to send. The check is a floor, so it never refuses a
 * transaction that could go through: the base fee for each transaction, and the rent of the token account for what
 * lands when the wallet doesn't hold one yet (wrapped SOL for SOL, opened and closed again in the same transaction, so
 * its rent comes back). A simulation that still fails for SOL says the same thing (`noSolError`), and a swap tries again
 * without the priority fee and Jito's tip first (services/swap.ts).
 */

const BASE_FEE_LAMPORTS = 5_000; // one signature
const TOKEN_ACCOUNT_BYTES = 165;

const tokenAccountRent = cached('token account rent', () => connection.getMinimumBalanceForRentExemption(TOKEN_ACCOUNT_BYTES), {
  ttlMs: 60 * 60 * 1000,
  maxStaleMs: 7 * 24 * 60 * 60 * 1000,
});

export interface FeeSol {
  have: number; // the wallet's SOL now
  need: number; // the least the transactions need at their start
}

const sol = (lamports: number) => lamports / 1e9;

/**
 * The wallet's SOL against the least a withdrawal or a move needs: `transactions` signatures, and an account for each
 * token in `lands` (by mint; SOL means wrapped SOL) the wallet doesn't hold yet.
 */
export async function feeSol(user: PublicKey, lands: string[], transactions = 1): Promise<FeeSol> {
  const mints = [...new Set(lands)];
  const accounts = mints.map((mint) => getAssociatedTokenAddressSync(new PublicKey(mint), user, true, TOKEN_PROGRAM_ID));
  const [lamports, infos, rent] = await Promise.all([
    connection.getBalance(user),
    accounts.length ? connection.getMultipleAccountsInfo(accounts) : Promise.resolve([]),
    tokenAccountRent.get(),
  ]);
  const missing = infos.filter((info) => !info).length;
  const need = transactions * BASE_FEE_LAMPORTS + missing * (rent ?? 2_039_280);
  return { have: sol(lamports), need: sol(need) };
}

// "0.0008", never "8e-4": four decimals, rounded up for what is needed
const up = (value: number) => (Math.ceil(value * 1e4) / 1e4).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
const shown = (value: number) => (value <= 0 ? 'no SOL' : `${(Math.floor(value * 1e6) / 1e6).toFixed(6).replace(/0+$/, '').replace(/\.$/, '')} SOL`);

/**
 * Written for the user: what the wallet has, what Solana needs, what to send. The ask is what is short and a little
 * room, rounded up to the next 0.001 SOL: 0.001 SOL for a staking token sold back to SOL, the same Portfolio and Docs
 * name. A swap short of SOL drops its priority fee and Jito's tip, so that room is enough.
 */
export function noSolError(check: FeeSol, what = 'this transaction'): DepositError {
  const short = Math.max(check.need + 0.0001 - check.have, 0.0001);
  const ask = Math.max(0.001, Math.ceil(short * 1000) / 1000);
  return new DepositError(
    `Your wallet has ${shown(check.have)}. Solana takes a small fee in SOL from your wallet for every transaction, and ${what} needs about ${up(Math.max(check.need, 0.00001))} SOL. Send ${ask} SOL or more to this wallet, then try again. Nothing has moved.`,
    422
  );
}

/** Refuse, with what to send, when the wallet can't cover the least these transactions need */
export async function assertFeeSol(user: PublicKey, lands: string[], transactions = 1, what?: string): Promise<FeeSol> {
  const check = await feeSol(user, lands, transactions);
  if (check.have < check.need) throw noSolError(check, what);
  return check;
}

/**
 * A simulation that failed because the wallet couldn't pay: no SOL at all (the network finds no account to charge),
 * too little for the fee or to stay above its minimum, or a transfer of SOL it doesn't have
 */
export function lacksSol(err: unknown, logs: string[] | null | undefined): boolean {
  const text = typeof err === 'string' ? err : JSON.stringify(err ?? '');
  if (/InvalidAccountForFee|AccountNotFound|InsufficientFundsForFee|InsufficientFundsForRent/.test(text)) return true;
  return (logs ?? []).some((line) => /insufficient lamports|no record of a prior credit/i.test(line));
}
