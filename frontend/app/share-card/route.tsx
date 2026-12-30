import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { ImageResponse } from "next/og"

import { YieldAPI, type YieldRoute } from "@/lib/api/yield-api"
import { asJpeg } from "@/lib/og-jpeg"
import { isTopRated } from "@/lib/top-rated"
import { routeLabel, typeLabel } from "@/lib/route-copy"

// Portfolio's share card (owner's ask, 19 Dec 2026): a picture of what a wallet earns, to download and post, on the
// owner's card template (maroon, the statue in type, the wordmark, an eyebrow, a serif headline, three facts over
// hairlines; the claim link's preview is the same). The browser sends which routes and, if the person chose to show
// them, the amounts Portfolio already shows. The APY and Safety Score are read here from Hermes's live routes, so a
// card never shows a rate Hermes didn't read. No wallet address reaches this route and none is drawn.
export const runtime = "nodejs"

const C = {
  ground: "#331318",
  cream: "#fffaf2",
  muted: "rgba(255, 232, 230, 0.78)",
  rule: "rgba(255, 255, 255, 0.2)",
}

const files = Promise.all([
  readFile(join(process.cwd(), "assets/fonts/HermesCormorant-SemiBold.ttf")),
  readFile(join(process.cwd(), "assets/fonts/HermesInter-SemiBold.ttf")),
  readFile(join(process.cwd(), "assets/fonts/Inter-Medium.ttf")),
  readFile(join(process.cwd(), "assets/images/hermes-ascii-statue.jpg")),
  readFile(join(process.cwd(), "public/brand/hermes-wordmark-dark.svg")),
])

interface CardPosition {
  routeId: string
  amount?: number // what it holds, in its own token
  symbol?: string
  valueUsd?: number | null
}
interface CardRequest {
  positions: CardPosition[] // one: that position's card; several: the whole portfolio's
  showAmounts: boolean
}
interface Fact {
  label: string
  value: string
  note: string
}
interface Card {
  eyebrow: string
  lines: string[]
  facts: Fact[]
}

const pct = (apy: number) => `${(apy * 100).toFixed(2)}%`
const usd = (n: number) =>
  `$${n.toLocaleString("en-US", { maximumFractionDigits: n >= 100 ? 0 : 2, minimumFractionDigits: n >= 100 ? 0 : 2 })}`
const tokens = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 0 : n >= 1 ? 4 : 6 })

function parse(body: unknown): CardRequest | null {
  if (!body || typeof body !== "object") return null
  const b = body as Record<string, unknown>
  if (!Array.isArray(b.positions) || b.positions.length < 1 || b.positions.length > 30) return null
  const positions: CardPosition[] = []
  for (const raw of b.positions) {
    if (!raw || typeof raw !== "object") return null
    const p = raw as Record<string, unknown>
    if (typeof p.routeId !== "string" || !/^[a-z0-9-]{1,48}$/.test(p.routeId)) return null
    const amount = typeof p.amount === "number" && Number.isFinite(p.amount) && p.amount >= 0 && p.amount < 1e12 ? p.amount : undefined
    const symbol = typeof p.symbol === "string" && /^[A-Za-z0-9.]{1,12}$/.test(p.symbol) ? p.symbol : undefined
    const valueUsd =
      typeof p.valueUsd === "number" && Number.isFinite(p.valueUsd) && p.valueUsd >= 0 && p.valueUsd < 1e12 ? p.valueUsd : null
    positions.push({ routeId: p.routeId, amount, symbol, valueUsd })
  }
  return { positions, showAmounts: b.showAmounts === true }
}

function FactCell({ label, value, note }: Fact) {
  return (
    <div style={{ display: "flex", flexDirection: "column", width: 168 }}>
      <div style={{ height: 1, background: C.rule, width: "100%" }} />
      <div style={{ marginTop: 22, fontFamily: "Inter", fontWeight: 500, fontSize: 15, letterSpacing: 1.1, color: C.muted }}>{label}</div>
      <div
        style={{
          marginTop: 12,
          display: "flex",
          fontFamily: "Inter",
          fontWeight: 600,
          fontSize: value.length > 8 ? 28 : 34,
          letterSpacing: -0.6,
          lineHeight: 1,
          color: C.cream,
        }}
      >
        {value}
      </div>
      <div style={{ marginTop: 12, fontFamily: "Inter", fontWeight: 500, fontSize: 17, color: C.muted }}>{note}</div>
    </div>
  )
}

function positionCard(route: YieldRoute, position: CardPosition, showAmounts: boolean): Card {
  const score = route.safety?.score
  const facts: Fact[] = [
    { label: "APY", value: pct(route.apy), note: `Live, ${route.token}` },
    score !== undefined
      ? { label: "SAFETY SCORE", value: `${score}/100`, note: isTopRated(route) ? "Top rated" : score >= 60 ? "Moderate risk" : "Higher risk" }
      : { label: "SAFETY SCORE", value: "—", note: "Not scored yet" },
  ]
  if (showAmounts && position.amount !== undefined) {
    const symbol = position.symbol ?? ""
    facts.push({
      label: "HOLDING",
      value: tokens(position.amount),
      note: position.valueUsd != null ? `${symbol} · ${usd(position.valueUsd)}`.replace(/^ · /, "") : symbol,
    })
  } else if (route.category === "liquid-staking" && route.exitCost != null) {
    facts.push({ label: "EXIT COST", value: pct(route.exitCost), note: "selling back today" })
  } else {
    facts.push({ label: "ROUTE", value: route.name.split(" ")[0], note: typeLabel(route).toLowerCase() })
  }
  return { eyebrow: `${typeLabel(route)} · ${route.token}`.toUpperCase(), lines: [`Earning ${pct(route.apy)}`, `on ${routeLabel(route)}`], facts }
}

