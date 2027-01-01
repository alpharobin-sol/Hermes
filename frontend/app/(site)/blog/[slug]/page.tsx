import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { ANNOUNCEMENTS, ARTICLES, loadWeekPosts, nextPosts, weekFromSlug } from "@/lib/blog"
import { POSTS, writtenPost } from "@/lib/posts"
import { RESEARCH_CSV } from "@/lib/research"
import { SITE_URL } from "@/lib/site"
import { PostPage } from "@/components/blog/post-page"
import { BODIES } from "@/components/blog/posts"
import { ReportTable } from "@/components/site/report-table"

// A post: an article or a paper written by hand (lib/posts.ts, its words in components/blog/posts), or a finished week's
// yield report, worded from its numbers (lib/blog.ts). The written ones are built ahead; a week is kept an hour.
export const revalidate = 3600

export function generateStaticParams() {
  return POSTS.map(({ slug }) => ({ slug }))
}

const HERMES = { "@type": "Organization", name: "Hermes", url: SITE_URL }

async function loadWeek(slug: string) {
  const start = weekFromSlug(slug)
  if (!start) notFound()
  const posts = await loadWeekPosts()
  const post = posts.find((p) => p.week.start === start)
  if (!post) notFound()
  return { post, next: nextPosts([...posts, ...ARTICLES, ...ANNOUNCEMENTS], post.href, 4) }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const written = writtenPost(slug)
  const post = written ? ARTICLES.find((p) => p.href === `/blog/${slug}`)! : (await loadWeek(slug)).post
  const title = written ? `${post.title} · Hermes` : `Solana Yield Report, ${post.dateLabel} · Hermes`
  const description = written ? post.summary : `${post.title}. Every SOL and USDC route's APY, Safety Score and deposits that week, from Hermes's live readings.`.slice(0, 160)
  return {
    title,
    description,
    alternates: { canonical: post.href },
    openGraph: { type: "article", url: post.href, siteName: "Hermes", title: post.title, description, locale: "en_US", publishedTime: written ? post.date : `${post.date}T23:59:59Z` },
    twitter: { card: "summary_large_image", site: "@Hermes_agg", title: post.title, description },
  }
}

export default async function BlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const written = writtenPost(slug)
  if (written) {
    const post = ARTICLES.find((p) => p.href === `/blog/${slug}`)!
    const body = BODIES[slug]
    const paper = written.kind === "Research"
    return (
      <PostPage
        post={post}
        crumb={post.title}
        lede={written.lede}
        facts={written.facts}
        sections={written.sections.map(({ id, title }) => {
          if (!body?.[id]) throw new Error(`The post ${slug} has no words for its section "${id}"`)
          return { id, title, content: body[id] }
        })}
        files={
          paper
            ? [
                { href: `/research/${slug}.pdf`, label: "Paper (PDF)" },
                { href: RESEARCH_CSV, label: "Data (CSV)" },
              ]
            : undefined
        }
        next={nextPosts([...ARTICLES, ...ANNOUNCEMENTS], post.href, 4)}
        schema={{
          "@type": paper ? "ScholarlyArticle" : "BlogPosting",
          headline: post.title,
          description: post.summary,
          image: `${SITE_URL}/art/covers/${written.cover}.webp`,
          datePublished: post.date,
          author: HERMES,
          publisher: HERMES,
        }}
      />
    )
  }

  const { post, next } = await loadWeek(slug)
  return (
    <PostPage
      post={post}
      crumb={post.dateLabel}
      lede={post.lede}
      facts={post.facts}
      sections={post.sections.map((section) => ({
        id: section.id,
        title: section.title,
        content: (
          <>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
            {section.token && (
              <div className="mt-2">
                <ReportTable token={section.token} rows={post.week.rows.filter((r) => r.route.token === section.token)} />
              </div>
            )}
          </>
        ),
      }))}
      next={next}
      schema={{
        "@type": "BlogPosting",
        headline: post.title,
        alternativeHeadline: `Solana yield report, ${post.dateLabel}`,
        description: post.summary,
        datePublished: `${post.date}T23:59:59Z`,
        author: HERMES,
        publisher: HERMES,
      }}
    />
  )
}
