import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { ImageResponse } from "next/og"

import { asJpeg } from "@/lib/og-jpeg"

// A claim link's preview card, for X, Telegram, WhatsApp and anywhere the link is pasted, on the owner's new card
// template (19 Dec 2026): deep maroon, the Hermes statue drawn in type on the right, the wordmark, an eyebrow, a large
// serif headline and three facts over hairlines. A server never sees what is after the #, and the owner wants the card
// anonymous anyway: it names no amount, token or sender.
export const alt = "Hermes claim link: open it to claim into your own wallet"
export const size = { width: 1200, height: 630 }
export const contentType = "image/jpeg"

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

function Fact({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", width: 156 }}>
      <div style={{ height: 1, background: C.rule, width: "100%" }} />
      <div style={{ marginTop: 22, fontFamily: "Inter", fontWeight: 500, fontSize: 15, letterSpacing: 1.1, color: C.muted }}>{label}</div>
      <div style={{ marginTop: 12, fontFamily: "Inter", fontWeight: 600, fontSize: 34, letterSpacing: -0.6, lineHeight: 1, color: C.cream }}>{value}</div>
      <div style={{ marginTop: 12, fontFamily: "Inter", fontWeight: 500, fontSize: 17, color: C.muted }}>{note}</div>
    </div>
  )
}

export default async function Image() {
  const [cormorant, interSemiBold, inter, statue, wordmark] = await files
  return asJpeg(
    new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: C.ground }}>
          {/* The statue, drawn in type, fills the right of the card */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`data:image/jpeg;base64,${statue.toString("base64")}`}
            width={660}
            height={630}
            style={{ position: "absolute", right: 0, top: 0 }}
            alt=""
          />
          {/* Blends the statue's left edge into the ground */}
          <div style={{ position: "absolute", left: 540, top: 0, width: 90, height: 630, background: `linear-gradient(90deg, ${C.ground}, rgba(51, 19, 24, 0))` }} />

          <div style={{ position: "relative", display: "flex", flexDirection: "column", padding: "56px 0 0 64px", width: 640, height: "100%" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`data:image/svg+xml;base64,${wordmark.toString("base64")}`} width={174} height={30} alt="" />

            <div style={{ marginTop: 48, fontFamily: "Inter", fontWeight: 500, fontSize: 17, letterSpacing: 1.2, color: C.muted }}>
              CLAIM LINK · SOLANA
            </div>
            <div style={{ marginTop: 14, fontFamily: "Hermes Cormorant", fontWeight: 600, fontSize: 96, lineHeight: 1.02, letterSpacing: -1, color: C.cream }}>
              Claim
            </div>
            <div style={{ fontFamily: "Hermes Cormorant", fontWeight: 600, fontSize: 96, lineHeight: 1.02, letterSpacing: -1, color: C.cream }}>
              your gift
            </div>

            <div style={{ marginTop: "auto", marginBottom: 54, display: "flex", gap: 36 }}>
              <Fact label="FROM" value="Private" note="No sender shown" />
              <Fact label="HERMES FEE" value="None" note="No sign-up needed" />
              <Fact label="UNTIL CLAIMED" value="Earning" note="It keeps earning" />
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
