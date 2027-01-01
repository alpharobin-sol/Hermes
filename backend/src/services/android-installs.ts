import { createHmac } from 'crypto';
import type { Request } from 'express';
import { logger } from '../utils/logger';
import { callerOf } from './api-callers';
import { dbReady, pool } from './db';
import { markPhone, sketchDays } from './wallets';

/**
 * ANDROID INSTALLS
 * How many phones have Hermes for Android, for the admin's Android app page (24 Dec 2026, owner's ask: "Start tracking
 * our downloads on the seeker"). Solana Mobile's portal shows a publisher reviews, not downloads, and has no API for
 * them, so Hermes counts for itself, three ways:
 *
 * - Installs, exact, from 1.0.3: each time the app opens, expo-updates asks hermesagg.xyz/android/updates for a newer
 *   build with a random id made on the phone at the first open (EAS-Client-ID, gone when the app is uninstalled). The
 *   site passes the id and the version here, and only a keyed hash of the id is kept. A download never opened isn't
 *   counted, a reinstall counts again, and a phone that moves up from 1.0.2 counts when 1.0.3 first opens.
 * - Phones a day, estimated, every version: the app's calls to the API, told apart by network address and client in a
 *   sketch that keeps neither (services/wallets.ts). A phone on two networks counts twice, phones sharing one once.
 * - The APK's downloads on GitHub, which GitHub counts. These are not the store's.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const VERSION = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const KEEP_DAYS = 400;
// Anyone can call the endpoint, so a flood of made-up ids stops here (new installs in a UTC day)
const MAX_NEW_A_DAY = 5000;
const MAX_WAITING = 5000;

function installKey(): Buffer | null {
  const secret = process.env.ADMIN_SECRET || '';
  return secret.length < 32 ? null : createHmac('sha256', secret).update('hermes android install v1').digest();
}

const waiting = new Map<string, { version: string; at: Date }>();

/** The app opened on a phone. False for anything that isn't an install id and a version. Never waits. */
export function noteInstall(id: unknown, version: unknown): boolean {
  if (typeof id !== 'string' || typeof version !== 'string') return false;
  const clean = id.toLowerCase();
  if (!UUID.test(clean) || !VERSION.test(version)) return false;
  const key = installKey();
  if (!key || !pool) return true;
  const hash = createHmac('sha256', key).update(clean).digest('hex');
  if (waiting.size < MAX_WAITING || waiting.has(hash)) waiting.set(hash, { version, at: new Date() });
  return true;
}

