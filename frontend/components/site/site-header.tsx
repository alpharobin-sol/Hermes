"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"

import { cn } from "@/lib/utils"
import { Wordmark } from "@/components/app/layout/wordmark"

// The site's header: the lockup, three links and one way into the app. No wallet here: the app is where you connect.
// Everything else (Solana activity, alerts, questions, the blog) is in the footer. At the top of a page it has no bar
// at all, only its words; once the page moves it becomes a bar of frosted glass that floats off the top (globals.css,
// .glass-bar), as wide as the site's content so its edges line up with every section's (site-frame). It follows the theme,
// over the landing page's hero too; only over the footer, which is dark in both themes, does it turn dark. Everything in
// it changes on one 150ms fade, so the logo and the links turn together.
const LINKS = [
  { href: "/routes", label: "Routes" },
  { href: "/#safety", label: "Safety Score" },
  { href: "/docs", label: "Docs" },
]

// The pages that open on a field of their own (the landing page's hero, or a PageField), so the button is an outline from
// the first paint
const ON_FIELD = /^\/(routes|compare|token|intelligence|brand|status|seeker|mainnet)?(\/|$)/

// wide: Docs. The bar spans the screen and sits flush with the top, so the Docs columns keep their edges (and the
// sticky offsets in app/(docs)/docs/layout.tsx stay 64 and 76px).
export function SiteHeader({ wide = false }: { wide?: boolean }) {
  const pathname = usePathname()
  const [tone, setTone] = useState<"page" | "hero" | "field">(ON_FIELD.test(pathname) ? "hero" : "page")
  const [atTop, setAtTop] = useState(true)
  const bar = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // Where the bar is: over the hero (its button is an outline there, at the top), over the footer, or on the page
    const hero = document.getElementById("hero-field")
    const footer = document.querySelector<HTMLElement>(".footer-field")
    let frame = 0
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const box = bar.current?.getBoundingClientRect()
        if (!box) return
        setAtTop(window.scrollY < 8)
        // Over a field while the bar's middle line is inside it
        const middle = box.top + box.height / 2
        const over = (field: HTMLElement | null) => {
          const area = field?.getBoundingClientRect()
          return area !== undefined && area.top < middle && area.bottom > middle
        }
        setTone(over(hero) ? "hero" : over(footer) ? "field" : "page")
      })
    }
    update()
    window.addEventListener("scroll", update, { passive: true })
    window.addEventListener("resize", update)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("scroll", update)
      window.removeEventListener("resize", update)
    }
  }, [pathname])

  const inner = (
    <>
      <Link href="/" aria-label="Hermes home" className="glass-link relative z-10 flex items-center rounded-row">
        <Wordmark className="h-[21px] md:h-[23px]" tone={tone === "field" ? "dark" : undefined} />
      </Link>

      {/* Centred on the bar, not between the logo and the button, so the links sit on the page's axis */}
      <nav aria-label="Hermes" className="pointer-events-none absolute inset-x-0 hidden justify-center lg:flex">
        <ul className="pointer-events-auto m-0 flex list-none items-center gap-1 p-0">
          {LINKS.map((link) => (
            <li key={link.href}>
              <Link href={link.href} className="glass-link pill pill-36 text-body font-medium">
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <Link href="/app" className="glass-cta pill pill-36 relative z-10 gap-1.5 whitespace-nowrap text-body font-semibold">
        Launch app
      </Link>
    </>
  )

  return (
    <header id="site-header" className="sticky top-0 z-40">
      {wide ? (
        <div ref={bar} data-tone={tone} className="glass-bar glass-flush">
          <div className="app-frame relative flex min-h-16 flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2 md:min-h-[76px]">{inner}</div>
        </div>
      ) : (
        // The bar wraps rather than run off the screen when the reader's text size is large
        <div className="px-4 pt-4 md:px-8 md:pt-6">
          <div
            ref={bar}
            data-tone={tone}
            data-top={atTop || undefined}
            className="glass-bar relative mx-auto flex min-h-[52px] max-w-[1376px] flex-wrap items-center justify-between gap-x-6 gap-y-1.5 rounded-field py-1.5 pe-1.5 ps-4 min-[112.5rem]:max-w-[1536px] md:min-h-[60px] md:pe-2.5 md:ps-5"
          >
            {inner}
          </div>
        </div>
      )}
    </header>
  )
}
