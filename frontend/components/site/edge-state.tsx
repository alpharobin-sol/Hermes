import type React from "react"

// The site's quiet pages: not found and something broke. One message, what to do next, nothing decorative.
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
    <section className="site-frame flex min-h-[60vh] flex-col justify-center py-20 md:py-28">
      <div className="flex max-w-[560px] flex-col gap-4">
        <span className="eyebrow">{code}</span>
        <h1 className="text-balance font-display text-display font-medium md:text-display-lg">{title}</h1>
        <div className="text-body text-muted-foreground md:text-lead">{children}</div>
        <div className="mt-4 flex flex-wrap gap-3">{actions}</div>
      </div>
    </section>
  )
}
