// Hermes's volume adapter for DefiLlama. Copy this file to aggregators/hermes-agg/index.ts in a fork of
// github.com/DefiLlama/dimension-adapters (docs/DEFILLAMA.md in the Hermes repo says how). It imports from that repo.

import { CHAIN } from "../../helpers/chains";
import { Dependencies, FetchOptions, SimpleAdapter } from "../../adapters/types";
import { queryDuneSql } from "../../helpers/dune";

// Every transaction Hermes builds names one of these read-only accounts, and no one else's transactions do:
// a swap carries Jito's DontFront marker with Hermes's name on its tip, everything else Hermes's own mark on a transfer
// of 0 SOL from the wallet to itself. Neither account holds anything or signs. https://www.hermesagg.xyz/docs/privacy#public
const HERMES_MARK = "HermesAgg11111111111111111111111111111111111";
const HERMES_SWAP_MARK = "jitodontfront1111111111Hermes11111111111111";
const WRAPPED_SOL = "So11111111111111111111111111111111111111112";

// Solana's data reaches Dune with a lag: a day counts only once Dune holds its last 10 minutes
const INDEXING_SLACK_SECONDS = 600;

const fetch = async (options: FetchOptions) => {
  // For each Hermes transaction: what moved in and out of the wallet that signed it (SOL in the wallet itself, tokens in
  // the accounts it owns), netted per token and priced at Dune's price for that hour. Its volume is what left the wallet
  // or what reached it, whichever is larger. Hermes's transactions have one signer, the wallet, which pays the fee.
  const rows = await queryDuneSql(
    options,
    `
    WITH txs AS (
      SELECT id AS tx_id
      FROM solana.transactions
      WHERE TIME_RANGE
        AND success
        AND (contains(account_keys, '${HERMES_MARK}') OR contains(account_keys, '${HERMES_SWAP_MARK}'))
    ),
    activity AS (
      SELECT
        tx_id, block_time, address, token_mint_address, token_balance_owner, balance_change, token_balance_change,
        max(CASE WHEN signed AND token_mint_address IS NULL THEN address END) OVER (PARTITION BY tx_id) AS wallet
      FROM solana.account_activity
      WHERE TIME_RANGE
        AND tx_success
        AND tx_id IN (SELECT tx_id FROM txs)
    ),
    moves AS (
      SELECT
        tx_id,
        date_trunc('hour', block_time) AS hour,
        from_base58(COALESCE(token_mint_address, '${WRAPPED_SOL}')) AS mint,
        SUM(
          CASE
            WHEN token_mint_address IS NULL AND address = wallet THEN CAST(balance_change AS DOUBLE) / 1e9
            WHEN token_mint_address IS NOT NULL AND token_balance_owner = wallet THEN CAST(token_balance_change AS DOUBLE)
            ELSE 0
          END
        ) AS amount
      FROM activity
      GROUP BY 1, 2, 3
    ),
    per_tx AS (
      SELECT
        m.tx_id,
        SUM(CASE WHEN m.amount < 0 THEN -m.amount * p.price ELSE 0 END) AS out_usd,
        SUM(CASE WHEN m.amount > 0 THEN m.amount * p.price ELSE 0 END) AS in_usd
      FROM moves m
      JOIN prices.hour p
        ON p.blockchain = 'solana'
        AND p.contract_address = m.mint
        AND p.timestamp = m.hour
        AND p.timestamp >= from_unixtime(${options.startTimestamp})
        AND p.timestamp < from_unixtime(${options.endTimestamp})
      GROUP BY m.tx_id
    ),
    indexed AS (
      SELECT to_unixtime(max(block_time)) AS last_block
      FROM solana.transactions
      WHERE TIME_RANGE
    )
    SELECT
      (SELECT SUM(GREATEST(out_usd, in_usd)) FROM per_tx) AS volume,
      (SELECT last_block FROM indexed) AS last_block
    `
  );

  const row = rows?.[0];
  // A day Dune hasn't finished indexing throws, so a lag is never stored as $0
  if (!row || row.last_block == null || Number(row.last_block) < options.endTimestamp - INDEXING_SLACK_SECONDS) {
    throw new Error(`Hermes: Dune has not indexed Solana up to ${new Date(options.endTimestamp * 1000).toISOString()} yet`);
  }
  // Indexed, and no Hermes transaction that day: no volume
  return { dailyVolume: Number(row.volume ?? 0) };
};

const adapter: SimpleAdapter = {
  version: 1,
  fetch,
  chains: [CHAIN.SOLANA],
  start: "2026-12-07",
  dependencies: [Dependencies.DUNE],
  isExpensiveAdapter: true,
  doublecounted: true,
  methodology: {
    Volume:
      "Hermes compares Solana yield routes and builds unsigned transactions that users sign in their own wallets. Every transaction it builds names one of two Hermes accounts (HermesAgg11111111111111111111111111111111111, or jitodontfront1111111111Hermes11111111111111 on a swap's Jito tip). Volume is the USD value each of those transactions moved for the wallet that signed it: what left the wallet or what reached it, whichever is larger, at Dune's price for that hour. Deposits, withdrawals, Reroutes and swaps count once per transaction, so a move made in two transactions counts twice. Before Hermes's own mark went live in December 2026, only swaps carried one. Double counted: deposits land in Kamino, Jupiter Lend, Project 0, staking pools and Nysa's vault, and swaps route through Jupiter.",
  },
};

export default adapter;
