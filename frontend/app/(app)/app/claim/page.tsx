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
}

export default function Claim() {
  return <ClaimPage />
}
