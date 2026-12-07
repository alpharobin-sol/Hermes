import { cn } from "@/lib/utils"

const SOCIAL_LINK =
  "grid size-10 place-items-center rounded-full bg-secondary text-muted-foreground transition-colors hover:bg-hairline hover:text-foreground"

// Telegram's and X's marks, for these buttons and the Docs sidebar
export function TelegramGlyph({ className }: { className?: string }) {
  return (
    <svg fill="currentColor" viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z" />
    </svg>
  )
}

export function XGlyph({ className }: { className?: string }) {
  return (
    <svg fill="currentColor" viewBox="0 0 20 20" className={className} aria-hidden="true">
      <path d="M15.2719 1.58643H18.0832L11.9415 8.606L19.1667 18.1581H13.5094L9.0784 12.3648L4.00833 18.1581H1.1954L7.76457 10.6498L0.833374 1.58643H6.6343L10.6395 6.8817L15.2719 1.58643ZM14.2853 16.4754H15.843L5.78787 3.1807H4.11626L14.2853 16.4754Z" />
    </svg>
  )
}

// On the oxblood field of the site's footer
const SOCIAL_LINK_FIELD =
  "grid size-10 place-items-center rounded-full bg-hero-ivory/8 text-hero-ivory-muted transition-colors hover:bg-hero-ivory/15 hover:text-hero-ivory"

// Hermes on Telegram and X. The app's footer and the site's footer both show them.
export function SocialLinks({ className, tone }: { className?: string; tone?: "field" }) {
  const link = tone === "field" ? SOCIAL_LINK_FIELD : SOCIAL_LINK
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <a href="https://t.me/+I2pSaIdIykgwMDQ0" target="_blank" rel="noopener noreferrer" aria-label="Hermes on Telegram" className={link}>
        <TelegramGlyph className="size-[17px]" />
      </a>
      <a href="https://x.com/Hermes_agg" target="_blank" rel="noopener noreferrer" aria-label="Hermes on X" className={link}>
        <XGlyph className="size-4" />
      </a>
    </div>
  )
}
