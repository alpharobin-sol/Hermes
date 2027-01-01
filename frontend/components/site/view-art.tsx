import { cn } from "@/lib/utils"

// One of the Hermes views (public/art/views, drawn in characters by design-system/assets/ascii/views.py) in the
// palette that suits the theme: parchment on light, oxblood on dark. A picture only, never behind numbers, never in a
// dialog that connects a wallet or signs.
export function ViewArt({
  scene,
  width,
  sizes,
  className,
  eager = false,
}: {
  scene: "temple" | "column" | "sun" | "bust"
  width: number // the full render's width; a half-width copy sits beside it
  sizes: string
  className?: string
  eager?: boolean
}) {
  const half = Math.round(width / 2)
  const set = (palette: string, type: "avif" | "webp") =>
    `/art/views/${scene}-${palette}-${half}.${type} ${half}w, /art/views/${scene}-${palette}-${width}.${type} ${width}w`
  return (
    <div aria-hidden="true" className={cn("pointer-events-none select-none", className)}>
      {(["parchment", "oxblood"] as const).map((palette) => (
        <picture key={palette} className={palette === "oxblood" ? "hidden dark:block" : "block dark:hidden"}>
          <source type="image/avif" srcSet={set(palette, "avif")} sizes={sizes} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/art/views/${scene}-${palette}-${half}.webp`}
            srcSet={set(palette, "webp")}
            sizes={sizes}
            alt=""
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            className="block h-auto w-full"
          />
        </picture>
      ))}
    </div>
  )
}
