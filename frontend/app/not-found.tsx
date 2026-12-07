import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRight } from "lucide-react"

import { SiteShell } from "@/components/site/site-shell"
import { EdgeState } from "@/components/site/edge-state"

export const metadata: Metadata = {
  title: "Page not found · Hermes",
  robots: { index: false },
}

// Any address Hermes doesn't serve. Inside the site's pages (a route that has left the list) the site's own
// not-found shows the same words in the frame that's already there.
export default function NotFound() {
  return (
    <SiteShell>
      <NotFoundContent />
    </SiteShell>
  )
}

export function NotFoundContent() {
  return (
    <EdgeState
      code="404"
      title="This page isn't here."
      actions={
        <>
          <Link href="/app" className="btn-primary pill pill-48 gap-2 text-body">
            Compare routes
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
          <Link href="/routes" className="btn-frame pill pill-48 text-body">
            All routes
          </Link>
        </>
      }
    >
      <p className="m-0">
        The link may be old, or the route may no longer be listed on Hermes. Every live route is on Routes, and Compare
        opens with the top rated ones.
      </p>
    </EdgeState>
  )
}
