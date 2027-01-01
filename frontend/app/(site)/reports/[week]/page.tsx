import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowRight } from "lucide-react"
import { headline, loadWeeks, TOP_WEEK, weekLabel } from "@/lib/reports"
import { ReportTable } from "@/components/site/report-table"
import { Breadcrumb, PageHead } from "@/components/site/page-head"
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
    <div className="site-frame pb-20 pt-6 md:pb-28 md:pt-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />
      <Breadcrumb trail={[{ href: "/reports", label: "Weekly report" }]} current={weekLabel(week)} />
      <PageHead
        title={`Solana yield, week of ${weekLabel(week)}`}
        intro={`${headline(week)}. APY is the week's average of Hermes's daily readings and the move is against the week before. Safety Score is the week's median of its daily scores; Top rated means ${TOP_WEEK} or more. Past rates, not a promise of what you will earn.`}
      />
      <div className="mt-10 flex flex-col gap-12">
        {tokens.map((token) => (
          <section key={token} aria-labelledby={`${token}-title`}>
            <h2 id={`${token}-title`} className="text-title font-semibold">
              {token} routes
            </h2>
            <div className="mt-4">
              <ReportTable token={token} rows={week.rows.filter((r) => r.route.token === token)} />
            </div>
          </section>
        ))}
      </div>
      <div className="mt-10 flex flex-wrap items-center gap-3">
        <Link href="/app" className="btn-primary pill-40 gap-2 text-body">
          Compare today&apos;s rates
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
        {older && (
          <Link href={`/reports/${older.start}`} className="btn-frame pill-40 text-body">
            Week before
          </Link>
        )}
        {newer && (
          <Link href={`/reports/${newer.start}`} className="btn-frame pill-40 text-body">
            Week after
          </Link>
        )}
      </div>
    </div>
  )
}
