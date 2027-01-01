import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { headline, loadWeeks, weekLabel } from "@/lib/reports"
import { PageHead } from "@/components/site/page-head"

// The weekly Solana yield report: every finished week in Hermes's rate history, newest first. Kept an hour.
export const revalidate = 3600

const title = "Weekly Solana Yield Report · Hermes"
const description = "Every week's Solana yields for SOL and USDC, from Hermes's own live readings: APY, Safety Score and deposits for each route."

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/reports" },
  openGraph: { type: "website", url: "/reports", siteName: "Hermes", title, description, locale: "en_US", images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "Hermes, your guide to Solana yield" }] },
  twitter: { card: "summary_large_image", site: "@Hermes_agg", title, description, images: ["/opengraph-image"] },
}

export default async function ReportsPage() {
  // A build without the API still goes through, and the page fills in at its next read. Once live, a failed read throws,
  // so the last good list stays.
  const weeks = await loadWeeks().catch((error) => {
    if (process.env.NEXT_PHASE === "phase-production-build") return []
    throw error
  })
  return (
    <div className="site-frame pb-20 pt-10 md:pb-28 md:pt-16">
      <PageHead
        eyebrow="Weekly report"
        title="The Solana yield report"
        intro="Each week, Monday to Sunday UTC, worked out from Hermes's own readings of every route: the week's average APY, its Safety Score and its deposits. Past weeks, not a promise of what you will earn."
      />
      {weeks.length === 0 ? (
        <p className="mt-10 text-body text-muted-foreground">No finished week has enough readings yet.</p>
      ) : (
        <ul className="panel m-0 mt-10 list-none overflow-hidden p-0">
          {weeks.map((week) => (
            <li key={week.start} className="border-b border-row-line last:border-b-0">
              <Link
                href={`/reports/${week.start}`}
                prefetch={false}
                className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 px-4 py-4 transition-colors duration-150 hover:bg-plate md:grid-cols-[260px_minmax(0,1fr)_auto] md:px-6"
              >
                <span className="text-body font-semibold">Week of {weekLabel(week)}</span>
                <span className="text-body text-muted-foreground max-md:col-start-1 max-md:text-small">{headline(week)}</span>
                <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-colors duration-150 group-hover:text-foreground max-md:col-start-2 max-md:row-span-2 max-md:row-start-1" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
