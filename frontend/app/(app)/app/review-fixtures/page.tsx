import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { ReviewFixtures } from "@/components/app/review-fixtures"

// The review's states with made-up data, for checking the layout without a wallet: one, two and three approvals, a build
// that changes the count, a later step declined or failed after an earlier one confirmed, a stale quote and a failed one.
// scripts/review-flow.test.mjs checks each in Chromium and WebKit. Previews and local builds only; production answers 404.
export const metadata: Metadata = {
  title: "Review fixtures · Hermes",
  robots: { index: false, follow: false },
}

export default function ReviewFixturesPage() {
  if (process.env.VERCEL_ENV === "production") notFound()
  return <ReviewFixtures />
}
