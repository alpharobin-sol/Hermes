import { dbReady, pool } from '../services/db';
import { HERMES_MINT } from '../services/hermes-mint';
import { logger } from '../utils/logger';
import { renameRow } from './settings';
import { groupLink } from './spam';

/**
 * Links on request. Members ask "link?", "where are the docs?" or "CA?" all day, so Tala answers with the right
 * link: from a command (/links, /app, /docs, /api, /routes, /x, /ca) or from a short request in a member's own words.
 * Admins add replies of their own with /filter <word> <reply>, the way Rose and Combot do it. Their replies are kept
 * in the database (app_settings, tala_filters), so a restart keeps them.
 *
 * Every check here is plain text matching, so it can be tested without Telegram.
 */

export type LinkKey = 'links' | 'app' | 'routes' | 'docs' | 'api' | 'x' | 'ca';

const SITE = 'https://hermesagg.xyz';

// Each command and the reply it names. /sdk (from before 13 Dec 2026) is /api, /twitter is /x.
export const LINK_COMMANDS: Record<string, LinkKey> = {
  links: 'links',
  app: 'app',
  routes: 'routes',
  docs: 'docs',
  api: 'api',
  sdk: 'api',
  x: 'x',
  twitter: 'x',
  ca: 'ca',
};

// The reply for a key. Null for the token's mint while no token is set up.
export function linkText(key: LinkKey, mint: string | null): string | null {
  switch (key) {
    case 'app':
      return `The Hermes app: ${SITE}/app\nCompare live rates and deposit from your own wallet.`;
    case 'routes':
      return `Every route with its live APY and Safety Score: ${SITE}/routes`;
    case 'docs':
      return `Hermes Docs: ${SITE}/docs`;
    case 'api':
      return `The Hermes API, for developers and AI agents: ${SITE}/docs/api`;
    case 'x':
      return 'Hermes on X: https://x.com/Hermes_agg';
    case 'ca':
      if (!mint) return null;
      return mint === HERMES_MINT
        ? `The Hermes token's mint (CA):\n${mint}\n\nCheck every character before you trade: ${SITE}/token. Admins never DM first.`
        : `The Hermes token's mint (CA):\n${mint}\n\nCheck every character before you trade. Admins never DM first.`;
    default:
      return [
        'Hermes links',
        '',
        `App: ${SITE}/app`,
        `Routes and live rates: ${SITE}/routes`,
        `Docs: ${SITE}/docs`,
        `API: ${SITE}/docs/api`,
        `Status: ${SITE}/status`,
        `$HERMES token: ${SITE}/token`,
        'X: https://x.com/Hermes_agg',
        `Telegram: https://${groupLink()}`,
        '',
        'Trust only links on hermesagg.xyz. Admins never DM first.',
      ].join('\n');
  }
}

// ---------- A request in a member's own words ----------

// Words that ask for a link outright
const LINK_WORD = /\b(links?|urls?|website|site|socials?)\b/i;
// Words that name what the link is for. Checked in this order, so "app link" is the app and "api docs" the API.
const TOPICS: [LinkKey, RegExp][] = [
  ['api', /\b(api|sdk|mcp)\b/i],
  ['docs', /\b(docs?|documentation|gitbook|whitepaper)\b/i],
  ['x', /\b(twitter|x\s+(account|handle|page|link|profile))\b/i],
  ['routes', /\broutes\b/i],
  ['app', /\b(d?app)\b/i],
];
// The token's mint: "CA?", "the CA", "contract address". A lone "CA" elsewhere (California) doesn't count.
const CA = /^\s*ca\b|\b(the|token|drop|send|share|whats|what's|what\s+is|wheres|where's|post)\s+(the\s+)?ca\b|\b(contract|token|mint)\s+address\b/i;
// A request: asking where, asking to be sent it, or asking politely
const ASKING = /\?|\b(where|wheres|where's|what|whats|what's|drop|send|share|post|pls|plz|please|gimme|give\s+me|need|anyone|got|official)\b/i;

/**
 * Which link a message asks for, or null when it isn't asking for one. Only short messages count, and none that
 * already carry a link: "link?", "links pls", "drop the app link", "where are the docs", "api?", "CA?". A message
 * that only mentions a link ("I clicked the link and it worked") doesn't.
 */
