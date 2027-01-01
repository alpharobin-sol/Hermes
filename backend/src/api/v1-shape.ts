import { solanaNetwork } from '../config/runtime';
import { InputToken, TOKENS, getRoute } from '../registry/routes';
import { YieldRoute } from '../services/yields';
import { globalControls } from '../services/controls';

/**
 * The public shape of a route, shared by the public API (api/v1.ts) and its webhooks (services/webhooks.ts).
 * Keep it in step with v1-openapi.ts and the Docs page (frontend/app/(docs)/docs/api/page.tsx).
 */

export const SITE = 'https://www.hermesagg.xyz';
export const HIGH_UTILIZATION = 0.95;
export const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function routeSlug(route: YieldRoute): string {
  const label =
    route.category === 'liquid-staking' && route.receipt
      ? route.receipt
      : route.name.toLowerCase().includes(route.token.toLowerCase())
        ? route.name
        : `${route.name} ${route.token}`;
  return label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export const typeOf = (route: YieldRoute) => (route.category === 'liquid-staking' ? 'liquid-staking' : route.curator ? 'lending-vault' : 'lending');

export function exitTight(route: YieldRoute): boolean {
  if (typeof route.utilization === 'number') return route.utilization >= HIGH_UTILIZATION;
  return typeof route.withdrawable === 'number' && route.withdrawable <= 1 - HIGH_UTILIZATION;
}

export function depositOpen(route: YieldRoute): boolean {
  const controls = globalControls();
  return !!route.deposit && route.status === 'live' && !controls.depositsPaused && !controls.maintenance;
}

// The deposit token's mint, and the mint of the token that lands in the wallet (a staking token or a jl token)
export function mintsOf(route: YieldRoute): { mint: string; receiptMint: string | null } {
  return { mint: TOKENS[route.token as InputToken]?.mint ?? '', receiptMint: getRoute(route.id)?.receipt?.mint ?? null };
}

export function publicRoute(route: YieldRoute, detail = false) {
  const { mint, receiptMint } = mintsOf(route);
  return {
    id: route.id,
    slug: routeSlug(route),
    name: route.name,
    protocol: route.protocol,
    type: typeOf(route),
    token: route.token,
    mint,
    receipt: route.receipt,
    receiptMint,
    curator: route.curator,
    apy: route.apy,
    apyWindow: route.apyWindow ?? 'today',
    reward: route.reward,
    tvlUsd: route.tvl,
    utilization: route.utilization,
    withdrawable: route.withdrawable,
    exitCost: route.exitCost,
    risk: route.risk,
    topRated: route.topRated,
    safety: route.safety
      ? {
          score: route.safety.score,
          parts: route.safety.parts.map(({ key, label, points, max, detail: what, source }) => ({ key, label, points, max, detail: what, source })),
          deductions: route.safety.deductions.map(({ key, label, points, detail: what, source, link }) => ({ key, label, points, detail: what, source, link: link ?? null })),
        }
      : null,
    backing: route.market?.backing ?? null,
    market: route.market ? { terms: route.market.terms, sources: route.market.sources } : null,
    ...(detail ? { depth: route.depth, collateral: route.collateral } : {}),
    // The minute watch (12 Dec 2026, after Hylo): what it sees on the route now, null when nothing
    watch: route.watch,
    deposit: {
      status: route.deposit,
      open: depositOpen(route),
      cap: route.depositCap,
      routeStatus: route.status,
      reason: route.statusReason,
    },
    source: route.source,
    updatedAt: route.updatedAt,
    links: {
      app: `${SITE}/app?route=${encodeURIComponent(route.id)}`,
      page: `${SITE}/routes/${routeSlug(route)}`,
      protocol: route.website,
    },
  };
}

/** A route's name the way people say it: the staking token, or the protocol and token */
export function routeLabel(route: YieldRoute): string {
  return route.receipt && route.category === 'liquid-staking' ? route.receipt : `${route.name}${route.name.includes(route.token) ? '' : ` ${route.token}`}`;
}

export const networkName = () => solanaNetwork();
