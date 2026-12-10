"use client"

import { useEffect, useMemo, useState, type CSSProperties } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { ArrowUpRight, ChevronLeft, ChevronRight, CornerDownLeft, List, Menu, Search } from "lucide-react"

import { cn } from "@/lib/utils"
import { DOC_GROUPS, DOC_PAGES, LEGACY_ANCHORS, docForPath, docHref } from "@/lib/docs"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { TelegramGlyph, XGlyph } from "@/components/app/layout/social-links"
import { Mark } from "@/components/app/layout/mark"
import {
  Sidebar,
  SidebarDrawer,
  SidebarDrawerClose,
  SidebarRailToggle,
  SidebarRow,
  SidebarScroll,
  SidebarSection,
  useSidebarState,
} from "@/components/sidebar/sidebar"

// The Docs shell's moving parts, after Aave's docs: the grouped sidebar (on the shared sidebar kit: groups fold and the
// whole sidebar folds to a rail of icons), the "On this page" list that follows the reader, the phone drawer, search
// (Ctrl K or ⌘K) and Previous and Next. Each reads the page from the pathname, so it
// renders on the server too.

const OPEN_SEARCH = "hermes:docs-search"

function openSearch() {
  window.dispatchEvent(new Event(OPEN_SEARCH))
}

// The links that leave Docs, after the pages
const OUT_LINKS = [
  { href: "/routes", label: "Every route", external: false, icon: <List /> },
  { href: "https://x.com/Hermes_agg", label: "X", external: true, icon: <XGlyph /> },
  { href: "https://t.me/+I2pSaIdIykgwMDQ0", label: "Telegram", external: true, icon: <TelegramGlyph /> },
]

const groupId = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-")

function useSearchKeys() {
  const [keys, setKeys] = useState("Ctrl K")
  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setKeys("⌘K")
  }, [])
  return keys
}

type Folding = { rail?: boolean; isClosed: (id: string) => boolean; onToggle: (id: string) => void; onNavigate?: () => void }

// The pages in their groups, each group folding, then the links out. The sidebar and the phone menu both show it.
function DocsNav({ rail = false, isClosed, onToggle, onNavigate }: Folding) {
  const current = docForPath(usePathname())
  return (
    <>
      {DOC_GROUPS.map((group) => {
        const id = groupId(group.title)
        return (
          <SidebarSection key={id} id={id} label={group.title} closed={isClosed(id)} rail={rail} onToggle={() => onToggle(id)}>
            {group.pages.map((page) => (
              <li key={page.slug}>
                <SidebarRow
                  href={docHref(page.slug)}
                  onClick={onNavigate}
                  current={current?.slug === page.slug}
                  icon={<page.icon />}
                  label={page.title}
                />
              </li>
            ))}
          </SidebarSection>
        )
      })}
      <SidebarSection id="more" rail={rail}>
        {OUT_LINKS.map((link) => (
          <li key={link.href}>
            <SidebarRow
              href={link.href}
              external={link.external}
              onClick={onNavigate}
              icon={link.icon}
              label={link.label}
              end={<ArrowUpRight className="size-3.5" aria-hidden="true" />}
            />
          </li>
        ))}
      </SidebarSection>
    </>
  )
}

// Desktop: search, the pages, and the fold to a rail of icons at the foot. Kept on this device, and put back before
// the first paint by the layout's restore script.
export function DocsSidebar() {
  const { rail, toggleRail, toggleSection, isClosed } = useSidebarState("docs")
  const keys = useSearchKeys()
  return (
    <Sidebar id="docs-sidebar" label="Docs" rail={rail} className="-ml-(--sb-pad) flex h-full flex-col">
      <div className="shrink-0 pb-(--sb-section)">
        <SidebarRow
          className="sb-search"
          icon={<Search />}
          label="Search Docs"
          onClick={openSearch}
          aria-keyshortcuts={keys === "⌘K" ? "Meta+K" : "Control+K"}
          end={<kbd className="rounded-tile bg-background px-1.5 font-sans text-micro">{keys}</kbd>}
        />
      </div>
      <SidebarScroll>
        <DocsNav rail={rail} isClosed={isClosed} onToggle={toggleSection} />
      </SidebarScroll>
      <div className="shrink-0 pt-(--sb-section)">
        <SidebarRailToggle rail={rail} onToggle={toggleRail} controls="docs-sidebar" />
      </div>
    </Sidebar>
  )
}

