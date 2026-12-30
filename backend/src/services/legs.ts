import { HASTRA_PRIME_PROGRAM } from './hastra';
import { ONRE_PROGRAM } from './onre';
import { PERENA_PROGRAM } from './perena';
import { VersionedTransactionResponse } from '@solana/web3.js';
import { logger } from '../utils/logger';
import { pool } from './db';
import { getRoute, InputToken, RouteConfig, TOKENS } from '../registry/routes';

/**
 * REPORTING LEGS
 * Each transaction Hermes builds as one leg per protocol it touches (docs/PARTNERS.md, section 4), so a protocol sees
 * what Hermes sent into it and took out of it:
 *   deposit, split part, Pay with      in  to the route's protocol
 *   withdrawal                         out of the route's protocol
 *   Reroute in one transaction         out of the source, in to the destination
 *   Reroute in steps                   out on its first step (move-out), in on the step that lands (move)
 *   a step in the middle               none: the flow's first and last steps carry its legs
 *
 * How a leg reached the protocol is read from the chain (decision D2, owner, 15 Dec 2026: "If it can be bought in a
 * market and shows that a user now owns it, it should be counted since the transaction occurred. Show the 2
 * separately"). protocol_program: the protocol's own program ran with its pool, reserve, vault, bank or token in that
 * instruction (a stake pool deposit, Marinade's deposit, a Kamino supply, and a Jupiter route that went through any of
 * them). market_purchase (in) or market_sale (out): the protocol's token reached or left the wallet through a swap,
 * its program never ran. Both count; partners see them apart.
 *
 * Amounts: what the chain shows leaving the wallet (a deposit) or reaching it (a withdrawal) in the route's token, when
 * that token moved (amount_source chain); the amount Hermes built for otherwise (asked), as in a Reroute between
 * staking tokens, where SOL never moves. The receipt token's movement (JitoSOL, jlUSDC) is kept beside it.
 */

export type LegDirection = 'in' | 'out';
export type LegMethod = 'protocol_program' | 'market_purchase' | 'market_sale';
export type Attribution = 'pending' | 'verified' | 'unresolved' | 'rejected';

export interface LegPlan {
  leg: LegDirection;
  routeId: string;
  token: InputToken | string;
  amount: number | null; // in `token`
  usd: number | null;
}

const STAKE_POOL_PROGRAMS = [
  'SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy', // SPL stake pool
  'SPMBzsVUuoHA4Jm6KunbsotaahvVikZs1JyTW6iJvbn', // Sanctum multi-validator
  'SP12tWFxD9oJsVWNavTTBZvMbA6gkAmxtVgxdqvyvhY', // Sanctum single-validator
];
const MARINADE = 'MarBmsSgKXdrN1egZf5sqe1TMai9K1rChYNDJgjq7aD';
const INFINITY = '5ocnV1qiCgaQR8Jb8xWnVbApfaygJ8tNoZfgPwsgx9kx';
const KAMINO_LEND = 'KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD';
const KAMINO_VAULTS = 'KvauGMspG5k6rtzrqqn7WNn3oZdyKqLKwK2XWQ8FLjd';
const JUPITER_LEND = 'jup3YeL8QhtSx1e253b2FDvsMNC87fDrgQZivbrndc9';
const PROJECT0 = 'MFv2hWf31Z9kbCa1snEPYctwafyhdvnV7FZnsebVacA';

/**
 * What shows a route's own program ran: one of these programs, with this account in the same instruction. The account
 * pins it to this route: Infinity prices JitoSOL by reading Jito's pool, but only Jito's stake pool program, with
 * Jito's pool in its instruction, deposits into it.
 */
