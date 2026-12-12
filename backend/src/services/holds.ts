/**
 * HOLDS
 * New deposits Hermes stops on its own when the minute watch (services/watch.ts) sees what an attack looks like, until
 * an admin lifts the hold or it lapses. Withdrawals never stop. Kept apart from the watch, with no imports, so the
 * admin's controls and the yields can read a hold without loading the watch.
 */

export interface Hold {
  routeId: string;
  kind: string; // the watch event that set it: value-jump, value-fall, fast-outflow, collateral
  reason: string; // shown to users beside the paused deposit, ends without a period
  since: number; // ms
  until: number; // ms: the hold lapses then unless the watch sees it again
  eventId: number | null; // the watch_events row, null without a database
}

const holds = new Map<string, Hold>();

export function setHold(hold: Hold): void {
  const current = holds.get(hold.routeId);
  // A second signal on a held route keeps the earlier start and the later end
  holds.set(hold.routeId, current ? { ...hold, since: Math.min(current.since, hold.since), until: Math.max(current.until, hold.until) } : hold);
}

export function clearHold(routeId: string): void {
  holds.delete(routeId);
}

export function activeHold(routeId: string): Hold | null {
  const hold = holds.get(routeId);
  if (!hold) return null;
  if (Date.now() > hold.until) {
    holds.delete(routeId);
    return null;
  }
  return hold;
}

export function activeHolds(): Hold[] {
  return [...holds.keys()].map(activeHold).filter((hold): hold is Hold => !!hold);
}
