import { dbReady, pool } from '../services/db';
import { logger } from '../utils/logger';

/**
 * Tala's settings on Render are TALA_* (TALA_MODEL, TALA_DAILY_ANSWERS, TALA_AUTO_ANSWER, TALA_SITE_URL,
 * TALA_BUYS_MINT, TALA_BUYS_RPC_URL, TALA_BUYS_IMAGE). The bot had another name until 9 Dec 2026: a setting or a
 * saved row still under that name keeps working, and the log at start names each one to rename.
 */
const OLD_ENV = 'HERALD_';
const OLD_ROW = 'herald_';

export function talaEnv(name: string): string | undefined {
  return process.env[`TALA_${name}`] || process.env[`${OLD_ENV}${name}`] || undefined;
}

// Settings still under the old name, each with the name to give it
export function oldSettings(): string[] {
  return Object.keys(process.env)
    .filter((key) => key.startsWith(OLD_ENV))
    .map((key) => `${key} → TALA_${key.slice(OLD_ENV.length)}`);
}

/**
 * A row in app_settings saved under the old name (the buys setup, the keyword replies) takes Tala's name, once.
 * When both exist, Tala's wins and the old one goes.
 */
export async function renameRow(name: string): Promise<void> {
  if (!(await dbReady())) return;
  try {
    await pool!.query(
      `update app_settings set key = $2 where key = $1 and not exists (select 1 from app_settings where key = $2)`,
      [`${OLD_ROW}${name}`, `tala_${name}`]
    );
    await pool!.query(`delete from app_settings where key = $1`, [`${OLD_ROW}${name}`]);
  } catch (error) {
    logger.warn(`Tala: could not rename the saved ${name}: ${error instanceof Error ? error.message : error}`);
  }
}
