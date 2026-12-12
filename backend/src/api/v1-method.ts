import { createHash } from 'crypto';
import { scoring, Scoring } from '../services/controls';

/**
 * THE SAFETY SCORE'S METHOD, FOR THE PUBLIC API
 * Teams that store a score need to know when the way it is worked out changed. Two things can change it:
 * - the method, in code: a new part or deduction, a new measure. Each change gets a dated version below.
 * - the settings, in the admin (owner): the Top rated line, the tiers, each part's weight, the deductions' points.
 *   They change without a deploy, so every answer carries a short hash of them.
 * A stored score is comparable with a new one only while both match. Add a version here whenever services/safety.ts
 * changes what it measures or how it scores, and say so in Docs (/docs/safety-score and /docs/api).
 */

export interface MethodChange {
  version: string; // the day it shipped, YYYY-MM-DD
  changes: string[];
}

// Oldest first
const CHANGES: MethodChange[] = [
  {
    version: '2026-10-23',
    changes: ['Four parts from live data, 25 points each: size (TVL), track record, 30-day outflows and exit.'],
  },
  {
    version: '2026-10-24',
    changes: [
      "Liquid staking exit measures a 10,000-token sale on Jupiter against the token's value in its pool, so a depeg lowers the score as well as price impact.",
      "Two deductions: validator spread (the largest validator's share of the stake, up to 10 points) and incidents from DefiLlama's hacks list (up to 25 points).",
      "A deduction that applies but hasn't been read leaves the route unscored, so a route can't score high before its penalty loads.",
    ],
  },
  {
    version: '2026-12-07',
    changes: [
      "Backing deduction: 25 points while Hermes's check of the chain finds less behind a token or share than holders are owed, or for 30 days after its value fell.",
      'A route stays unscored until its backing has been read.',
    ],
  },
  {
    version: '2026-12-12',
    changes: [
      "Watch deduction (after the Hylo exploit of 11 Dec): 25 points while Hermes's watch holds new deposits into the route. The watch runs around the clock on every route and on the staking tokens across Solana that a route holds or lends against. It holds a route when the route's token or share moves in value more than staking or lending explains, when deposits leave far faster than usual, when collateral behind its loans falls well off its price or is valued above the market, or when a token it holds or lends against is pushed up inside one epoch, as hyloSOL was.",
    ],
  },
];

export const SCORE_METHOD_VERSION = CHANGES[CHANGES.length - 1].version;

// JSON with its keys sorted, so the same settings always hash the same
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.keys(value as Record<string, unknown>)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable((value as Record<string, unknown>)[key])}`)
      .join(',')}}`;
  return JSON.stringify(value);
}

export function settingsHash(settings: Scoring = scoring()): string {
  return createHash('sha256').update(stable(settings)).digest('hex').slice(0, 8);
}

/** In every public answer's meta: compare both before comparing two scores */
export function scoreMethodMeta(): { version: string; settings: string } {
  return { version: SCORE_METHOD_VERSION, settings: settingsHash() };
}

/** GET /v1/methodology: how the score is worked out today, with the live settings and every change */
export function methodology() {
  const s = scoring();
  const pct = (share: number) => `${Math.round(share * 100)}%`;
  return {
    version: SCORE_METHOD_VERSION,
    settings: { hash: settingsHash(s), values: s },
    scale:
      "0 to 100: the four parts' points less the deductions, never below 0. A route with a part missing, or a deduction that applies but hasn't been read, has no score.",
    tiers: {
      low: `A score of ${s.topRatedMin} or more`,
      moderate: `A score of ${s.moderateMin} to ${s.topRatedMin - 1}`,
      high: `A score under ${s.moderateMin}`,
      reserveRule: `A lending reserve with ${pct(s.reserveRule)} or less free to withdraw is at least moderate`,
      unscored: 'A route without a score takes its tier from its TVL',
    },
    topRated: `A score of ${s.topRatedMin} or more and the low tier`,
    parts: [
      {
        key: 'size',
        max: s.weights.size,
        measures: 'Money in the route now (TVL)',
        scale: '$10M or less scores 0, $1B or more full points, on a log scale between',
        source: "The protocol's own API or the chain",
      },
      {
        key: 'track-record',
        max: s.weights.trackRecord,
        measures: 'How long the protocol has held deposits, from the first day DefiLlama recorded them',
        scale: 'Linear from 0 at launch to full points at 4 years',
        source: 'A fixed date per protocol in the Hermes registry, from DefiLlama',
      },
      {
        key: 'outflows',
        max: s.weights.outflows,
        measures: "The largest fall in deposits within the last 30 days, in the deposit token so price moves don't count",
        scale: '10% or less scores full points, 40% or more scores 0',
        source: "Hermes's own readings every 10 minutes once they cover two weeks, the protocol's or DefiLlama's history until then",
      },
      {
        key: 'exit',
        max: s.weights.exit,
        measures:
          "Lending: the share that can't be withdrawn right now. Liquid staking: what selling 10,000 tokens on Jupiter returns against the token's value in its pool",
        scale: 'Lending: 90% or less locked scores full points, 100% scores 0. Liquid staking: 1% or less below the pool value scores full points, 5% or more scores 0',
        source: "The protocol's reserve data, or Hermes's swap depth reading from Jupiter every 30 minutes",
      },
    ],
    deductions: [
      {
        key: 'validator-spread',
        max: s.spreadMax,
        measures: "Liquid staking: the largest validator's share of the stake",
        scale: `10% or less takes nothing, 50% or more takes ${s.spreadMax}`,
        source: "Each stake pool's validator list on chain, or Marinade's records",
      },
      {
        key: 'incident',
        max: s.incident.recentUnreturned,
        measures: "Hacks in DefiLlama's list under the protocol's or its team's names, and incidents Hermes flags itself",
        scale: `In the last year ${s.incident.recentUnreturned} points if the money wasn't returned, ${s.incident.recentReturned} if it was. One to three years ago ${s.incident.olderUnreturned} if not returned. A flag from Hermes takes ${s.manualIncident}`,
        source: "DefiLlama's hacks list",
      },
      {
        key: 'backing',
        max: 25,
        measures: "Whether what holders are owed is there, from Hermes's own check of the chain, and whether the token's or share's value fell",
        scale: '25 points while the check finds less than holders are owed, and for 30 days after a fall in value',
        source: 'The chain: stake pool and reserve accounts, vault holdings',
      },
      {
        key: 'watch',
        max: 25,
        measures:
          "Whether Hermes's watch holds new deposits into the route: its token's or share's value moved more than staking or lending explains, its deposits left far faster than usual, collateral behind its loans fell well off its price or is valued above the market, or a staking token the route holds or lends against was pushed up inside one epoch, the signature of the Hylo exploit",
        scale: '25 points while the hold lasts',
        source: "Hermes's own readings of the chain and the protocols, around the clock",
      },
    ],
    notCovered: ['Smart contract bugs', 'A move that starts and ends between two of Hermes\'s readings'],
    changes: [...CHANGES].reverse(),
  };
}
