// Hermes for Android on the Solana dApp Store (the Seeker's app store), published on 13 Dec 2026.

export const SEEKER_PATH = "/seeker"
export const SEEKER_APP_NAME = "Hermes: Solana Yield"
export const SEEKER_APP_SUBTITLE = "Earn on SOL & USDC. Every route rated live."
export const SEEKER_PACKAGE = "xyz.hermesagg.app"

// The dApp Store's own link to a listing, from Solana Mobile's docs (Link to dApp listing page): it opens the listing
// on a phone that has the dApp Store and does nothing anywhere else. Solana Mobile gives listings no web page, so the
// banner and every "Get the app" go to Hermes's own page (/seeker), which offers this link on Android phones.
export const SEEKER_STORE_LINK = `solanadappstore://details?id=${SEEKER_PACKAGE}`

// Where the banner's Get the app goes: SEEKER_STORE_URL on Vercel if Solana Mobile ever gives listings a web page
// (only an https link counts, so a typo never shows), else /seeker.
export function seekerStoreUrl(): string {
  const url = process.env.SEEKER_STORE_URL?.trim()
  if (!url) return SEEKER_PATH
  try {
    return new URL(url).protocol === "https:" ? url : SEEKER_PATH
  } catch {
    return SEEKER_PATH
  }
}
