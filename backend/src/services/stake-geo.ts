import { createGunzip } from 'node:zlib';
import { Readable } from 'node:stream';
import { createInterface } from 'node:readline';
import { logger } from '../utils/logger';
import { HERMES_ROUTES, RouteConfig } from '../registry/routes';
import { cached } from './cache';
import { Run } from './ingestion';
import { hasValidatorList, routeValidatorStakes } from './safety';

/**
 * STAKE GEOGRAPHY (15 Dec 2026, the Solana activity page's globe): where Solana's staked SOL runs, by country, and where
 * a Hermes staking route's own stake runs.
 *
 * - Stake: every vote account's active stake, from Solana's own validator list (getVoteAccounts).
 * - Where: each validator's node publishes a public network address for gossip (getClusterNodes). That address is matched
 *   to a country with DB-IP's IP to Country Lite database (CC BY 4.0, a monthly file from db-ip.com, credited wherever a
 *   result shows). It is where the server is hosted, not who runs it.
 * - Nobody else is located: no visitor, wallet or user. The addresses are public infrastructure, read in memory and never
 *   stored or served; only country totals leave this file.
 * - A route: the stake its pool holds with each validator (services/safety.ts reads the list for the Safety Score), placed
 *   the same way. Only SPL stake pools and Marinade have a list to read.
 */

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const LAMPORTS = 1e9;
const RPC = () => process.env.SOLANA_STAKE_RPC_URL || 'https://api.mainnet-beta.solana.com';

// ---- DB-IP's country table: IPv4 ranges, sorted, in typed arrays (about 3.7 MB) ----

interface CountryTable {
  starts: Uint32Array;
  ends: Uint32Array;
  codes: Uint16Array;
  names: string[]; // country codes, indexed by `codes`
  month: string; // YYYY-MM of the file
  rows: number;
}

export function ipv4(value: string): number | null {
  const parts = value.split('.');
  if (parts.length !== 4) return null;
  let out = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const byte = Number(part);
    if (byte > 255) return null;
    out = out * 256 + byte;
  }
  return out;
}

/** Parses DB-IP's CSV lines (start,end,country), IPv4 only, sorted by start */
export async function parseCountryCsv(lines: AsyncIterable<string>, month: string): Promise<CountryTable> {
  const starts: number[] = [];
  const ends: number[] = [];
  const codes: number[] = [];
  const index = new Map<string, number>();
  const names: string[] = [];
  for await (const line of lines) {
    const [first, last, code] = line.split(',');
    if (!first || !last || !code || first.includes(':')) continue;
    const start = ipv4(first);
    const end = ipv4(last);
    const country = code.trim().toUpperCase();
    if (start === null || end === null || end < start || !/^[A-Z]{2}$/.test(country)) continue;
    if (!index.has(country)) {
      index.set(country, names.length);
      names.push(country);
    }
    starts.push(start);
    ends.push(end);
    codes.push(index.get(country)!);
  }
  // DB-IP ships the file sorted; sorted again in case, so the search holds
  const order = starts.map((_, i) => i).sort((a, b) => starts[a] - starts[b]);
  return {
    starts: Uint32Array.from(order.map((i) => starts[i])),
    ends: Uint32Array.from(order.map((i) => ends[i])),
    codes: Uint16Array.from(order.map((i) => codes[i])),
    names,
    month,
    rows: order.length,
  };
}

export function countryOf(table: CountryTable, ip: string): string | null {
  const value = ipv4(ip);
  if (value === null) return null;
  let lo = 0;
  let hi = table.starts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (table.starts[mid] <= value) lo = mid + 1;
    else hi = mid - 1;
  }
  if (hi < 0 || value > table.ends[hi]) return null;
  const code = table.names[table.codes[hi]];
  // DB-IP marks unassigned and reserved space ZZ
  return code === 'ZZ' ? null : code;
}

const monthOf = (at: number) => new Date(at).toISOString().slice(0, 7);

