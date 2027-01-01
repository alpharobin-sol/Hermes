import type { MetadataRoute } from "next"
import { SITE_URL } from "@/lib/site"
import { YieldAPI } from "@/lib/api/yield-api"
import { routePath } from "@/lib/route-copy"
import { DOC_PAGES, docHref } from "@/lib/docs"
import { comparePairs, comparePath } from "@/lib/compare"
import { ARTICLES, loadWeekPosts } from "@/lib/blog"

// The landing page, the routes, the brand page, the status page, the mainnet countdown, Solana activity, the Android app, the blog and the docs. Portfolio and Settings are about one wallet or device, so they stay out.
// Each live route has its own page. If the API is down, the sitemap lists the fixed pages alone.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const routes = await YieldAPI.getRoutes(undefined, { revalidate: 3600, signal: AbortSignal.timeout(10_000) }).catch(() => [])
  const posts = [...ARTICLES, ...(await loadWeekPosts().catch(() => []))]
  // Rates change every minute, so the pages count as changed at every deploy
  return [
    { url: `${SITE_URL}/`, lastModified: new Date(), changeFrequency: "hourly", priority: 1 },
    { url: `${SITE_URL}/app`, lastModified: new Date(), changeFrequency: "hourly", priority: 0.9 },
    { url: `${SITE_URL}/routes`, lastModified: new Date(), changeFrequency: "hourly", priority: 0.8 },
    { url: `${SITE_URL}/brand`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE_URL}/status`, lastModified: new Date(), changeFrequency: "hourly", priority: 0.3 },
    { url: `${SITE_URL}/mainnet`, lastModified: new Date(), changeFrequency: "daily", priority: 0.6 },
    { url: `${SITE_URL}/seeker`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE_URL}/intelligence`, lastModified: new Date(), changeFrequency: "hourly", priority: 0.6 },
    { url: `${SITE_URL}/token`, lastModified: new Date(), changeFrequency: "hourly", priority: 0.5 },
    ...routes.map((route) => ({
      url: `${SITE_URL}${routePath(route)}`,
      lastModified: new Date(),
      changeFrequency: "hourly" as const,
      priority: 0.7,
    })),
    { url: `${SITE_URL}/blog`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.6 },
    ...posts.map((post) => ({ url: `${SITE_URL}${post.href}`, lastModified: new Date(`${post.date}T23:59:59Z`), changeFrequency: "monthly" as const, priority: 0.5 })),
    // Each pair of routes on the same token: "JitoSOL vs mSOL"
    ...comparePairs(routes).map(([a, b]) => ({
      url: `${SITE_URL}${comparePath(a, b)}`,
      lastModified: new Date(),
      changeFrequency: "hourly" as const,
      priority: 0.6,
    })),
    // Docs are a page per topic, the overview first
    ...DOC_PAGES.map((page) => ({
      url: `${SITE_URL}${docHref(page.slug)}`,
      lastModified: new Date(),
      changeFrequency: "weekly" as const,
      priority: page.slug ? 0.5 : 0.6,
    })),
  ]
}
