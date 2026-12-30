import type React from "react"
import type { Metadata, Viewport } from "next"
import { Cormorant_Garamond, Inter } from "next/font/google"
import "./globals.css"
import "./styles/wallet-adapter.css"
import { ThemeColor, ThemeProvider } from "@/components/theme-provider"
import { SITE_URL } from "@/lib/site"

// Two families, one job each. Cormorant Garamond sets headlines and the Roman capitals over sections. Inter sets
// everything else: labels, route names, sentences and every number, in tabular figures so live rates hold their width.
// Inter's optical size axis keeps small labels open and large numbers tight.
const cormorant = Cormorant_Garamond({
  subsets: ["latin"],
  variable: "--font-cormorant",
  weight: ["600", "700"],
})

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  axes: ["opsz"],
})

const TITLE = "Hermes: Compare Live Solana Yields"
const DESCRIPTION =
  "Compare live Solana yields for SOL, USDC and JupUSD: JitoSOL, mSOL, INF, Kamino and Jupiter Lend. A Safety Score on every route. Deposit from your own wallet."
const X_HANDLE = "@Hermes_agg"

// Phones: the keyboard shrinks the page on Android (as Safari already does), so a sheet with a field (a withdrawal's
// amount, an alert's email) rises above the keyboard instead of sitting behind it. The browser's bar takes Night's
// fill, the default theme; ThemeColor sets Aurora's plaster when Aurora is picked.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  interactiveWidget: "resizes-content",
  themeColor: "#160b08",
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
      <body className={`${cormorant.variable} ${inter.variable}`}>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA) }} />
        {/* Night is the default (owner's call, 4 Dec 2026). Aurora is a choice in Settings, not taken from the system setting. */}
        <ThemeProvider defaultTheme="dark" enableSystem={false} disableTransitionOnChange>
          <ThemeColor />
          {/* The landing page (site) and the app (app) each bring their own header, footer and the cookie banner. The
              admin (admin.hermesagg.xyz) sets no cookie and loads no analytics, so it has no banner. */}
          {children}
        </ThemeProvider>
      </body>
    </html>
  )
}
