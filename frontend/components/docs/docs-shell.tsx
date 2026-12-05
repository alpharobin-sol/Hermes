"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, CornerDownLeft, Search } from "lucide-react"

import { cn } from "@/lib/utils"
import { DOC_GROUPS, DOC_PAGES, LEGACY_ANCHORS, docForPath, docHref } from "@/lib/docs"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"

// The Docs shell's moving parts, after Aave's docs: the grouped sidebar, the "On this page" list that follows the
// reader, the phone menu, search (Ctrl K or ⌘K) and Previous and Next. Each reads the page from the pathname, so it
// renders on the server too.

const OPEN_SEARCH = "hermes:docs-search"

function openSearch() {
  window.dispatchEvent(new Event(OPEN_SEARCH))
}

const OUT_LINKS = [
  { href: "/routes", label: "Every route", external: false },
  { href: "https://x.com/Hermes_agg", label: "X", external: true },
  { href: "https://t.me/+I2pSaIdIykgwMDQ0", label: "Telegram", external: true },
]

function SearchButton({ className }: { className?: string }) {
  const [keys, setKeys] = useState("Ctrl K")
  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setKeys("⌘K")
  }, [])
  return (
    <button
      type="button"
      onClick={openSearch}
      className={cn(
        "flex h-10 w-full items-center gap-2 rounded-[4px] border border-frame bg-card px-3 text-small text-muted-foreground hover:border-gilt hover:text-foreground",
        className
      )}
    >
      <Search className="size-4 shrink-0" aria-hidden="true" />
      <span className="flex-1 text-left">Search Docs</span>
      <kbd className="rounded-[2px] border border-hairline px-1.5 font-sans text-micro">{keys}</kbd>
    </button>
  )
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const current = docForPath(usePathname())
  return (
    <nav aria-label="Docs" className="flex flex-col gap-6">
      {DOC_GROUPS.map((group) => (
        <div key={group.title}>
          <p className="label-caps mb-2 px-2">{group.title}</p>
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {group.pages.map((page) => {
              const active = current?.slug === page.slug
              return (
                <li key={page.slug}>
                  <Link
                    href={docHref(page.slug)}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-8 items-center rounded-[4px] px-2 py-1 text-small",
                      active ? "bg-ink-surface text-ink" : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                    )}
                  >
                    {page.title}
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
      <ul className="m-0 flex list-none flex-col gap-0.5 border-t border-hairline p-0 pt-4">
        {OUT_LINKS.map((link) => (
          <li key={link.href}>
            {link.external ? (
              <a
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-8 items-center justify-between rounded-[4px] px-2 py-1 text-small text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                {link.label}
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </a>
            ) : (
              <Link
                href={link.href}
                onClick={onNavigate}
                className="flex min-h-8 items-center justify-between rounded-[4px] px-2 py-1 text-small text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                {link.label}
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            )}
          </li>
        ))}
      </ul>
    </nav>
  )
}

// Desktop: search over the grouped pages, sticky beside the page
export function DocsSidebar() {
  return (
    <div className="flex flex-col gap-6">
      <SearchButton />
      <NavList />
    </div>
  )
}

// Phones and tablets: a bar with the current page that opens the same list, and search beside it
export function DocsMobileNav() {
  const pathname = usePathname()
  const current = docForPath(pathname)
  const [open, setOpen] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => setOpen(false), [pathname])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false)
    const onDown = (e: PointerEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("pointerdown", onDown)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("pointerdown", onDown)
    }
  }, [open])

  return (
    <div ref={panelRef} className="sticky top-16 z-30 -mx-4 border-b border-hairline bg-background/95 px-4 backdrop-blur md:top-[76px] md:-mx-8 md:px-8 lg:hidden">
      <div className="flex h-12 items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="docs-mobile-menu"
          className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-[4px] px-2 text-left text-small hover:bg-secondary"
        >
          <span className="shrink-0 text-muted-foreground">{current?.group ?? "Docs"}</span>
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="truncate font-semibold">{current?.title ?? "Docs"}</span>
          <ChevronDown className={cn("ml-auto size-4 shrink-0 text-muted-foreground", open && "rotate-180")} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={openSearch}
          aria-label="Search Docs"
          className="flex size-10 shrink-0 items-center justify-center rounded-[4px] border border-frame text-muted-foreground hover:border-gilt hover:text-foreground"
        >
          <Search className="size-4" aria-hidden="true" />
        </button>
      </div>
      {open && (
        <div id="docs-mobile-menu" className="max-h-[calc(100dvh-140px)] overflow-y-auto border-t border-hairline pb-6 pt-4">
          <NavList onNavigate={() => setOpen(false)} />
        </div>
      )}
    </div>
  )
}

