import { ImageResponse } from "next/og"

import { YieldAPI, type YieldRoute } from "@/lib/api/yield-api"
import { asJpeg } from "@/lib/og-jpeg"
import { OG, OgBackdrop, ogFiles } from "@/lib/og-brand"
import { isTopRated } from "@/lib/top-rated"

// The site's share image, for X, Telegram and search: the headline and today's top rated routes with their live APY
// and Route score, beside the hero's figure. Each route has its own image. Drawn on the server and kept for a minute.
// If the API is down the routes are left out, like the landing page.
export const revalidate = 60
export const alt = "Hermes: compare Solana yield before you deposit. Today's top rated routes with their live APY and Route score"
export const size = { width: 1200, height: 630 }
export const contentType = "image/jpeg"

// What you hold: the staking token, or the token a lending route lends
const held = (route: YieldRoute) => (route.category === "liquid-staking" && route.receipt ? route.receipt : route.token)

// The app's order: Route score, then APY
const bySafety = (a: YieldRoute, b: YieldRoute) => (b.safety?.score ?? -1) - (a.safety?.score ?? -1) || b.apy - a.apy

async function topRated(): Promise<YieldRoute[]> {
  try {
    const routes = await YieldAPI.getRoutes(undefined, { revalidate: 60, signal: AbortSignal.timeout(10_000) })
    return routes.filter((route) => route.deposit && isTopRated(route)).sort(bySafety).slice(0, 3)
  } catch {
    return []
  }
}

export default async function Image() {
  const [{ fonts, art, wordmark }, routes] = await Promise.all([ogFiles, topRated()])

  return asJpeg(
    new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: OG.field }}>
          <OgBackdrop art={art} />
          <div style={{ position: "relative", display: "flex", flexDirection: "column", padding: "56px 64px", width: 600, height: "100%" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={wordmark} width={174} height={30} alt="" />
            <div
              style={{
                display: "flex",
                marginTop: 44,
                fontFamily: "Source Serif",
                fontWeight: 500,
                fontSize: 60,
                lineHeight: 1.06,
                letterSpacing: -1.2,
                color: OG.ivory,
              }}
            >
              Compare Solana yield before you deposit.
            </div>
            {routes.length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", marginTop: "auto" }}>
                {routes.map((route) => (
                  <div
                    key={route.id}
                    style={{
                      display: "flex",
                      alignItems: "baseline",
                      justifyContent: "space-between",
                      borderTop: `1px solid ${OG.rule}`,
                      padding: "13px 0",
                      fontFamily: "Onest",
                    }}
                  >
                    <div style={{ display: "flex", fontWeight: 600, fontSize: 22, color: OG.ivory }}>{held(route)}</div>
                    <div style={{ display: "flex", alignItems: "baseline" }}>
                      <div style={{ display: "flex", fontWeight: 400, fontSize: 18, color: OG.ivoryMuted, marginRight: 22 }}>
                        {route.safety ? `Route score ${route.safety.score}` : "Not scored"}
                      </div>
                      <div style={{ display: "flex", fontWeight: 600, fontSize: 22, color: OG.ivory }}>{`${(route.apy * 100).toFixed(2)}%`}</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ display: "flex", marginTop: "auto", fontFamily: "Onest", fontSize: 22, color: OG.ivoryMuted }}>
                Live staking and lending rates, after costs.
              </div>
            )}
          </div>
        </div>
      ),
      { ...size, fonts }
    )
  )
}
