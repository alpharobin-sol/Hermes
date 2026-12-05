import type React from "react"
import type { Metadata } from "next"
import { AdminShell } from "@/components/admin/admin-shell"

// The admin dashboard, served at admin.hermesagg.xyz (next.config.mjs rewrites that host to /admin). Never indexed, no
// cookie banner (it sets no cookie and loads no analytics: the session lives in this tab only).
export const metadata: Metadata = {
  title: "Hermes admin",
  description: "Hermes admin dashboard",
  robots: { index: false, follow: false, nocache: true },
  alternates: { canonical: null },
  openGraph: null,
  twitter: null,
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  // The chart hue: bronze on Aurora, amber on Night, each checked for contrast and lightness on its own surface
  return (
    <div className="[--chart-1:#b5651d] dark:[--chart-1:#c98a3a]">
      <AdminShell>{children}</AdminShell>
    </div>
  )
}
