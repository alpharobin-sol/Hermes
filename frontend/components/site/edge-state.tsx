import type React from "react"

import { PageField } from "./page-field"

// The site's quiet pages: not found and something broke. One message and what to do next, over the fresco's sky.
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
    <>
      <PageField art="apollo" labelledBy="edge-title">
        <div className="flex max-w-[560px] flex-col gap-4">
          <span className="eyebrow">{code}</span>
          <h1 id="edge-title" className="text-balance font-display text-display font-medium md:text-display-lg">
            {title}
          </h1>
          <div className="text-body text-muted-foreground md:text-lead">{children}</div>
          <div className="mt-4 flex flex-wrap gap-3">{actions}</div>
        </div>
      </PageField>
      <div className="h-20 md:h-28" />
    </>
  )
}
