import { MarketDataCredit } from "@/components/app/coingecko-credit"
import Link from "next/link"
import { ArrowRight } from "lucide-react"

import { SocialLinks } from "@/components/app/layout/social-links"
import { Wordmark } from "@/components/app/layout/wordmark"
import { ThemeToggle } from "@/components/app/ThemeToggle"
import { CookieSettingsButton } from "@/components/consent/consent-banner"
import { TokenAddress } from "./token-address"

const COLUMNS = [
  {
    title: "Product",
    links: [
      { href: "/app", label: "Compare" },
      { href: "/seeker", label: "Android app" },
      { href: "/routes", label: "Routes" },
      { href: "/intelligence", label: "Solana activity" },
      { href: "/app/portfolio", label: "Portfolio" },
      { href: "/docs", label: "Docs" },
      { href: "/docs/api", label: "API" },
      { href: "/status", label: "Status" },
    ],
  },
  {
    title: "Learn",
    links: [
      { href: "/blog", label: "Blog" },
      { href: "/docs/safety-score", label: "Safety Score" },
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
      { href: "/token", label: "$HERMES token" },
      { href: "/brand", label: "Brand" },
      { href: "/docs/contact", label: "Contact" },
    ],
  },
]

// The site's footer, the hero's other end: an oxblood field inset from the screen's edges, holding the one thing to do
// next, the lockup and four short columns, the beta line, and the seated Hermes in characters across its foot
// (design-system/assets/ascii). The art's sky runs up behind the words (globals.css, .footer-art), so the picture and
// the footer are one field. The app keeps its own footer.
// wide: the app's frame, as on Docs
export function SiteFooter({ wide = false }: { wide?: boolean }) {
  const frame = wide ? "app-frame" : "site-frame"
  const link = "text-body text-hero-ivory-muted transition-colors hover:text-hero-ivory"
  return (
    <footer className="footer-inset mt-auto">
      <div className="footer-field text-hero-ivory">
        <div className="footer-words relative z-10">
          <div className={frame}>
            <div className="grid gap-8 border-b border-hero-ivory/12 pb-14 pt-16 md:grid-cols-[minmax(0,1fr)_auto] md:items-end md:gap-12 md:pb-20 md:pt-24">
              <div className="flex flex-col gap-5">
                <span className="eyebrow flex items-center gap-2.5 text-hero-ivory-muted">
                  <span aria-hidden="true" className="size-1.5 bg-[#B64C32]" />
                  Before you deposit
                </span>
                <h2 className="max-w-[720px] text-balance font-display text-display-sm font-medium md:text-display lg:text-display-lg">
                  See what you'd keep <span className="text-hero-ivory-muted/70">before your wallet signs.</span>
                </h2>
              </div>
              <div className="flex flex-col gap-3 min-[480px]:flex-row">
                <Link
                  href="/app"
                  className="pill pill-40 gap-2 whitespace-nowrap bg-hero-ivory text-body font-semibold text-[#15171B] transition-colors hover:bg-white"
                >
                  Launch app
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/docs"
                  className="pill pill-40 whitespace-nowrap border border-hero-ivory/30 text-body font-semibold text-hero-ivory transition-colors hover:border-hero-ivory/60 hover:bg-hero-ivory/5"
                >
                  Read the docs
                </Link>
              </div>
            </div>

            <div className="grid gap-12 pt-14 md:pt-16 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
              <div className="flex flex-col items-start gap-5">
                <Wordmark tone="dark" className="h-[24px]" />
                <p className="max-w-[360px] text-body text-hero-ivory-muted md:text-lead">
                  Your guide to Solana yield: live rates side by side, and a Safety Score on every route.
                </p>
                <SocialLinks tone="field" className="mt-2" />
              </div>
              <nav aria-label="Footer" className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-4">
                {COLUMNS.map((column) => (
                  <div key={column.title}>
                    <p className="m-0 mb-5 text-body font-semibold text-hero-ivory">{column.title}</p>
                    <ul className="m-0 flex list-none flex-col gap-3 p-0">
                      {column.links.map((item) => (
                        <li key={item.label}>
                          {"consent" in item ? (
                            <CookieSettingsButton className={`text-left ${link}`} />
                          ) : "external" in item ? (
                            <a href={item.href} target="_blank" rel="noopener noreferrer" className={link}>
                              {item.label}
                            </a>
                          ) : (
                            <Link href={item.href} className={link}>
                              {item.label}
                            </Link>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </nav>
            </div>

            {/* The small print, and the theme switch at its end. Dark tokens: the field is oxblood in both themes */}
            <div className="dark mt-14 flex flex-col gap-6 border-t border-hero-ivory/12 pt-6 text-small text-hero-ivory-muted/80 md:mt-16 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
              <div className="flex min-w-0 flex-col gap-3">
                <p className="m-0">
                  © {new Date().getFullYear()} Hermes. Beta: real funds on Solana mainnet. Rates move, and nothing here is investment advice.
                </p>
                <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center md:gap-x-8">
                  <TokenAddress addressClassName="hover:text-hero-ivory" />
                  <MarketDataCredit />
                </div>
              </div>
              <ThemeToggle className="shrink-0 self-start lg:self-auto" />
            </div>
          </div>
        </div>

        <div aria-hidden="true" className="footer-art">
          <picture>
            <source media="(min-width: 768px)" type="image/avif" srcSet="/art/hermes-footer-1440.avif 1440w, /art/hermes-footer-2880.avif 2880w" sizes="100vw" />
            <source media="(min-width: 768px)" type="image/webp" srcSet="/art/hermes-footer-1440.webp 1440w, /art/hermes-footer-2880.webp 2880w" sizes="100vw" />
            <source type="image/avif" srcSet="/art/hermes-footer-portrait-600.avif 600w, /art/hermes-footer-portrait-1200.avif 1200w" sizes="100vw" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/art/hermes-footer-portrait-600.webp"
              srcSet="/art/hermes-footer-portrait-600.webp 600w, /art/hermes-footer-portrait-1200.webp 1200w"
              sizes="100vw"
              alt=""
              loading="lazy"
              decoding="async"
              draggable={false}
            />
          </picture>
        </div>
      </div>
    </footer>
  )
}