export function linkRequest(text: string): LinkKey | null {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean || clean.startsWith('/') || clean.length > 90 || /https?:\/\/|t\.me\/|\w\.(xyz|com|io|org|app)\b/i.test(clean)) return null;
  const words = clean.split(' ').length;
  if (words > 12) return null;
  if (CA.test(clean) && (ASKING.test(clean) || words <= 3)) return 'ca';
  const topic = TOPICS.find(([, pattern]) => pattern.test(clean))?.[0] ?? null;
  // Asking for the X account is asking for its link
  if ((LINK_WORD.test(clean) || topic === 'x') && (ASKING.test(clean) || words <= 4)) return topic ?? 'links';
  // A topic alone needs a plain ask ("where are the docs", "api pls") or to be nearly the whole message ("docs?")
  if (topic && (words <= 2 || /\b(where|wheres|where's|drop|send|share|pls|plz|please|gimme|give\s+me)\b/i.test(clean))) return topic;
  return null;
}

// ---------- Admins' own replies ----------

const SETTING = 'tala_filters';
const MAX_FILTERS = 50;
const MAX_REPLY = 1_500;

// saved is false when there is no database to keep it, so a restart forgets it
export type FilterResult = { ok: true; replaced: boolean; saved: boolean } | { ok: false; why: string };

// A keyword as an admin types it: lower case, quotes and spaces trimmed, inner spaces kept single
export function normalKeyword(word: string): string {
  return word.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

// The keyword as a whole word or phrase, any case: "ca" matches "CA?" but not "local"
function keywordPattern(keyword: string): RegExp {
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
  return new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}($|[^\\p{L}\\p{N}_])`, 'iu');
}

export class Filters {
  private replies = new Map<string, string>();
  private patterns = new Map<string, RegExp>();

  constructor(private readonly options: { persist?: boolean } = {}) {}

  list(): string[] {
    return [...this.replies.keys()].sort();
  }

  // The first keyword (the longest first, so "app link" wins over "app") found in a message, with its reply
  match(text: string): { keyword: string; reply: string } | null {
    const keywords = [...this.replies.keys()].sort((a, b) => b.length - a.length);
    for (const keyword of keywords) {
      if (this.patterns.get(keyword)!.test(text)) return { keyword, reply: this.replies.get(keyword)! };
    }
    return null;
  }

  async set(word: string, reply: string): Promise<FilterResult> {
    const keyword = normalKeyword(word);
    const text = reply.trim();
    if (keyword.length < 2 || keyword.length > 40) return { ok: false, why: 'A keyword is 2 to 40 characters.' };
    if (!text) return { ok: false, why: 'Add the reply after the keyword, or send /filter <keyword> as a reply to a message.' };
    if (text.length > MAX_REPLY) return { ok: false, why: `A reply is at most ${MAX_REPLY.toLocaleString('en-US')} characters.` };
    const replaced = this.replies.has(keyword);
    if (!replaced && this.replies.size >= MAX_FILTERS) return { ok: false, why: `The group has ${MAX_FILTERS} keywords already. Remove one with /unfilter first.` };
    this.replies.set(keyword, text);
    this.patterns.set(keyword, keywordPattern(keyword));
    return { ok: true, replaced, saved: await this.save() };
  }

  async remove(word: string): Promise<boolean> {
    const keyword = normalKeyword(word);
    if (!this.replies.delete(keyword)) return false;
    this.patterns.delete(keyword);
    await this.save();
    return true;
  }

  // At startup: the replies admins set before the restart
  async load(): Promise<void> {
    if (this.options.persist === false || !(await dbReady())) return;
    await renameRow('filters');
    try {
      const result = await pool!.query(`select value from app_settings where key = $1`, [SETTING]);
      const saved = result.rows[0]?.value ? (JSON.parse(result.rows[0].value) as Record<string, string>) : {};
      for (const [keyword, reply] of Object.entries(saved)) {
        if (typeof reply !== 'string') continue;
        this.replies.set(keyword, reply);
        this.patterns.set(keyword, keywordPattern(keyword));
      }
    } catch (error) {
      logger.warn(`Tala keywords: could not read them: ${error instanceof Error ? error.message : error}`);
    }
  }

  // Saved when there is a database, in memory either way. False when it couldn't be saved.
  private async save(): Promise<boolean> {
    if (this.options.persist === false || !(await dbReady())) return false;
    try {
      await pool!.query(
        `insert into app_settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`,
        [SETTING, JSON.stringify(Object.fromEntries(this.replies))]
      );
      return true;
    } catch (error) {
      logger.warn(`Tala keywords: could not save them: ${error instanceof Error ? error.message : error}`);
      return false;
    }
  }
}

// One answer per keyword per chat (or topic) a minute, so a busy moment gets one reply, not ten
export class Cooldown {
  private last = new Map<string, number>();
  constructor(private readonly ms = 60_000) {}

  take(key: string, now = Date.now()): boolean {
    const at = this.last.get(key);
    if (at !== undefined && now - at < this.ms) return false;
    this.last.set(key, now);
    if (this.last.size > 500) {
      for (const [k, t] of this.last) if (now - t >= this.ms) this.last.delete(k);
    }
    return true;
  }
}
