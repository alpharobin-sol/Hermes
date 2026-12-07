import type React from "react"

import { ViewArt } from "./view-art"

// The site's quiet pages: not found and something broke. One message and what to do next, with a single column drawn
// in characters beside it on wide screens.
export function EdgeState({
  code,
  title,
  children,
  actions,
}: {
  code: string
  title: string
  children: React.ReactNode
  actions: React.ReactNode
}) {
  return (
    <section className="site-frame grid min-h-[60vh] items-center gap-12 py-20 md:py-28 lg:grid-cols-[minmax(0,1fr)_260px]">
      <div className="flex max-w-[560px] flex-col gap-4">
        <span className="eyebrow">{code}</span>
        <h1 className="text-balance font-display text-display font-medium md:text-display-lg">{title}</h1>
        <div className="text-body text-muted-foreground md:text-lead">{children}</div>
        <div className="mt-4 flex flex-wrap gap-3">{actions}</div>
      </div>
      <ViewArt scene="column" width={800} sizes="260px" className="hidden overflow-hidden rounded-card lg:block" />
    </section>
  )
}
