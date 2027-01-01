import { notFound } from "next/navigation"

import { loadWeekPosts, weekFromSlug } from "@/lib/blog"
import { postImage } from "@/lib/og-post"

export const alt = "A weekly Solana yield report from Hermes"
export const size = { width: 1200, height: 630 }
export const contentType = "image/jpeg"
export const revalidate = 3600

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const start = weekFromSlug((await params).slug)
  const post = start ? (await loadWeekPosts()).find((p) => p.week.start === start) : null
  if (!post) notFound()
  return postImage({ label: "Weekly report", title: post.title, line: post.dateLabel })
}