async function downloadTable(): Promise<CountryTable> {
  const run = new Run('countries', 'db-ip');
  const now = Date.now();
  // This month's file, else last month's (a new month's file lands a day or two in)
  const today = new Date(now);
  const months = [monthOf(now), monthOf(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 15))];
  const override = process.env.DBIP_COUNTRY_URL?.trim();
  for (const month of override ? ['custom'] : months) {
    const url = override || `https://download.db-ip.com/free/dbip-country-lite-${month}.csv.gz`;
    run.data.requested++;
    run.data.calls++;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      if (!response.ok || !response.body) throw new Error(`DB-IP ${month}: ${response.status}`);
      const stream = Readable.fromWeb(response.body as any).pipe(createGunzip());
      const table = await parseCountryCsv(createInterface({ input: stream, crlfDelay: Infinity }), month === 'custom' ? monthOf(now) : month);
      if (table.rows < 100_000) throw new Error(`DB-IP ${month}: only ${table.rows} IPv4 ranges`);
      run.data.received = table.rows;
      run.data.detail = { month: table.month, countries: table.names.length };
      await run.finish();
      logger.info(`Stake geography: DB-IP ${table.month}, ${table.rows} IPv4 ranges`);
      return table;
    } catch (error) {
      run.fail(error);
    }
  }
  await run.finish('failed');
  throw new Error(run.data.error ?? 'DB-IP unavailable');
}

const countryTable = cached('DB-IP country table', downloadTable, { ttlMs: 30 * DAY_MS, maxStaleMs: 60 * DAY_MS, retryAfterMs: HOUR_MS });

// ---- Solana's validators ----

interface Validator {
  vote: string;
  identity: string;
  lamports: number;
  delinquent: boolean;
  ip: string | null; // the node's gossip address, IPv4 only
}

interface Network {
  validators: Map<string, Validator>; // by vote account
  epoch: number | null;
  readAt: number;
}

async function rpc<T>(method: string, params: unknown[] = []): Promise<T> {
  const response = await fetch(RPC(), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`${method}: ${response.status}`);
  const body = (await response.json()) as { result?: T; error?: { message?: string } };
  if (body.error || body.result === undefined) throw new Error(`${method}: ${body.error?.message ?? 'no result'}`);
  return body.result;
}

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

async function readNetwork(): Promise<Network> {
  const run = new Run('validators', 'solana');
  try {
    run.data.calls = 2;
    run.data.requested = 2;
    const [votes, nodes] = await Promise.all([
      rpc<{ current: any[]; delinquent: any[] }>('getVoteAccounts', [{ commitment: 'confirmed' }]),
      rpc<any[]>('getClusterNodes'),
    ]);
    const gossip = new Map<string, string>();
    for (const node of Array.isArray(nodes) ? nodes : []) {
      if (typeof node?.pubkey !== 'string' || typeof node?.gossip !== 'string') continue;
      const ip = node.gossip.replace(/:\d+$/, '');
      if (ipv4(ip) !== null) gossip.set(node.pubkey, ip);
    }
    const validators = new Map<string, Validator>();
    let epoch: number | null = null;
    let rejected = 0;
    for (const [list, delinquent] of [
      [votes?.current ?? [], false],
      [votes?.delinquent ?? [], true],
    ] as const) {
      for (const v of list) {
        const lamports = Number(v?.activatedStake);
        if (!BASE58.test(v?.votePubkey ?? '') || !BASE58.test(v?.nodePubkey ?? '') || !Number.isFinite(lamports) || lamports < 0) {
          rejected++;
          continue;
        }
        const credits = Array.isArray(v.epochCredits) ? v.epochCredits : [];
        const last = credits[credits.length - 1];
        if (Array.isArray(last) && Number.isInteger(last[0])) epoch = Math.max(epoch ?? 0, last[0]);
        validators.set(v.votePubkey, { vote: v.votePubkey, identity: v.nodePubkey, lamports, delinquent, ip: gossip.get(v.nodePubkey) ?? null });
      }
    }
    if (!validators.size) throw new Error('no vote accounts');
    run.data.received = validators.size;
    run.data.rejected = rejected;
    run.data.detail = { nodes: gossip.size, epoch };
    await run.finish();
    return { validators, epoch, readAt: Date.now() };
  } catch (error) {
    run.fail(error);
    await run.finish('failed');
    throw error;
  }
}

const network = cached('Solana validators', readNetwork, { ttlMs: HOUR_MS, maxStaleMs: 12 * HOUR_MS, retryAfterMs: 10 * 60 * 1000 });

// ---- By country ----

export interface CountryStake {
  code: string; // ISO 3166-1 alpha-2
  stakeSol: number;
  share: number; // of the stake placed in a country
  validators: number;
  rank: number;
}

