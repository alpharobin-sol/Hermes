import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { ImageResponse } from "next/og"

import { asJpeg } from "@/lib/og-jpeg"
import { OG, ogFiles } from "@/lib/og-brand"
import { isMainnetLive, MAINNET_DAY, MAINNET_TIME } from "@/lib/mainnet"

// /mainnet's share image, for the countdown post on X and Telegram, in the overhaul's share-image style: the oxblood
// field, the parchment lockup, the date in Source Serif and Onest, and Tala holding up the sealed letter on the dark it
// was rendered on. After the launch it says the mainnet is live. Kept a minute.
export const revalidate = 60
export const alt = "Hermes mainnet goes live on Monday 14 December at 14:00 UTC"
export const size = { width: 1200, height: 630 }
export const contentType = "image/jpeg"

// The dark Tala was rendered on, so the frame and the render meet without a line
const RENDER = "#120c08"

// Written out so the build includes just this file with the server code
const tala = readFile(join(process.cwd(), "public/brand/mascot/tala-render-delivering-square.jpg"))

export default async function Image() {
  const [{ fonts, wordmark }, talaFile] = await Promise.all([ogFiles, tala])
  const live = isMainnetLive()

  return asJpeg(
    new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", background: OG.field, padding: "56px 56px 52px 72px" }}>
          <div style={{ display: "flex", flexDirection: "column", width: 640 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={wordmark} width={209} height={36} alt="" />

            <div style={{ marginTop: 44, display: "flex", fontFamily: "Onest", fontWeight: 600, fontSize: 16, letterSpacing: 1.6, color: OG.ivoryMuted }}>
              MAINNET
            </div>
            <div style={{ marginTop: 16, fontFamily: "Source Serif", fontWeight: 500, fontSize: 84, lineHeight: 1, color: OG.ivory }}>
              {live ? "Mainnet is live" : "Mainnet goes live"}
            </div>
            <div style={{ marginTop: 18, fontFamily: "Source Serif", fontWeight: 500, fontSize: 54, lineHeight: 1.05, color: OG.ivoryMuted }}>
              {live ? `Since ${MAINNET_DAY}` : MAINNET_DAY}
            </div>
            <div style={{ marginTop: 14, fontFamily: "Onest", fontWeight: 600, fontSize: 48, letterSpacing: -1, lineHeight: 1, color: OG.ivory }}>
              {MAINNET_TIME}
            </div>

            <div style={{ marginTop: "auto", display: "flex", borderTop: `1px solid ${OG.rule}`, paddingTop: 18, fontFamily: "Onest", fontWeight: 400, fontSize: 20, color: OG.ivoryMuted }}>
              {live ? "hermesagg.xyz" : "hermesagg.xyz/mainnet"}
            </div>
          </div>

          <div
            style={{
              marginLeft: "auto",
              width: 410,
              display: "flex",
              position: "relative",
              overflow: "hidden",
              borderRadius: 16,
              border: `1px solid ${OG.rule}`,
              background: RENDER,
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`data:image/jpeg;base64,${talaFile.toString("base64")}`}
              width={470}
              height={470}
              style={{ position: "absolute", left: -30, top: 40 }}
              alt=""
            />
          </div>
        </div>
      ),
      { ...size, fonts }
    )
  )
}
