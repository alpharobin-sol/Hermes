import { dbReady, pool } from './db';
import { solanaNetwork } from '../config/runtime';

/**
 * THE ANDROID APP'S TRANSACTIONS, FOR THE ADMIN
 * Every transaction Hermes built for Hermes for Android (transactions.source, from 27 Dec 2026): how many were signed,
 * landed or failed, why, on which routes, and the money in and out. Wallets marked internal or test are left out, and
 * so are the middle steps of a flow. Counts of refusals and stopped sends hold no wallet, so those can't leave
 * internal wallets out.
 *
 * Net flow is what the app's deposits put in less what its withdrawals took out, at the price when each was built. It
 * is not a balance: a deposit made in the app can be withdrawn on the website, and what a position earned isn't in it.
 */

export type FailedAt = 'refused' | 'sending' | 'chain';

export interface AndroidTransactions {
  on: boolean;
  since: string | null; // the first transaction recorded from the app
  totals: {
    built: number;
    signed: number;
    landed: number;
    failed: number; // failed on chain or never landed
    waiting: number;
    refused: number; // never built: Hermes refused, or the build or its test run failed
    stopped: number; // built, and stopped before anything reached the chain
    declined: number;
    successRate: number | null; // landed, of those that reached an end
    wallets: number;
  };
  days: { day: string; built: number; signed: number; landed: number; failed: number }[];
  money: { depositUsd: number; withdrawalUsd: number; rerouteUsd: number; netUsd: number };
  allTime: { depositUsd: number; withdrawalUsd: number; netUsd: number; wallets: number };
  tokens: { token: string; deposited: number; withdrawn: number; net: number; netUsd: number }[];
  reasons: { at: FailedAt; result: string; cause: string; reason: string; count: number }[];
  routes: { routeId: string; built: number; landed: number; failed: number; refused: number; stopped: number }[];
}

const OK = `('confirmed', 'finalized')`;
const LOST = `('failed', 'expired')`;
const IN = `('deposit', 'split')`;
const amount = 'coalesce(t.verified_amount, t.requested_amount)';
const dollars = 'coalesce(t.verified_usd, t.usd_value, 0)';
const FROM = `from transactions t left join wallets w on w.id = t.wallet_id
  where t.source = 'android' and t.network = $1 and t.kind <> 'step' and (t.wallet_id is null or w.class = 'user')`;
const usdIn = `coalesce(sum(${dollars}) filter (where t.kind in ${IN} and t.status in ${OK}), 0)::float8`;
const usdOut = `coalesce(sum(${dollars}) filter (where t.kind = 'withdraw' and t.status in ${OK}), 0)::float8`;

