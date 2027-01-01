# NetworkPill

Says which network deposits go to: "Mainnet beta" (real funds) or "Devnet · test SOL".

- A `pill` on the `secondary` fill with no line: `pill-32` with a `small` label, or `pill-28` with a `micro` one. Both
  have 4px corners. The words are Onest medium in `muted-foreground`.
- An 8px `beta-dot` leads the words (amber: #D08A1C in light, #F4B860 in dark). It's a glyph, not an icon circle, so
  both ends take the same padding. It's hidden from screen readers; the words carry the meaning.
- Its title reads "Real funds. Start small." on mainnet and "Devnet uses test SOL." on devnet.
- It isn't a control: no role, no hover.
- Where: the app header from 1024px, before the wallet button; the onboarding card's first step, at 28px on `card`.
- Never hide that funds are real wherever a deposit can start.

Code: `frontend/components/app/layout/network-pill.tsx`, used by `layout/app-header.tsx` and `onboarding.tsx`.
