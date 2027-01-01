"use client"

import { useState, type ReactNode } from "react"

const FILTERS = [
  { key: "all", label: "All" },
  { key: "report", label: "Weekly reports" },
  { key: "announcement", label: "Announcements" },
]

// The grid on /blog with its filter. The cards come from the server, each marked with its kind (data-kind): a filter
// only says which kind to hide.
export function PostFilter({ children }: { children: ReactNode }) {
  const [filter, setFilter] = useState("all")
  return (
    <>
      <div role="group" aria-label="Show posts" className="segmented pill-36">
        {FILTERS.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className={`pill text-small font-medium transition-colors duration-150 ${filter === key ? "bg-card text-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <ul
        data-filter={filter}
        className="m-0 mt-8 grid list-none grid-cols-1 gap-x-6 gap-y-10 p-0 data-[filter=announcement]:[&>li:not([data-kind=announcement])]:hidden data-[filter=report]:[&>li:not([data-kind=report])]:hidden sm:grid-cols-2 lg:grid-cols-3"
      >
        {children}
      </ul>
    </>
  )
}
