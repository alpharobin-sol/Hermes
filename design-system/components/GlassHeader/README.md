# Glass header

The site's header bar, and the one glass surface in the system. It floats over the homepage, the route pages, the
brand page, Docs and the error pages. Everything else is one fill and a hairline.

- The bar: `.glass-bar`, a tint at 82% (`rgb(255 255 255 / 0.82)`) over `backdrop-filter: blur(20px)
  saturate(1.6)`, a faint umber line, a one-pixel sheen along the top edge and the `shadow-raised` drop. The tint
  keeps its words at 4.5:1 over anything that scrolls under it.
- Dark: an umber tint with a faint gold line.
- Over the hero (`data-tone="hero"`): no bar at the top of the page, and Launch app is an outline, so the hero's own
  button leads. The words follow the theme.
- Over the footer (`data-tone="field"`): umber glass, parchment words, a teal Launch app. The same in both themes, like the
  footer.
- Tone follows the page: the header checks what its middle line is over on scroll and resize, once a frame, and reads
  `page` everywhere else. Fill, line and words change together over 150ms.
- Contents: the wordmark (21px tall, 23px from 768px), the page links in the middle from 1024px (`glass-link pill
  pill-36`, `body` medium, `muted-foreground`, `foreground` on hover and on the current page with a faint fill), and
  Launch app (`glass-cta pill pill-36`, semibold; `primary` everywhere it is filled).
- Shape: floating, it's a `rounded-field` bar (12px), at most 1216px wide, 52px tall (60px from 768px), 16px in from
  the edges and 16px down (32px and 24px from 768px). In Docs it runs flush to the edges with only a hairline under it
  (`.glass-flush`), 64px tall (76px from 768px).
- Fallbacks: with no `backdrop-filter`, or when someone asks for less transparency, it turns solid (`background`, or
  #160b08 on the field). In forced colours it's Canvas with a CanvasText line. Under reduced motion nothing fades.
- At large text sizes it wraps onto two lines rather than clipping.
- Never in the app, a dialog, the wallet modal, or anything that connects a wallet or signs. The app's header is a
  solid `background` bar; the admin keeps its own.

Code: `.glass-bar`, `.glass-flush`, `.glass-link`, `.glass-cta` in `frontend/app/globals.css`;
`frontend/components/site/site-header.tsx`, mounted by `site-shell.tsx`.
