import { createSolanaRpc } from '@solana/kit'

// .skr domains and Seeker Genesis Tokens live on mainnet no matter which cluster the app targets.
export const mainnetRpc = createSolanaRpc(process.env.EXPO_PUBLIC_SOLANA_RPC_URL || 'https://solana-rpc.publicnode.com')
