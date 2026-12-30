/**
 * Deposit history read from the chain itself, so the Safety Score's outflows never depend on DefiLlama alone.
 *
 * A route's deposits sit in one token account (a vault, a pool's reserve). Its balance at the end of each UTC day
 * is the post-balance of the last transaction that touched it before midnight: one page of signatures per 1,000
 * transactions, then one transaction read per day. 30 days cost about 40 calls, wherever the account is busy.
 *
 * Reads go through SOLANA_HISTORY_RPC_URL (Helius keeps full history) when set, else the public RPC.
 */
import axios from 'axios';

const DAY_MS = 24 * 60 * 60 * 1000;
const rpcUrl = () =>
  process.env.SOLANA_HISTORY_RPC_URL || process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const response = await axios.post(rpcUrl(), { jsonrpc: '2.0', id: 1, method, params }, { timeout: 20_000 });
      if (response.data?.error) throw new Error(response.data.error.message ?? 'RPC error');
      return response.data.result as T;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 1_000 * 2 ** attempt));
    }
  }
  throw lastError;
}

interface Signature {
  signature: string;
  blockTime: number | null;
  err: unknown;
}

/** The account's balance (in tokens) at the end of each of the last `days` UTC days, oldest first. */
export async function accountBalanceHistory(account: string, days: number): Promise<{ at: number; value: number }[]> {
  const now = Date.now();
  const since = now - days * DAY_MS;

  // Signatures newest first, back past the window's start
  const signatures: Signature[] = [];
  let before: string | undefined;
  for (let page = 0; page < 50; page += 1) {
    const batch = await rpc<Signature[]>('getSignaturesForAddress', [account, { limit: 1000, ...(before ? { before } : {}) }]);
    if (!batch?.length) break;
    signatures.push(...batch);
    before = batch[batch.length - 1].signature;
    const oldest = batch[batch.length - 1].blockTime;
    if (batch.length < 1000 || (oldest !== null && oldest * 1000 < since - DAY_MS)) break;
  }

  // The last successful transaction before each day's end
  const landed = signatures.filter((entry) => !entry.err && entry.blockTime !== null);
  const points: { at: number; signature: string }[] = [];
  for (let end = Math.floor(since / DAY_MS) * DAY_MS + DAY_MS; end <= now + DAY_MS; end += DAY_MS) {
    const cutoff = Math.min(end, now);
    const last = landed.find((entry) => (entry.blockTime as number) * 1000 < cutoff);
    if (last && !points.some((point) => point.signature === last.signature && point.at === cutoff)) {
      points.push({ at: cutoff, signature: last.signature });
    }
  }

  const series: { at: number; value: number }[] = [];
  const balances = new Map<string, number>();
  for (const point of points) {
    let value = balances.get(point.signature);
    if (value === undefined) {
      const transaction = await rpc<any>('getTransaction', [
        point.signature,
        { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'confirmed' },
      ]);
      const keys: string[] = (transaction?.transaction?.message?.accountKeys ?? []).map((key: any) =>
        typeof key === 'string' ? key : key.pubkey
      );
      const index = keys.indexOf(account);
      const balance = (transaction?.meta?.postTokenBalances ?? []).find((entry: any) => entry.accountIndex === index);
      value = balance ? Number(balance.uiTokenAmount?.uiAmountString ?? balance.uiTokenAmount?.uiAmount) : NaN;
      balances.set(point.signature, value);
    }
    if (Number.isFinite(value)) series.push({ at: point.at, value });
  }
  return series;
}
