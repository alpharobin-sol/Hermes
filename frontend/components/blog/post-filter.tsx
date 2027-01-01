"use client"

import { useState, type ReactNode } from "react"

// short: what a phone has room for
const FILTERS: { key: string; label: string; short?: string }[] = [
  { key: "all", label: "All" },
  { key: "article", label: "Articles" },
  { key: "research", label: "Research" },
  { key: "announcement", label: "Announcements", short: "News" },
]

// The grid on /blog with its filter. The cards come from the server, each marked with its kind (data-kind): a filter
// only says which kind to hide.
export function PostFilter({ children }: { children: ReactNode }) {
  const [filter, setFilter] = useState("all")
  return (
    <>
      <div role="group" aria-label="Show posts" className="segmented pill-36">
        {FILTERS.map(({ key, label, short }) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className={`pill text-small font-medium transition-colors duration-150 ${filter === key ? "bg-card text-foreground dark:bg-secondary" : "text-muted-foreground hover:text-foreground"}`}
          >
            {short ? (
              <>
                <span className="max-sm:hidden">{label}</span>
                <span className="sm:hidden">{short}</span>
              </>
            ) : (
              label
            )}
          </button>
        ))}
      </div>
      <ul
        data-filter={filter}
        className="m-0 mt-8 grid list-none grid-cols-1 gap-x-6 gap-y-10 p-0 data-[filter=announcement]:[&>li:not([data-kind=announcement])]:hidden data-[filter=article]:[&>li:not([data-kind=article])]:hidden data-[filter=research]:[&>li:not([data-kind=research])]:hidden sm:grid-cols-2 lg:grid-cols-3"
      >
        {children}
      </ul>
    </>
  )
}
