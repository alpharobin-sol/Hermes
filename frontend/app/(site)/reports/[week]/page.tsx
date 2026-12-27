import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ChevronRight } from "lucide-react"
import { headline, loadWeeks, TOP_WEEK, weekLabel } from "@/lib/reports"
import { ReportTable } from "@/components/site/report-table"
import { LaunchApp } from "@/components/site/launch-app"
import { SITE_URL } from "@/lib/site"

export const revalidate = 3600

export async function generateStaticParams() {
  return []
}

async function load(start: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) notFound()
  const weeks = await loadWeeks()
  const index = weeks.findIndex((w) => w.start === start)
  if (index === -1) notFound()
  return { week: weeks[index], newer: weeks[index - 1] ?? null, older: weeks[index + 1] ?? null }
}

export async function generateMetadata({ params }: { params: Promise<{ week: string }> }): Promise<Metadata> {
  const { week: start } = await params
  const { week } = await load(start)
  const title = `Solana Yield Report, ${weekLabel(week)} · Hermes`
  const description = `${headline(week)}. Every SOL and USDC route's APY, Safety Score and deposits that week, from Hermes's live readings.`.slice(0, 160)
  const path = `/reports/${start}`
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "article", url: path, siteName: "Hermes", title, description, locale: "en_US", images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "Hermes, your guide to Solana yield" }] },
    twitter: { card: "summary_large_image", site: "@Hermes_agg", title, description, images: ["/opengraph-image"] },
  }
}

export default async function WeekPage({ params }: { params: Promise<{ week: string }> }) {
  const { week: start } = await params
  const { week, newer, older } = await load(start)
  const tokens = [...new Set(week.rows.map((r) => r.route.token))].sort((a, b) => (a === "SOL" ? -1 : b === "SOL" ? 1 : a.localeCompare(b)))
  const data = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: `Solana yield report, week of ${weekLabel(week)}`,
    datePublished: `${week.end}T23:59:59Z`,
    author: { "@type": "Organization", name: "Hermes", url: SITE_URL },
    publisher: { "@type": "Organization", name: "Hermes", url: SITE_URL },
  }
  return (
    <section className="site-frame pb-16 pt-6 md:pb-24 md:pt-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />
      <nav aria-label="Breadcrumb" className="mb-4 text-small text-muted-foreground">
        <ol className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0">
          <li>
            <Link href="/reports" className="hover:text-foreground">
              Weekly report
            </Link>
          </li>
          <li aria-hidden="true">
            <ChevronRight className="size-3.5" />
          </li>
          <li aria-current="page" className="font-medium text-foreground">
            {weekLabel(week)}
          </li>
        </ol>
      </nav>
      <h1 className="text-balance font-display text-display font-semibold sm:text-display-lg">Solana yield, week of {weekLabel(week)}</h1>
      <p className="mt-4 max-w-[680px] text-body text-muted-foreground md:text-lead">
        {headline(week)}. APY is the week&apos;s average of Hermes&apos;s daily readings, the move is against the week before, Safety Score is the week's median of its daily scores, and the diamond marks {TOP_WEEK} or more. Past rates, not a promise of what you will earn.
      </p>
      <div className="mt-8 flex flex-col gap-10">
        {tokens.map((token) => (
          <div key={token}>
            <h2 className="font-display text-heading font-semibold">{token}</h2>
            <div className="mt-3">
              <ReportTable token={token} rows={week.rows.filter((r) => r.route.token === token)} />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-10 flex flex-wrap items-center gap-3">
        <LaunchApp href="/app" className="pill-48 text-body" />
        {older && (
          <Link href={`/reports/${older.start}`} className="btn-frame pill-48 text-body">
            Week before
          </Link>
        )}
        {newer && (
          <Link href={`/reports/${newer.start}`} className="btn-frame pill-48 text-body">
            Week after
          </Link>
        )}
      </div>
    </section>
  )
}
