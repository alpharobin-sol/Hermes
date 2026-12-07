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
  // Charts take the shared teal (--chart-1), checked for contrast on card in both themes
  return <AdminShell>{children}</AdminShell>
}