function portfolioCard(found: { route: YieldRoute; position: CardPosition }[], showAmounts: boolean): Card {
  const total = found.reduce((sum, f) => sum + (f.position.valueUsd ?? 0), 0)
  const allPriced = total > 0 && found.every((f) => f.position.valueUsd != null)
  // Weighted by what each position is worth when every one is priced, else a plain average
  const apy = allPriced
    ? found.reduce((sum, f) => sum + f.route.apy * (f.position.valueUsd ?? 0), 0) / total
    : found.reduce((sum, f) => sum + f.route.apy, 0) / found.length
  const top = found.filter((f) => isTopRated(f.route)).length
  const routes = found.length
  return {
    eyebrow: "MY SOLANA YIELD",
    lines: [`Earning ${pct(apy)}`, `across ${routes} route${routes === 1 ? "" : "s"}`],
    facts: [
      { label: "APY", value: pct(apy), note: allPriced ? "Weighted, live" : "Average, live" },
      { label: "TOP RATED", value: `${top} of ${routes}`, note: "Safety 80 or more" },
      showAmounts && allPriced
        ? { label: "VALUE", value: usd(total), note: "In US dollars" }
        : { label: "PROTOCOLS", value: String(new Set(found.map((f) => f.route.protocol)).size), note: "routed by Hermes" },
    ],
  }
}

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: "Send the card's positions as JSON." }, { status: 400 })
  }
  return draw(body, null)
}

// The Download button opens this address itself (owner's report, 21 Dec 2026: Download did nothing in a phone's in-app
// browser, which ignores a download made from the page's memory). A plain address served as an attachment is saved by
// the browser or the phone's own download manager. `d` is the same JSON the POST takes, in base64url: route ids and,
// only if the person chose to show them, the amounts, to Hermes's own site and nowhere else.
export async function GET(request: Request) {
  const url = new URL(request.url)
  let body: unknown
  try {
    body = JSON.parse(Buffer.from(url.searchParams.get("d") ?? "", "base64url").toString("utf8"))
  } catch {
    return Response.json({ error: "That isn't a card Hermes can draw." }, { status: 400 })
  }
  const name = (url.searchParams.get("name") ?? "hermes-card").replace(/[^a-z0-9-]/gi, "").slice(0, 60) || "hermes-card"
  return draw(body, `${name}.jpg`)
}

async function draw(body: unknown, attachment: string | null) {
  const card = parse(body)
  if (!card) return Response.json({ error: "That isn't a card Hermes can draw." }, { status: 400 })

  let routes: YieldRoute[]
  try {
    routes = await YieldAPI.getRoutes(undefined, { revalidate: 900, signal: AbortSignal.timeout(10_000) })
  } catch {
    return Response.json({ error: "Hermes couldn't read today's rates. Try again in a minute." }, { status: 503 })
  }
  const found = card.positions
    .map((position) => ({ position, route: routes.find((r) => r.id === position.routeId) }))
    .filter((f): f is { position: CardPosition; route: YieldRoute } => !!f.route)
  if (found.length === 0) return Response.json({ error: "None of these routes has a live rate right now." }, { status: 404 })

  const drawn =
    card.positions.length === 1 ? positionCard(found[0].route, found[0].position, card.showAmounts) : portfolioCard(found, card.showAmounts)
  const [cormorant, interSemiBold, inter, statue, wordmark] = await files
  const longest = Math.max(...drawn.lines.map((l) => l.length))
  const headline = Math.min(96, Math.floor(1150 / Math.max(longest, 1)))

  const image = await asJpeg(
    new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: C.ground }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`data:image/jpeg;base64,${statue.toString("base64")}`}
            width={660}
            height={630}
            style={{ position: "absolute", right: 0, top: 0 }}
            alt=""
          />
          <div
            style={{
              position: "absolute",
              left: 540,
              top: 0,
              width: 90,
              height: 630,
              background: `linear-gradient(90deg, ${C.ground}, rgba(51, 19, 24, 0))`,
            }}
          />
          <div style={{ position: "relative", display: "flex", flexDirection: "column", padding: "56px 0 0 64px", width: 680, height: "100%" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`data:image/svg+xml;base64,${wordmark.toString("base64")}`} width={174} height={30} alt="" />
            <div style={{ marginTop: 48, fontFamily: "Inter", fontWeight: 500, fontSize: 17, letterSpacing: 1.2, color: C.muted }}>
              {drawn.eyebrow}
            </div>
            {drawn.lines.map((line, i) => (
              <div
                key={line}
                style={{
                  marginTop: i === 0 ? 14 : 0,
                  fontFamily: "Hermes Cormorant",
                  fontWeight: 600,
                  fontSize: headline,
                  lineHeight: 1.02,
                  letterSpacing: -1,
                  color: C.cream,
                }}
              >
                {line}
              </div>
            ))}
            <div style={{ marginTop: "auto", marginBottom: 54, display: "flex", gap: 28 }}>
              {drawn.facts.map((f) => (
                <FactCell key={f.label} {...f} />
              ))}
            </div>
          </div>
        </div>
      ),
      {
        width: 1200,
        height: 630,
        fonts: [
          { name: "Hermes Cormorant", data: cormorant, weight: 600, style: "normal" },
          { name: "Inter", data: interSemiBold, weight: 600, style: "normal" },
          { name: "Inter", data: inter, weight: 500, style: "normal" },
        ],
      }
    )
  )
  return new Response(image.body, {
    headers: {
      "content-type": "image/jpeg",
      "cache-control": "no-store",
      ...(attachment ? { "content-disposition": `attachment; filename="${attachment}"`, "x-robots-tag": "noindex" } : {}),
    },
  })
}