export function protocolMark(route: RouteConfig): { programs: string[]; account: string } | null {
  const source = route.source;
  switch (source.kind) {
    case 'stake-pool':
      return { programs: STAKE_POOL_PROGRAMS, account: source.pool };
    case 'marinade':
      return route.receipt ? { programs: [MARINADE], account: route.receipt.mint } : null;
    case 'infinity':
      return route.receipt ? { programs: [INFINITY], account: route.receipt.mint } : null;
    case 'kamino':
      return { programs: [KAMINO_LEND], account: source.reserve };
    case 'kamino-vault':
      return { programs: [KAMINO_VAULTS], account: source.vault };
    case 'jupiter-lend':
      return route.receipt ? { programs: [JUPITER_LEND], account: route.receipt.mint } : null;
    case 'project0':
      return { programs: [PROJECT0], account: source.bank };
    case 'hastra':
      return route.receipt ? { programs: [HASTRA_PRIME_PROGRAM.toBase58()], account: route.receipt.mint } : null;
    case 'onre':
      return route.receipt ? { programs: [ONRE_PROGRAM.toBase58()], account: route.receipt.mint } : null;
    case 'perena':
      return route.receipt ? { programs: [PERENA_PROGRAM.toBase58()], account: route.receipt.mint } : null;
    default:
      return null;
  }
}

/** Every program that ran in the transaction, top level and inner, with the accounts each instruction named */
export function invocations(tx: VersionedTransactionResponse): Call[] {
  const message = tx.transaction.message;
  const loaded = tx.meta?.loadedAddresses;
  const keys = [
    ...message.staticAccountKeys.map((key) => key.toBase58()),
    ...(loaded?.writable ?? []).map((key) => key.toBase58()),
    ...(loaded?.readonly ?? []).map((key) => key.toBase58()),
  ];
  const out: Call[] = [];
  for (const ix of message.compiledInstructions) {
    out.push({ program: keys[ix.programIdIndex], accounts: ix.accountKeyIndexes.map((i) => keys[i]) });
  }
  for (const inner of tx.meta?.innerInstructions ?? []) {
    for (const ix of inner.instructions) out.push({ program: keys[ix.programIdIndex], accounts: ix.accounts.map((i) => keys[i]) });
  }
  return out.filter((entry) => !!entry.program);
}

interface Transfer {
  mint: string;
  raw: bigint;
  decimals: number;
}

export interface LegJudgement {
  method: LegMethod | null;
  attribution: Attribution;
  receiptAmount: number | null;
  evidence: { programSeen: boolean; receiptMoved: string | null; vaultMoved: boolean };
}

export interface Call {
  program: string;
  accounts: string[];
}

/** Every token account the transaction touched that the wallet doesn't own: its mint and how much it moved, raw */
export function vaultBalances(tx: VersionedTransactionResponse): Map<string, { mint: string; delta: bigint }> {
  const message = tx.transaction.message;
  const loaded = tx.meta?.loadedAddresses;
  const keys = [
    ...message.staticAccountKeys.map((key) => key.toBase58()),
    ...(loaded?.writable ?? []).map((key) => key.toBase58()),
    ...(loaded?.readonly ?? []).map((key) => key.toBase58()),
  ];
  const wallet = keys[0];
  const out = new Map<string, { mint: string; delta: bigint }>();
  const add = (balance: { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string } }, sign: bigint) => {
    if (balance.owner === wallet) return;
    const address = keys[balance.accountIndex];
    if (!address) return;
    const entry = out.get(address) ?? { mint: balance.mint, delta: 0n };
    entry.delta += sign * BigInt(balance.uiTokenAmount.amount);
    out.set(address, entry);
  };
  for (const balance of tx.meta?.preTokenBalances ?? []) add(balance, -1n);
  for (const balance of tx.meta?.postTokenBalances ?? []) add(balance, 1n);
  return out;
}

/**
 * How one leg reached its protocol, from the landed transaction.
 * - A route whose token lands in the wallet (JitoSOL, mSOL, INF, a jl token) counts only when that token moved the
 *   leg's way. protocol_program when the protocol's program also ran with its pool or token in the instruction; a
 *   keeper's pool update with no JitoSOL minted to the wallet is not a deposit. market_purchase or market_sale otherwise.
 * - A position with no token in the wallet (Kamino Lend, a Kamino vault, Project 0) counts when its program ran on
 *   its reserve, vault or bank and, in that same instruction, a token account of the route's token outside the wallet
 *   moved the leg's way (the reserve's supply filling on a deposit, emptying on a withdrawal). Kamino refreshes every
 *   reserve a wallet holds in each transaction, so naming the reserve alone is not enough.
 */
