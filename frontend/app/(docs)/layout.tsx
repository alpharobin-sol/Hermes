import type React from "react"
import { SiteShell } from "@/components/site/site-shell"

// Docs: the site header and footer, like the landing page, in the app's wide frame (owner's ask, 6 Dec 2026: Docs on a
// PC sat centred in the landing page's 1440px frame, with empty space at both sides). The pages sit at the screen's
// left edge and On this page at its right, the way they did inside the app.
export default function DocsGroupLayout({ children }: { children: React.ReactNode }) {
  return <SiteShell wide>{children}</SiteShell>
}
