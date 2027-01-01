// Guido Reni's Aurora (1614, public domain), the painting Hermes's colours come from, redrawn in characters with the
// Hermes disc where Apollo had his head (design-system/assets/ascii/render-fresco.sh). A picture only, never behind
// numbers, never in the app or anything that connects a wallet or signs.

// Apollo with the disc, the Hours on the left, the Hours in the middle
const CROPS = ["apollo", "hours", "dance"] as const
export type AuroraCrop = (typeof CROPS)[number]

export function AuroraArt({ crop, sizes, eager = false, className }: { crop: AuroraCrop; sizes: string; eager?: boolean; className?: string }) {
  const set = (type: "avif" | "webp") => `/art/aurora-${crop}-1000.${type} 1000w, /art/aurora-${crop}-2000.${type} 2000w`
  return (
    <picture className="contents">
      <source type="image/avif" srcSet={set("avif")} sizes={sizes} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`/art/aurora-${crop}-1000.webp`}
        srcSet={set("webp")}
        sizes={sizes}
        alt=""
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        draggable={false}
        className={className}
      />
    </picture>
  )
}
