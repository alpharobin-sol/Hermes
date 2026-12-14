// $HERMES, Hermes's token on Solana (launched on Bags). The site's footers show its address to copy, the way Gloam's
// footer shows $GLOAM's, and the Android app's Settings shows the same (mobile/src/features/hermes/token.ts).
// Checked on chain on 14 Dec 2026: an SPL token mint, 9 decimals, no mint authority and no freeze authority.
export const HERMES_TOKEN = {
  symbol: "HERMES",
  chain: "Solana",
  mint: "CwJGdH1585rom1M6FQMaw9AgrW4J8TpZgDKjKYVpBAGS",
} as const
