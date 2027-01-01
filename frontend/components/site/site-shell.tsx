import type React from "react"
import { SiteHeader } from "@/components/site/site-header"
import { SiteFooter } from "@/components/site/site-footer"
import { SeekerBanner } from "@/components/site/seeker-banner"
import { ConsentAnalytics } from "@/components/consent/consent-analytics"
import { ConsentBanner } from "@/components/consent/consent-banner"
import { StatusBanner, StatusProvider } from "@/components/status-banner"

// The pages outside the app: the site header (sections, Docs, Launch app), the status line and the site footer.
// wide: the app's frame (app-frame, up to 1920px), for Docs, whose columns sit like the app's.
// Otherwise the site's frame (site-frame, up to 1440px, 1600 on a wide screen).
export function SiteShell({ wide = false, children }: { wide?: boolean; children: React.ReactNode }) {
  return (
    <StatusProvider>
      {/* Asked once per device. First in the page, so the keyboard reaches it before the page itself. */}
      <ConsentBanner />
      {/* Printed, a page is its own words alone */}
      <div className="flex min-h-screen flex-col bg-background print:block print:bg-white print:[&>:not(main)]:hidden">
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
