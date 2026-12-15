import { Connection, EpochSchedule } from '@solana/web3.js';
import { logger } from '../utils/logger';
import { dbReady, pool } from './db';

/**
 * WHEN EACH EPOCH BEGAN
 * An epoch begins with its first block, and that block's time is when it began. Hermes reads it once from an RPC that
 * keeps old blocks (Solana's public RPC; the usual one forgets blocks after about a day) and keeps it in its own
 * database, since a start never changes. Each epoch's APY is then measured over how long that epoch really lasted, not
 * over the length the network's speed today suggests: on 14 Dec 2026 the network ran 26.0-hour epochs while epoch 1113
 * had taken 25.8 hours, which read JitoSOL 0.04 points low.
 */

const HISTORY_RPC = 'https://api.mainnet-beta.solana.com';
const CALL_TIMEOUT_MS = 6000;
const RETRY_MS = 60 * 1000;

const known = new Map<number, number>(); // epoch -> ms
const reading = new Map<number, Promise<number | null>>();
const failedAt = new Map<number, number>();
const slowUntil = new Map<Connection, number>(); // an RPC that timed out is skipped for a minute
let loaded: Promise<void> | null = null;
let schedule: EpochSchedule | null = null;
let rpcs: Connection[] | null = null;

const withTimeout = <T>(promise: Promise<T>): Promise<T> =>
  Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timed out')), CALL_TIMEOUT_MS).unref()),
  ]);

// Solana's public RPC keeps old blocks; the history RPC (Helius) is the fallback, then the usual one for recent epochs
function connections(fallback: Connection): Connection[] {
  if (!rpcs) {
    const urls = [process.env.SOLANA_EPOCH_RPC_URL, HISTORY_RPC, process.env.SOLANA_HISTORY_RPC_URL].filter(
      (url): url is string => Boolean(url)
    );
    rpcs = [...new Set(urls)].map((url) => new Connection(url, 'confirmed'));
  }
  return [...rpcs, fallback];
}

// Starts Hermes already recorded, read once
function loadRecorded(): Promise<void> {
  loaded ??= (async () => {
    if (!(await dbReady())) {
      loaded = null; // the database may come back: read it again next time
      return;
    }
    try {
      const result = await pool!.query('select epoch, started_at from epoch_starts');
      for (const row of result.rows) known.set(Number(row.epoch), new Date(row.started_at).getTime());
    } catch (error) {
      loaded = null;
      logger.warn(`Could not read epoch starts: ${error instanceof Error ? error.message : error}`);
    }
  })();
  return loaded;
}

async function epochSchedule(conns: Connection[]): Promise<EpochSchedule> {
  if (schedule) return schedule;
  for (const conn of conns) {
    try {
      schedule = await withTimeout(conn.getEpochSchedule());
      return schedule;
    } catch {
      // the next RPC
    }
  }
  throw new Error('no epoch schedule');
}

// The time of the epoch's first block. Null when no RPC has it (an epoch not begun yet, or every RPC down).
async function readStart(epoch: number, conns: Connection[]): Promise<number | null> {
  const first = (await epochSchedule(conns)).getFirstSlotInEpoch(epoch);
  for (const conn of conns) {
    if ((slowUntil.get(conn) ?? 0) > Date.now()) continue;
    try {
      // The first slots can be skipped: the first block within 100 slots is the epoch's first
      const blocks = await withTimeout(conn.getBlocks(first, first + 100));
      if (blocks.length === 0) continue;
      const time = await withTimeout(conn.getBlockTime(blocks[0]));
      if (time) return time * 1000;
    } catch (error) {
      // This RPC may not keep the block: the next one
      if (error instanceof Error && error.message === 'timed out') slowUntil.set(conn, Date.now() + RETRY_MS);
    }
  }
  return null;
}

function startOf(epoch: number, conns: Connection[]): Promise<number | null> {
  let pending = reading.get(epoch);
  if (!pending) {
    pending = readStart(epoch, conns)
      .catch(() => null)
      .then(async (at) => {
        if (at === null) {
          failedAt.set(epoch, Date.now());
          return null;
        }
        known.set(epoch, at);
        if (await dbReady()) {
          await pool!
            .query('insert into epoch_starts (epoch, started_at) values ($1, $2) on conflict do nothing', [epoch, new Date(at)])
            .catch((error) => logger.warn(`Could not record epoch start: ${error.message}`));
        }
        return at;
      })
      .finally(() => reading.delete(epoch));
    reading.set(epoch, pending);
  }
  return pending;
}

/**
 * When each of these epochs began, in ms. Epochs no RPC could read are left out, and tried again after a minute.
 */
export async function epochStarts(epochs: number[], fallback: Connection): Promise<Map<number, number>> {
  await loadRecorded();
  const conns = connections(fallback);
  // One at a time: Solana's public RPC limits calls per second
  for (const epoch of [...new Set(epochs)].sort((a, b) => a - b)) {
    if (known.has(epoch) || Date.now() - (failedAt.get(epoch) ?? 0) < RETRY_MS) continue;
    await startOf(epoch, conns);
  }
  const starts = new Map<number, number>();
  for (const epoch of epochs) {
    const at = known.get(epoch);
    if (at !== undefined) starts.set(epoch, at);
  }
  return starts;
}
