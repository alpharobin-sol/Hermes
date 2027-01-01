import type { ReactNode } from "react"
import Link from "next/link"
import { ArrowDownToLine, ArrowRight } from "lucide-react"

import type { PostCard as Post } from "@/lib/blog"
import { X_URL } from "@/lib/mainnet"
import { SITE_URL } from "@/lib/site"
import { AuthorAvatar, PostCard, PostCover, PostRow } from "@/components/blog/post-card"
import { ShareLine } from "@/components/blog/share-line"
import { Breadcrumb } from "@/components/site/page-head"
import { SectionToc } from "@/components/site/section-toc"

// Every post's page: the cover with the title under it, who wrote it, a box that says what it found, then the post. What
// to read next runs down the side on a computer, over the post's contents. A paper adds its files and how to cite it.
// Printed (and in a paper's PDF) the page keeps the words, the charts and the tables, and drops the rest.
export function PostPage({
  post,
  crumb,
  lede,
  facts,
  sections,
  files,
  next,
  schema,
}: {
  post: Post
  crumb: string
  lede: string
  facts?: { label: string; value: string }[]
  sections: { id: string; title: string; content: ReactNode }[]
  files?: { href: string; label: string }[]
  next: Post[]
  schema: Record<string, unknown>
}) {
  const url = `${SITE_URL}${post.href}`
  const paper = post.kind === "Research"
  return (
    <div className="site-frame pb-20 pt-6 md:pb-28 md:pt-10 print:p-0">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", ...schema, mainEntityOfPage: url }) }} />
      <div className="print:hidden">
        <Breadcrumb trail={[{ href: "/blog", label: "Blog" }]} current={crumb} />
      </div>
      <div className="grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-10 xl:grid-cols-[minmax(0,1fr)_360px] xl:gap-14 print:block">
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
              <a href={X_URL} target="_blank" rel="noopener noreferrer" aria-label="Follow Hermes on X" className="btn-frame pill-32 ml-2 text-small print:hidden">
                Follow
              </a>
            </div>
            <div className="print:hidden">
              <ShareLine title={post.title} url={url} />
            </div>
          </div>

          <div className="mt-6 rounded-card border border-border bg-card p-5 md:p-6">
            <p className="flex flex-wrap items-center gap-x-2 text-small font-semibold">
              <span>{post.kind}</span>
              <span aria-hidden="true" className="diamond" />
              <time dateTime={post.date}>{post.dateLabel}</time>
              <span aria-hidden="true" className="diamond max-sm:hidden" />
              <span>{post.minutes} min read</span>
            </p>
            <p className="mt-3 max-w-[68ch] text-pretty text-body md:text-lead">{lede}</p>
            {facts && (
              <dl className="m-0 mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-hairline pt-5 sm:grid-cols-4">
                {facts.map((fact) => (
                  <div key={fact.label} className="min-w-0">
                    <dt className="text-small text-muted-foreground">{fact.label}</dt>
                    <dd className="figure m-0 mt-1 text-body font-semibold">{fact.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {files && (
              <p className="mt-5 flex flex-wrap gap-2 border-t border-hairline pt-5 print:hidden">
                {files.map((file) => (
                  <a key={file.href} href={file.href} download className="btn-frame pill-36 gap-2 text-small">
                    <ArrowDownToLine className="size-4" aria-hidden="true" />
                    {file.label}
                  </a>
                ))}
              </p>
            )}
          </div>

          <div className="mt-12 flex flex-col gap-12">
            {sections.map((section) => (
              <section key={section.id} id={section.id} aria-labelledby={`${section.id}-title`} className="scroll-mt-28">
                <h2 id={`${section.id}-title`} className="text-heading font-semibold print:break-after-avoid">
                  {section.title}
                </h2>
                <div className="mt-3 flex flex-col gap-4 text-pretty text-body md:text-lead [&>p]:max-w-[68ch] [&>ul]:max-w-[68ch]">{section.content}</div>
              </section>
            ))}
            {paper && (
              <section id="cite" aria-labelledby="cite-title" className="scroll-mt-28 border-t border-hairline pt-8">
                <h2 id="cite-title" className="text-lead font-semibold">
                  Cite this
                </h2>
                <p className="mt-2 max-w-[68ch] text-body text-muted-foreground [overflow-wrap:anywhere]">
                  Hermes. {post.title}
                  {/[?!.]$/.test(post.title) ? "" : "."} {post.dateLabel}. {url}
                </p>
                <p className="mt-2 max-w-[68ch] text-body text-muted-foreground">The numbers are free to use with a link back. This is research, and it isn&apos;t financial advice.</p>
              </section>
            )}
          </div>

          <div className="mt-12 flex flex-wrap items-center gap-3 print:hidden">
            <Link href="/app" className="btn-primary pill-40 gap-2 text-body">
              Compare today&apos;s rates
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <Link href="/docs/safety-score" className="btn-frame pill-40 text-body">
              About the Safety Score
            </Link>
          </div>
        </article>

        <aside aria-label="Up next" className="max-lg:hidden print:hidden">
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
            <SectionToc title="In this post" sections={sections.map(({ id, title }) => ({ id, title }))} />
          </div>
        </aside>
      </div>

      <section aria-labelledby="more" className="mt-16 border-t border-hairline pt-10 md:mt-24 md:pt-12 print:hidden">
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
