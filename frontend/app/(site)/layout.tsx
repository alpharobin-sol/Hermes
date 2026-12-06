import type React from "react"
import { SiteHeader } from "@/components/site/site-header"
import { SiteFooter } from "@/components/site/site-footer"
import { ConsentAnalytics } from "@/components/consent/consent-analytics"
import { ConsentBanner } from "@/components/consent/consent-banner"
import { StatusBanner, StatusProvider } from "@/components/status-banner"

// The landing page, the route pages, the brand page and Docs: the site header (sections, Docs, Launch app) and footer
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <StatusProvider>
      {/* Asked once per device. First in the page, so the keyboard reaches it before the page itself. */}
      <ConsentBanner />
      <div className="flex min-h-screen flex-col bg-background">
        <SiteHeader />
        {/* An incident or news from the admin, and a pause on deposits */}
        <StatusBanner site />
        <main className="flex-1">{children}</main>
        <SiteFooter />
      </div>
      {/* Vercel Web Analytics, only once the visitor accepts on the banner or in Settings */}
      <ConsentAnalytics />
    </StatusProvider>
  )
}
