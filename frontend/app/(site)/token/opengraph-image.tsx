import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { ImageResponse } from "next/og"

import { asJpeg } from "@/lib/og-jpeg"
import { HERMES_TOKEN } from "@/lib/token"

// /token's share image, for a link to $HERMES on X and Telegram: Night, the token's name large, its address in full so
// it can be checked from the post itself, and the wing struck like a coin in gilt rings. Nothing on it moves with the
// market, so no price: a share image stays in posts long after it is drawn.
export const alt = `$${HERMES_TOKEN.symbol}, Hermes's token on Solana: ${HERMES_TOKEN.mint}`
export const size = { width: 1200, height: 630 }
export const contentType = "image/jpeg"

const C = {
  stage: "#0c0a06",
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
  readFile(join(process.cwd(), "public/brand/hermes-app-icon.svg")),
  readFile(join(process.cwd(), "public/brand/hermes-wordmark-dark.svg")),
])

function Diamond({ color = C.gold, size = 9 }: { color?: string; size?: number }) {
  return <div style={{ width: size, height: size, background: color, transform: "rotate(45deg)" }} />
}

export default async function Image() {
  const [cormorant, interSemiBold, inter, icon, wordmark] = await files

  return asJpeg(
    new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", background: C.stage, padding: 18 }}>
          <div
            style={{
              flex: 1,
              display: "flex",
              alignItems: "center",
              background: C.night,
              border: `2px solid ${C.bronze}`,
              borderRadius: 24,
              padding: "40px 48px 36px 56px",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", width: 700, height: "100%" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`data:image/svg+xml;base64,${wordmark.toString("base64")}`} width={186} height={32} alt="" />

              <div
                style={{
                  marginTop: 44,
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
                <div style={{ marginLeft: 12 }}>TOKEN ON SOLANA</div>
              </div>

              <div style={{ marginTop: 14, fontFamily: "Hermes Cormorant", fontWeight: 600, fontSize: 136, lineHeight: 1, color: C.parchment }}>
                {`$${HERMES_TOKEN.symbol}`}
              </div>
              <div style={{ marginTop: 10, fontFamily: "Inter", fontWeight: 500, fontSize: 24, color: C.sand }}>
                Launched on Bags. No one can mint more or freeze it.
              </div>

              <div
                style={{
                  marginTop: "auto",
                  display: "flex",
                  flexDirection: "column",
                  background: C.card,
                  border: `1.5px solid ${C.bronze}`,
                  borderRadius: 16,
                  padding: "14px 20px",
                }}
              >
                <div style={{ fontFamily: "Inter", fontWeight: 600, fontSize: 13, letterSpacing: 1.3, color: C.gilt }}>CONTRACT ADDRESS</div>
                <div style={{ marginTop: 6, fontFamily: "Inter", fontWeight: 600, fontSize: 22, letterSpacing: -0.2, color: C.parchment }}>
                  {HERMES_TOKEN.mint}
                </div>
              </div>
              <div style={{ marginTop: 16, display: "flex", alignItems: "center", fontFamily: "Inter", fontSize: 20, color: C.sand }}>
                <Diamond color={C.gilt} size={8} />
                <div style={{ marginLeft: 12 }}>hermesagg.xyz/token</div>
              </div>
            </div>

            {/* The wing struck like a coin: the app icon in two gilt rings */}
            <div
              style={{
                marginLeft: "auto",
                width: 340,
                height: 340,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 999,
                border: `3px solid ${C.gilt}`,
                background: C.card,
              }}
            >
              <div
                style={{
                  width: 300,
                  height: 300,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 999,
                  border: `1.5px solid ${C.bronze}`,
                  overflow: "hidden",
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`data:image/svg+xml;base64,${icon.toString("base64")}`} width={300} height={300} alt="" />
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
