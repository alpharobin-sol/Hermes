import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowRight } from "lucide-react"

import { ANNOUNCEMENTS, loadWeekPosts, nextPosts, weekFromSlug } from "@/lib/blog"
import { X_URL } from "@/lib/mainnet"
import { SITE_URL } from "@/lib/site"
import { AuthorAvatar, PostCard, PostCover, PostRow } from "@/components/blog/post-card"
import { ShareLine } from "@/components/blog/share-line"
import { Breadcrumb } from "@/components/site/page-head"
import { ReportTable } from "@/components/site/report-table"
import { SectionToc } from "@/components/site/section-toc"

// A weekly report as a post: the cover with the title under it, who wrote it, a box with the week's key facts, then the
// week in words with each token's table. What to read next runs down the side on a computer, over the post's contents.
export const revalidate = 3600

export async function generateStaticParams() {
  return []
}

async function load(slug: string) {
  const start = weekFromSlug(slug)
  if (!start) notFound()
  const posts = await loadWeekPosts()
  const post = posts.find((p) => p.week.start === start)
  if (!post) notFound()
  return { post, next: nextPosts([...posts, ...ANNOUNCEMENTS], post.href, 4) }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const { post } = await load(slug)
  const title = `Solana Yield Report, ${post.dateLabel} · Hermes`
  const description = `${post.title}. Every SOL and USDC route's APY, Safety Score and deposits that week, from Hermes's live readings.`.slice(0, 160)
  return {
    title,
    description,
    alternates: { canonical: post.href },
    openGraph: { type: "article", url: post.href, siteName: "Hermes", title: post.title, description, locale: "en_US", publishedTime: `${post.date}T23:59:59Z` },
    twitter: { card: "summary_large_image", site: "@Hermes_agg", title: post.title, description },
  }
}

export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { post, next } = await load(slug)
  const url = `${SITE_URL}${post.href}`
  const data = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    alternativeHeadline: `Solana yield report, ${post.dateLabel}`,
    description: post.summary,
    datePublished: `${post.date}T23:59:59Z`,
    mainEntityOfPage: url,
    author: { "@type": "Organization", name: "Hermes", url: SITE_URL },
    publisher: { "@type": "Organization", name: "Hermes", url: SITE_URL },
  }
  return (
    <div className="site-frame pb-20 pt-6 md:pb-28 md:pt-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />
      <Breadcrumb trail={[{ href: "/blog", label: "Blog" }]} current={post.dateLabel} />
      <div className="grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-10 xl:grid-cols-[minmax(0,1fr)_360px] xl:gap-14">
        <article className="min-w-0">
          <PostCover cover={post.cover} large sizes="(min-width: 1024px) 960px, 100vw" />
          <h1 className="mt-7 max-w-[24ch] text-balance font-display text-display-sm font-medium md:text-display">{post.title}</h1>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
            <div className="flex items-center gap-3">
              <AuthorAvatar className="size-10" />
              <span>
                <span className="block text-body font-semibold">Hermes</span>
                <span className="block text-small text-muted-foreground">Your guide to Solana yield</span>
              </span>
              <a href={X_URL} target="_blank" rel="noopener noreferrer" aria-label="Follow Hermes on X" className="btn-frame pill-32 ml-2 text-small">
                Follow
              </a>
            </div>
            <ShareLine title={post.title} url={url} />
          </div>

          <div className="mt-6 rounded-card border border-border bg-card p-5 md:p-6">
            <p className="flex flex-wrap items-center gap-x-2 text-small font-semibold">
              <span>{post.kind}</span>
              <span aria-hidden="true" className="diamond" />
              <time dateTime={post.date}>{post.dateLabel}</time>
              <span aria-hidden="true" className="diamond max-sm:hidden" />
              <span>{post.minutes} min read</span>
            </p>
            <p className="mt-3 max-w-[68ch] text-pretty text-body md:text-lead">{post.lede}</p>
            <dl className="m-0 mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-hairline pt-5 sm:grid-cols-4">
              {post.facts.map((fact) => (
                <div key={fact.label} className="min-w-0">
                  <dt className="text-small text-muted-foreground">{fact.label}</dt>
                  <dd className="figure m-0 mt-1 text-body font-semibold">{fact.value}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="mt-12 flex flex-col gap-12">
            {post.sections.map((section) => (
              <section key={section.id} id={section.id} aria-labelledby={`${section.id}-title`} className="scroll-mt-28">
                <h2 id={`${section.id}-title`} className="text-heading font-semibold">
                  {section.title}
                </h2>
                <div className="mt-3 flex max-w-[68ch] flex-col gap-3 text-pretty text-body md:text-lead">
                  {section.paragraphs.map((paragraph) => (
                    <p key={paragraph}>{paragraph}</p>
                  ))}
                </div>
                {section.token && (
                  <div className="mt-6">
                    <ReportTable token={section.token} rows={post.week.rows.filter((r) => r.route.token === section.token)} />
                  </div>
                )}
              </section>
            ))}
          </div>

          <div className="mt-12 flex flex-wrap items-center gap-3">
            <Link href="/app" className="btn-primary pill-40 gap-2 text-body">
              Compare today&apos;s rates
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <Link href="/docs/safety-score" className="btn-frame pill-40 text-body">
              About the Safety Score
            </Link>
          </div>
        </article>

        <aside aria-label="Up next" className="max-lg:hidden">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="text-lead font-semibold">Up next</h2>
            <Link href="/blog" className="text-small text-muted-foreground transition-colors duration-150 hover:text-foreground">
              All posts
            </Link>
          </div>
          <ul className="m-0 mt-4 flex list-none flex-col gap-4 p-0">
            {next.map((p) => (
              <li key={p.href}>
                <PostRow post={p} />
              </li>
            ))}
          </ul>
          <div className="sticky top-28 mt-10">
            <SectionToc title="In this post" sections={post.sections.map(({ id, title }) => ({ id, title }))} />
          </div>
        </aside>
      </div>

      <section aria-labelledby="more" className="mt-16 border-t border-hairline pt-10 md:mt-24 md:pt-12">
        <div className="flex items-end justify-between gap-4">
          <h2 id="more" className="font-display text-heading font-medium md:text-display-sm">
            Keep reading
          </h2>
          <Link href="/blog" className="text-body text-muted-foreground transition-colors duration-150 hover:text-foreground">
            All posts
          </Link>
        </div>
        <ul className="m-0 mt-8 grid list-none grid-cols-1 gap-x-6 gap-y-10 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {next.slice(0, 3).map((p) => (
            <li key={p.href} className="max-lg:last:hidden max-sm:last:block">
              <PostCard post={p} heading="h3" />
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
