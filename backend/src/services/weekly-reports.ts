import { logger } from '../utils/logger';
import { HERMES_ROUTES } from '../registry/routes';
import { routeHistory } from './history';
import { dbReady, pool } from './db';

/**
 * THE WEEKLY REPORT'S ARCHIVE (/reports). Each finished week, Monday to Sunday UTC, is worked out from Hermes's own
 * rate history (one point a day per route, each the median of its day) and saved once, the first hour after it ends.
 * Saved weeks never change, so a week stays on the site after the history's 90 days run past it. Weeks the history
 * still covers but the archive lacks (before it began) are saved on the first pass.
 * Per route: the week's average APY, the week before's (for the move), the median of its daily Safety Scores (each
 * day's lowest), its deposits at the week's last reading, and how many days it had readings (at least 4).
 */

const DAY = 24 * 60 * 60 * 1000;
const MIN_DAYS = 4;
const CHECK_MS = 60 * 60 * 1000;

export interface ReportRow {
  id: string;
  name: string;
  token: string;
  category: string;
  receipt: string | null;
  apy: number;
  prevApy: number | null;
  score: number | null;
  deposits: number | null;
  days: number;
}

export interface WeekReport {
  start: string;
  end: string;
  rows: ReportRow[];
}

const day = (t: number) => new Date(t).toISOString().slice(0, 10);

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

export function mondayOf(t: number): number {
  const d = new Date(t);
  const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return midnight - ((d.getUTCDay() + 6) % 7) * DAY;
}

let lastCheck = 0;

// Saves every finished week the history covers that the archive lacks. Runs at most once an hour.
export async function saveWeeklyReports(now = Date.now()): Promise<void> {
  if (now - lastCheck < CHECK_MS || !(await dbReady())) return;
  lastCheck = now;
  try {
    const saved = new Set(
      (await pool!.query(`select to_char(week_start, 'YYYY-MM-DD') as start from weekly_reports`)).rows.map((r) => r.start as string)
    );
    const thisMonday = mondayOf(now);
    // The history keeps 90 days, so the oldest week it can fill whole starts 12 weeks back
    const wanted: number[] = [];
    for (let start = thisMonday - 7 * DAY; start > thisMonday - 13 * 7 * DAY; start -= 7 * DAY) {
      if (!saved.has(day(start))) wanted.push(start);
    }
    if (wanted.length === 0) return;
    const histories = [];
    for (const route of HERMES_ROUTES) {
      const history = await routeHistory(route.id, 90);
      if (history) histories.push({ route, points: history.points });
    }
    // A history that can't be read at all leaves the week for the next pass
    if (histories.length === 0) return;
    for (const start of wanted) {
      const rows: ReportRow[] = [];
      for (const { route, points } of histories) {
        const within = (from: number) => points.filter((p) => { const t = Date.parse(p.at); return t >= from && t < from + 7 * DAY; });
        const these = within(start);
        if (these.length < MIN_DAYS) continue;
        const before = within(start - 7 * DAY);
        const avg = (ps: typeof these) => ps.reduce((sum, p) => sum + p.apy, 0) / ps.length;
        rows.push({
          id: route.id,
          name: route.name,
          token: route.token,
          category: route.category,
          receipt: route.receipt?.symbol ?? null,
          apy: avg(these),
          prevApy: before.length >= MIN_DAYS ? avg(before) : null,
          score: median(these.map((p) => p.score).filter((s): s is number => typeof s === 'number')),
          deposits: these[these.length - 1].deposits,
          days: these.length,
        });
      }
      // A week before the history began has nothing to save, and none before it will either
      if (rows.length === 0) continue;
      await pool!.query(`insert into weekly_reports (week_start, rows) values ($1, $2) on conflict (week_start) do nothing`, [day(start), JSON.stringify(rows)]);
      logger.info(`Weekly report saved for the week of ${day(start)} (${rows.length} routes)`);
    }
  } catch (error) {
    lastCheck = 0;
    logger.warn(`Could not save the weekly reports: ${error instanceof Error ? error.message : error}`);
  }
}

// Every saved week, newest first
export async function weeklyReports(): Promise<WeekReport[] | null> {
  if (!(await dbReady())) return null;
  try {
    const { rows } = await pool!.query(`select to_char(week_start, 'YYYY-MM-DD') as start, rows from weekly_reports order by week_start desc`);
    return rows.map((r) => ({ start: r.start, end: day(Date.parse(`${r.start}T00:00:00Z`) + 6 * DAY), rows: r.rows as ReportRow[] }));
  } catch (error) {
    logger.warn(`Could not read the weekly reports: ${error instanceof Error ? error.message : error}`);
    return null;
  }
}
