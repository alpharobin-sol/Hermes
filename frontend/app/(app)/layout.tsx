import type React from "react"
import AppLayout from "@/components/app/layout/app-layout"
import { AlertsProvider } from "@/components/app/alerts"
import { ConsentAnalytics } from "@/components/consent/consent-analytics"
import { ConsentBanner } from "@/components/consent/consent-banner"
import { StatusProvider } from "@/components/status-banner"

// The app: the routes (/app), Portfolio and Settings, with the wallet, the menu and alerts. Docs stand alone at /docs.
export default function AppGroupLayout({ children }: { children: React.ReactNode }) {
  return (
    <StatusProvider>
      {/* Asked once per device. First in the page, so the keyboard reaches it before the page itself. */}
      <ConsentBanner />
      <AlertsProvider>
        <AppLayout>{children}</AppLayout>
      </AlertsProvider>
      {/* Cloudflare Web Analytics, only once the visitor accepts on the banner or in Settings */}
      <ConsentAnalytics />
    </StatusProvider>
  )
}
