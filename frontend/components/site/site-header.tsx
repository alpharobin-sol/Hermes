import Link from "next/link"

import { Wordmark } from "@/components/app/layout/wordmark"
import { LaunchApp } from "./launch-app"

// The landing page's header, like Gloam's: the logo, the page's sections and Docs, and one way into the app.
// No wallet here: the app is where you connect.
const LINKS = [
  { href: "/routes", label: "Routes" },
  { href: "/intelligence", label: "Intelligence" },
  { href: "/#how", label: "How it works" },
  { href: "/#safety", label: "Safety Score" },
  { href: "/#alerts", label: "Alerts" },
  { href: "/#faq", label: "Questions" },
  { href: "/docs", label: "Docs" },
]

// wide: the app's frame, so the logo lines up with the Docs pages at the screen's left edge
export function SiteHeader({ wide = false }: { wide?: boolean }) {
  return (
    <header className="sticky top-0 z-40 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85">
      <div className={`${wide ? "app-frame" : "site-frame"} flex h-16 items-center justify-between gap-6 md:h-[76px]`}>
        <Link href="/" aria-label="Hermes home" className="-my-2.5 flex items-center py-2.5">
          <Wordmark className="h-[22px] md:h-[26px]" />
        </Link>
        <nav aria-label="Hermes" className="hidden lg:block">
          <ul className="m-0 flex list-none items-center gap-5 p-0 xl:gap-7">
            {LINKS.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="text-body font-medium text-muted-foreground transition-colors hover:text-foreground">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <LaunchApp className="pill-44 text-body" />
      </div>
    </header>
  )
}
