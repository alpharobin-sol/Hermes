import type { ReactNode } from "react"

import { cn } from "@/lib/utils"
import { AuroraArt, type AuroraCrop } from "./aurora-art"

// The top of a page on the site: a field of the dawn inset from the screen's edges, under the floating header like the
// landing page's hero, with the page's words low on the left and a piece of the fresco in characters coming out of the
// light on the right (globals.css, .page-field). From 1024px the picture sits beside the words; below that, under them.
// beside: a piece of the product on top of the picture, on its own solid panel; halves: when it needs as much room as the words
export function PageField({
  art,
  beside,
  halves = false,
  compact = false,
  labelledBy,
  children,
}: {
  art?: AuroraCrop
  beside?: ReactNode
  halves?: boolean
  compact?: boolean
  labelledBy?: string
  children: ReactNode
}) {
  return (
    <section aria-labelledby={labelledBy} className="hero-inset">
      <div id="hero-field" data-compact={compact || undefined} data-beside={beside ? "" : undefined} className="page-field text-foreground">
        {art && (
          <div aria-hidden="true" data-crop={art} className="page-field-art">
            <AuroraArt crop={art} sizes="(min-width: 1024px) 58vw, 130vw" eager />
          </div>
        )}
        <div className="page-field-words">
          <div className={cn("site-frame", beside && "grid grid-cols-[minmax(0,1fr)] gap-10 lg:items-end lg:gap-16", beside && (halves ? "lg:grid-cols-2 lg:items-center" : "lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)]"))}>
            <div className="min-w-0">{children}</div>
            {beside}
          </div>
        </div>
      </div>
    </section>
  )
}
