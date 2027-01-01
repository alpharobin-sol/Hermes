import type { ReactNode } from "react"

// The parts a written post is made of, beside the Docs' Table, List and links. Server components, so the words and the
// bars are in the HTML.

// The line a section turns on, larger than the text around it
export function Pull({ children }: { children: ReactNode }) {
  return <p className="my-3 max-w-[30ch] text-balance font-display text-heading font-medium md:text-display-sm">{children}</p>
}

// A chart or a table with its name over it and how to read it under it
export function Figure({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <figure className="m-0 my-4 rounded-card border border-border bg-card p-4 md:p-6 print:break-inside-avoid">
      <figcaption className="text-body font-semibold">{title}</figcaption>
      <div className="mt-5">{children}</div>
      {note && (
        <div className="mt-5 border-t border-hairline pt-4">
          <p className="max-w-[72ch] text-small text-muted-foreground">{note}</p>
        </div>
      )}
    </figure>
  )
}

export interface Bar {
  label: string
  value: number
  text: string // the value as it is read
  strong?: boolean
}

// One measure across a few names, as bars from zero. Groups share the scale, so they compare; max is the scale's end.
export function Bars({ groups, max }: { groups: { title?: string; bars: Bar[] }[]; max: number }) {
  return (
    <div className={groups.length > 1 ? "grid grid-cols-1 gap-8 sm:grid-cols-2 sm:gap-10" : ""}>
      {groups.map((group, g) => (
        <div key={g}>
          {group.title && <p className="mb-3 text-small font-semibold">{group.title}</p>}
          <dl className="m-0 flex flex-col gap-3">
            {group.bars.map((bar) => (
              <div key={bar.label}>
                <div className="flex items-baseline justify-between gap-4 text-small">
                  <dt className={bar.strong ? "font-semibold" : "text-muted-foreground"}>{bar.label}</dt>
                  <dd className="figure m-0 font-semibold">{bar.text}</dd>
                </div>
                <div aria-hidden="true" className="mt-1.5 h-2.5 bg-secondary">
                  <div className="h-full rounded-r-tile bg-[var(--chart-1)] print:[print-color-adjust:exact]" style={{ width: `${Math.max(0.5, (bar.value / max) * 100)}%` }} />
                </div>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  )
}
