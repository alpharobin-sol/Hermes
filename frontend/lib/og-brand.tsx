import { readFile } from "node:fs/promises"
import { join } from "node:path"

// What every share image shares: the seated Hermes drawn in characters (original, design-system/assets/ascii), the
// site's fonts as static files (the image renderer can't load web fonts or variable fonts) and the parchment lockup
// for the field.
// Each path is written out so the build includes just these files with the server code.
export const OG = {
  field: "#331317",
  ivory: "#F7F2E8",
  ivoryMuted: "#E8D6C8",
  rule: "rgba(247, 242, 232, 0.18)",
  teal: "#5ED0D2",
}

export const ogFiles = Promise.all([
  readFile(join(process.cwd(), "assets/fonts/SourceSerif4Display-500.ttf")),
  readFile(join(process.cwd(), "assets/fonts/Onest-600.ttf")),
  readFile(join(process.cwd(), "assets/fonts/Onest-400.ttf")),
  readFile(join(process.cwd(), "assets/images/hermes-og.jpg")),
  readFile(join(process.cwd(), "public/brand/hermes-wordmark-dark.svg")),
]).then(([serif, onestSemi, onest, art, wordmark]) => ({
  fonts: [
    { name: "Source Serif", data: serif, weight: 500 as const, style: "normal" as const },
    { name: "Onest", data: onestSemi, weight: 600 as const, style: "normal" as const },
    { name: "Onest", data: onest, weight: 400 as const, style: "normal" as const },
  ],
  art: `data:image/jpeg;base64,${art.toString("base64")}`,
  wordmark: `data:image/svg+xml;base64,${wordmark.toString("base64")}`,
}))

// The art across the card, moved right so the figure clears the words, and darkened on the left so the words sit on a
// flat field
export function OgBackdrop({ art }: { art: string }) {
  return (
    <div style={{ position: "absolute", top: 0, left: 0, width: 1200, height: 630, display: "flex" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={art} width={1200} height={630} alt="" style={{ position: "absolute", top: 0, left: 170 }} />
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: 1200,
          height: 630,
          background: `linear-gradient(90deg, ${OG.field} 0%, ${OG.field} 40%, rgba(51, 19, 23, 0.6) 56%, rgba(51, 19, 23, 0) 70%)`,
        }}
      />
    </div>
  )
}
