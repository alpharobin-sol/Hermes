/**
 * Runtime switches
 */

export type SolanaNetwork = 'mainnet-beta' | 'devnet';

// Network deposits are built for. Yield data always comes from mainnet.
export function solanaNetwork(): SolanaNetwork {
  return process.env.SOLANA_NETWORK === 'devnet' ? 'devnet' : 'mainnet-beta';
}

// The commit this build came from: Render sets RENDER_GIT_COMMIT on every deploy. Null elsewhere.
export const COMMIT = (process.env.RENDER_GIT_COMMIT || '').slice(0, 7) || null;
