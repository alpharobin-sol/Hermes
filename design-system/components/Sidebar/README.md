# Sidebar

The pages of Docs and the admin, in groups that fold, and a sidebar that folds to a rail of icons.

- Five numbers set every size, on `.sb`: pad 8, icon 16, gap 8, row 32, width 240. The rest follows from them: the
  icon's inset in its row (8), the rail (48), a group heading (24), the space between groups (16) and the top band
  (48). Change a number and everything moves with it. Never size a sidebar piece by hand.
- Three lines: icons on the left, names on the text edge, and counts, chevrons, arrows and keys on the right. A
  heading's capitals start at the icon's left edge.
- Rows are fills, never lines, with `rounded-row` (8px) corners and `small` text in `muted-foreground`:
  - hover: `secondary` fill, `foreground` text;
  - the current page: `card` fill, `foreground` text and a 2px `teal-fill` bar inside its leading edge;
  - the search row sits on `card`, with its key (Ctrl K) on the right.
  The current page never turns bold, so nothing moves. Colour changes take 150ms.
- Headings: `micro` capitals, 24px tall. A heading folds its group: the rows close in 150ms and open in 200ms, and the
  chevron turns −90° when closed. Groups without a heading never fold.
- The last row folds the sidebar to the rail over 200ms without moving an icon. Names fade in 150ms and show in a
  tooltip beside the icon on hover or keyboard focus (`foreground` fill, `small`, 4px corners). A count that needs a
  look becomes a 6px dot on its icon, in its tone. On the rail every group shows and the headings leave the tab order.
- When the rows outgrow the screen the list scrolls, its top or bottom fading over 32px where more wait.
- The rail and the closed groups are kept on the device (`hermes.sidebar.docs`, `hermes.sidebar.admin`). Docs puts
  them back before its first paint, so nothing jumps.
- Narrow screens get the same sidebar in a drawer from the left, over a black 45% overlay: under 960px in Docs and
  under 1024px in the admin. 296px wide, at most 85% of the screen, a 32px "Close the menu" button. Escape, the close
  button or a tap on the page closes it; focus stays inside while it's open and goes back to the button that opened
  it.
- Keyboard and screen readers: the sidebar is a `navigation` with a label, a heading is a button with `aria-expanded`
  and `aria-controls`, a folded group is `inert`, the rail toggle says which way it goes ("Collapse sidebar", "Expand
  sidebar"), and a count carries its meaning in hidden text ("Routes, 1 paused or hidden").
- Reduced motion: nothing animates; groups and the rail change at once.

Code: `frontend/components/sidebar/sidebar.tsx` (`Sidebar`, `SidebarSection`, `SidebarRow`, `SidebarScroll`,
`SidebarRailToggle`, `SidebarDrawer`, `useSidebarState`), `sidebar-restore.ts`, `.sb` in `frontend/app/globals.css`.
Used by `frontend/components/docs/docs-shell.tsx` and `frontend/components/admin/admin-shell.tsx`.
