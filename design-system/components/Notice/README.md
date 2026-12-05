# Notice

Plain words with an icon on a tinted surface. It tells you something that changes what you do next: deposits are paused, a reserve is nearly all borrowed, your wallet declined.

- Markup: `.notice` with a tone class and an inline 16px icon before the words. `rounded-row` (12px), a 1px line, 12px by 14px in, `small` text, 10px between icon and words.
- Tones, each with its own fill, line and icon:
  - `notice-info`: `ink-surface`, `ink-line`, an `ink` icon (info, or a check once something lands). News, a tip, a confirmed deposit.
  - `notice-warning`: `warning-surface`, `warning-line`, the triangle in `warning`. A risk you should know now: a reserve 95% or more borrowed, 5% or less withdrawable, a new beta route.
  - `notice-critical`: `destructive-surface`, `destructive-line`, the octagon (banner) or the circle (dialog) in `destructive`. Deposits paused, maintenance, a send that failed.
  - `notice-plain`: `secondary` with a `frame` line, the words in `foreground`. What can go wrong, the one line every route shows before you sign.
- In a dialog the words take the tone too (`tone-text`), since the notice sits among plain rows.
- In Docs a callout sits in body text: `notice lg`, 15px words (`body`), 12px by 16px in, a 12px gap. Info and warning only.
- Inside a card a live warning drops the box: `note-warning`, the triangle and the words in `warning`.
- Under the header a `banner` runs edge to edge with a line below it: the tone class sets the fill, the line and the icon, and the words stay in `foreground`. A link at its end is `ink`, semibold and underlined ("Read more"). A pause or maintenance always ends "You can still withdraw from Portfolio."
- Rules:
  - The tone is never colour alone: every notice has an icon and words that say what happened and what to do.
  - Write it plain: what, then why, then what you can do. No "Oops", no exclamation marks.
  - A critical banner is `role="alert"`, the others `role="status"`, so a screen reader hears a pause at once and the rest in turn.
  - One notice per fact. Never stack two that say the same thing in different tones.
- Code: `frontend/components/status-banner.tsx` (`BannerView`), `frontend/components/app/deposit-dialog.tsx` (`Notice`), `frontend/components/docs/docs-ui.tsx` (`Callout`), `frontend/components/app/deposit-panel.tsx` (`Note`), `frontend/app/(site)/routes/[slug]/page.tsx`.
