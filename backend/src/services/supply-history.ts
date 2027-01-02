/**
 * A token's supply at the end of each UTC day, for routes whose deposits are a token's whole supply (Perena's USD*:
 * every USD* is minted by Perena's vault on a deposit and burned on a withdrawal). The Safety Score's outflows read it
 * until Hermes's own history covers two weeks.
 *
 * Solana keeps no past state of an account, so the past is rebuilt once from the chain: today's supply, then every
 * transaction that touched the vault, newest first, each one's change in supply (the sum of every USD* balance's
 * change in it: a transfer nets to zero, a mint or a burn doesn't) undone in turn. About 600 transactions a day, so a
 * month is some 18,000 reads, done once through SOLANA_HISTORY_RPC_URL (Helius keeps full history). After that each
 * hour's reading of the supply is kept as that day's point.
 */
import axios from "axios";
import { dbReady, pool } from "./db";
import { logger } from "../utils/logger";

const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = 31;
// About 8 reads a second, under Helius's free plan's 10
const CONCURRENCY = Number(process.env.SUPPLY_HISTORY_READERS) || 3;
const PACE_MS = Number(process.env.SUPPLY_HISTORY_PACE_MS) || 350;

const rpcUrl = () =>
  process.env.SOLANA_HISTORY_RPC_URL ||
  process.env.SOLANA_RPC_URL ||
  "https://api.mainnet-beta.solana.com";

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      const response = await axios.post(
        rpcUrl(),
        { jsonrpc: "2.0", id: 1, method, params },
        { timeout: 30_000 },
      );
      if (response.data?.error)
        throw new Error(response.data.error.message ?? "RPC error");
      return response.data.result as T;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 1_000 * 2 ** attempt));
    }
  }
  throw lastError;
}

interface Signature {
  signature: string;
  slot: number;
  blockTime: number | null;
  err: unknown;
}

export interface SupplySource {
  routeId: string;
  mint: string;
  decimals: number;
  account: string; // every mint and burn of the token passes through it
}

/** The mint's supply now and the slot it was read at */
async function supplyNow(
  mint: string,
  decimals: number,
): Promise<{ supply: number; slot: number }> {
  const result = await rpc<{
    context: { slot: number };
    value: { data: [string, string] } | null;
  }>("getAccountInfo", [mint, { encoding: "base64", commitment: "confirmed" }]);
  if (!result?.value) throw new Error("mint not found");
  const data = Buffer.from(result.value.data[0], "base64");
  return {
    supply: Number(data.readBigUInt64LE(36)) / 10 ** decimals,
    slot: result.context.slot,
  };
}

/** The change in the token's supply one transaction made, in tokens */
async function supplyChange(signature: string, mint: string): Promise<number> {
  // A node that hasn't the transaction yet answers null: ask again, a little later, before giving up
  let transaction: any = null;
  for (let attempt = 0; attempt < 5 && !transaction?.meta; attempt += 1) {
    if (attempt > 0)
      await new Promise((resolve) => setTimeout(resolve, 2_000 * attempt));
    transaction = await rpc<any>("getTransaction", [
      signature,
      {
        encoding: "json",
        maxSupportedTransactionVersion: 1,
        commitment: "confirmed",
      },
    ]);
  }
  if (!transaction?.meta)
    throw new Error(`transaction ${signature.slice(0, 8)} not found`);
  const balances = (list: any[] | undefined) => {
    const map = new Map<number, number>();
    for (const entry of list ?? []) {
      if (entry.mint === mint)
        map.set(entry.accountIndex, Number(entry.uiTokenAmount?.amount ?? 0));
    }
    return map;
  };
  const pre = balances(transaction.meta.preTokenBalances);
  const post = balances(transaction.meta.postTokenBalances);
  let change = 0;
  for (const index of new Set([...pre.keys(), ...post.keys()]))
    change += (post.get(index) ?? 0) - (pre.get(index) ?? 0);
  return change;
}

