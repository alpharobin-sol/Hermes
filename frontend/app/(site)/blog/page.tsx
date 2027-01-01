import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRight } from "lucide-react"

import { ANNOUNCEMENTS, ARTICLES, loadWeekPosts, newestFirst } from "@/lib/blog"
import { X_URL } from "@/lib/mainnet"
import { AuthorAvatar, PostCard, PostCover, PostMeta, ReportRow } from "@/components/blog/post-card"
import { PostFilter } from "@/components/blog/post-filter"
import { PageHead, PageSection } from "@/components/site/page-head"

// The blog: the newest article or paper large at the top, the others and the announcements as covers in a grid with a
// filter, the weekly yield reports in a list of their own, then the pages that explain Hermes. Kept an hour.
export const revalidate = 3600

const title = "Blog: Solana Yield Research and Guides · Hermes"
const description = "Research from Hermes's own readings of Solana yields, plain guides to what pays you and what can go wrong, and a report on every week's rates."

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/blog" },
  openGraph: { type: "website", url: "/blog", siteName: "Hermes", title, description, locale: "en_US" },
  twitter: { card: "summary_large_image", site: "@Hermes_agg", title, description },
}

const EXPLAINED = [
  { href: "/docs/safety-score", title: "Safety Score", line: "What a score means and the questions it asks" },
  { href: "/docs/risks", title: "What can go wrong", line: "The risks behind every route, in plain words" },
  { href: "/docs/fees", title: "Fees", line: "What a deposit costs, and what Hermes charges" },
  { href: "/docs/market-check", title: "Market check", line: "Is the price fair, and who controls the token" },
  { href: "/intelligence", title: "Solana activity", line: "Where the network's stake runs, country by country" },
  { href: "/token", title: "The $HERMES token", line: "What it is, what it isn't and who holds it" },
]

export default async function BlogPage() {
  // A build without the API still goes through, and the page fills in at its next read. Once live, a failed read throws,
  // so the last good list stays.
  const reports = await loadWeekPosts().catch((error) => {
    if (process.env.NEXT_PHASE === "phase-production-build") return []
    throw error
  })
  const [latest, ...rest] = newestFirst([...ARTICLES, ...ANNOUNCEMENTS])
  const weeks = newestFirst(reports)
  return (
    <div className="site-frame pb-20 pt-10 md:pb-28 md:pt-16">
      <PageHead eyebrow="Blog" title="Solana yield, in plain words" intro="Research from our own readings, guides to what pays you and what can go wrong, and every week's rates." rule={false}>
        <a href={X_URL} target="_blank" rel="noopener noreferrer" className="btn-frame pill-40 text-body max-lg:hidden">
          Follow @Hermes_agg
        </a>
      </PageHead>

      <section aria-label="Newest post" className="mt-10 md:mt-12">
        <Link href={latest.href} className="cover-link group grid grid-cols-1 gap-6 rounded-card lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:items-center lg:gap-12">
          <PostCover cover={latest.cover} minutes={latest.minutes} large sizes="(min-width: 1024px) 800px, 100vw" />
          <span className="flex min-w-0 flex-col">
            <h2 className="text-balance font-display text-display-sm font-medium underline-offset-4 group-hover:underline md:text-display">{latest.title}</h2>
            <span className="mt-4 max-w-[46ch] text-pretty text-body text-muted-foreground md:text-lead">{latest.summary}</span>
            <span className="mt-6 flex items-center gap-3">
              <AuthorAvatar className="size-10" />
              <span>
                <span className="block text-body font-semibold">Hermes</span>
                <PostMeta post={latest} />
              </span>
            </span>
          </span>
        </Link>
      </section>

      <section aria-label="All posts" className="mt-16 md:mt-20">
        <PostFilter>
          {rest.map((post) => (
            <li key={post.href} data-kind={post.kind.toLowerCase()}>
              <PostCard post={post} />
            </li>
          ))}
        </PostFilter>
      </section>

      {weeks.length > 0 && (
        <section aria-labelledby="weekly" className="mt-20 md:mt-28">
          <PageSection id="weekly" title="Every week's rates" />
          <ul className="m-0 mt-6 grid list-none grid-cols-1 gap-x-12 p-0 lg:grid-cols-2">
            {weeks.map((post) => (
              <li key={post.href} className="border-t border-hairline">
                <ReportRow post={post} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="explained" className="mt-20 md:mt-28">
        <PageSection id="explained" title="Hermes, explained" />
        <ul className="m-0 mt-8 grid list-none grid-cols-1 gap-x-10 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {EXPLAINED.map((page) => (
            <li key={page.href} className="border-t border-hairline">
              <Link href={page.href} prefetch={false} className="group flex h-full items-start justify-between gap-4 py-5">
                <span>
                  <span className="block text-body font-semibold">{page.title}</span>
                  <span className="mt-1 block text-small text-muted-foreground">{page.line}</span>
                </span>
                <ArrowRight className="mt-1 size-4 shrink-0 text-muted-foreground transition-colors duration-150 group-hover:text-foreground" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
