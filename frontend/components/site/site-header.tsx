"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { ArrowUpRight } from "lucide-react"

import { cn } from "@/lib/utils"
import { Wordmark } from "@/components/app/layout/wordmark"
import { HERO_FIELD_TOP } from "./hero-field"

// The site's header: the lockup, a few links and one way into the app. No wallet here: the app is where you connect.
// On the landing page it starts on the hero's field (ivory on oxblood) and turns to parchment once the hero has
// scrolled under it. The switch is a colour change, nothing moves.
const LINKS = [
  { href: "/routes", label: "Routes" },
  { href: "/docs/safety-score", label: "Route score" },
  { href: "/#faq", label: "Questions" },
  { href: "/docs", label: "Docs" },
]

// wide: the app's frame, so the logo lines up with the Docs pages at the screen's left edge
export function SiteHeader({ wide = false }: { wide?: boolean }) {
  const home = usePathname() === "/"
  const [onField, setOnField] = useState(home)

  useEffect(() => {
    if (!home) {
      setOnField(false)
      return
    }
    const hero = document.getElementById("hero")
    if (!hero) return
    let frame = 0
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const header = document.getElementById("site-header")?.offsetHeight ?? 76
        setOnField(hero.getBoundingClientRect().bottom > header)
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
  }, [home])

  return (
    <header
      id="site-header"
      data-tone={onField ? "field" : "page"}
      style={onField ? { backgroundColor: HERO_FIELD_TOP } : undefined}
      className={cn("sticky top-0 z-40 transition-colors duration-150", !onField && "border-b border-hairline bg-background")}
    >
      <div className={`${wide ? "app-frame" : "site-frame"} flex h-16 items-center justify-between gap-6 md:h-[76px]`}>
        <Link href="/" aria-label="Hermes home" className="flex items-center">
          <Wordmark className="h-[22px] md:h-[24px]" tone={onField ? "dark" : undefined} />
        </Link>
        <nav aria-label="Hermes" className="hidden lg:block">
          <ul className="m-0 flex list-none items-center gap-8 p-0">
            {LINKS.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className={cn(
                    "text-body font-medium transition-colors",
                    onField ? "text-hero-ivory-muted hover:text-hero-ivory" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <Link
          href="/app"
          className={cn(
            "pill pill-40 gap-1.5 whitespace-nowrap text-body font-semibold transition-colors",
            onField ? "bg-hero-ivory text-[#15171B] hover:bg-white" : "btn-primary"
          )}
        >
          Launch app
          <ArrowUpRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </header>
  )
}
