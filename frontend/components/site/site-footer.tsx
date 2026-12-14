import Link from "next/link"
import { ArrowUpRight } from "lucide-react"

import { SocialLinks } from "@/components/app/layout/social-links"
import { Wordmark } from "@/components/app/layout/wordmark"
import { CookieSettingsButton } from "@/components/consent/consent-banner"
import { FooterArt } from "./footer-art"
import { TokenAddress } from "./token-address"

const COLUMNS = [
  {
    title: "Product",
    links: [
      { href: "/app", label: "Launch app" },
      { href: "/seeker", label: "Android app" },
      { href: "/routes", label: "Routes" },
      { href: "/app/portfolio", label: "Portfolio" },
      { href: "/docs", label: "Docs" },
      { href: "/docs/api", label: "API" },
      { href: "/status", label: "Status" },
    ],
  },
  {
    title: "Learn",
    links: [
      { href: "/#how", label: "How it works" },
      { href: "/#safety", label: "Safety Score" },
      { href: "/#alerts", label: "Alerts" },
      { href: "/#faq", label: "Questions" },
      { href: "/docs/terms", label: "Terms" },
      { href: "/docs/privacy", label: "Privacy" },
      { href: "/docs/cookies", label: "Cookie policy" },
      { label: "Cookie settings", consent: true },
    ],
  },
  {
    title: "Community",
    links: [
      { href: "https://x.com/Hermes_agg", label: "X", external: true },
      { href: "https://t.me/+I2pSaIdIykgwMDQ0", label: "Telegram", external: true },
      { href: "/token", label: "$HERMES token" },
      { href: "/brand", label: "Brand" },
    ],
  },
]

// The landing page's footer, in the Night colors whatever the theme, set inside its art (footer-art.tsx): the line and
// the links in the print's dark sky, the temple rising beside them on the right, and the beta note in Night ink on the
// light at the bottom with $HERMES's address. The app keeps its own short footer.
// wide: the app's frame, as on Docs
export function SiteFooter({ wide = false }: { wide?: boolean }) {
  return (
    <footer className="dark relative mt-auto overflow-hidden bg-background text-foreground">
      <FooterArt wide={wide} />
      <div className={`relative ${wide ? "app-frame" : "site-frame"} flex flex-col lg:min-h-[620px]`}>
        {/* The dots start under this block, so the line and the links stay on Night */}
        <div
          data-footer-sky
          className="grid gap-10 pt-12 md:pt-16 lg:max-w-[min(560px,calc(100%-480px))] xl:max-w-[min(720px,calc(100%-500px))]"
        >
          <div className="flex flex-col items-start gap-5">
            <Wordmark className="h-[24px]" />
            <p className="max-w-[340px] font-display text-heading font-semibold">Your guide to Solana yield.</p>
            <div className="flex flex-wrap items-center gap-3">
              <SocialLinks />
              <Link href="/app" className="btn-frame pill-44 whitespace-nowrap text-body">
                Launch app
                <ArrowUpRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
          <nav aria-label="Footer" className="grid grid-cols-3 gap-6 sm:gap-8">
            {COLUMNS.map((column) => (
              <div key={column.title}>
                <p className="label-caps mb-4">{column.title}</p>
                <ul className="m-0 flex list-none flex-col gap-3 p-0">
                  {column.links.map((link) => (
                    <li key={link.label}>
                      {"consent" in link ? (
                        <CookieSettingsButton className="text-left text-body text-foreground/90 hover:text-foreground" />
                      ) : "external" in link ? (
                        <a href={link.href} target="_blank" rel="noopener noreferrer" className="text-body text-foreground/90 hover:text-foreground">
                          {link.label}
                        </a>
                      ) : (
                        <Link href={link.href} className="text-body text-foreground/90 hover:text-foreground">
                          {link.label}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        {/* The temple's room: under the links on phones, beside them on desktop */}
        <div aria-hidden="true" className="h-[calc(min(86vw,360px)*0.912+16px)] lg:h-auto lg:min-h-[200px] lg:flex-1" />
        {/* The beta note and $HERMES's address, as Gloam's footer sets $GLOAM's beside its copyright */}
        <div
          data-footer-note
          className="flex flex-col gap-1 pb-6 pt-2 text-small font-medium text-background lg:max-w-[calc(100%-480px)]"
        >
          <p className="m-0">
            © {new Date().getFullYear()} Hermes. Beta: real funds on Solana mainnet, capped per deposit. Rates move, and
            nothing here is investment advice.
          </p>
          <TokenAddress addressClassName="hover:underline" />
        </div>
      </div>
    </footer>
  )
}
