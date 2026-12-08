import { cn } from "@/lib/utils"
import { IS_DEVNET } from "@/lib/network"

// Which network deposits go to. The app header shows it from 1024px, and onboarding's first step shows it at 28px on
// the card fill. A pill: 32px with a 13px label, or 28px with an 11px one. The dot is a glyph, so both ends take the
// optical padding.
export function NetworkPill({ className, size = 32 }: { className?: string; size?: 28 | 32 }) {
  return (
    <span
      title={IS_DEVNET ? "Devnet uses test SOL." : "Real funds. Start small."}
      className={cn(
        "pill gap-2 whitespace-nowrap bg-secondary font-medium text-muted-foreground",
        size === 28 ? "pill-28 text-micro" : "pill-32 text-small",
        className
      )}
    >
      <span className="size-2 rounded-full bg-beta-dot" aria-hidden="true" />
      {IS_DEVNET ? "Devnet · test SOL" : "Mainnet beta"}
    </span>
  )
}
