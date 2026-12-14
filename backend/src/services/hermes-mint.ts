// $HERMES, Hermes's token on Solana (launched on Bags). One place for its mint on the API: the /token page
// (services/hermes-token.ts) and Tala's /ca and buys feed read it. The site has its own copy in frontend/lib/token.ts and
// the Android app in mobile/src/features/hermes/token.ts. Checked on chain on 14 Dec 2026: an SPL token, 9 decimals, no
// mint authority and no freeze authority.
export const HERMES_MINT = 'CwJGdH1585rom1M6FQMaw9AgrW4J8TpZgDKjKYVpBAGS';