export interface StakeGeography {
  scope: 'solana' | 'route';
  route: { id: string; name: string } | null;
  epoch: number | null;
  readAt: number;
  totalStakeSol: number;
  validators: number;
  located: { stakeSol: number; share: number; validators: number };
  unlocated: { stakeSol: number; share: number; validators: number };
  countries: CountryStake[];
  concentration: { top1Share: number | null; top3Share: number | null; hhi: number | null };
  countryData: { name: string; month: string; license: string; url: string };
}

/** Totals by country from (country, lamports) pairs. Pure, for the tests. */
export function byCountry(entries: { country: string | null; lamports: number }[]) {
  let total = 0;
  let unlocatedLamports = 0;
  let unlocatedCount = 0;
  const countries = new Map<string, { lamports: number; validators: number }>();
  for (const entry of entries) {
    if (!(entry.lamports > 0)) continue;
    total += entry.lamports;
    if (!entry.country) {
      unlocatedLamports += entry.lamports;
      unlocatedCount++;
      continue;
    }
    const row = countries.get(entry.country) ?? { lamports: 0, validators: 0 };
    row.lamports += entry.lamports;
    row.validators++;
    countries.set(entry.country, row);
  }
  const located = total - unlocatedLamports;
  const rows: CountryStake[] = [...countries]
    .map(([code, row]) => ({ code, stakeSol: row.lamports / LAMPORTS, share: located > 0 ? row.lamports / located : 0, validators: row.validators, rank: 0 }))
    .sort((a, b) => b.stakeSol - a.stakeSol)
    .map((row, i) => ({ ...row, rank: i + 1 }));
  const shares = rows.map((row) => row.share);
  return {
    totalStakeSol: total / LAMPORTS,
    validators: entries.filter((e) => e.lamports > 0).length,
    located: { stakeSol: located / LAMPORTS, share: total > 0 ? located / total : 0, validators: rows.reduce((sum, row) => sum + row.validators, 0) },
    unlocated: { stakeSol: unlocatedLamports / LAMPORTS, share: total > 0 ? unlocatedLamports / total : 0, validators: unlocatedCount },
    countries: rows,
    concentration: {
      top1Share: rows.length ? shares[0] : null,
      top3Share: rows.length ? shares.slice(0, 3).reduce((sum, value) => sum + value, 0) : null,
      hhi: rows.length ? Math.round(shares.reduce((sum, value) => sum + value * value, 0) * 10_000) : null,
    },
  };
}

const credit = (month: string) => ({ name: 'IP Geolocation by DB-IP', month, license: 'CC BY 4.0', url: 'https://db-ip.com' });

/** Where all of Solana's stake runs. Null while the validators or the country table can't be read. */
export async function solanaStakeGeography(): Promise<StakeGeography | null> {
  const [net, table] = await Promise.all([network.get(), countryTable.get()]);
  if (!net || !table) return null;
  const totals = byCountry([...net.validators.values()].map((v) => ({ country: v.ip ? countryOf(table, v.ip) : null, lamports: v.lamports })));
  return { scope: 'solana', route: null, epoch: net.epoch, readAt: net.readAt, ...totals, countryData: credit(table.month) };
}

export const routeHasStakeMap = (route: RouteConfig) => hasValidatorList(route);

/** Where a staking route's own stake runs. 'not-applicable' for a route without its own validator list. */
export async function routeStakeGeography(routeId: string): Promise<StakeGeography | null | 'not-applicable'> {
  const route = HERMES_ROUTES.find((r) => r.id === routeId);
  if (!route || !hasValidatorList(route)) return 'not-applicable';
  const [net, table, stakes] = await Promise.all([network.get(), countryTable.get(), routeValidatorStakes(route)!.get()]);
  if (!net || !table || !stakes) return null;
  const entries = [...stakes].map(([vote, lamports]) => {
    const validator = net.validators.get(vote);
    return { country: validator?.ip ? countryOf(table, validator.ip) : null, lamports };
  });
  const totals = byCountry(entries);
  return { scope: 'route', route: { id: route.id, name: route.name }, epoch: net.epoch, readAt: net.readAt, ...totals, countryData: credit(table.month) };
}

/** Warm both reads at start, so the first visitor doesn't wait on a 4.5 MB download */
export function warmStakeGeography(): void {
  void network.get();
  void countryTable.get();
}
