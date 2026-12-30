import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { ImageResponse } from "next/og"

import { asJpeg } from "@/lib/og-jpeg"
import { isMainnetLive, MAINNET_DAY, MAINNET_TIME } from "@/lib/mainnet"

// /mainnet's share image, for the countdown post on X and Telegram: Night like the countdown film, the date in large
// type, and Tala holding up the sealed letter in an arch. After the launch it says the mainnet is live. Kept an hour.
export const revalidate = 3600
export const alt = "Hermes mainnet goes live on Monday 14 December at 14:00 UTC"
export const size = { width: 1200, height: 630 }
export const contentType = "image/jpeg"

const C = {
  stage: "#0c0a06",
  // the dark Tala was rendered on, so the arch and the render meet without a line
  render: "#120c08",
  night: "#160b08",
  card: "#21130e",
  parchment: "#f7e6c4",
  sand: "#c7a988",
  gold: "#f2c585",
  bronze: "#6b4a36",
  gilt: "#b99467",
}

// Each path written out so the build includes just these files with the server code
const files = Promise.all([
  readFile(join(process.cwd(), "assets/fonts/HermesCormorant-SemiBold.ttf")),
  readFile(join(process.cwd(), "assets/fonts/HermesInter-SemiBold.ttf")),
  readFile(join(process.cwd(), "assets/fonts/Inter-Medium.ttf")),
  readFile(join(process.cwd(), "public/brand/mascot/tala-render-delivering-square.jpg")),
  readFile(join(process.cwd(), "public/brand/hermes-wordmark-dark.svg")),
])

function Diamond({ color = C.gold, size = 9 }: { color?: string; size?: number }) {
  return <div style={{ width: size, height: size, background: color, transform: "rotate(45deg)" }} />
}

export default async function Image() {
  const [cormorant, interSemiBold, inter, tala, wordmark] = await files
  const live = isMainnetLive()

  return asJpeg(
    new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", background: C.stage, padding: 18 }}>
          <div
            style={{
              flex: 1,
              display: "flex",
              background: C.night,
              border: `2px solid ${C.bronze}`,
              borderRadius: 6,
              padding: "40px 40px 36px 56px",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", width: 640 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`data:image/svg+xml;base64,${wordmark.toString("base64")}`} width={209} height={36} alt="" />

              <div
                style={{
                  marginTop: 40,
                  display: "flex",
                  alignItems: "center",
                  alignSelf: "flex-start",
                  border: `1.5px solid ${C.bronze}`,
                  borderRadius: 999,
                  padding: "7px 18px",
                  fontFamily: "Inter",
                  fontWeight: 600,
                  fontSize: 16,
                  letterSpacing: 1.6,
                  color: C.gold,
                }}
              >
                <Diamond size={8} />
                <div style={{ marginLeft: 12 }}>MAINNET</div>
              </div>

              <div style={{ marginTop: 22, fontFamily: "Hermes Cormorant", fontWeight: 600, fontSize: 88, lineHeight: 1, color: C.parchment }}>
                {live ? "Mainnet is live" : "Mainnet goes live"}
              </div>
              <div style={{ marginTop: 18, fontFamily: "Hermes Cormorant", fontWeight: 600, fontSize: 58, lineHeight: 1.05, color: C.gold }}>
                {live ? `Since ${MAINNET_DAY}` : MAINNET_DAY}
              </div>
              <div style={{ marginTop: 14, fontFamily: "Inter", fontWeight: 600, fontSize: 50, letterSpacing: -1, lineHeight: 1, color: C.parchment }}>
                {MAINNET_TIME}
              </div>

              <div style={{ marginTop: "auto", display: "flex", alignItems: "center", fontFamily: "Inter", fontSize: 20, color: C.sand }}>
                <Diamond color={C.gilt} size={8} />
                <div style={{ marginLeft: 12 }}>{live ? "hermesagg.xyz" : "hermesagg.xyz/mainnet"}</div>
              </div>
            </div>

            {/* Tala in an arch, on the dark it was rendered on */}
            <div
              style={{
                marginLeft: "auto",
                width: 410,
                display: "flex",
                padding: 6,
                border: `2px solid ${C.bronze}`,
                borderRadius: "205px 205px 4px 4px",
                background: C.render,
              }}
            >
              <div style={{ flex: 1, display: "flex", position: "relative", overflow: "hidden", borderRadius: "199px 199px 2px 2px" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`data:image/jpeg;base64,${tala.toString("base64")}`}
                  width={470}
                  height={470}
                  style={{ position: "absolute", left: -35, top: 36 }}
                  alt=""
                />
              </div>
            </div>
          </div>
        </div>
      ),
      {
        ...size,
        fonts: [
          { name: "Hermes Cormorant", data: cormorant, weight: 600, style: "normal" },
          { name: "Inter", data: interSemiBold, weight: 600, style: "normal" },
          { name: "Inter", data: inter, weight: 500, style: "normal" },
        ],
      }
    )
  )
}
