import { ImageResponse } from "next/og"

import { readAsset } from "@/lib/asset-file"
import { isMainnetLive, MAINNET_DAY, MAINNET_TIME } from "@/lib/mainnet"
import { asJpeg } from "@/lib/og-jpeg"
import { OG, ogFiles } from "@/lib/og-brand"

// /mainnet's share image, for X and Telegram: the date in large type on the field, and Tala holding up the sealed
// letter, framed. After the launch it says the mainnet is live. Kept an hour.
export const revalidate = 3600
export const alt = "Hermes mainnet, live since Monday 14 December at 14:00 UTC"
export const size = { width: 1200, height: 630 }
export const contentType = "image/jpeg"

const tala = readAsset("public/brand/mascot/tala-render-delivering-square.jpg")

export default async function Image() {
  const [{ fonts, wordmark }, render] = await Promise.all([ogFiles, tala])
  const live = isMainnetLive()

  return asJpeg(
    new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", background: OG.field, padding: "56px 64px" }}>
          <div style={{ display: "flex", flexDirection: "column", width: 560, height: "100%" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={wordmark} width={174} height={30} alt="" />
            <div style={{ display: "flex", marginTop: 72, fontFamily: "Source Serif", fontWeight: 500, fontSize: 84, lineHeight: 1.04, letterSpacing: -2, color: OG.ivory }}>
              {live ? "Mainnet is live" : "Mainnet goes live"}
            </div>
            <div style={{ display: "flex", flexDirection: "column", marginTop: 28, fontFamily: "Onest", fontWeight: 600, fontSize: 32, lineHeight: 1.35, color: OG.ivory }}>
              <div style={{ display: "flex" }}>{live ? `Since ${MAINNET_DAY}` : MAINNET_DAY}</div>
              <div style={{ display: "flex", color: OG.ivoryMuted }}>{MAINNET_TIME}</div>
            </div>
            <div style={{ display: "flex", marginTop: "auto", fontFamily: "Onest", fontSize: 22, color: OG.ivoryMuted }}>
              {live ? "hermesagg.xyz" : "hermesagg.xyz/mainnet"}
            </div>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`data:image/jpeg;base64,${render.toString("base64")}`}
            width={480}
            height={480}
            style={{ marginLeft: "auto", borderRadius: 20, border: `1px solid ${OG.rule}` }}
            alt=""
          />
        </div>
      ),
      { ...size, fonts }
    )
  )
}
