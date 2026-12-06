import Link from "next/link"
import { ArrowUpRight } from "lucide-react"

import { cn } from "@/lib/utils"

// The landing page's one way into the app, with a small arrow like Gloam's "Open app ↗".
// A route page opens the app on its route (/app?route=jito). The header's is framed, so the page's own Launch app
// stays the one teal button on screen (the design audit of 6 Dec 2026 found both teal at once).
export function LaunchApp({
  className,
  href = "/app",
  variant = "teal",
}: {
  className?: string
  href?: string
  variant?: "teal" | "frame"
}) {
  return (
    <Link href={href} className={cn(variant === "frame" ? "btn-frame" : "btn-teal", "whitespace-nowrap", className)}>
      Launch app
      <ArrowUpRight className="size-4" aria-hidden="true" />
    </Link>
  )
}
