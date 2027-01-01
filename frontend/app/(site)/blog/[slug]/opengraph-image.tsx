import { notFound } from "next/navigation"

import { loadWeekPosts, weekFromSlug } from "@/lib/blog"
import { postImage } from "@/lib/og-post"
import { writtenPost } from "@/lib/posts"

export const alt = "A post on the Hermes blog"
export const size = { width: 1200, height: 630 }
export const contentType = "image/jpeg"
export const revalidate = 3600

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const written = writtenPost(slug)
  if (written) {
    return postImage({ label: written.kind, title: written.title, cover: written.cover })
  }
  const start = weekFromSlug(slug)
  const post = start ? (await loadWeekPosts()).find((p) => p.week.start === start) : null
  if (!post) notFound()
  return postImage({ label: "Weekly report", title: post.title, line: post.dateLabel })
}
