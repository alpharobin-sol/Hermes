import Image from "next/image"
import Link from "next/link"

import type { PostCard as Post, PostCover as Cover } from "@/lib/blog"
import { cn } from "@/lib/utils"

// A post's cover, 16:9 at any size. Decoration: the title beside it says what the post is.
export function PostCover({ cover, minutes, large, className, sizes }: { cover: Cover; minutes?: number; large?: boolean; className?: string; sizes: string }) {
  return (
    <span className={cn("relative block aspect-video w-full overflow-hidden rounded-card border border-border bg-secondary", className)}>
      {cover.type === "week" ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/blog/cover/${cover.start}`}
          alt=""
          width={1280}
          height={720}
          loading={large ? "eager" : "lazy"}
          decoding="async"
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        <Image
          src={`/art/views/${cover.name}-${cover.width}.webp`}
          alt=""
          width={cover.width}
          height={cover.height}
          sizes={sizes}
          priority={large}
          className="absolute inset-0 size-full object-cover"
          style={cover.position ? { objectPosition: cover.position } : undefined}
        />
      )}
      {minutes && (
        <span className="figure absolute bottom-2 right-2 rounded-tile bg-background px-1.5 py-0.5 text-micro font-semibold text-foreground">
          {minutes} min<span className="sr-only"> read</span>
        </span>
      )}
    </span>
  )
}

export function PostMeta({ post, className }: { post: Post; className?: string }) {
  return (
    <span className={cn("flex flex-wrap items-center gap-x-2 text-small text-muted-foreground", className)}>
      <span>{post.kind}</span>
      <span aria-hidden="true" className="diamond" />
      <time dateTime={post.date}>{post.dateLabel}</time>
    </span>
  )
}

// One post in the grid: its cover, then the title, the kind and the date
export function PostCard({ post, heading: Heading = "h2" }: { post: Post; heading?: "h2" | "h3" }) {
  return (
    <Link href={post.href} prefetch={false} className="group block rounded-card">
      <PostCover cover={post.cover} minutes={post.minutes} sizes="(min-width: 1024px) 440px, (min-width: 640px) 50vw, 100vw" />
      <Heading className="mt-4 line-clamp-2 text-pretty text-lead font-semibold underline-offset-4 group-hover:underline">{post.title}</Heading>
      <PostMeta post={post} className="mt-1.5" />
    </Link>
  )
}

// One post beside another: a small cover, then the title and the kind
export function PostRow({ post }: { post: Post }) {
  return (
    <Link href={post.href} prefetch={false} className="group grid grid-cols-[136px_minmax(0,1fr)] items-start gap-3 rounded-field">
      <PostCover cover={post.cover} className="rounded-field" sizes="136px" />
      <span className="min-w-0">
        <span className="line-clamp-3 text-pretty text-body font-semibold underline-offset-4 group-hover:underline">{post.title}</span>
        <span className="mt-1 block text-small text-muted-foreground">{post.kind === "Weekly report" ? post.dateLabel : post.kind}</span>
      </span>
    </Link>
  )
}

export function AuthorAvatar({ className }: { className?: string }) {
  return <Image src="/brand/favicon.svg" alt="" width={80} height={80} unoptimized className={cn("shrink-0 rounded-full border border-border", className)} />
}
