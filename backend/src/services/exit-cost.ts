import type { RouteConfig } from '../registry/routes';
import { EXIT_COST_SIZE, exitSale, soldToExit } from './depth';
import type { Rate } from './rates';

/**
 * EXIT COST
 * What leaving a route costs at today's prices, for the site's real yield by time horizon.
 *
 * - Liquid staking leaves by swapping the token back to SOL on Jupiter. Hermes takes the sale of EXIT_COST_SIZE tokens
 *   from the token's swap depth (services/depth.ts), about a beta-sized deposit, and compares the SOL it returns with
 *   the tokens' value in their pool, so a discount and price impact both count. (The Safety Score's exit part sells
 *   10,000 tokens to test depth; that would overstate the cost of leaving a normal deposit.)
 * - Hastra's PRIME leaves the same way, sold for USDC against its value at the pool's price.
 * - Lending leaves at face value. Kamino's one-time account rent comes back on a full exit, so it is not a cost.
 *
 * Unstaking with the protocol instead would avoid the swap but takes an epoch or more, so Hermes counts the swap:
 * the way out that is open right away.
 */

/**
 * Share of a position's value lost leaving the route today: 0 for lending, the swap's loss against pool value for
 * liquid staking (negative when the market pays more than the pool), null while the quote is missing
 */
export function exitCost(route: RouteConfig, rate: Rate): number | null {
  // Hastra's PRIME leaves by a Jupiter sale too, though it is a lending route (services/depth.ts)
  if (route.category === 'lending' && !soldToExit(route)) return 0;
  const sale = exitSale(route, EXIT_COST_SIZE);
  if (!sale || !rate.tokenValue) return null;
  return 1 - sale.out / (EXIT_COST_SIZE * rate.tokenValue);
}
