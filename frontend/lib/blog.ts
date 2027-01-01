import { TOP_WEEK, loadWeeks, routeName, type Week, type WeekRow } from "@/lib/reports"
import { MAINNET_AT } from "@/lib/mainnet"
import { POSTS, type CoverName } from "@/lib/posts"
import { percent } from "@/lib/route-copy"

// The blog (/blog): the written articles and research (lib/posts.ts), the announcements that have a page of their own,
// and every finished week's yield report as a post. A week's words come from its numbers (lib/reports.ts), so nothing
// in a report is typed in.

export type PostKind = "Article" | "Research" | "Announcement" | "Weekly report"

// A week's own rates drawn in digits (app/(site)/blog/cover), or a cover from the catalogue (public/art/covers)
export type PostCover = { type: "week"; start: string } | { type: "art"; name: CoverName }

export interface PostCard {
  href: string
  title: string
  summary: string
  kind: PostKind
  date: string // YYYY-MM-DD
  dateLabel: string
  minutes?: number
  cover: PostCover
}

export interface WeekSection {
  id: string
  title: string
  paragraphs: string[]
  token?: string // the section that holds this token's table
}

export interface WeekPost extends PostCard {
  week: Week
  lede: string
  facts: { label: string; value: string }[]
  sections: WeekSection[]
}

const SLUG = "solana-yield-"

export const weekPath = (start: string) => `/blog/${SLUG}${start}`

export function weekFromSlug(slug: string): string | null {
  const start = slug.startsWith(SLUG) ? slug.slice(SLUG.length) : ""
  return /^\d{4}-\d{2}-\d{2}$/.test(start) ? start : null
}

const dateLabel = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })

// "21 to 27 December 2026", with the first month only when the week crosses into another
export function weekDates(week: Week): string {
  const from = new Date(`${week.start}T00:00:00Z`)
  const sameMonth = week.start.slice(0, 7) === week.end.slice(0, 7)
  const sameYear = week.start.slice(0, 4) === week.end.slice(0, 4)
  const start = from.toLocaleDateString("en-GB", {
    day: "numeric",
    ...(sameMonth ? {} : { month: "long" }),
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  })
  return `${start} to ${dateLabel(week.end)}`
}

const isTop = (row: WeekRow) => row.score !== null && row.score >= TOP_WEEK
const byApy = (a: WeekRow, b: WeekRow) => b.apy - a.apy
const rowsOf = (week: Week, token: string) => week.rows.filter((r) => r.route.token === token).sort(byApy)
const topOf = (week: Week, token: string) => rowsOf(week, token).find(isTop) ?? null
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// SOL, then USDC, then the rest
const TOKEN_ORDER = ["SOL", "USDC"]
const tokenRank = (token: string) => (TOKEN_ORDER.includes(token) ? TOKEN_ORDER.indexOf(token) : TOKEN_ORDER.length)
const weekTokens = (week: Week) =>
  [...new Set(week.rows.map((r) => r.route.token))].sort((a, b) => tokenRank(a) - tokenRank(b) || a.localeCompare(b))

function weekTitle(week: Week): string {
  const token = weekTokens(week).find((t) => topOf(week, t))
  const top = token ? topOf(week, token) : null
  return top ? `${routeName(top)} led the top rated ${token} routes at ${percent(top.apy)}` : `No route held a Safety Score of ${TOP_WEEK} that week`
}

function weekLede(week: Week): string {
  const tokens = weekTokens(week)
  const led = tokens.flatMap((token) => {
    const top = topOf(week, token)
    return top ? [`${routeName(top)} paid the most of the ${token} routes that held a Safety Score of ${TOP_WEEK} or more: ${percent(top.apy)} on average over the week.`] : []
  })
  const none = tokens.filter((token) => !topOf(week, token))
  if (none.length === 0) return led.join(" ")
  const names = none.length === 1 ? none[0] : `${none.slice(0, -1).join(", ")} or ${none[none.length - 1]}`
  return [...led, led.length > 0 ? `No ${names} route scored that high.` : `No ${names} route held a Safety Score of ${TOP_WEEK} or more.`].join(" ")
}

function tokenParagraph(week: Week, token: string): string {
  const rows = rowsOf(week, token)
  const high = rows[0]
  const low = rows[rows.length - 1]
  if (rows.length === 1) return `One ${token} route had enough readings that week: ${routeName(high)}, at ${percent(high.apy)} on average.`
  const range = `${count(rows.length, `${token} route`)} had enough readings that week. Their average APYs ran from ${percent(low.apy)} (${routeName(low)}) to ${percent(high.apy)} (${routeName(high)}).`
  if (isTop(high)) return `${range} ${routeName(high)} was Top rated too, with a Safety Score of ${high.score}.`
  if (high.score === null) return `${range} ${routeName(high)} had no Safety Score that week.`
  return `${range} The highest rate came with a Safety Score of ${high.score}, under the ${TOP_WEEK} a Top rated route needs.`
}

