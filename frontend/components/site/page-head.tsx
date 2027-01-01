import type { ReactNode } from "react"
import Link from "next/link"
import { ChevronRight } from "lucide-react"

// The words at the top of every page on the site that isn't the landing page: a label, one serif headline, one line under
// it, and the page's button or facts below. They sit in a PageField, or on the page itself where a page opens with a
// picture of its own (the blog).
export function PageHead({
  id,
  eyebrow,
  title,
  intro,
  children,
}: {
  id?: string
  eyebrow?: string
  title: ReactNode
  intro?: ReactNode
  children?: ReactNode
}) {
  return (
    <header className="flex max-w-[640px] flex-col gap-4">
      {eyebrow && <span className="eyebrow">{eyebrow}</span>}
      <h1 id={id} className="text-balance break-words font-display text-display font-medium md:text-display-lg">
        {title}
      </h1>
      {intro && <p className="max-w-[540px] text-body text-muted-foreground md:text-lead">{intro}</p>}
      {children && <div className="mt-3">{children}</div>}
    </header>
  )
}

// A section's title inside a page, one step under the page's own
export function PageSection({ id, eyebrow, title, intro }: { id?: string; eyebrow?: string; title: ReactNode; intro?: ReactNode }) {
  return (
    <div className="flex max-w-[680px] flex-col gap-3">
      {eyebrow && <span className="eyebrow">{eyebrow}</span>}
      <h2 id={id} className="text-balance font-display text-display-sm font-medium">
        {title}
      </h2>
      {intro && <p className="text-body text-muted-foreground">{intro}</p>}
    </div>
  )
}

// Facts beside a headline: a label over a figure
export function HeadFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="label-caps">{label}</dt>
      <dd className="figure m-0 text-heading font-semibold">{children}</dd>
    </div>
  )
}

export function Breadcrumb({ trail, current }: { trail: { href: string; label: string }[]; current: string }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-8 text-small text-muted-foreground">
      <ol className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0">
        {trail.map((step) => (
          <li key={step.href} className="flex items-center gap-1.5">
            <Link href={step.href} className="transition-colors duration-150 hover:text-foreground">
              {step.label}
            </Link>
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </li>
        ))}
        <li aria-current="page" className="font-medium text-foreground">
          {current}
        </li>
      </ol>
    </nav>
  )
}
