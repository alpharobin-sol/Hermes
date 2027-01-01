import type React from "react"
import { SiteHeader } from "@/components/site/site-header"
import { SiteFooter } from "@/components/site/site-footer"
import { SeekerBanner } from "@/components/site/seeker-banner"
import { ConsentAnalytics } from "@/components/consent/consent-analytics"
import { ConsentBanner } from "@/components/consent/consent-banner"
import { StatusBanner, StatusProvider } from "@/components/status-banner"

// The pages outside the app: the site header (sections, Docs, Launch app), the status line and the site footer.
// wide: the app's frame, up to 1920px, for Docs, whose pages sit at the screen's left edge like the app's columns.
// Otherwise the landing page's frame, up to 1440px (1600 from 1800).
export function SiteShell({ wide = false, children }: { wide?: boolean; children: React.ReactNode }) {
  return (
    <StatusProvider>
      {/* Asked once per device. First in the page, so the keyboard reaches it before the page itself. */}
      <ConsentBanner />
      <div className="flex min-h-screen flex-col bg-background">
        {/* Hermes for Android: coming to Seeker, then live with its dApp Store link */}
        <SeekerBanner wide={wide} />
        <SiteHeader wide={wide} />
        {/* An incident or news from the admin, and a pause on deposits */}
        <StatusBanner site={!wide} />
        <main className="flex-1">{children}</main>
        <SiteFooter wide={wide} />
      </div>
      {/* Cloudflare Web Analytics, only once the visitor accepts on the banner or in Settings */}
      <ConsentAnalytics />
    </StatusProvider>
  )
}
