/**
 * Portfolio's History (owner's call, 31 Dec 2026: "show successful transactions regardless of who built it"): every
 * successful transaction of a wallet, read from the chain, newest first, with what left and reached the wallet. The
 * ones Hermes built carry Hermes's own label and route (from the transactions table); the rest are named by what
 * moved: Swap, Received, Sent.
 *
 * One page is one getSignaturesForAddress and one batched getTransaction, through SOLANA_HISTORY_RPC_URL (full
 * history) when set. Pages are kept a minute per wallet, so reloading Portfolio costs nothing.
 */
import axios from 'axios';
import { pool } from './db';

const PAGE = 25;
const SOL_MINT = 'So11111111111111111111111111111111111111112';
const rpcUrl = () => process.env.SOLANA_HISTORY_RPC_URL || process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';

export interface Moved {
  mint: string;
  amount: number;
  direction: 'in' | 'out';
}

export interface ChainItem {
  signature: string;
  at: string;
  moved: Moved[];
  read: boolean;
}

async function rpc<T>(body: unknown): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await axios.post(rpcUrl(), body, { timeout: 20_000 });
      if (!Array.isArray(response.data) && response.data?.error) throw new Error(response.data.error.message ?? 'RPC error');
      return response.data as T;
    } catch (error) {
      last = error;
      await new Promise((resolve) => setTimeout(resolve, 700 * 2 ** attempt));
    }
  }
  throw last;
}

// What moved in and out of this wallet in one transaction: SOL (network fee put back when the wallet paid it, and
// wrapped SOL counted as SOL) and every token account the wallet owns
function movedFor(address: string, tx: any): Moved[] {
  const meta = tx?.meta;
  if (!meta) return [];
  const keys: { pubkey: string; signer?: boolean }[] = tx.transaction.message.accountKeys ?? [];
  const net = new Map<string, number>();
  const add = (mint: string, value: number) => net.set(mint, (net.get(mint) ?? 0) + value);
  const index = keys.findIndex((key) => key.pubkey === address);
  if (index >= 0) {
    let lamports = (meta.postBalances[index] ?? 0) - (meta.preBalances[index] ?? 0);
    if (index === 0) lamports += meta.fee ?? 0;
    add(SOL_MINT, lamports / 1e9);
  }
  const side = (list: any[] | undefined, sign: number) => {
    for (const balance of list ?? []) {
      if (balance.owner !== address) continue;
      add(balance.mint, sign * Number(balance.uiTokenAmount?.uiAmountString ?? 0));
    }
  };
  side(meta.preTokenBalances, -1);
  side(meta.postTokenBalances, 1);
  return [...net.entries()]
    .filter(([mint, value]) => Math.abs(value) >= (mint === SOL_MINT ? 0.00001 : 1e-9))
    .map(([mint, value]) => ({ mint, amount: Math.abs(value), direction: value > 0 ? 'in' : 'out' }));
}

const cache = new Map<string, { at: number; page: { items: ChainItem[]; next: string | null } }>();

/** One page of the wallet's successful transactions, before the given signature */
export async function chainHistory(address: string, before?: string): Promise<{ items: ChainItem[]; next: string | null }> {
  const key = `${address}|${before ?? ''}`;
  const kept = cache.get(key);
  if (kept && Date.now() - kept.at < 60_000) return kept.page;

  const signatures = await rpc<{ result: { signature: string; err: unknown; blockTime: number | null }[] }>({
    jsonrpc: '2.0',
    id: 1,
    method: 'getSignaturesForAddress',
    params: [address, { limit: PAGE, ...(before ? { before } : {}) }],
  });
  const listed = signatures.result ?? [];
  const landed = listed.filter((entry) => entry.err === null);
  let txs: any[] = [];
  if (landed.length) {
    const call = (signature: string, id: number) => ({
      jsonrpc: '2.0',
      id,
      method: 'getTransaction',
      params: [signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }],
    });
    try {
      const batch = await rpc<{ id: number; result: any }[]>(landed.map((entry, id) => call(entry.signature, id)));
      if (!Array.isArray(batch)) throw new Error('no batch');
      txs = landed.map((_, id) => batch.find((row) => row.id === id)?.result ?? null);
    } catch {
      // An RPC that takes one read per request: five at a time
      txs = new Array(landed.length).fill(null);
      for (let start = 0; start < landed.length; start += 5) {
        await Promise.all(
          landed.slice(start, start + 5).map(async (entry, offset) => {
            const one = await rpc<{ result: any }>(call(entry.signature, start + offset)).catch(() => null);
            txs[start + offset] = one?.result ?? null;
          })
        );
      }
    }
  }
  const items = landed
    .map((entry, i) => ({
      signature: entry.signature,
      at: new Date((entry.blockTime ?? txs[i]?.blockTime ?? 0) * 1000).toISOString(),
      moved: movedFor(address, txs[i]),
      // A read that failed keeps its line (named Transaction, with its Solscan link) rather than vanishing
      read: !!txs[i],
    }))
    .filter((item) => !item.read || item.moved.length > 0);
  const page = { items, next: listed.length === PAGE ? listed[listed.length - 1].signature : null };
  cache.set(key, { at: Date.now(), page });
  if (cache.size > 5_000) cache.delete(cache.keys().next().value as string);
  return page;
}

/** Hermes's own record for these signatures: what it built and into which route */
export async function hermesBuilt(signatures: string[]) {
  if (!pool || signatures.length === 0) return new Map<string, { kind: string; route_id: string | null; from_route_id: string | null; usd: number | null }>();
  const { rows } = await pool.query(
    `select signature, kind, route_id, from_route_id, coalesce(verified_usd, usd_value)::float as usd
       from transactions where signature = any($1) and status in ('confirmed', 'finalized')`,
    [signatures]
  );
  return new Map(rows.map((row) => [row.signature as string, row]));
}

// Token symbols Hermes doesn't list, from Jupiter's token list (comma-separated mints, one call), kept a day. Only a
// token Jupiter marks verified keeps its symbol: spam airdrops copy real names with look-alike letters ("ՍSDΤ"), so an
// unverified token shows as its shortened mint, and a transaction that only brought those in is left out.
const symbols = new Map<string, { symbol: string | null; icon: string | null; at: number }>();
export async function symbolsFor(mints: string[]): Promise<Map<string, { symbol: string | null; icon: string | null }>> {
  const now = Date.now();
  const missing = [...new Set(mints)].filter((mint) => {
    const kept = symbols.get(mint);
    return !kept || now - kept.at > 86_400_000;
  });
  if (missing.length) {
    try {
      const response = await axios.get('https://lite-api.jup.ag/tokens/v2/search', {
        params: { query: missing.slice(0, 100).join(',') },
        timeout: 8_000,
      });
      const found = new Map<string, { symbol: string; icon: string | null }>();
      for (const token of Array.isArray(response.data) ? response.data : []) {
        const verified = token?.isVerified === true || (Array.isArray(token?.tags) && token.tags.includes('verified'));
        if (token?.id && typeof token.symbol === 'string' && verified) found.set(token.id, { symbol: token.symbol, icon: typeof token.icon === 'string' && /^https:\/\//.test(token.icon) ? token.icon : null });
      }
      for (const mint of missing) symbols.set(mint, { symbol: found.get(mint)?.symbol ?? null, icon: found.get(mint)?.icon ?? null, at: now });
    } catch {
      // Unnamed this time: the app shows the mint, shortened
    }
  }
  return new Map(mints.map((mint) => [mint, { symbol: symbols.get(mint)?.symbol ?? null, icon: symbols.get(mint)?.icon ?? null }]));
}