// "On this page": the page's sections, the one being read in teal ink
export function DocsToc() {
  const current = docForPath(usePathname())
  const sections = useMemo(() => current?.sections ?? [], [current])
  const [active, setActive] = useState<string | null>(null)

  useEffect(() => {
    setActive(sections[0]?.id ?? null)
    if (!sections.length) return
    // The section being read is the last one whose top has passed a line a third of the way down the screen
    const pick = () => {
      const line = window.innerHeight / 3
      let id = sections[0].id
      for (const section of sections) {
        const el = document.getElementById(section.id)
        if (el && el.getBoundingClientRect().top <= line) id = section.id
      }
      // At the very bottom the last section is the one in view, however short it is
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) id = sections[sections.length - 1].id
      setActive(id)
    }
    let frame = 0
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(pick)
    }
    pick()
    window.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("resize", onScroll)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("resize", onScroll)
    }
  }, [sections])

  if (!sections.length) return null
  return (
    <nav aria-label="On this page">
      <p className="label-caps mb-3">On this page</p>
      <ul className="m-0 flex list-none flex-col p-0">
        {sections.map((section) => (
          <li key={section.id}>
            <a
              href={`#${section.id}`}
              aria-current={active === section.id ? "location" : undefined}
              className={cn(
                "block border-l py-1.5 pl-3 text-small",
                active === section.id
                  ? "border-ink text-ink"
                  : "border-hairline text-muted-foreground hover:border-frame hover:text-foreground"
              )}
            >
              {section.title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}

// Previous and Next, in the order of the sidebar
export function DocsPager() {
  const current = docForPath(usePathname())
  if (!current) return null
  const i = DOC_PAGES.findIndex((p) => p.slug === current.slug)
  const prev = DOC_PAGES[i - 1]
  const next = DOC_PAGES[i + 1]
  const card = "flex flex-col gap-1 rounded-[4px] border border-hairline bg-card px-4 py-3 hover:border-frame hover:bg-secondary/60"
  return (
    <nav aria-label="Previous and next" className="mt-16 grid gap-3 border-t border-hairline pt-8 sm:grid-cols-2">
      {prev ? (
        <Link href={docHref(prev.slug)} className={card}>
          <span className="flex items-center gap-1 text-small text-muted-foreground">
            <ChevronLeft className="size-3.5" aria-hidden="true" />
            Previous
          </span>
          <span className="text-body font-semibold">{prev.title}</span>
        </Link>
      ) : (
        <span className="hidden sm:block" />
      )}
      {next && (
        <Link href={docHref(next.slug)} className={cn(card, "items-end text-right")}>
          <span className="flex items-center gap-1 text-small text-muted-foreground">
            Next
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </span>
          <span className="text-body font-semibold">{next.title}</span>
        </Link>
      )}
    </nav>
  )
}

type Hit = { href: string; title: string; context: string }

// Every page and every section, with the words each can be found by
const INDEX: (Hit & { haystack: string })[] = DOC_PAGES.flatMap((page) => [
  {
    href: docHref(page.slug),
    title: page.title,
    context: page.group,
    haystack: `${page.title} ${page.summary} ${page.group} ${page.keywords ?? ""}`.toLowerCase(),
  },
  ...page.sections.map((section) => ({
    href: docHref(page.slug, section.id),
    title: section.title,
    context: page.title,
    haystack: `${section.title} ${page.title} ${page.keywords ?? ""}`.toLowerCase(),
  })),
])

function find(query: string): Hit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return DOC_PAGES.map((p) => ({ href: docHref(p.slug), title: p.title, context: p.group }))
  // A page or section whose title has the words comes before one that only mentions them
  return INDEX.filter((hit) => words.every((w) => hit.haystack.includes(w)))
    .map((hit) => ({ hit, score: words.every((w) => hit.title.toLowerCase().includes(w)) ? 0 : 1 }))
    .sort((a, b) => a.score - b.score)
    .slice(0, 10)
    .map(({ hit }) => hit)
}

// Search: Ctrl K or ⌘K anywhere in the Docs, or the search button
export function DocsSearch() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState(0)
  const hits = useMemo(() => find(query), [query])

  useEffect(() => {
    const show = () => setOpen(true)
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setOpen((v) => !v)
      }
    }
    window.addEventListener(OPEN_SEARCH, show)
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener(OPEN_SEARCH, show)
      window.removeEventListener("keydown", onKey)
    }
  }, [])
  useEffect(() => setSelected(0), [query])

  const go = (hit: Hit | undefined) => {
    if (!hit) return
    setOpen(false)
    setQuery("")
    router.push(hit.href)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        showCloseButton={false}
        className="top-[12vh] max-w-[560px] translate-y-0 gap-0 rounded-[4px] border-gilt bg-card p-1 shadow-[0_24px_64px_rgba(0,0,0,0.45)] sm:max-w-[560px]"
      >
        <div className="plaque-inner overflow-hidden">
          <DialogTitle className="sr-only">Search Docs</DialogTitle>
          <DialogDescription className="sr-only">Type to find a page or a section. Enter opens it.</DialogDescription>
          <div className="flex items-center gap-3 border-b border-hairline px-4">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault()
                  setSelected((s) => Math.min(s + 1, hits.length - 1))
                } else if (e.key === "ArrowUp") {
                  e.preventDefault()
                  setSelected((s) => Math.max(s - 1, 0))
                } else if (e.key === "Enter") {
                  e.preventDefault()
                  go(hits[selected])
                }
              }}
              placeholder="Search Docs"
              aria-label="Search Docs"
              aria-controls="docs-search-results"
              className="h-14 min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-placeholder"
            />
            <kbd className="rounded-[2px] border border-hairline px-1.5 font-sans text-micro text-muted-foreground">Esc</kbd>
          </div>
          <ul id="docs-search-results" role="listbox" aria-label="Results" className="m-0 max-h-[50vh] list-none overflow-y-auto p-2">
            {hits.length === 0 && <li className="px-3 py-6 text-center text-small text-muted-foreground">Nothing in the Docs matches that</li>}
            {hits.map((hit, i) => (
              <li key={hit.href} role="option" aria-selected={i === selected}>
                <Link
                  href={hit.href}
                  onClick={(e) => {
                    e.preventDefault()
                    go(hit)
                  }}
                  onMouseMove={() => setSelected(i)}
                  className={cn(
                    "flex items-center justify-between gap-3 rounded-[4px] px-3 py-2",
                    i === selected ? "bg-secondary" : ""
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-body font-medium text-foreground">{hit.title}</span>
                    <span className="block truncate text-small text-muted-foreground">{hit.context}</span>
                  </span>
                  {i === selected && <CornerDownLeft className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// Old links to one long page (/docs#match) open the topic's own page
export function DocsLegacyAnchors() {
  const router = useRouter()
  useEffect(() => {
    const slug = LEGACY_ANCHORS[window.location.hash.slice(1)]
    if (slug) router.replace(docHref(slug))
  }, [router])
  return null
}
