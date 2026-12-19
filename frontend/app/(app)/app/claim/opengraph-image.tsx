import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { ImageResponse } from "next/og"

import { asJpeg } from "@/lib/og-jpeg"

// A claim link's preview card, for X, Telegram, WhatsApp and anywhere the link is pasted. A server never sees what is
// after the #, so the card names no amount, token or sender: it says what the link is and how to claim it, on the
// share images' Aurora palette with the fresco of Hermes in an arch.
export const alt = "A gift on Solana through Hermes: open the link to claim a position that keeps earning"
export const size = { width: 1200, height: 630 }
export const contentType = "image/jpeg"

const C = {
  plaster: "#f6ead0",
  vellum: "#fcf5e6",
  umber: "#2b140e",
  sienna: "#6b4a36",
  terracotta: "#8e3b1f",
  gilt: "#b99467",
  frame: "#cdb185",
}

const files = Promise.all([
  readFile(join(process.cwd(), "assets/fonts/HermesCormorant-SemiBold.ttf")),
  readFile(join(process.cwd(), "assets/fonts/HermesInter-SemiBold.ttf")),
  readFile(join(process.cwd(), "assets/fonts/Inter-Medium.ttf")),
  readFile(join(process.cwd(), "assets/images/hermes-caduceus.jpg")),
  readFile(join(process.cwd(), "public/brand/hermes-wordmark-light.svg")),
])

function Diamond({ color = C.gilt, size = 10 }: { color?: string; size?: number }) {
  return <div style={{ width: size, height: size, background: color, transform: "rotate(45deg)" }} />
}

function Fact({ children }: { children: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", marginTop: 14, fontFamily: "Inter", fontWeight: 500, fontSize: 24, color: C.umber }}>
      <Diamond size={9} />
      <div style={{ marginLeft: 16 }}>{children}</div>
    </div>
  )
}

export default async function Image() {
  const [cormorant, interSemiBold, inter, fresco, wordmark] = await files
  return asJpeg(
    new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", background: C.plaster, padding: 18 }}>
          <div
            style={{
              flex: 1,
              display: "flex",
              background: C.vellum,
              border: `2px solid ${C.gilt}`,
              borderRadius: 6,
              padding: "40px 40px 36px 56px",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", width: 660 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`data:image/svg+xml;base64,${wordmark.toString("base64")}`} width={209} height={36} alt="" />

              <div
                style={{
                  marginTop: 38,
                  display: "flex",
                  alignItems: "center",
                  alignSelf: "flex-start",
                  border: `1.5px solid ${C.frame}`,
                  borderRadius: 999,
                  padding: "7px 18px",
                  fontFamily: "Inter",
                  fontWeight: 600,
                  fontSize: 16,
                  letterSpacing: 1.2,
                  color: C.terracotta,
                }}
              >
                <Diamond size={8} />
                <div style={{ marginLeft: 12 }}>CLAIM LINK · SOLANA</div>
              </div>

              <div style={{ marginTop: 22, fontFamily: "Hermes Cormorant", fontWeight: 600, fontSize: 104, lineHeight: 1, color: C.umber }}>
                A gift on Solana
              </div>
              <div style={{ marginTop: 14, fontFamily: "Inter", fontWeight: 500, fontSize: 28, lineHeight: 1.3, color: C.sienna }}>
                Someone sent you a position that keeps earning.
              </div>

              <div style={{ marginTop: "auto", display: "flex", flexDirection: "column" }}>
                <Fact>Claim it into your own wallet</Fact>
                <Fact>No SOL needed to claim</Fact>
              </div>

              <div style={{ marginTop: 26, display: "flex", fontFamily: "Inter", fontWeight: 600, fontSize: 19, color: C.sienna }}>
                Open the link to claim · hermesagg.xyz
              </div>
            </div>

            {/* Hermes in flight in an arch, as on the route cards */}
            <div
              style={{
                marginLeft: "auto",
                width: 360,
                display: "flex",
                padding: 6,
                border: `2px solid ${C.gilt}`,
                borderRadius: "180px 180px 4px 4px",
                background: C.plaster,
              }}
            >
              <div style={{ flex: 1, display: "flex", position: "relative", overflow: "hidden", borderRadius: "174px 174px 2px 2px" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`data:image/jpeg;base64,${fresco.toString("base64")}`}
                  width={464}
                  height={560}
                  style={{ position: "absolute", left: -88, top: -10 }}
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
