"use client"

import { useRef, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { Menu, X } from "lucide-react"

import { AppMenu } from "./app-menu"
import { Mark } from "./mark"
import { Wordmark } from "./wordmark"
import { CustomConnectButton } from "../wallet-connect/CustomConnectKit"
import { useLoading } from "./loading-context"
import { NetworkPill } from "./network-pill"
import { cn } from "@/lib/utils"

// The app's pages as links beside the logo from 1024px, the way Titan's header lists Swap, Pro and Profile on a
// laptop or desktop. Phones keep them in the menu, which every width keeps for Settings.
const NAV = [
  { href: "/app", label: "Routes" },
  { href: "/app/portfolio", label: "Portfolio" },
  { href: "/docs", label: "Docs" },
]

// The app's header, the way Titan's works: logo (the routes, /app), the pages (desktop), network, wallet and a menu
// with Portfolio, Settings and Docs. The wallet's name opens the portfolio. Section links belong to the landing page.
// It spans the app's wide frame, so the logo sits at the left edge and the wallet at the right on any screen.
export function AppHeader() {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const router = useRouter()
  const pathname = usePathname()
  const { isLoading } = useLoading()

  return (
    <>
      <header className="sticky top-0 z-40 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85">
        <div className="app-frame flex h-16 items-center justify-between gap-3 md:h-[76px] md:gap-6">
          <div className="flex items-center gap-10">
            {/* Under 375px (small Androids, the first iPhone SE) the wordmark, the wallet and the menu don't fit one
                line, so the wing stands alone, the way the brand page allows under 20px of height */}
            <Link href="/app" aria-label="Hermes routes" className="flex items-center">
              <Mark className="h-7 min-[375px]:hidden" />
              <Wordmark className="h-[22px] max-[374px]:hidden md:h-[26px]" />
            </Link>
            <nav aria-label="App" className="hidden lg:block">
              <ul className="m-0 flex list-none items-center gap-7 p-0">
                {NAV.map(({ href, label }) => {
                  const current = href === "/app" ? pathname === "/app" : pathname === href || pathname.startsWith(`${href}/`)
                  return (
                    <li key={href}>
                      <Link
                        href={href}
                        aria-current={current ? "page" : undefined}
                        className={cn(
                          "text-body font-medium transition-colors hover:text-foreground",
                          current ? "text-foreground" : "text-muted-foreground"
                        )}
                      >
                        {label}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </nav>
          </div>

          <div className="flex items-center gap-2 md:gap-3">
            <div className="hidden lg:block">
              <NetworkPill />
            </div>
            <CustomConnectButton onOpenPortfolio={() => router.push("/app/portfolio")} />
            <button
              ref={menuButton}
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              aria-label={menuOpen ? "Close menu" : "Menu"}
              aria-expanded={menuOpen}
              className="grid size-11 place-items-center rounded-full bg-secondary text-muted-foreground transition-colors hover:bg-hairline hover:text-foreground"
            >
              {menuOpen ? <X className="size-[18px]" strokeWidth={1.75} /> : <Menu className="size-[18px]" strokeWidth={1.75} />}
            </button>
          </div>
        </div>

        {/* Shows while live rates load */}
        <div className="relative h-0.5 w-full overflow-hidden" aria-hidden="true">
          {isLoading && <div className="animate-scan absolute top-0 h-full w-1/5 bg-primary" />}
        </div>
      </header>

      <AppMenu open={menuOpen} onOpenChange={setMenuOpen} toggle={menuButton} />
    </>
  )
}
