# Notice

Plain words with an icon on a tinted surface. It tells you something that changes what you do next: deposits are
paused, a reserve is nearly all borrowed, your wallet declined.

## Tones

Each tone is a surface, a line and an icon. The words say what happened; the colour never says it alone.

| Tone | Surface and line | Icon | For |
| --- | --- | --- | --- |
| Info, success | `teal-surface`, `teal-line` | Info, or a check once something lands | News, a pointer, a confirmed deposit |
| Warning | `warning-surface`, `warning-line` | Triangle | A risk to know now: a reserve 95% or more borrowed, little that can leave |
| Critical, error | `destructive-surface`, `destructive-line` | Octagon (banner), circle (dialog) | Deposits paused, maintenance, a send that failed, a wallet that declined |
| Plain | `secondary`, `frame` | Triangle | A fact to read before signing: a first deposit's rent |

## Kinds

- Banner: under the site or app header, edge to edge with a line below it, no corners. The words sit in the page's
  frame at `small` in `foreground`, the icon in its tone, and a link at the end in `teal`, semibold and underlined
  ("Read more"; one to another site opens a new tab). A pause or maintenance always ends "You can still withdraw from
  Portfolio." It reads Hermes's status every 60 seconds while the page is in view.
- In a dialog (`Notice`): `rounded-row`, 1px line, `px-3.5 py-3`, `small`, a 16px icon 10px from the words. The words
  take the tone's colour too, since the notice sits among plain rows. An error stays selectable so it can be pasted
  into a message.
- In Docs (`Callout`): `rounded-row`, `px-4 py-3`, the words at `body` in `foreground`. Note (teal) and warning only.
- Inline in a panel (`Note`): no box, the triangle and the words in `warning`.

## Rules

- Every notice has an icon and words that say what happened and what you can do.
- Write it plain: what, then why, then what you can do. No "Oops", no exclamation marks. Funds are never "lost".
- A critical banner is `role="alert"`, the others `role="status"`, so a screen reader hears a pause at once and the
  rest in turn.
- One notice per fact. Never stack two that say the same thing in different tones.
- Show only what is true now. A standing risk goes in the route's "What can go wrong", not in a notice.

Code: `frontend/components/status-banner.tsx` (`BannerView`), `frontend/components/app/deposit-dialog.tsx` (`Notice`,
shared by every dialog), `frontend/components/docs/docs-ui.tsx` (`Callout`), `frontend/components/app/deposit-panel.tsx`
(`Note`).
