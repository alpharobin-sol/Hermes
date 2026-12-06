"use client"

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import Link from "next/link"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { ChevronDown, ChevronsLeft, X } from "lucide-react"

import { cn } from "@/lib/utils"
import { sidebarStorageKey } from "./sidebar-restore"

// The sidebar Docs and the admin share, after craftUI's flat and collapsible sidebars (the owner's guide, 6 Dec 2026).
// Every size comes from the five numbers on .sb in app/globals.css, so each piece lands on one of three lines: icons
// on the left spine, labels on the text edge, chevrons, counts and arrows on the right spine. Sections fold, and the
// whole sidebar folds to a rail of icons in which no icon moves: names fade in place and show as tooltips, and a
// count that needs a look becomes a dot on its icon.

type Saved = { rail: boolean; closed: string[] }

function readSaved(name: string): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(sidebarStorageKey(name)) || "{}")
    return {
      rail: raw?.rail === true,
      closed: Array.isArray(raw?.closed) ? raw.closed.filter((id: unknown) => typeof id === "string") : [],
    }
  } catch {
    return { rail: false, closed: [] }
  }
}

function save(name: string, value: Saved) {
  try {
    localStorage.setItem(sidebarStorageKey(name), JSON.stringify(value))
  } catch {
    // Private windows and blocked storage: the sidebar still folds, it just won't remember
  }
}

// The rail and the closed sections, kept on this device. A page rendered on the server starts open and reads the saved
// state after it starts (its restore script has already set the attributes, so nothing moves); a page that only
// renders in the browser (the admin) reads it before its first paint.
export function useSidebarState(name: string, { clientOnly = false }: { clientOnly?: boolean } = {}) {
  const [state, setState] = useState<Saved>(() =>
    clientOnly && typeof window !== "undefined" ? readSaved(name) : { rail: false, closed: [] }
  )
  useEffect(() => {
    if (!clientOnly) setState(readSaved(name))
  }, [name, clientOnly])

  // Each change starts from what is saved, so the desktop sidebar and the phone menu never undo each other
  const toggleRail = useCallback(() => {
    setState((current) => {
      const next = { ...readSaved(name), rail: !current.rail }
      save(name, next)
      return next
    })
  }, [name])
  const toggleSection = useCallback(
    (id: string) => {
      setState((current) => {
        const closing = !current.closed.includes(id)
        const saved = readSaved(name).closed.filter((c) => c !== id)
        const next = { ...current, closed: closing ? [...saved, id] : saved }
        save(name, next)
        return next
      })
    },
    [name]
  )
  const isClosed = useCallback((id: string) => state.closed.includes(id), [state.closed])
  return { rail: state.rail, toggleRail, toggleSection, isClosed }
}

type Tip = { text: string; top: number; left: number }

// The frame. On the rail, a row's name shows beside it on hover or focus. The tooltip is fixed to the screen, so the
// sidebar's scrolling list never clips it; a scroll moves it with the focused row, or hides it.
export function Sidebar({
  id,
  rail = false,
  label,
  className,
  style,
  children,
}: {
  id?: string
  rail?: boolean
  label: string
  className?: string
  style?: CSSProperties
  children: ReactNode
}) {
  const [tip, setTip] = useState<Tip | null>(null)
  useEffect(() => {
    if (!rail) setTip(null)
  }, [rail])

  const show = (target: EventTarget | null) => {
    const el = rail && target instanceof Element ? target.closest<HTMLElement>("[data-sb-tip]") : null
    if (!el?.dataset.sbTip) return setTip(null)
    const box = el.getBoundingClientRect()
    setTip({ text: el.dataset.sbTip, top: box.top + box.height / 2, left: box.right + 8 })
  }

  return (
    <div
      id={id}
      role="navigation"
      aria-label={label}
      data-rail={rail ? "" : undefined}
      suppressHydrationWarning
      className={cn("sb", className)}
      style={style}
      onPointerOver={(event) => show(event.target)}
      onPointerLeave={() => setTip(null)}
      onFocus={(event) => show(event.target)}
      onBlur={() => setTip(null)}
      onScrollCapture={() => show(document.activeElement)}
    >
      {children}
      {tip && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-50 -translate-y-1/2 whitespace-nowrap rounded-tile bg-foreground px-2.5 py-1.5 text-small font-medium text-background shadow-menu"
          style={{ top: tip.top, left: tip.left }}
        >
          {tip.text}
        </div>
      )}
    </div>
  )
}

// The part that scrolls when the rows outgrow the screen. Its edge fades where more rows wait, top or bottom, so a list
// cut by the screen reads as one that goes on.
export function SidebarScroll({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const mark = () => {
      el.toggleAttribute("data-more-above", el.scrollTop > 1)
      el.toggleAttribute("data-more-below", el.scrollTop + el.clientHeight < el.scrollHeight - 1)
    }
    mark()
    el.addEventListener("scroll", mark, { passive: true })
    const observer = new ResizeObserver(mark)
    observer.observe(el)
    for (const child of Array.from(el.children)) observer.observe(child)
    return () => {
      el.removeEventListener("scroll", mark)
      observer.disconnect()
    }
  }, [])
  return (
    <div ref={ref} className={cn("sb-scroll", className)}>
      <div>{children}</div>
    </div>
  )
}

