import Image from "next/image"

import { cn } from "@/lib/utils"
import { routeLogo } from "@/lib/protocol-logos"
import { routeMark } from "@/lib/route-copy"

// A route's mark: its protocol's own logo in a circle. A route whose protocol has no logo file yet shows its two
// letters in a medallion instead. Decorative: the route's name always sits beside it. Size it with a size-* class.
export function RouteLogo({ routeId, name, className }: { routeId: string; name: string; className?: string }) {
  const src = routeLogo(routeId)
  if (!src) {
    return (
      <span aria-hidden="true" className={cn("medallion size-10", className)}>
        {routeMark(name)}
      </span>
    )
  }
  return (
    <span aria-hidden="true" className={cn("route-logo size-10", className)}>
      <Image src={src} alt="" width={128} height={128} unoptimized={src.endsWith(".svg")} className="size-full object-cover" />
    </span>
  )
}
