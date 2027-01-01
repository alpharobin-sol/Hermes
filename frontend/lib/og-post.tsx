import { ImageResponse } from "next/og"

import { readAsset } from "@/lib/asset-file"
import { asJpeg } from "@/lib/og-jpeg"
import { OG, OgBackdrop, ogFiles } from "@/lib/og-brand"
import type { CoverName } from "@/lib/posts"

// A catalogue cover on the field, whatever ground it wears on the blog (design-system/assets/ascii/render-covers.sh)
const coverArt = async (cover: CoverName) =>
  `data:image/jpeg;base64,${(await readAsset(`assets/images/covers/${cover.split("-")[0]}.jpg`)).toString("base64")}`

// The blog's share image: what it is, the title and one line, beside the post's cover or the seated Hermes
export async function postImage({ label, title, line, cover }: { label: string; title: string; line?: string; cover?: CoverName }) {
  const { fonts, art: hermes, wordmark } = await ogFiles
  const art = cover ? await coverArt(cover) : hermes
  return asJpeg(
    new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: OG.field }}>
          <OgBackdrop art={art} cover={Boolean(cover)} />
          <div style={{ position: "relative", display: "flex", flexDirection: "column", padding: "56px 64px", width: "100%", height: "100%" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={wordmark} width={174} height={30} alt="" />
            <div style={{ display: "flex", marginTop: "auto", fontFamily: "Onest", fontWeight: 600, fontSize: 22, color: OG.ivoryMuted }}>{label}</div>
            <div style={{ display: "flex", marginTop: 14, width: 560, fontFamily: "Source Serif", fontWeight: 500, fontSize: 64, lineHeight: 1.1, letterSpacing: -1.4, color: OG.ivory }}>
              {title}
            </div>
            {line && <div style={{ display: "flex", marginTop: 20, width: 560, fontFamily: "Onest", fontSize: 24, lineHeight: 1.4, color: OG.ivoryMuted }}>{line}</div>}
          </div>
        </div>
      ),
      { width: 1200, height: 630, fonts }
    )
  )
}
