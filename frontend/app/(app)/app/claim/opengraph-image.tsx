import { readAsset } from "@/lib/asset-file"
import { ImageResponse } from "next/og"

import { asJpeg } from "@/lib/og-jpeg"
import { OG, ogFiles } from "@/lib/og-brand"

// A claim link's preview card, for X, Telegram, WhatsApp and anywhere the link is pasted, on the owner's new card
// template (19 Dec 2026): the field, the Hermes statue drawn in type on the right, the wordmark, an eyebrow, a large
// serif headline and three facts over hairlines. A server never sees what is after the #, and the owner wants the card
// anonymous anyway: it names no amount, token or sender.
export const alt = "Hermes claim link: open it to claim into your own wallet"
export const size = { width: 1200, height: 630 }
export const contentType = "image/jpeg"

const statueFile = readAsset("assets/images/hermes-ascii-statue.jpg")

function Fact({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", width: 156 }}>
      <div style={{ height: 1, background: OG.rule, width: "100%" }} />
      <div style={{ marginTop: 22, fontFamily: "Onest", fontWeight: 400, fontSize: 17, color: OG.ivoryMuted }}>{label}</div>
      <div style={{ marginTop: 12, fontFamily: "Onest", fontWeight: 600, fontSize: 34, letterSpacing: -0.6, lineHeight: 1, color: OG.ivory }}>{value}</div>
      <div style={{ marginTop: 12, fontFamily: "Onest", fontWeight: 400, fontSize: 17, color: OG.ivoryMuted }}>{note}</div>
    </div>
  )
}

export default async function Image() {
  const [{ fonts, wordmark }, statue] = await Promise.all([ogFiles, statueFile])
  return asJpeg(
    new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: OG.field }}>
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
          <div style={{ position: "absolute", left: 540, top: 0, width: 90, height: 630, background: `linear-gradient(90deg, ${OG.field}, rgba(51, 19, 23, 0))` }} />

          <div style={{ position: "relative", display: "flex", flexDirection: "column", padding: "56px 0 0 64px", width: 640, height: "100%" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={wordmark} width={174} height={30} alt="" />

            <div style={{ marginTop: 48, fontFamily: "Onest", fontWeight: 400, fontSize: 17, color: OG.ivoryMuted }}>
              Claim link on Solana
            </div>
            <div style={{ marginTop: 14, fontFamily: "Source Serif", fontWeight: 500, fontSize: 96, lineHeight: 1.02, letterSpacing: -2, color: OG.ivory }}>
              Claim
            </div>
            <div style={{ fontFamily: "Source Serif", fontWeight: 500, fontSize: 96, lineHeight: 1.02, letterSpacing: -2, color: OG.ivory }}>
              your gift
            </div>

            <div style={{ marginTop: "auto", marginBottom: 54, display: "flex", gap: 36 }}>
              <Fact label="From" value="Private" note="No sender shown" />
              <Fact label="Hermes fee" value="0%" note="No sign-up needed" />
              <Fact label="Until claimed" value="Earning" note="It keeps earning" />
            </div>
          </div>
        </div>
      ),
      {
        ...size,
        fonts,
      }
    )
  )
}
