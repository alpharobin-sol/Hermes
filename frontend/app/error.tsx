"use client"

import { useEffect } from "react"
import Link from "next/link"
import { RotateCw } from "lucide-react"

import { SiteShell } from "@/components/site/site-shell"
import { EdgeState } from "@/components/site/edge-state"

// A page that failed to render. Nothing was sent anywhere: a failure here is the page, never a deposit. Try again
// re-renders it; the status line in the header says when Hermes itself is having trouble.
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])
  return (
    <SiteShell>
      <EdgeState
        code="Something broke"
        title="This page didn't load."
        actions={
          <>
            <button type="button" onClick={reset} className="btn-primary pill pill-48 gap-2 text-body">
              <RotateCw className="size-4" aria-hidden="true" />
              Try again
            </button>
            <Link href="/" className="btn-frame pill pill-48 text-body">
              Home
            </Link>
          </>
        }
      >
        <p className="m-0">
          Nothing was sent and your wallet wasn&apos;t asked for anything. Try again in a moment. If it keeps happening, live
          rates may be down for a while.
        </p>
        {error.digest && <p className="m-0 mt-3 text-small">Reference {error.digest}</p>}
      </EdgeState>
    </SiteShell>
  )
}
