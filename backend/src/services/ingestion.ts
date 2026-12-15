import { logger } from '../utils/logger';
import { CoinGeckoError } from './coingecko';
import { dbReady, pool } from './db';

/**
 * INGESTION RUNS: a log of every read the Solana activity page's data comes from (services/solana-activity.ts,
 * services/stake-geo.ts), for the admin's Data health. Each run records its job, when it ran, how many items it asked
 * for, received, added, updated and rejected, how it ended and why it failed. Counts and outcomes only: no provider
 * data, no key, no personal data. The last 200 stay in memory as well, so the admin sees them while the database is
 * away. Kept 30 days.
 */

export type RunStatus = 'ok' | 'partial' | 'failed' | 'skipped';
export type ErrorCategory = 'plan' | 'rate-limit' | 'provider' | 'network' | 'invalid' | 'config' | 'database';

export interface IngestionRun {
  job: string;
  provider: string;
  startedAt: number;
  finishedAt: number | null;
  status: RunStatus;
  requested: number;
  received: number;
  inserted: number;
  updated: number;
  rejected: number;
  calls: number;
  errorCategory: ErrorCategory | null;
  error: string | null;
  detail: Record<string, unknown>;
}

const KEEP_DAYS = 30;
const MEMORY = 200;
const recent: IngestionRun[] = [];
let lastPrune = 0;

/** What kind of failure an error is, for the admin and for backoff */
export function categorize(error: unknown): ErrorCategory {
  if (error instanceof CoinGeckoError) {
    if (error.status === 429) return 'rate-limit';
    if (error.status === 401 || error.status === 403) return 'plan';
    if (error.status === null) return 'network';
    if (error.status >= 500) return 'provider';
    return 'invalid';
  }
  const message = error instanceof Error ? error.message : String(error);
  if (/timeout|ECONN|ENOTFOUND|EAI_AGAIN|socket|network/i.test(message)) return 'network';
  return 'invalid';
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').slice(0, 300);

export class Run {
  readonly data: IngestionRun;
  constructor(job: string, provider: string) {
    this.data = {
      job,
      provider,
      startedAt: Date.now(),
      finishedAt: null,
      status: 'ok',
      requested: 0,
      received: 0,
      inserted: 0,
      updated: 0,
      rejected: 0,
      calls: 0,
      errorCategory: null,
      error: null,
      detail: {},
    };
  }

  /** A call that failed but let the run go on: the run ends partial unless nothing came back at all */
  fail(error: unknown): ErrorCategory {
    const category = categorize(error);
    this.data.errorCategory = category;
    this.data.error = errorText(error);
    return category;
  }

  async finish(status?: RunStatus): Promise<IngestionRun> {
    const run = this.data;
    run.finishedAt = Date.now();
    run.status = status ?? (run.error ? (run.received > 0 ? 'partial' : 'failed') : 'ok');
    recent.unshift({ ...run });
    recent.length = Math.min(recent.length, MEMORY);
    if (run.status === 'failed') logger.warn(`Ingestion ${run.job} failed: ${run.errorCategory} ${run.error ?? ''}`);
    await save(run);
    return run;
  }
}

async function save(run: IngestionRun): Promise<void> {
  if (!(await dbReady())) return;
  try {
    await pool!.query(
      `insert into ingestion_runs (job, provider, started_at, finished_at, status, requested, received, inserted, updated,
         rejected, calls, error_category, error, detail)
       values ($1, $2, to_timestamp($3 / 1000.0), to_timestamp($4 / 1000.0), $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        run.job,
        run.provider,
        run.startedAt,
        run.finishedAt,
        run.status,
        run.requested,
        run.received,
        run.inserted,
        run.updated,
        run.rejected,
        run.calls,
        run.errorCategory,
        run.error,
        JSON.stringify(run.detail),
      ]
    );
    if (Date.now() - lastPrune > 24 * 60 * 60 * 1000) {
      lastPrune = Date.now();
      await pool!.query(`delete from ingestion_runs where started_at < now() - make_interval(days => $1)`, [KEEP_DAYS]);
    }
  } catch (error: any) {
    logger.warn(`Couldn't record an ingestion run: ${error.message}`);
  }
}

/** The latest runs, newest first: from the database when it's there, else the ones kept in memory */
export async function recentRuns(limit = 100, job?: string): Promise<IngestionRun[]> {
  const take = Math.max(1, Math.min(500, limit));
  if (await dbReady()) {
    try {
      const { rows } = await pool!.query(
        `select job, provider, extract(epoch from started_at) * 1000 as started_at,
                extract(epoch from finished_at) * 1000 as finished_at, status, requested, received, inserted, updated,
                rejected, calls, error_category, error, detail
           from ingestion_runs
          where ($2::text is null or job = $2)
          order by started_at desc
          limit $1`,
        [take, job ?? null]
      );
      return rows.map((row) => ({
        job: row.job,
        provider: row.provider,
        startedAt: Number(row.started_at),
        finishedAt: row.finished_at === null ? null : Number(row.finished_at),
        status: row.status,
        requested: row.requested,
        received: row.received,
        inserted: row.inserted,
        updated: row.updated,
        rejected: row.rejected,
        calls: row.calls,
        errorCategory: row.error_category,
        error: row.error,
        detail: row.detail ?? {},
      }));
    } catch (error: any) {
      logger.warn(`Couldn't read ingestion runs: ${error.message}`);
    }
  }
  return recent.filter((run) => !job || run.job === job).slice(0, take);
}

/** The latest run of each job, kept in memory since the API started */
export function lastRuns(): Map<string, IngestionRun> {
  const out = new Map<string, IngestionRun>();
  for (const run of recent) if (!out.has(run.job)) out.set(run.job, run);
  return out;
}
