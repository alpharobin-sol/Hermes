import type React from "react"
import { SiteShell } from "@/components/site/site-shell"

// The landing page, the route pages and the brand page: the site header and footer in the landing page's frame
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return <SiteShell>{children}</SiteShell>
}
