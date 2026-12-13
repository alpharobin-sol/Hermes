import { PublicKey } from '@solana/web3.js';
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { solanaNetwork } from '../config/runtime';
import { depositStatus, RouteConfig, HERMES_ROUTES } from '../registry/routes';
import { logger } from '../utils/logger';
import { kaminoMainReserves, kaminoVaultShares } from './portfolio';
import { Project0Deposit, project0Account } from './project0';
import { connection } from './rates';
import { SolReserveDetail, solReserveDetail } from './sol-reserve';

/**
 * THE HOLD-BACK FOR ONE WALLET
 * A first deposit opens accounts that stay (the staking token's or jl token's account, a Kamino or Project 0 account,
 * a vault's shares and farm accounts), and the hold-back counts their rent. A wallet that already holds them pays none
 * of it, so Max keeps back only the fees and the wrapped SOL account a swap opens and closes again.
 *
 * Read from the chain (token accounts, the Project 0 account at Hermes's index) and from Kamino's API (the reserves the
 * wallet's main Kamino account already holds, the vaults it holds shares in). A source that fails counts as a first
 * deposit, the larger figure, so a deposit is never refused for SOL it would have had. Nothing is stored: each
 * wallet's answer is kept 15 seconds in memory.
 */

const KEEP_MS = 15_000;
const kept = new Map<string, { at: number; value: Promise<Map<string, boolean>> }>();

// The account a route's first deposit opens for good, when it is one Hermes can look up on chain
function chainAccount(route: RouteConfig, user: PublicKey): PublicKey | null {
  if (route.category === 'liquid-staking' || route.direct?.kind === 'jupiter-lend') {
    return getAssociatedTokenAddressSync(new PublicKey(route.receipt!.mint), user, true, TOKEN_PROGRAM_ID);
  }
  if (route.direct?.kind === 'project0') return project0Account(route.direct as Project0Deposit, user);
  return null;
}

// Public RPCs read at most 10 accounts in one call (publicnode, Dec 2026), so larger lists go in groups of 10
async function readAccounts(keys: PublicKey[]): Promise<(unknown | null)[]> {
  const groups: PublicKey[][] = [];
  for (let i = 0; i < keys.length; i += 10) groups.push(keys.slice(i, i + 10));
  return (await Promise.all(groups.map((group) => connection.getMultipleAccountsInfo(group)))).flat();
}

async function readOpened(routes: RouteConfig[], user: PublicKey): Promise<Map<string, boolean>> {
  const opened = new Map<string, boolean>();
  const onChain = routes.map((route) => ({ route, account: chainAccount(route, user) })).filter((entry) => entry.account);
  const needsKamino = routes.some((route) => route.direct?.kind === 'kamino-lend');
  const needsVaults = routes.some((route) => route.direct?.kind === 'kamino-vault');
  const [infos, reserves, vaults] = await Promise.all([
    readAccounts(onChain.map((entry) => entry.account!)).catch(() => null),
    needsKamino ? kaminoMainReserves(user.toBase58()).catch(() => null) : null,
    needsVaults ? kaminoVaultShares(user.toBase58()).catch(() => null) : null,
  ]);
  if (infos === null) logger.warn('Hold-back: could not read the wallet\'s accounts, counting first deposits');
  onChain.forEach((entry, i) => opened.set(entry.route.id, !!infos?.[i]));
  for (const route of routes) {
    if (route.direct?.kind === 'kamino-lend') opened.set(route.id, !!reserves?.has(route.direct.reserve));
    if (route.direct?.kind === 'kamino-vault') opened.set(route.id, (vaults?.get(route.direct.vault) ?? 0) > 0);
  }
  return opened;
}

// Which routes' accounts the wallet already holds, kept 15 seconds per wallet
function openedFor(user: PublicKey, routes: RouteConfig[]): Promise<Map<string, boolean>> {
  const key = user.toBase58();
  const now = Date.now();
  for (const [k, entry] of kept) if (now - entry.at > KEEP_MS) kept.delete(k);
  const hit = kept.get(key);
  if (hit) return hit.value;
  const value = readOpened(routes, user);
  kept.set(key, { at: now, value });
  value.catch(() => kept.delete(key));
  return value;
}

// The routes a deposit can go into on this network
function depositRoutes(): RouteConfig[] {
  const network = solanaNetwork();
  return HERMES_ROUTES.filter((route) => depositStatus(route, network));
}

/**
 * What a deposit into each route keeps back for this wallet, part by part. A route whose figure can't be worked out
 * (the network's rent unread) is left out.
 */
export async function walletSolReserves(user: PublicKey): Promise<Record<string, SolReserveDetail>> {
  const routes = depositRoutes();
  const opened = await openedFor(user, routes);
  const details = await Promise.all(routes.map((route) => solReserveDetail(route, opened.get(route.id) ?? false)));
  const out: Record<string, SolReserveDetail> = {};
  routes.forEach((route, i) => {
    if (details[i]) out[route.id] = details[i]!;
  });
  return out;
}

/**
 * What a deposit into one route keeps back for this wallet, in SOL, read fresh: a build checks the balance on it, and an
 * account closed seconds ago must count again. null while the network's rent can't be read.
 */
export async function walletSolReserve(route: RouteConfig, user: PublicKey): Promise<number | null> {
  const opened = await readOpened([route], user);
  return (await solReserveDetail(route, opened.get(route.id) ?? false))?.total ?? null;
}
