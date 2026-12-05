import { cn } from "@/lib/utils"

import { WORDMARK_TEAL } from "./wordmark"

// The wing alone, drawn from the vector master (public/brand/hermes-wing.svg). Decorative unless it gets a label.
export function Mark({ className, label }: { className?: string; label?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 1135.83 1405.6"
      width={1135.83}
      height={1405.6}
      className={cn("w-auto shrink-0", className)}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      <path fill={WORDMARK_TEAL} d="M68.72 463.71a143.3 143.3 0 0 1 72.81-100.91L751.66 32.06c193.08-104.67 420.92 62.39 379.17 278l-21.59 111.49c-23.68 122.26-130.72 210.57-255.26 210.57H209.83c-89.19 0-156.72-80.6-141.11-168.41m41.91 288.37A93.3 93.3 0 0 1 184.59 719l471.2 13.35c135.1 3.82 204.89 163.07 116.14 265l-66.5 76.37a160 160 0 0 1-200.89 33.36L135.15 893.03c-50.25-29.12-61.99-96.57-24.52-140.95M47.19 983.75a65.2 65.2 0 0 1 55.77 9.52l271.21 192.85c75.72 53.84 54.7 171.52-34.98 195.82l-73.12 19.81A110 110 0 0 1 138.53 1344L6.68 1075.07c-17.85-36.42 1.54-80.12 40.51-91.32" />
    </svg>
  )
}
