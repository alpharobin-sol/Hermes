import Link from "next/link"

import { SocialLinks } from "@/components/app/layout/social-links"
import { Wordmark } from "@/components/app/layout/wordmark"
import { CookieSettingsButton } from "@/components/consent/consent-banner"

const COLUMNS = [
  {
    title: "Product",
    links: [
      { href: "/app", label: "Compare" },
      { href: "/routes", label: "Routes" },
      { href: "/app/portfolio", label: "Portfolio" },
      { href: "/docs", label: "Docs" },
    ],
  },
  {
    title: "Learn",
    links: [
      { href: "/docs/safety-score", label: "Route score" },
      { href: "/docs/risks", label: "Risks" },
      { href: "/docs/fees", label: "Fees" },
      { href: "/docs/alerts", label: "Alerts" },
      { href: "/#faq", label: "Questions" },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: "/docs/terms", label: "Terms" },
      { href: "/docs/privacy", label: "Privacy" },
      { href: "/docs/cookies", label: "Cookie policy" },
      { label: "Cookie settings", consent: true },
    ],
  },
  {
    title: "Hermes",
    links: [
      { href: "https://x.com/Hermes_agg", label: "X", external: true },
      { href: "https://t.me/+I2pSaIdIykgwMDQ0", label: "Telegram", external: true },
      { href: "/brand", label: "Brand" },
      { href: "/docs/contact", label: "Contact" },
    ],
  },
]

// The site's footer: parchment, a hairline above, the lockup and four short columns. The app keeps its own footer.
// wide: the app's frame, as on Docs
export function SiteFooter({ wide = false }: { wide?: boolean }) {
  return (
    <footer className="mt-auto border-t border-hairline bg-background">
      <div className={`${wide ? "app-frame" : "site-frame"} grid gap-12 pb-8 pt-14 md:pt-16 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16`}>
        <div className="flex flex-col items-start gap-4">
          <Wordmark className="h-[22px]" />
          <p className="max-w-[320px] text-body text-muted-foreground">Compare Solana yield before you deposit.</p>
          <SocialLinks />
        </div>
        <nav aria-label="Footer" className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-4">
          {COLUMNS.map((column) => (
            <div key={column.title}>
              <p className="label-caps mb-4">{column.title}</p>
              <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                {column.links.map((link) => (
                  <li key={link.label}>
                    {"consent" in link ? (
                      <CookieSettingsButton className="text-left text-body text-foreground/85 hover:text-foreground" />
                    ) : "external" in link ? (
                      <a href={link.href} target="_blank" rel="noopener noreferrer" className="text-body text-foreground/85 hover:text-foreground">
                        {link.label}
                      </a>
                    ) : (
                      <Link href={link.href} className="text-body text-foreground/85 hover:text-foreground">
                        {link.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <p className="m-0 border-t border-hairline pt-6 text-small text-muted-foreground lg:col-span-2">
          © {new Date().getFullYear()} Hermes. Beta: real funds on Solana mainnet, capped per deposit. Rates move, and
          nothing here is investment advice.
        </p>
      </div>
    </footer>
  )
}
