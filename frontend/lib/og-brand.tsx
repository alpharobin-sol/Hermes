import { readAsset } from "@/lib/asset-file"

// What every share image shares: the seated Hermes drawn in characters (original, design-system/assets/ascii), the
// site's fonts as static files (the image renderer can't load web fonts or variable fonts) and the paper lockup
// for the field.
// Each path is written out so the build includes just these files with the server code.
export const OG = {
  field: "#160B08",
  ivory: "#F7E6C4",
  ivoryMuted: "#CDB799",
  rule: "rgba(247, 230, 196, 0.2)",
  teal: "#4FD6D7",
}

export const ogFiles = Promise.all([
  readAsset("assets/fonts/SourceSerif4Display-500.ttf"),
  readAsset("assets/fonts/Onest-600.ttf"),
  readAsset("assets/fonts/Onest-400.ttf"),
  readAsset("assets/images/hermes-og.jpg"),
  readAsset("public/brand/hermes-wordmark-dark.svg"),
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
// flat field. cover: a catalogue cover, 16:9 with its subject in the middle, so it moves further.
export function OgBackdrop({ art, cover }: { art: string; cover?: boolean }) {
  return (
    <div style={{ position: "absolute", top: 0, left: 0, width: 1200, height: 630, display: "flex" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={art} width={cover ? 1120 : 1200} height={630} alt="" style={{ position: "absolute", top: 0, left: cover ? 410 : 170 }} />
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: 1200,
          height: 630,
          background: cover
            ? `linear-gradient(90deg, ${OG.field} 0%, ${OG.field} 42%, rgba(22, 11, 8, 0.75) 54%, rgba(22, 11, 8, 0) 68%)`
            : `linear-gradient(90deg, ${OG.field} 0%, ${OG.field} 40%, rgba(22, 11, 8, 0.6) 56%, rgba(22, 11, 8, 0) 70%)`,
        }}
      />
    </div>
  )
}
