import { Connection } from '@solana/web3.js';
import { cached, sourceHealth } from '../services/cache';
import { jupiterStats } from '../services/jupiter';
import { connection } from '../services/rates';
import { historyEnabled, lastSnapshot } from '../services/history';
import { quoteStats } from '../services/usage';

/**
 * Data health for the admin: every cached source's last success and failure, Jupiter's calls, and both RPCs' latency
 * and slot. The RPC URLs carry API keys, so only their hosts leave the API.
 */

function host(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

interface Probe {
  name: string;
  host: string | null;
  ok: boolean;
  latencyMs: number | null;
  slot: number | null;
  error: string | null;
}

async function probe(name: string, conn: Connection | null, url: string | undefined): Promise<Probe> {
  if (!conn) return { name, host: null, ok: false, latencyMs: null, slot: null, error: 'Not set' };
  const started = Date.now();
  try {
    const slot = await Promise.race([
      conn.getSlot('confirmed'),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('No answer in 8 seconds')), 8000)),
    ]);
    return { name, host: host(url), ok: true, latencyMs: Date.now() - started, slot, error: null };
  } catch (error) {
    return { name, host: host(url), ok: false, latencyMs: null, slot: null, error: (error instanceof Error ? error.message : String(error)).slice(0, 160) };
  }
}

const historyUrl = process.env.SOLANA_HISTORY_RPC_URL;
const historyConn = historyUrl ? new Connection(historyUrl, 'confirmed') : null;

// On demand, kept 20 seconds, so the page never runs up the RPC's bill
const probes = cached(
  'RPC probes for the admin',
  async () =>
    Promise.all([
      probe('Main RPC (rates, deposits)', connection, process.env.SOLANA_RPC_URL || 'https://solana-rpc.publicnode.com'),
      probe('History RPC (Portfolio, usage)', historyConn, historyUrl),
    ]),
  { ttlMs: 20_000, maxStaleMs: 60_000, retryAfterMs: 5_000 }
);

export async function dataHealth() {
  return {
    sources: sourceHealth()
      .filter((entry) => entry.name !== 'RPC probes for the admin')
      .sort((a, b) => a.name.localeCompare(b.name)),
    jupiter: {
      ok: jupiterStats.ok,
      limited: jupiterStats.limited,
      failed: jupiterStats.failed,
      lastOkAt: jupiterStats.lastOkAt,
      lastErrorAt: jupiterStats.lastErrorAt,
      lastError: jupiterStats.lastError,
      queue: jupiterStats.queue(),
    },
    rpc: (await probes.get()) ?? [],
    history: { enabled: historyEnabled(), lastSnapshot: lastSnapshot() },
    quotes: [...quoteStats.entries()].map(([routeId, stats]) => ({ routeId, ...stats })),
    uptimeS: Math.round(process.uptime()),
  };
}
