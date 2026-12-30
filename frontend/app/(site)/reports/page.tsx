import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { headline, loadWeeks, weekLabel } from "@/lib/reports"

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
    <section className="site-frame pb-16 pt-10 md:pb-24 md:pt-14">
      <span className="eyebrow-pill">
        <span className="diamond" aria-hidden="true" />
        Weekly report
      </span>
      <h1 className="mt-4 font-display text-display font-semibold sm:text-display-lg">The Solana yield report</h1>
      <p className="mt-4 max-w-[640px] text-body text-muted-foreground md:text-lead">
        Each week, Monday to Sunday UTC, worked out from Hermes&apos;s own readings of every route: the week&apos;s average APY, its
        Safety Score and its deposits. Past weeks, not a promise of what you will earn.
      </p>
      {weeks.length === 0 ? (
        <p className="mt-8 text-body text-muted-foreground">No finished week has enough readings yet.</p>
      ) : (
        <ul className="m-0 mt-8 flex max-w-[760px] list-none flex-col gap-3 p-0">
          {weeks.map((week) => (
            <li key={week.start}>
              <Link href={`/reports/${week.start}`} className="flex items-center gap-4 rounded-row bg-card px-5 py-4 hover:bg-plate">
                <span className="min-w-0 flex-1">
                  <span className="block text-lead font-semibold">Week of {weekLabel(week)}</span>
                  <span className="mt-1 block text-small text-muted-foreground">{headline(week)}</span>
                </span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
