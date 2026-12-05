# Segmented

Pills in a pill: two to four choices that switch what a list shows. Sort by Safety, APY or Match. Top rated or All routes. 1M, 6M or 1Y. Night or Aurora.

- Markup: a `.segmented` track with a size class, holding one `.pill` per choice. The size class sits on the track and passes to every segment: `pill-36` in the open, `pill-32` on a card, `pill-28` inside a small header (the split's 2 or 3 routes).
- The curve is concentric: the track's corner is the pills' radius plus its 2px mat and its 1px frame (21px around a 36px pill, 19px around a 32px one). Never set the track's corner by hand.
- The track draws a 1px `border` line with no fill. On a card, in the phone card's tinted header, it takes the `frame` line instead (`border-frame`), and the selected segment takes the `card` fill so it reads against the tint.
- Segments are 13px Inter medium (`small`, 500). Unselected: `muted-foreground`. Selected: the `secondary` fill (or `card` in the compact track) and `foreground` text.
- Hover and selection change colour and fill only, never weight, size or padding, so nothing beside them moves. Colour changes take 150ms.
- Use it only when every choice fits on one line at phone width. Five or more choices, or long labels, belong in a menu or a sheet.
- Keyboard and screen readers: the app's toggles are a `group` with an `aria-label`, each segment a `button` with `aria-pressed`. A choice of setting (Theme, Analytics) is a `radiogroup` of `role="radio"` buttons with `aria-checked`. Token tabs on the landing page are a `tablist`. Give a short label like "1M" its full words in `aria-label` ("1 month").
- Code: `frontend/components/app/safety.tsx` (`ViewToggle`, `SortToggle`), `live-quotes.tsx` (`HorizonToggle`), `ThemeToggle.tsx`.
