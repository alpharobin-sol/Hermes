// $HERMES, Hermes's token on Solana (launched on Bags). The site's footers show its address to copy, the way Gloam's
// footer shows $GLOAM's, and the Android app's Settings shows the same (mobile/src/features/hermes/token.ts). The API
// has its own copy for /api/token and Tala (backend/src/services/hermes-mint.ts).
// Checked on chain on 14 Dec 2026: an SPL token mint, 9 decimals, no mint authority and no freeze authority. Its launch
// transaction (LAUNCH_TX) created the mint, minted all 1,000,000,000 into Bags's launch pool and removed the mint
// authority, at 21:08:45 UTC on 23 Feb 2026.
export const HERMES_TOKEN = {
  symbol: "HERMES",
  chain: "Solana",
  mint: "CwJGdH1585rom1M6FQMaw9AgrW4J8TpZgDKjKYVpBAGS",
} as const

export const TOKEN_PATH = "/token"
export const TOKEN_LAUNCH_TX = "SGXbkU1nxbFNj6FkkgPutXxg8HNC9hZ4582jp5zPBnTGaw1cz4FQxXqmXBUvhvxrRTrjx23N5LKpbXYwFf3kVJc"
export const TOKEN_LAUNCHED_AT = "2026-02-23T21:08:45Z"
export const TOKEN_LAUNCH_SUPPLY = 1_000_000_000

export const TOKEN_LINKS = {
  bags: `https://bags.fm/${HERMES_TOKEN.mint}`,
  jupiter: `https://jup.ag/swap/SOL-${HERMES_TOKEN.mint}`,
  solscan: `https://solscan.io/token/${HERMES_TOKEN.mint}`,
  dexscreener: `https://dexscreener.com/solana/${HERMES_TOKEN.mint}`,
  launchTx: `https://solscan.io/tx/${TOKEN_LAUNCH_TX}`,
  x: "https://x.com/Hermes_agg",
} as const

export const solscanAccount = (address: string) => `https://solscan.io/account/${address}`
export const solscanTx = (signature: string) => `https://solscan.io/tx/${signature}`