/** Each UTC day's closing supply over the last month, oldest first, rebuilt from the chain */
export async function rebuildSupply(
  source: SupplySource,
  windowDays = WINDOW_DAYS,
): Promise<{ day: string; supply: number }[]> {
  const since = Date.now() - windowDays * DAY_MS;
  const now = await supplyNow(source.mint, source.decimals);

  const signatures: Signature[] = [];
  let before: string | undefined;
  for (let page = 0; page < 60; page += 1) {
    const batch = await rpc<Signature[]>("getSignaturesForAddress", [
      source.account,
      { limit: 1000, commitment: "confirmed", ...(before ? { before } : {}) },
    ]);
    if (!batch?.length) break;
    signatures.push(...batch);
    before = batch[batch.length - 1].signature;
    const oldest = batch[batch.length - 1].blockTime;
    if (batch.length < 1000 || (oldest !== null && oldest * 1000 < since))
      break;
  }
  // Only what landed by the slot the supply was read at, inside the window
  const landed = signatures.filter(
    (entry) =>
      !entry.err &&
      entry.blockTime !== null &&
      entry.slot <= now.slot &&
      entry.blockTime * 1000 >= since,
  );

  const changes = new Map<string, number>();
  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < landed.length) {
        const entry = landed[next++];
        changes.set(
          entry.signature,
          (await supplyChange(entry.signature, source.mint)) /
            10 ** source.decimals,
        );
        await new Promise((resolve) => setTimeout(resolve, PACE_MS));
      }
    }),
  );

  // Walk back from now: before each transaction the supply was what it is after it, less its change
  const days: { day: string; supply: number }[] = [];
  let supply = now.supply;
  let boundary = Math.floor(Date.now() / DAY_MS) * DAY_MS; // today's midnight: yesterday's close
  let index = 0;
  while (boundary >= since) {
    while (
      index < landed.length &&
      (landed[index].blockTime as number) * 1000 >= boundary
    ) {
      supply -= changes.get(landed[index].signature) ?? 0;
      index += 1;
    }
    days.push({
      day: new Date(boundary - DAY_MS).toISOString().slice(0, 10),
      supply,
    });
    boundary -= DAY_MS;
  }
  logger.info(
    `Supply history for ${source.routeId}: ${landed.length} transactions read, ${days.length} days`,
  );
  return days.reverse();
}

async function save(
  routeId: string,
  rows: { day: string; supply: number }[],
  source: string,
): Promise<void> {
  if (rows.length === 0) return;
  const values: unknown[] = [];
  const placeholders = rows.map((row, i) => {
    values.push(routeId, row.day, row.supply, source);
    return `($${i * 4 + 1}, $${i * 4 + 2}, $${i * 4 + 3}, $${i * 4 + 4})`;
  });
  await pool!.query(
    `insert into supply_history (route_id, day, supply, source) values ${placeholders.join(", ")}
     on conflict (route_id, day) do update set supply = excluded.supply, source = excluded.source`,
    values,
  );
}

/** Today's supply as today's point, kept up to date each hour */
export async function recordSupply(
  routeId: string,
  supply: number,
): Promise<void> {
  if (!(supply > 0) || !(await dbReady())) return;
  await save(
    routeId,
    [{ day: new Date().toISOString().slice(0, 10), supply }],
    "mint",
  ).catch(() => undefined);
}

/** The daily supply over the last 30 days, oldest first */
export async function supplySeries(
  routeId: string,
): Promise<{ day: string; supply: number }[] | null> {
  if (!(await dbReady())) return null;
  const result = await pool!.query(
    `select day::text as day, supply from supply_history where route_id = $1 and day >= (now() - interval '30 days')::date and source <> 'reading'
     order by day`,
    [routeId],
  );
  return result.rows.map((row) => ({
    day: row.day,
    supply: Number(row.supply),
  }));
}

const running = new Set<string>();

/**
 * How many days back a rebuild must go to fill every finished day missing from the last 29, 0 when none is missing
 */
export function daysToRebuild(kept: string[], now = Date.now()): number {
  const have = new Set(kept);
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  for (let age = 29; age >= 1; age -= 1)
    if (!have.has(new Date(today - age * DAY_MS).toISOString().slice(0, 10)))
      return age;
  return 0;
}

/** Rebuilds from the chain the finished days missing from the month. Runs in the background, one at a time per route. */
export async function backfillSupply(source: SupplySource): Promise<void> {
  if (running.has(source.routeId) || !(await dbReady())) return;
  // Every row marked "reading" (30 Dec 2026 to this fix) holds Hastra PRIME's supply, saved under USD* by mistake.
  // Readings are marked "mint" since, so this takes out only those, and the days they stood on are rebuilt below.
  const wrong = await pool!
    .query(
      `delete from supply_history where route_id = $1 and source = 'reading'`,
      [source.routeId],
    )
    .catch(() => null);
  if (wrong?.rowCount)
    logger.info(
      `Supply history for ${source.routeId}: ${wrong.rowCount} wrong days removed`,
    );
  const kept = await supplySeries(source.routeId);
  const window = daysToRebuild((kept ?? []).map((row) => row.day));
  if (window === 0) return;
  running.add(source.routeId);
  try {
    const rows = await rebuildSupply(source, window);
    // The rebuilt closes, without overwriting a day an hourly reading already kept
    const have = new Set((kept ?? []).map((row) => row.day));
    await save(
      source.routeId,
      rows.filter((row) => !have.has(row.day)),
      "chain",
    );
  } catch (error) {
    logger.warn(
      `Supply history for ${source.routeId} failed: ${error instanceof Error ? error.message : error}`,
    );
  } finally {
    running.delete(source.routeId);
  }
}