type RowProps = {
  icon: ReactNode
  label: ReactNode
  // The rail's tooltip; a plain label is its own
  tip?: string
  href?: string
  external?: boolean
  onClick?: () => void
  current?: boolean
  // On the right spine: a chevron, a count, an arrow or a key
  end?: ReactNode
  // Classes that colour the dot a count becomes on the rail
  dot?: string
  className?: string
  "aria-label"?: string
  "aria-expanded"?: boolean
  "aria-controls"?: string
  "aria-keyshortcuts"?: string
}

// One row: a link, an outside link or a button, the icon on the left spine and the label on the text edge
export function SidebarRow({ icon, label, tip, href, external, onClick, current, end, dot, className, ...aria }: RowProps) {
  const body = (
    <>
      <span className="sb-icon" aria-hidden="true">
        {icon}
        {dot && <span className={cn("sb-dot", dot)} />}
      </span>
      <span className="sb-text">{label}</span>
      {end != null && <span className="sb-end">{end}</span>}
    </>
  )
  const shared = {
    className: cn("sb-row", className),
    "data-sb-tip": tip ?? (typeof label === "string" ? label : undefined),
  }
  if (href && external) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" onClick={onClick} {...shared} {...aria}>
        {body}
      </a>
    )
  }
  if (href) {
    return (
      <Link href={href} onClick={onClick} aria-current={current ? "page" : undefined} {...shared} {...aria}>
        {body}
      </Link>
    )
  }
  return (
    <button type="button" onClick={onClick} {...shared} {...aria}>
      {body}
    </button>
  )
}

// A section: its heading folds it, and its rows sit in a list. Without a label it never folds. On the rail every
// section shows, and the heading fades in place so no icon moves.
export function SidebarSection({
  id,
  label,
  closed = false,
  rail = false,
  onToggle,
  children,
}: {
  id: string
  label?: string
  closed?: boolean
  rail?: boolean
  onToggle?: () => void
  children: ReactNode
}) {
  const folded = Boolean(label) && closed
  return (
    <div className="sb-section" data-sb-section={id} data-closed={folded ? "" : undefined} suppressHydrationWarning>
      {label && (
        <button
          type="button"
          className="sb-heading"
          onClick={onToggle}
          aria-expanded={!closed}
          aria-controls={`sb-fold-${id}`}
          tabIndex={rail ? -1 : undefined}
          aria-hidden={rail || undefined}
        >
          <span className="sb-text">{label}</span>
          <span className="sb-end">
            <ChevronDown className="sb-chevron size-3.5" aria-hidden="true" />
          </span>
        </button>
      )}
      <div id={`sb-fold-${id}`} className="sb-fold" inert={folded && !rail}>
        <ul className="m-0 flex list-none flex-col p-0">{children}</ul>
      </div>
    </div>
  )
}

// The last row: folds the sidebar to the rail and back. Its arrows turn to point the way it will go.
export function SidebarRailToggle({ rail, onToggle, controls }: { rail: boolean; onToggle: () => void; controls?: string }) {
  return (
    <SidebarRow
      icon={<ChevronsLeft className="sb-flip" />}
      label="Collapse sidebar"
      tip="Expand sidebar"
      onClick={onToggle}
      aria-label={rail ? "Expand sidebar" : "Collapse sidebar"}
      aria-expanded={!rail}
      aria-controls={controls}
    />
  )
}

// Phones and tablets: the sidebar slides in from the left, over the page. Built on the Radix dialog, so focus stays
// inside while it is open, Escape or a tap on the page closes it, the page under it holds still, and focus goes back to
// the button that opened it. A screen that grows to where the sidebar sits beside the page (`wideFrom`: 1024px in the
// admin, 960px in Docs) closes it.
export function SidebarDrawer({
  open,
  onOpenChange,
  title,
  wideFrom = "(min-width: 64rem)",
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  wideFrom?: string
  children: ReactNode
}) {
  // What had focus when it opened (the button that opens it), to hand focus back to on close. The kit's drawer has no
  // Radix trigger, so without this focus would fall to the page's top
  const returnTo = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (!open) return
    const wide = window.matchMedia(wideFrom)
    const close = () => wide.matches && onOpenChange(false)
    close()
    wide.addEventListener("change", close)
    return () => wide.removeEventListener("change", close)
  }, [open, onOpenChange, wideFrom])
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/45 duration-200 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 motion-reduce:animate-none" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
          }}
          onCloseAutoFocus={(event) => {
            // Only when nothing else has taken focus: a row that opens search hands it to the search box
            event.preventDefault()
            const active = document.activeElement
            if (!active || active === document.body || !active.isConnected) returnTo.current?.focus()
          }}
          className="fixed inset-y-0 left-0 z-50 flex w-[296px] max-w-[85vw] select-none flex-col bg-background px-1 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[env(safe-area-inset-top)] shadow-sheet outline-none duration-200 data-[state=open]:animate-in data-[state=open]:slide-in-from-left data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left motion-reduce:animate-none"
        >
          <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

// The drawer's ×, on the right of its top band
export function SidebarDrawerClose({ label = "Close the menu" }: { label?: string }) {
  return (
    <DialogPrimitive.Close
      aria-label={label}
      className="grid size-(--sb-row) shrink-0 place-items-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-card hover:text-foreground"
    >
      <X className="size-5" aria-hidden="true" />
    </DialogPrimitive.Close>
  )
}
