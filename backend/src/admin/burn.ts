import {
  Connection,
  ParsedTransactionWithMeta,
  PublicKey,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import { createBurnCheckedInstruction, createCloseAccountInstruction, getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { cached } from '../services/cache';
import { connection } from '../services/rates';
import { depositBudgetInstructions } from '../services/compute-budget';
import { DepositError } from '../services/errors';

/**
 * TOKEN BURNS AND CREATOR FEES (from the owner's burn guide)
 * - The burn wallet (BURN_WALLET) is a wallet kept only for burns. The dashboard reads its token accounts, and Hermes
 *   builds a burn of 25%, 50%, 100% or any amount, which the burn wallet signs in the browser. 100% burns the exact
 *   balance and can close the emptied account, its rent back to the burn wallet. BURN_MINT, when set, is the only
 *   token Hermes will burn.
 * - The creator wallet (CREATOR_WALLET) is only ever an address. It is never connected and never signs: the dashboard
 *   reads the SOL it received (creator fees claimed, above CREATOR_FEE_DUST_SOL) from the chain.
 * - History reads go through SOLANA_HISTORY_RPC_URL (Helius) when set.
 * Hermes never holds a key. A build is simulated before it is returned.
 */

const LAMPORTS = 1e9;
const HISTORY_LIMIT = 100;
const historyUrl = process.env.SOLANA_HISTORY_RPC_URL;
const history = historyUrl ? new Connection(historyUrl, 'confirmed') : connection;

const env = (name: string): string | null => {
  const value = (process.env[name] || '').trim();
  if (!value) return null;
  try {
    return new PublicKey(value).toBase58();
  } catch {
    return null;
  }
};

export const burnWallet = () => env('BURN_WALLET');
export const burnMint = () => env('BURN_MINT');
export const creatorWallet = () => env('CREATOR_WALLET');
const dustSol = () => Number(process.env.CREATOR_FEE_DUST_SOL || 0.001);

export interface TokenAccount {
  address: string;
  mint: string;
  program: 'token' | 'token-2022';
  decimals: number;
  amountRaw: string;
  amountUi: string;
  rentSol: number; // what closing it returns
}

// Public RPCs (PublicNode) refuse a search of a wallet's token accounts. With BURN_MINT set, the burn wallet's
// account for it is its associated token account, read directly; otherwise the search goes to the history RPC
// (Helius), which allows it, then to the main RPC.
async function ownerSearch(ownerKey: PublicKey, programId: PublicKey) {
  try {
    return await history.getParsedTokenAccountsByOwner(ownerKey, { programId });
  } catch (error) {
    if (history === connection) throw error;
    return connection.getParsedTokenAccountsByOwner(ownerKey, { programId });
  }
}

async function mintAccounts(ownerKey: PublicKey, mint: PublicKey) {
  const keys = [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID].map((program) => getAssociatedTokenAddressSync(mint, ownerKey, true, program));
  const infos = await connection.getMultipleParsedAccounts(keys, { commitment: 'confirmed' });
  const found = infos.value.flatMap((account, i) => (account && (account.data as any)?.parsed?.info ? [{ pubkey: keys[i], account }] : []));
  return {
    classic: { value: found.filter((f) => f.account.owner.equals(TOKEN_PROGRAM_ID)) },
    t22: { value: found.filter((f) => f.account.owner.equals(TOKEN_2022_PROGRAM_ID)) },
  };
}

export async function tokenAccounts(owner: string): Promise<TokenAccount[]> {
  const ownerKey = new PublicKey(owner);
  const mint = burnMint();
  const { classic, t22 } = mint
    ? await mintAccounts(ownerKey, new PublicKey(mint))
    : await Promise.all([ownerSearch(ownerKey, TOKEN_PROGRAM_ID), ownerSearch(ownerKey, TOKEN_2022_PROGRAM_ID)]).then(([classic, t22]) => ({ classic, t22 }));
  return [...classic.value.map((a) => ({ a, program: 'token' as const })), ...t22.value.map((a) => ({ a, program: 'token-2022' as const }))]
    .map(({ a, program }) => {
      const info = (a.account.data as any).parsed?.info;
      return {
        address: a.pubkey.toBase58(),
        mint: String(info?.mint),
        program,
        decimals: Number(info?.tokenAmount?.decimals ?? 0),
        amountRaw: String(info?.tokenAmount?.amount ?? '0'),
        amountUi: String(info?.tokenAmount?.uiAmountString ?? '0'),
        rentSol: a.account.lamports / LAMPORTS,
      };
    })
    .sort((a, b) => {
      const diff = BigInt(b.amountRaw) - BigInt(a.amountRaw);
      return diff > 0n ? 1 : diff < 0n ? -1 : 0;
    });
}

export async function burnStatus(wallet: string | null) {
  const burn = burnWallet();
  const creator = creatorWallet();
  const [solBalance, accounts] = await Promise.all([
    burn ? connection.getBalance(new PublicKey(burn)).then((l) => l / LAMPORTS).catch(() => null) : null,
    wallet ?? burn ? tokenAccounts((wallet ?? burn)!) : Promise.resolve(null),
  ]);
  return {
    burnWallet: burn,
    burnMint: burnMint(),
    creatorWallet: creator,
    historyRpc: !!historyUrl,
    burnWalletSol: solBalance,
    dustSol: dustSol(),
    accounts: accounts?.filter((a) => !burnMint() || a.mint === burnMint()) ?? null,
  };
}

/**
 * The burn, unsigned, for the burn wallet to sign. Refuses any wallet but BURN_WALLET, and the creator wallet always.
 */
export async function buildBurn(input: { wallet: string; account: string; amountRaw: string; close: boolean }) {
  const burn = burnWallet();
  if (!burn) throw new DepositError('Set BURN_WALLET on the API first: the wallet kept only for burns.', 422);
  if (input.wallet !== burn) throw new DepositError('Connect the burn wallet. Hermes builds burns for BURN_WALLET only.', 403);
  if (input.wallet === creatorWallet()) throw new DepositError('The creator wallet never signs. Use the burn wallet.', 403);
  if (!/^\d+$/.test(input.amountRaw) || BigInt(input.amountRaw) <= 0n) throw new DepositError('Enter an amount to burn', 400);

  const owner = new PublicKey(input.wallet);
  const accountKey = new PublicKey(input.account);
  const parsed = await connection.getParsedAccountInfo(accountKey, 'confirmed');
  const info = (parsed.value?.data as any)?.parsed?.info;
  const programId = parsed.value?.owner;
  if (!info || !programId || (!programId.equals(TOKEN_PROGRAM_ID) && !programId.equals(TOKEN_2022_PROGRAM_ID))) {
    throw new DepositError('That token account was not found.', 404);
  }
  if (info.owner !== input.wallet) throw new DepositError('That token account belongs to another wallet.', 403);
  const mintKey = new PublicKey(info.mint);
  if (burnMint() && mintKey.toBase58() !== burnMint()) throw new DepositError('BURN_MINT names another token.', 403);
  const balance = BigInt(info.tokenAmount.amount);
  const decimals = Number(info.tokenAmount.decimals);
  const amount = BigInt(input.amountRaw);
  if (amount > balance) throw new DepositError('That is more than the account holds.', 422);
  const close = input.close && amount === balance;

  const instructions = [
    ...(await depositBudgetInstructions(connection, [accountKey, mintKey], 60_000)),
    createBurnCheckedInstruction(accountKey, mintKey, owner, amount, decimals, [], programId),
    ...(close ? [createCloseAccountInstruction(accountKey, owner, owner, [], programId)] : []),
  ];
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const message = new TransactionMessage({ payerKey: owner, recentBlockhash: blockhash, instructions }).compileToV0Message();
  const transaction = new VersionedTransaction(message);

  // What the chain would do: exactly this amount gone, or the account closed
  const simulation = await connection.simulateTransaction(transaction, {
    sigVerify: false,
    accounts: { encoding: 'base64', addresses: [accountKey.toBase58()] },
  });
  if (simulation.value.err) {
    throw new DepositError(`The burn failed in simulation: ${JSON.stringify(simulation.value.err)}`, 422);
  }
  const after = simulation.value.accounts?.[0];
  if (close) {
    if (after && after.lamports > 0) throw new DepositError('The burn simulation left the account open. Nothing was built.', 502);
  } else {
    const data = Buffer.from(after?.data?.[0] ?? '', 'base64');
    const left = data.length >= 72 ? data.readBigUInt64LE(64) : null;
    if (left !== balance - amount) throw new DepositError('The burn simulation did not match the amount. Nothing was built.', 502);
  }

  return {
    transaction: Buffer.from(transaction.serialize()).toString('base64'),
    lastValidBlockHeight,
    mint: mintKey.toBase58(),
    decimals,
    amountRaw: amount.toString(),
    close,
    rentBackSol: close ? (parsed.value?.lamports ?? 0) / LAMPORTS : 0,
  };
}

async function parsedHistory(address: string): Promise<ParsedTransactionWithMeta[]> {
  const signatures = await history.getSignaturesForAddress(new PublicKey(address), { limit: HISTORY_LIMIT }, 'confirmed');
  const ok = signatures.filter((s) => !s.err).map((s) => s.signature);
  const out: ParsedTransactionWithMeta[] = [];
  for (let i = 0; i < ok.length; i += 25) {
    const batch = await history.getParsedTransactions(ok.slice(i, i + 25), { maxSupportedTransactionVersion: 0, commitment: 'confirmed' });
    for (const tx of batch) if (tx) out.push(tx);
  }
  return out;
}

export interface BurnRecord {
  signature: string;
  at: string | null;
  mint: string;
  amountUi: string;
  amountRaw: string;
  closed: boolean;
}

const burnLog = cached<BurnRecord[]>(
  'burn history',
  async () => {
    const wallet = burnWallet();
    if (!wallet) return [];
    const records: BurnRecord[] = [];
    for (const tx of await parsedHistory(wallet)) {
      const all = [
        ...tx.transaction.message.instructions,
        ...(tx.meta?.innerInstructions ?? []).flatMap((inner) => inner.instructions),
      ] as any[];
      const decimalsOf = (mint: string) =>
        [...(tx.meta?.preTokenBalances ?? []), ...(tx.meta?.postTokenBalances ?? [])].find((b) => b.mint === mint)?.uiTokenAmount.decimals;
      const closed = all.some((ix) => ix.parsed?.type === 'closeAccount');
      for (const ix of all) {
        const type = ix.parsed?.type;
        if (type !== 'burn' && type !== 'burnChecked') continue;
        const info = ix.parsed.info;
        if ((info.authority ?? info.multisigAuthority) !== wallet) continue;
        if (burnMint() && info.mint !== burnMint()) continue;
        const raw = String(info.tokenAmount?.amount ?? info.amount ?? '0');
        const decimals = info.tokenAmount?.decimals ?? decimalsOf(info.mint) ?? 0;
        const ui = info.tokenAmount?.uiAmountString ?? (Number(raw) / 10 ** decimals).toString();
        records.push({ signature: tx.transaction.signatures[0], at: tx.blockTime ? new Date(tx.blockTime * 1000).toISOString() : null, mint: info.mint, amountUi: ui, amountRaw: raw, closed });
      }
    }
    return records;
  },
  { ttlMs: 60_000, maxStaleMs: 60 * 60 * 1000, retryAfterMs: 20_000 }
);

export async function burnHistory(force = false) {
  return { wallet: burnWallet(), records: (await burnLog.get(force)) ?? null };
}

export interface FeeRecord {
  signature: string;
  at: string | null;
  sol: number;
}

const feeLog = cached<{ balance: number; records: FeeRecord[] }>(
  'creator fee claims',
  async () => {
    const wallet = creatorWallet();
    if (!wallet) return { balance: 0, records: [] };
    const [balance, txs] = await Promise.all([history.getBalance(new PublicKey(wallet)), parsedHistory(wallet)]);
    const records: FeeRecord[] = [];
    for (const tx of txs) {
      const index = tx.transaction.message.accountKeys.findIndex((key) => key.pubkey.toBase58() === wallet);
      if (index < 0 || !tx.meta) continue;
      const change = (tx.meta.postBalances[index] - tx.meta.preBalances[index]) / LAMPORTS;
      if (change >= dustSol()) {
        records.push({ signature: tx.transaction.signatures[0], at: tx.blockTime ? new Date(tx.blockTime * 1000).toISOString() : null, sol: change });
      }
    }
    return { balance: balance / LAMPORTS, records };
  },
  { ttlMs: 60_000, maxStaleMs: 60 * 60 * 1000, retryAfterMs: 20_000 }
);

export async function creatorFees(force = false) {
  const data = await feeLog.get(force);
  return { wallet: creatorWallet(), dustSol: dustSol(), balance: data?.balance ?? null, records: data?.records ?? null };
}
