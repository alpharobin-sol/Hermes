// Hermes for Android on the Solana dApp Store (the Seeker's app store).
//
// Empty until Solana Mobile approves the app (review takes 3 to 4 business days). The day it does, set
// SEEKER_STORE_URL on Vercel to the app's dApp Store link and redeploy: the banner over the site's header turns from
// "coming to Seeker" to "Hermes is live on Seeker" with the link. Only an https link counts, so a typo never shows.
export function seekerStoreUrl(): string | null {
  const url = process.env.SEEKER_STORE_URL?.trim()
  if (!url) return null
  try {
    return new URL(url).protocol === "https:" ? url : null
  } catch {
    return null
  }
}