export function judgeLeg(
  route: RouteConfig,
  leg: LegDirection,
  calls: Call[],
  transfers: Transfer[],
  vaults: Map<string, { mint: string; delta: bigint }> = new Map()
): LegJudgement {
  const mark = protocolMark(route);
  const programCalls = mark ? calls.filter((call) => mark.programs.includes(call.program) && call.accounts.includes(mark.account)) : [];
  const programSeen = programCalls.length > 0;
  const tokenMint = TOKENS[route.token]?.mint;
  const vaultMoved = programCalls.some((call) =>
    call.accounts.some((account) => {
      const vault = vaults.get(account);
      return !!vault && vault.mint === tokenMint && (leg === 'in' ? vault.delta > 0n : vault.delta < 0n);
    })
  );
  const receipt = route.receipt ? transfers.find((t) => t.mint === route.receipt!.mint) : undefined;
  const rightWay = receipt ? (leg === 'in' ? receipt.raw > 0n : receipt.raw < 0n) : false;
  const receiptAmount = receipt && rightWay ? Math.abs(Number(receipt.raw)) / 10 ** receipt.decimals : null;
  const evidence = { programSeen, receiptMoved: receipt ? receipt.raw.toString() : null, vaultMoved };
  const none: LegJudgement = { method: null, attribution: 'unresolved', receiptAmount: null, evidence };
  if (route.receipt) {
    if (!rightWay) return none;
    return { method: programSeen ? 'protocol_program' : leg === 'in' ? 'market_purchase' : 'market_sale', attribution: 'verified', receiptAmount, evidence };
  }
  return programSeen && vaultMoved ? { method: 'protocol_program', attribution: 'verified', receiptAmount: null, evidence } : none;
}

/** The legs a build makes, written with its transaction record. Never throws. */
export async function insertLegs(transactionId: number | string, plans: LegPlan[]): Promise<void> {
  for (const plan of plans) {
    const route = getRoute(plan.routeId);
    if (!route) continue;
    await pool!.query(
      `insert into transaction_legs (transaction_id, leg, protocol_id, route_id, token, asset_mint, amount, amount_source, receipt_mint,
         usd_value, price_source, price_at)
       values ($1, $2, $3, $4, $5, $6, $7, 'asked', $8, $9, $10, now())
       on conflict (transaction_id, leg) do nothing`,
      [
        transactionId,
        plan.leg,
        route.protocol,
        route.id,
        plan.token,
        TOKENS[plan.token as InputToken]?.mint ?? null,
        plan.amount,
        route.receipt?.mint ?? null,
        plan.usd,
        plan.usd != null ? 'jupiter' : null,
      ]
    );
  }
}

/** A transaction that failed, expired, mismatched or was never signed: none of its legs count */
export async function rejectLegs(transactionIds: (number | string)[]): Promise<void> {
  if (!transactionIds.length) return;
  await pool!.query(
    `update transaction_legs set attribution_status = 'rejected', method = null, updated_at = now()
     where transaction_id = any($1::bigint[]) and attribution_status <> 'rejected'`,
    [transactionIds.map(String)]
  );
}

/**
 * A landed, successful transaction: each leg judged from the chain. `verified` is the transaction's own verified
 * amount in its route's token (what left the wallet on a deposit, what reached it on a withdrawal).
 */
export async function settleLegs(
  transactionId: number | string,
  kind: string,
  tx: VersionedTransactionResponse,
  transfers: Transfer[],
  verified: number | null
): Promise<void> {
  const legs = (await pool!.query(`select * from transaction_legs where transaction_id = $1`, [transactionId])).rows;
  if (!legs.length) return;
  const calls = invocations(tx);
  const vaults = vaultBalances(tx);
  for (const leg of legs) {
    const route = getRoute(leg.route_id);
    if (!route) continue;
    const judged = judgeLeg(route, leg.leg, calls, transfers, vaults);
    // The chain's amount where the route's token itself moved the leg's way: a deposit's in, a withdrawal's out
    const chainAmount = (leg.leg === 'in' && (kind === 'deposit' || kind === 'split')) || (leg.leg === 'out' && kind === 'withdraw') ? verified : null;
    const asked = leg.amount != null ? Number(leg.amount) : null;
    const usd = leg.usd_value != null ? Number(leg.usd_value) : null;
    const amount = chainAmount ?? asked;
    const scaledUsd = chainAmount != null && asked && usd != null ? (chainAmount * usd) / asked : usd;
    await pool!.query(
      `update transaction_legs set method = $2, attribution_status = $3, evidence = $4, receipt_amount = $5, amount = $6,
         amount_source = $7, usd_value = $8, updated_at = now() where id = $1`,
      [leg.id, judged.method, judged.attribution, JSON.stringify(judged.evidence), judged.receiptAmount, amount, chainAmount != null ? 'chain' : 'asked', scaledUsd]
    );
  }
}