// Phones and tablets, below 960px: a bar with the current page. It opens the same list in a drawer from the left, over
// the page, the way the admin's menu opens on a phone, and search sits beside it.
export function DocsMobileNav() {
  const pathname = usePathname()
  const current = docForPath(pathname)
  const [open, setOpen] = useState(false)
  const { toggleSection, isClosed } = useSidebarState("docs")

  useEffect(() => setOpen(false), [pathname])

  return (
    <div className="sticky top-16 z-30 -mx-4 border-b border-hairline bg-background/95 px-4 backdrop-blur md:top-[76px] md:-mx-8 md:px-8 min-[60rem]:hidden">
      <div className="flex h-12 items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={open}
          className="group flex h-10 min-w-0 flex-1 items-center gap-2 rounded-row text-left text-small"
        >
          {/* No pill padding: the ≡ lines up with the logo and the page's title above and below it */}
          <Menu className="size-4 shrink-0 text-muted-foreground transition-colors duration-150 group-hover:text-foreground" aria-hidden="true" />
          <span className="shrink-0 text-muted-foreground transition-colors duration-150 group-hover:text-foreground">{current?.group ?? "Docs"}</span>
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="truncate font-semibold">{current?.title ?? "Docs"}</span>
        </button>
        <button
          type="button"
          onClick={openSearch}
          aria-label="Search Docs"
          className="flex size-10 shrink-0 items-center justify-center rounded-full border border-frame text-muted-foreground hover:border-gilt hover:text-foreground"
        >
          <Search className="size-4" aria-hidden="true" />
        </button>
      </div>
      <SidebarDrawer open={open} onOpenChange={setOpen} title="Docs pages" wideFrom="(min-width: 60rem)">
        <Sidebar label="Docs pages" className="flex h-full flex-col" style={{ "--sb-width": "100%" } as CSSProperties}>
          {/* The band: Docs' home on the left, the × on the right */}
          <div className="flex h-14 shrink-0 items-center gap-2">
            <SidebarRow
              href="/docs"
              onClick={() => setOpen(false)}
              icon={
                <span className="grid size-6 place-items-center">
                  <Mark className="h-5" />
                </span>
              }
              label={<span className="text-body font-semibold text-foreground">Hermes Docs</span>}
              className="min-w-0 flex-1"
            />
            <SidebarDrawerClose />
          </div>
          <div className="shrink-0 pb-(--sb-section) pt-1">
            <SidebarRow
              className="sb-search"
              icon={<Search />}
              label="Search Docs"
              onClick={() => {
                setOpen(false)
                openSearch()
              }}
            />
          </div>
          <SidebarScroll>
            <DocsNav isClosed={isClosed} onToggle={toggleSection} onNavigate={() => setOpen(false)} />
          </SidebarScroll>
        </Sidebar>
      </SidebarDrawer>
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
  const card = "flex flex-col gap-1 rounded-field border border-hairline bg-card px-4 py-3 hover:border-frame hover:bg-secondary/60"
  return (
    <nav aria-label="Previous and next" className="mt-16 grid grid-cols-1 gap-3 border-t border-hairline pt-8 sm:grid-cols-2">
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
        phoneSheet={false}
        showCloseButton={false}
        className="top-[12vh] max-w-[560px] translate-y-0 gap-0 rounded-card border-gilt bg-card p-1 shadow-dialog sm:max-w-[560px]"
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
              className="h-14 min-w-0 flex-1 bg-transparent text-lead outline-none placeholder:text-placeholder"
            />
            <kbd className="rounded-tile border border-hairline px-1.5 font-sans text-micro text-muted-foreground">Esc</kbd>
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
                    "flex items-center justify-between gap-3 rounded-row px-3 py-2",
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
