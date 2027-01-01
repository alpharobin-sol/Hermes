import { ImageResponse } from "next/og"
import { notFound } from "next/navigation"

import { YieldAPI } from "@/lib/api/yield-api"
import { asJpeg } from "@/lib/og-jpeg"
import { OG, OgBackdrop, ogFiles } from "@/lib/og-brand"
import { isTopRated } from "@/lib/top-rated"
import { exitStat, routeLabel, routeSlug, typeLabel } from "@/lib/route-copy"

// Each route's share image, for X, Telegram and search: its live APY, Safety Score and exit beside the hero's figure.
// Drawn on the server and kept for an hour, like the page. A failed read throws, so the last good image stays.
export const revalidate = 3600
export const alt = "A Hermes route with its live APY, Safety Score and exit"
export const size = { width: 1200, height: 630 }
export const contentType = "image/jpeg"

// Like the pages: none drawn at build time, each drawn on its first request and kept for an hour
export async function generateStaticParams() {
  return []
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", borderTop: `1px solid ${OG.rule}`, paddingTop: 14, marginRight: 36 }}>
      <div style={{ display: "flex", fontFamily: "Onest", fontWeight: 600, fontSize: 14, letterSpacing: 1, color: OG.ivoryMuted }}>
        {label.toUpperCase()}
      </div>
      <div style={{ display: "flex", fontFamily: "Onest", fontWeight: 600, fontSize: 40, color: OG.ivory, marginTop: 6 }}>{value}</div>
      <div style={{ display: "flex", fontFamily: "Onest", fontWeight: 400, fontSize: 17, color: OG.ivoryMuted, marginTop: 4 }}>{note}</div>
    </div>
  )
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (!/^[a-z0-9-]{1,48}$/.test(slug)) notFound()
  const routes = await YieldAPI.getRoutes(undefined, { revalidate: 60, signal: AbortSignal.timeout(10_000) })
  const route = routes.find((candidate) => routeSlug(candidate) === slug)
  if (!route) notFound()

  const { fonts, art, wordmark } = await ogFiles
  const label = routeLabel(route)
  // One line at any length: "JitoSOL" large, "Jupiter Lend USDT" smaller
  const titleSize = Math.min(84, Math.floor(1000 / Math.max(label.length, 1)))
  const exit = exitStat(route)

  return asJpeg(
    new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: OG.field }}>
          <OgBackdrop art={art} />
          <div style={{ position: "relative", display: "flex", flexDirection: "column", padding: "56px 64px", width: 660, height: "100%" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={wordmark} width={174} height={30} alt="" />
            <div style={{ display: "flex", marginTop: 48, fontFamily: "Onest", fontWeight: 600, fontSize: 16, letterSpacing: 1.2, color: OG.ivoryMuted }}>
              {`${typeLabel(route)} · ${route.token}`.toUpperCase()}
            </div>
            <div
              style={{
                display: "flex",
                marginTop: 10,
                fontFamily: "Source Serif",
                fontWeight: 500,
                fontSize: titleSize,
                lineHeight: 1.05,
                letterSpacing: -1.5,
                color: OG.ivory,
              }}
            >
              {`${label} APY today`}
            </div>
            <div style={{ display: "flex", marginTop: "auto" }}>
              <Stat label="APY" value={`${(route.apy * 100).toFixed(2)}%`} note={`Live, ${route.token}`} />
              <Stat
                label="Safety Score"
                value={route.safety ? `${route.safety.score}/100` : "Not scored"}
                note={isTopRated(route) ? "Top rated" : route.safety ? "Below Top rated" : "Waiting on data"}
              />
              {exit && <Stat label={route.category === "liquid-staking" ? "Exit cost" : "Exit"} value={exit.value} note={route.category === "liquid-staking" ? "selling back today" : exit.label} />}
            </div>
          </div>
        </div>
      ),
      { ...size, fonts }
    )
  )
}
