import type { Metadata } from "next"
import { ClaimPage } from "@/components/app/claim-page"

// A claim link's own page. The key sits after the #, which no browser sends to a server, so the page itself holds
// nothing private: kept out of search, and it never names a referrer when it links out.
export const metadata: Metadata = {
  title: "Claim a gift · Hermes",
  description: "Someone sent you a position that earns on Solana. Claim it into your own wallet with Hermes.",
  alternates: { canonical: "/app/claim" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  // The preview a pasted link shows (opengraph-image.tsx): what it is, never what it holds
  openGraph: {
    title: "You've been sent a gift on Hermes",
    description: "A position that keeps earning on Solana. Open the link to claim it into your own wallet. No SOL needed.",
    url: "/app/claim",
    siteName: "Hermes",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    site: "@Hermes_agg",
    title: "You've been sent a gift on Hermes",
    description: "A position that keeps earning on Solana. Open the link to claim it into your own wallet. No SOL needed.",
  },
}

export default function Claim() {
  return <ClaimPage />
}
