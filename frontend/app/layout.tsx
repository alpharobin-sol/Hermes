import type React from "react"
import type { Metadata, Viewport } from "next"
import localFont from "next/font/local"
import "./globals.css"
import "./styles/wallet-adapter.css"
import { ThemeColor, ThemeProvider } from "@/components/theme-provider"
import { SITE_URL } from "@/lib/site"

// Two families, one job each, both self-hosted (app/fonts, SIL Open Font License). Onest sets the interface, docs,
// labels and every number, with tabular lining figures so live rates hold their width. Source Serif 4, cut at its
// display optical size, sets the homepage headline and a few editorial headings (.font-display).
const onest = localFont({
  src: "./fonts/Onest-Variable.woff2",
  variable: "--font-onest",
  weight: "400 700",
  display: "swap",
  adjustFontFallback: "Arial",
})

const serif = localFont({
  src: "./fonts/SourceSerif4Display-Variable.woff2",
  variable: "--font-serif",
  weight: "400 600",
  display: "swap",
  adjustFontFallback: "Times New Roman",
})

const TITLE = "Hermes: Compare Live Solana Yields"
const DESCRIPTION =
  "Compare live Solana yields for SOL, USDC and JupUSD: JitoSOL, mSOL, INF, Kamino and Jupiter Lend. A Safety Score on every route. Deposit from your own wallet."
const X_HANDLE = "@Hermes_agg"

// Phones: the keyboard shrinks the page on Android (as Safari already does), so a sheet with a field (a withdrawal's
// amount, an alert's email) rises above the keyboard instead of sitting behind it. The browser's bar takes the
// light theme's parchment, the default; ThemeColor sets the dark theme's ink when dark is picked.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  interactiveWidget: "resizes-content",
  themeColor: "#f7f5f0",
}

// The share image (opengraph-image.tsx, twitter-image.tsx: live top rated routes) sits next to this file, and Next adds its tags.
// Search Console codes come from the environment, so the owner can paste them into Vercel without a code change.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  alternates: { canonical: "/" },
  title: TITLE,
  description: DESCRIPTION,
  applicationName: "Hermes",
  category: "finance",
  keywords: [
    "Solana yield",
    "Solana staking APY",
    "liquid staking Solana",
    "JitoSOL APY",
    "mSOL APY",
    "Kamino Lend",
    "Jupiter Lend",
    "Project 0",
    "marginfi",
    "USDC yield Solana",
    "Solana yield aggregator",
    "best Solana yield",
    "Solana APY comparison",
    "SOL staking rates",
    "INF APY",
    "jupSOL APY",
    "hSOL APY",
    "Solana stablecoin yield",
    "JupUSD yield",
    "Nysa RWA Prime",
    "Hastra PRIME",
    "Kamino vs Jupiter Lend",
    "non-custodial yield",
    "Solana yield API",
    "Solana MCP server",
    "Safety Score",
  ],
  openGraph: { type: "website", url: "/", siteName: "Hermes", title: TITLE, description: DESCRIPTION, locale: "en_US" },
  twitter: { card: "summary_large_image", site: X_HANDLE, creator: X_HANDLE, title: TITLE, description: DESCRIPTION },
  verification: {
    google: process.env.GOOGLE_SITE_VERIFICATION || undefined,
    other: process.env.BING_SITE_VERIFICATION ? { "msvalidate.01": process.env.BING_SITE_VERIFICATION } : undefined,
  },
  appleWebApp: { capable: true, title: "Hermes", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/brand/favicon.svg", type: "image/svg+xml" },
      { url: "/brand/favicon-32.png", type: "image/png", sizes: "32x32" },
      { url: "/brand/icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/brand/icon-512.png", type: "image/png", sizes: "512x512" },
    ],
    apple: "/brand/apple-icon.png",
  },
}

// Who Hermes is, for search engines: the organization, the site and the app. "Hermes" alone is a crowded name,
// so the alternate names and the X account tie this Hermes to hermesagg.xyz.
const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: "Hermes",
      alternateName: ["Hermes Agg", "HermesAgg"],
      url: SITE_URL,
      logo: `${SITE_URL}/brand/icon-192.png`,
      sameAs: ["https://x.com/Hermes_agg", "https://t.me/+I2pSaIdIykgwMDQ0", "https://github.com/alpharobin-sol/Hermes"],
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: "Hermes",
      alternateName: "Hermes Agg",
      url: SITE_URL,
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": "WebApplication",
      name: "Hermes",
      url: `${SITE_URL}/app`,
      description: DESCRIPTION,
      applicationCategory: "FinanceApplication",
      operatingSystem: "Web",
      // Hermes charges no fee today
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
  ],
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    // next-themes sets the theme class on <html> before hydration
    <html lang="en" suppressHydrationWarning>
      <body className={`${onest.variable} ${serif.variable} font-sans`}>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA) }} />
        {/* Light is the default. Dark is a choice in Settings, not taken from the system setting, so a page never
            switches under someone mid-flow. */}
        <ThemeProvider defaultTheme="light" enableSystem={false} disableTransitionOnChange>
          <ThemeColor />
          {/* The landing page (site) and the app (app) each bring their own header, footer and the cookie banner. The
              admin (admin.hermesagg.xyz) sets no cookie and loads no analytics, so it has no banner. */}
          {children}
        </ThemeProvider>
      </body>
    </html>
  )
}