const points = (row: WeekRow) => (row.prevApy === null ? 0 : (row.apy - row.prevApy) * 100)

// The biggest rise and the biggest fall against the week before. A move under 0.05 points isn't news.
function moveParagraphs(week: Week): string[] {
  const moved = week.rows.filter((r) => Math.abs(points(r)) >= 0.05).sort((a, b) => points(b) - points(a))
  const compared = week.rows.filter((r) => r.prevApy !== null)
  if (compared.length === 0) return []
  if (moved.length === 0) return ["No route's average moved by 0.05 points or more against the week before."]
  const up = moved.filter((r) => points(r) > 0)
  const down = moved.filter((r) => points(r) < 0)
  const line = (row: WeekRow, verb: string) =>
    `${routeName(row)} ${verb} the most, by ${Math.abs(points(row)).toFixed(2)} points, from ${percent(row.prevApy as number)} to ${percent(row.apy)}.`
  return [
    `Against the week before, ${count(up.length, "route")} rose and ${count(down.length, "route")} fell by 0.05 points or more.`,
    [up[0] && line(up[0], "rose"), down.length > 0 && line(down[down.length - 1], "fell")].filter(Boolean).join(" "),
  ]
}

export function weekPost(week: Week): WeekPost {
  const tokens = weekTokens(week)
  const moves = moveParagraphs(week)
  const sections: WeekSection[] = [
    ...tokens.map((token) => ({ id: token.toLowerCase(), title: `${token} routes`, paragraphs: [tokenParagraph(week, token)], token })),
    ...(moves.length > 0 ? [{ id: "moves", title: "What moved", paragraphs: moves }] : []),
    {
      id: "method",
      title: "How to read this",
      paragraphs: [
        `APY is the week's average of Hermes's daily readings, Monday to Sunday UTC, and the move is against the week before. Safety Score is the week's median of its daily scores. Top rated means ${TOP_WEEK} or more.`,
        "These are past rates, not a promise of what you will earn.",
      ],
    },
  ]
  const lede = weekLede(week)
  const title = weekTitle(week)
  // Reading time at 230 words a minute: the words, and five to a table row
  const words = [title, lede, ...sections.flatMap((s) => [s.title, ...s.paragraphs])].join(" ").split(/\s+/).length + week.rows.length * 5
  return {
    week,
    href: weekPath(week.start),
    title,
    summary: lede,
    lede,
    kind: "Weekly report",
    date: week.end,
    dateLabel: weekDates(week),
    minutes: Math.max(1, Math.ceil(words / 230)),
    cover: { type: "week", start: week.start },
    facts: [
      ...TOKEN_ORDER.map((token) => {
        const top = topOf(week, token)
        return { label: `Best top rated ${token}`, value: top ? `${routeName(top)}, ${percent(top.apy)}` : "None that week" }
      }),
      { label: "Routes read", value: String(week.rows.length) },
      { label: "Top rated", value: String(week.rows.filter(isTop).length) },
    ],
    sections,
  }
}

const MAINNET_DATE = MAINNET_AT.slice(0, 10)

// Launches with a page of their own: the card opens that page
export const ANNOUNCEMENTS: PostCard[] = [
  {
    href: "/mainnet",
    title: "Hermes is live on Solana mainnet",
    summary: "Every rate side by side, a Safety Score on every route, and a deposit you sign in your own wallet.",
    kind: "Announcement",
    date: MAINNET_DATE,
    dateLabel: dateLabel(MAINNET_DATE),
    cover: { type: "art", name: "temple-parchment" },
  },
  {
    href: "/seeker",
    title: "Hermes for Android is on Seeker",
    summary: "The same routes, Safety Scores and deposits, from the Solana dApp Store on your phone.",
    kind: "Announcement",
    date: "2026-12-14",
    dateLabel: dateLabel("2026-12-14"),
    cover: { type: "art", name: "hermes-oxblood" },
  },
]

// The written posts as cards
export const ARTICLES: PostCard[] = POSTS.map((post) => ({
  href: `/blog/${post.slug}`,
  title: post.title,
  summary: post.summary,
  kind: post.kind,
  date: post.date,
  dateLabel: dateLabel(post.date),
  minutes: post.minutes,
  cover: { type: "art", name: post.cover },
}))

export const loadWeekPosts = async (): Promise<WeekPost[]> => (await loadWeeks()).map(weekPost)

export const newestFirst = (posts: PostCard[]) => [...posts].sort((a, b) => b.date.localeCompare(a.date))

// What to read after a post: the ones next to it, then the newest of the rest
export function nextPosts(all: PostCard[], href: string, limit: number): PostCard[] {
  const posts = newestFirst(all)
  const i = posts.findIndex((p) => p.href === href)
  const near = [posts[i + 1], posts[i - 1]].filter((p): p is PostCard => Boolean(p))
  return [...near, ...posts.filter((p) => p.href !== href && !near.includes(p))].slice(0, limit)
}