export async function androidTransactions(rangeDays: number): Promise<AndroidTransactions> {
  const empty: AndroidTransactions = {
    on: false,
    since: null,
    totals: { built: 0, signed: 0, landed: 0, failed: 0, waiting: 0, refused: 0, stopped: 0, declined: 0, successRate: null, wallets: 0 },
    days: [],
    money: { depositUsd: 0, withdrawalUsd: 0, rerouteUsd: 0, netUsd: 0 },
    allTime: { depositUsd: 0, withdrawalUsd: 0, netUsd: 0, wallets: 0 },
    tokens: [],
    reasons: [],
    routes: [],
  };
  if (!pool || !(await dbReady())) return empty;

  // Days are UTC, today included
  const from = new Date(Math.floor(Date.now() / 86_400_000) * 86_400_000 - (rangeDays - 1) * 86_400_000);
  const values = [solanaNetwork(), from];
  const range = `${FROM} and t.created_at >= $2`;
  const day = from.toISOString().slice(0, 10);
  const [all, totals, perDay, tokens, chain, routes, refused, ends] = await Promise.all([
    pool.query(
      `select min(t.created_at) as since, ${usdIn} as deposit_usd, ${usdOut} as withdrawal_usd,
              count(distinct t.wallet_id) filter (where t.status in ${OK})::int as wallets ${FROM}`,
      [values[0]]
    ),
    pool.query(
      `select count(*)::int as built, count(t.signature)::int as signed,
              count(*) filter (where t.status in ${OK})::int as landed, count(*) filter (where t.status in ${LOST})::int as failed,
              count(*) filter (where t.status in ('initiated', 'signature_received', 'verification_error'))::int as waiting,
              count(distinct t.wallet_id)::int as wallets, ${usdIn} as deposit_usd, ${usdOut} as withdrawal_usd,
              coalesce(sum(${dollars}) filter (where t.kind = 'move' and t.status in ${OK}), 0)::float8 as reroute_usd ${range}`,
      values
    ),
    pool.query(
      `select to_char(t.created_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as built, count(t.signature)::int as signed,
              count(*) filter (where t.status in ${OK})::int as landed, count(*) filter (where t.status in ${LOST})::int as failed
       ${range} group by 1`,
      values
    ),
    pool.query(
      `select t.token, coalesce(sum(${amount}) filter (where t.kind in ${IN}), 0)::float8 as deposited,
              coalesce(sum(${amount}) filter (where t.kind = 'withdraw'), 0)::float8 as withdrawn, ${usdIn} - ${usdOut} as net_usd
       ${range} and t.status in ${OK} and (t.kind in ${IN} or t.kind = 'withdraw') group by 1 order by 1`,
      values
    ),
    pool.query(
      `select t.status, coalesce(t.failure_reason, '') as reason, count(*)::int as count ${range} and t.status in ${LOST} group by 1, 2`,
      values
    ),
    pool.query(
      `select t.route_id, count(*)::int as built, count(*) filter (where t.status in ${OK})::int as landed,
              count(*) filter (where t.status in ${LOST})::int as failed ${range} group by 1`,
      values
    ),
    // Live quotes are left out: they run as an amount is typed, so their failures aren't transactions
    pool.query(
      `select route_id, stage, reason, sum(count)::int as count from usage_failures
       where source = 'android' and kind <> 'quote' and day >= $1::date group by 1, 2, 3`,
      [day]
    ),
    // How a send ended, when it never reached the chain. What landed, failed there or went missing comes from the records.
    pool.query(
      `select route_id, result, cause, reason, sum(count)::int as count from send_outcomes
       where source = 'android' and step = 'end' and result not in ('landed', 'failed', 'not-landed') and day >= $1::date group by 1, 2, 3, 4`,
      [day]
    ),
  ]);

  const byRoute = new Map<string, AndroidTransactions['routes'][number]>();
  const route = (id: string) => {
    const found = byRoute.get(id) ?? { routeId: id, built: 0, landed: 0, failed: 0, refused: 0, stopped: 0 };
    byRoute.set(id, found);
    return found;
  };
  for (const row of routes.rows) Object.assign(route(row.route_id), { built: row.built, landed: row.landed, failed: row.failed });

  const reasons = new Map<string, AndroidTransactions['reasons'][number]>();
  const why = (at: FailedAt, result: string, cause: string, reason: string, count: number) => {
    const key = [at, result, cause, reason].join('|');
    const found = reasons.get(key);
    if (found) found.count += count;
    else reasons.set(key, { at, result, cause, reason, count });
  };
  for (const row of chain.rows) why('chain', row.status, '', row.reason, row.count);
  let refusals = 0;
  for (const row of refused.rows) {
    refusals += row.count;
    route(row.route_id).refused += row.count;
    why('refused', row.stage, '', row.reason, row.count);
  }
  let stopped = 0;
  let declined = 0;
  for (const row of ends.rows) {
    if (row.result === 'declined') {
      declined += row.count;
      continue;
    }
    stopped += row.count;
    route(row.route_id).stopped += row.count;
    why('sending', row.result, row.cause, row.reason, row.count);
  }

  const counted = new Map(perDay.rows.map((row) => [row.day as string, row]));
  const t = totals.rows[0];
  const a = all.rows[0];
  const lost = (r: AndroidTransactions['routes'][number]) => r.failed + r.refused + r.stopped;
  return {
    on: true,
    since: a.since ? new Date(a.since).toISOString() : null,
    totals: {
      built: t.built,
      signed: t.signed,
      landed: t.landed,
      failed: t.failed,
      waiting: t.waiting,
      refused: refusals,
      stopped,
      declined,
      successRate: t.landed + t.failed > 0 ? t.landed / (t.landed + t.failed) : null,
      wallets: t.wallets,
    },
    days: Array.from({ length: rangeDays }, (_, i) => {
      const key = new Date(from.getTime() + i * 86_400_000).toISOString().slice(0, 10);
      const row = counted.get(key);
      return { day: key, built: row?.built ?? 0, signed: row?.signed ?? 0, landed: row?.landed ?? 0, failed: row?.failed ?? 0 };
    }),
    money: { depositUsd: t.deposit_usd, withdrawalUsd: t.withdrawal_usd, rerouteUsd: t.reroute_usd, netUsd: t.deposit_usd - t.withdrawal_usd },
    allTime: { depositUsd: a.deposit_usd, withdrawalUsd: a.withdrawal_usd, netUsd: a.deposit_usd - a.withdrawal_usd, wallets: a.wallets },
    tokens: tokens.rows.map((row) => ({
      token: row.token,
      deposited: row.deposited,
      withdrawn: row.withdrawn,
      net: row.deposited - row.withdrawn,
      netUsd: row.net_usd,
    })),
    reasons: [...reasons.values()].sort((x, y) => y.count - x.count).slice(0, 15),
    routes: [...byRoute.values()].filter((r) => lost(r) > 0).sort((x, y) => lost(y) - lost(x)).slice(0, 12),
  };
}