// ---------- Records from before the legs (14 Dec 2026 to the day they deployed) ----------

/**
 * Legs for transactions recorded before legs existed, from what the record holds: the amount asked and its USD. A
 * Reroute recorded as one 'move' is both legs, unless a 'move-out' from the same wallet left its source within the
 * hour before (a Reroute in steps), in which case its out leg is already there.
 */
async function addMissingLegs(): Promise<number> {
  const rows = (
    await pool!.query(
      `select t.* from transactions t
       where t.kind <> 'step' and not exists (select 1 from transaction_legs l where l.transaction_id = t.id)
       order by t.id limit 200`
    )
  ).rows;
  for (const row of rows) {
    const plans: LegPlan[] = [];
    const amount = Number(row.requested_amount);
    const usd = row.usd_value != null ? Number(row.usd_value) : null;
    if (row.kind === 'deposit' || row.kind === 'split') plans.push({ leg: 'in', routeId: row.route_id, token: row.token, amount, usd });
    if (row.kind === 'withdraw' || row.kind === 'move-out') plans.push({ leg: 'out', routeId: row.route_id, token: row.token, amount, usd });
    if (row.kind === 'move') {
      plans.push({ leg: 'in', routeId: row.route_id, token: row.token, amount, usd });
      if (row.from_route_id) {
        const stepped = (
          await pool!.query(
            `select 1 from transactions where kind = 'move-out' and route_id = $1 and wallet_id is not distinct from $2
               and created_at between $3::timestamptz - interval '1 hour' and $3::timestamptz`,
            [row.from_route_id, row.wallet_id, row.created_at]
          )
        ).rowCount;
        const from = getRoute(row.from_route_id);
        // Worth about what arrived when both routes take the same token; unknown across tokens
        const same = from && from.token === row.token;
        if (!stepped && from) plans.push({ leg: 'out', routeId: from.id, token: from.token, amount: same ? amount : null, usd: same ? usd : null });
      }
    }
    await insertLegs(row.id, plans);
  }
  await pool!.query(
    `update transaction_legs l set attribution_status = 'rejected', method = null, updated_at = now() from transactions t
     where t.id = l.transaction_id and t.status in ('failed', 'expired', 'mismatch', 'abandoned') and l.attribution_status <> 'rejected'`
  );
  return rows.length;
}

/**
 * Pending legs of transactions that landed: read from the chain and judged, a few at a time. Covers records from
 * before legs existed and any leg whose first judging failed.
 */
async function judgePending(
  read: (signature: string) => Promise<VersionedTransactionResponse | null>,
  transfersOf: (tx: VersionedTransactionResponse) => Transfer[]
): Promise<void> {
  const rows = (
    await pool!.query(
      `select distinct t.id, t.kind, t.signature, t.verified_amount from transactions t join transaction_legs l on l.transaction_id = t.id
       where l.attribution_status = 'pending' and t.status in ('confirmed', 'finalized') and t.signature is not null
       order by t.id limit 10`
    )
  ).rows;
  for (const row of rows) {
    try {
      const tx = await read(row.signature);
      if (!tx) continue;
      await settleLegs(row.id, row.kind, tx, transfersOf(tx), row.verified_amount != null ? Number(row.verified_amount) : null);
    } catch (error) {
      logger.info(`Legs not judged: ${error instanceof Error ? error.message : error}`);
    }
  }
}

export async function maintainLegs(
  read: (signature: string) => Promise<VersionedTransactionResponse | null>,
  transfersOf: (tx: VersionedTransactionResponse) => Transfer[]
): Promise<void> {
  try {
    await addMissingLegs();
    await judgePending(read, transfersOf);
  } catch (error) {
    logger.info(`Leg maintenance failed: ${error instanceof Error ? error.message : error}`);
  }
}
