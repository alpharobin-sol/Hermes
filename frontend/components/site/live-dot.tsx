import { cn } from "@/lib/utils"

// A small olive dot: the number next to it is live. Its ring runs once, when the page has read the rates, then it rests.
export function LiveDot({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn("relative flex size-2", className)}>
      <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-50 [animation-duration:280ms] [animation-iteration-count:1] motion-reduce:hidden" />
      <span className="relative inline-flex size-2 rounded-full bg-success" />
    </span>
  )
}