/** A call from the Android app (React Native's OkHttp), into the day's count of phones. */
export function notePhone(req: Request): void {
  const agent = req.headers['user-agent'];
  if (typeof agent === 'string' && /^okhttp\//i.test(agent)) markPhone(callerOf(req));
}

let writing: Promise<void> | null = null;
let lastPrune = 0;

/** Write the opens since the last minute. A failed write keeps them for the next. */
export function flushInstalls(): Promise<void> {
  if (!writing) writing = write().finally(() => (writing = null));
  return writing;
}

async function write(): Promise<void> {
  if (!pool || !(await dbReady())) return;
  if (waiting.size > 0) {
    const batch = [...waiting.entries()];
    waiting.clear();
    try {
      const values = [batch.map(([hash]) => hash), batch.map(([, o]) => o.version), batch.map(([, o]) => o.at)];
      const known = await pool.query(
        `update android_installs i set version = o.version, last_seen = greatest(i.last_seen, o.at)
         from unnest($1::text[], $2::text[], $3::timestamptz[]) as o(id, version, at) where i.id = o.id returning i.id`,
        values
      );
      if (known.rows.length < batch.length) {
        const added = await pool.query(
          `insert into android_installs (id, first_version, version, first_seen, last_seen)
           select o.id, o.version, o.version, o.at, o.at
           from unnest($1::text[], $2::text[], $3::timestamptz[]) as o(id, version, at)
           where not exists (select 1 from android_installs i where i.id = o.id)
           limit greatest(0, $4 - (select count(*) from android_installs where first_seen >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'))
           on conflict (id) do nothing returning id`,
          [...values, MAX_NEW_A_DAY]
        );
        const over = batch.length - known.rows.length - added.rows.length;
        if (over > 0) logger.warn(`Android installs: ${over} not counted, over ${MAX_NEW_A_DAY} new in a day`);
      }
    } catch (error) {
      for (const [hash, open] of batch) if (!waiting.has(hash)) waiting.set(hash, open);
      logger.warn(`Android installs not written: ${error instanceof Error ? error.message : error}`);
      return;
    }
  }
  if (Date.now() - lastPrune > 24 * 60 * 60 * 1000) {
    lastPrune = Date.now();
    await pool.query(`delete from android_installs where last_seen < now() - make_interval(days => $1::int)`, [KEEP_DAYS]).catch(() => undefined);
  }
}

// ---------- GitHub's own count of the APK's downloads ----------

export interface ApkDownloads {
  version: string;
  downloads: number;
  publishedAt: string;
}

let github: { at: number; value: ApkDownloads[] | null } = { at: 0, value: null };

/** Each release's APK and its downloads. The updates' pre-releases hold no APK, so they never count. */
export function apkDownloads(releases: unknown): ApkDownloads[] {
  if (!Array.isArray(releases)) return [];
  return releases.flatMap((release) => {
    const version = /^hermes-android-v(\d+\.\d+\.\d+)$/.exec(String(release?.tag_name))?.[1];
    if (!version || !Array.isArray(release.assets)) return [];
    const apks = release.assets.filter((asset: { name?: unknown }) => String(asset?.name).endsWith('.apk'));
    const downloads = apks.reduce((sum: number, asset: { download_count?: unknown }) => sum + (Number(asset.download_count) || 0), 0);
    return apks.length ? [{ version, downloads, publishedAt: String(release.published_at) }] : [];
  });
}

const APK_REPOS = ['alpharobin-sol/hermes-android', 'alpharobin-sol/Hermes'];

/** One row per version, the downloads of its copies added up, published at the earliest copy's time */
export function mergeDownloads(rows: ApkDownloads[]): ApkDownloads[] {
  const byVersion = new Map<string, ApkDownloads>();
  for (const row of rows) {
    const seen = byVersion.get(row.version);
    if (!seen) byVersion.set(row.version, { ...row });
    else {
      seen.downloads += row.downloads;
      if (row.publishedAt < seen.publishedAt) seen.publishedAt = row.publishedAt;
    }
  }
  return [...byVersion.values()];
}

async function githubDownloads(): Promise<ApkDownloads[] | null> {
  // An hour once read, five minutes after a failure (GitHub allows 60 keyless reads an hour per address)
  if (Date.now() - github.at < (github.value ? 60 : 5) * 60_000) return github.value;
  github.at = Date.now();
  try {
    // The APKs moved to their own repository (30 Dec 2026); downloads before the move stay counted on Hermes's
    const lists = await Promise.all(
      APK_REPOS.map(async (repo) => {
        const res = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=100`, {
          headers: { accept: 'application/vnd.github+json', 'user-agent': 'hermes-api' },
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${repo}`);
        return apkDownloads(await res.json());
      }),
    );
    github.value = mergeDownloads(lists.flat());
  } catch (error) {
    github.value = null;
    logger.info(`APK downloads not read: ${error instanceof Error ? error.message : error}`);
  }
  return github.value;
}

// ---------- Reading, for the admin ----------

export interface AndroidStats {
  on: boolean; // false while ADMIN_SECRET or the database is missing
  since: string | null; // the first install counted
  installs: { total: number; today: number; range: number; active7: number; active30: number };
  versions: { version: string; installs: number; active30: number }[];
  days: { day: string; installs: number; phones: number }[];
  phonesToday: number;
  github: ApkDownloads[] | null; // null when GitHub didn't answer
}

export async function androidStats(rangeDays: number): Promise<AndroidStats> {
  const apks = await githubDownloads();
  if (!installKey() || !pool || !(await dbReady())) {
    return {
      on: false,
      since: null,
      installs: { total: 0, today: 0, range: 0, active7: 0, active30: 0 },
      versions: [],
      days: [],
      phonesToday: 0,
      github: apks,
    };
  }
  await flushInstalls();
  const [totals, versions, perDay, phones] = await Promise.all([
    pool.query(
      `select count(*)::int as total, min(first_seen) as since,
              count(*) filter (where last_seen >= now() - interval '7 days')::int as active7,
              count(*) filter (where last_seen >= now() - interval '30 days')::int as active30
       from android_installs`
    ),
    pool.query(
      `select version, count(*)::int as installs, count(*) filter (where last_seen >= now() - interval '30 days')::int as active30
       from android_installs group by version order by string_to_array(version, '.')::int[] desc`
    ),
    pool.query(
      `select to_char(first_seen at time zone 'utc', 'YYYY-MM-DD') as day, count(*)::int as installs
       from android_installs where first_seen >= now() - make_interval(days => $1::int) group by 1`,
      [rangeDays + 1]
    ),
    sketchDays('phone', rangeDays),
  ]);
  const installsOn = new Map<string, number>(perDay.rows.map((row) => [row.day, row.installs]));
  const days = phones.map(({ day, count }) => ({ day, installs: installsOn.get(day) ?? 0, phones: count }));
  const row = totals.rows[0];
  const last = days[days.length - 1];
  return {
    on: true,
    since: row.since ? new Date(row.since).toISOString() : null,
    installs: {
      total: row.total,
      today: last?.installs ?? 0,
      range: days.reduce((sum, d) => sum + d.installs, 0),
      active7: row.active7,
      active30: row.active30,
    },
    versions: versions.rows,
    days,
    phonesToday: last?.phones ?? 0,
    github: apks,
  };
}
