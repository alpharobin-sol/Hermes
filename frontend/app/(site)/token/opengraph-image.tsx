import { ImageResponse } from "next/og"

import { asJpeg } from "@/lib/og-jpeg"
import { OG, OgBackdrop, ogFiles } from "@/lib/og-brand"
import { HERMES_TOKEN } from "@/lib/token"

// /token's share image, for a link to $HERMES on X and Telegram: the token's name large and its address in full, so it
// can be checked from the post itself. Nothing on it moves with the market, so no price: a share image stays in posts
// long after it is drawn.
export const alt = `$${HERMES_TOKEN.symbol}, Hermes's token on Solana: ${HERMES_TOKEN.mint}`
export const size = { width: 1200, height: 630 }
export const contentType = "image/jpeg"

export default async function Image() {
  const { fonts, art, wordmark } = await ogFiles

  return asJpeg(
    new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: OG.field }}>
          <OgBackdrop art={art} />
          <div style={{ position: "relative", display: "flex", flexDirection: "column", padding: "56px 64px", width: "100%", height: "100%" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={wordmark} width={174} height={30} alt="" />
            <div style={{ display: "flex", marginTop: 72, fontFamily: "Onest", fontWeight: 600, fontSize: 20, color: OG.ivoryMuted }}>Token on Solana</div>
            <div style={{ display: "flex", marginTop: 6, fontFamily: "Source Serif", fontWeight: 500, fontSize: 124, lineHeight: 1.05, letterSpacing: -3, color: OG.ivory }}>
              {`$${HERMES_TOKEN.symbol}`}
            </div>
            <div style={{ display: "flex", marginTop: 12, width: 480, fontFamily: "Onest", fontSize: 24, lineHeight: 1.4, color: OG.ivoryMuted }}>
              Launched on Bags. No one can mint more or freeze it.
            </div>
            <div
              style={{
                marginTop: "auto",
                display: "flex",
                flexDirection: "column",
                alignSelf: "flex-start",
                background: "rgba(35, 22, 16, 0.88)",
                border: `1px solid ${OG.rule}`,
                borderRadius: 16,
                padding: "16px 22px",
              }}
            >
              <div style={{ display: "flex", fontFamily: "Onest", fontSize: 16, color: OG.ivoryMuted }}>Contract address</div>
              <div style={{ display: "flex", marginTop: 4, fontFamily: "Onest", fontWeight: 600, fontSize: 22, color: OG.ivory }}>{HERMES_TOKEN.mint}</div>
            </div>
          </div>
        </div>
      ),
      { ...size, fonts }
    )
  )
}
