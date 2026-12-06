# Sidebar

The pages of Docs and the admin, in groups that fold, and a sidebar that folds to a rail of icons. After craftUI's flat and collapsible sidebars (the owner's guide, 6 Dec 2026).

- Five numbers set every size, on `.sb`: pad 8, icon 16, gap 8, row 32, width 240. The rest is worked out from them: the icon's inset in its row (8), the rail (48), a group heading (24), the space between groups (16) and a two-line row (48). Change a number and everything follows. Never size a sidebar piece by hand.
- Three lines: icons on the left spine, 24px into the sidebar. Names on the text edge, at 40. Counts, chevrons, arrows and keys centred on the right spine, 24px in from the right edge (216 at 240 wide); a key wider than an icon ends 8px past it. A heading's capitals start at the icon's left edge, like the "What users see" card's label.
- Rows are fills, never lines: the card fill on hover, `secondary` for the current page, `card` under the search row. The current page never turns bold, so nothing moves. Colour changes take 150ms.
- A group's heading folds it: closing in 150ms, opening in 200ms, its chevron turning −90° in 200ms. Groups without a heading never fold.
- The last row folds the sidebar to the rail in 200ms without moving an icon. Names fade in place and show in a tooltip beside the icon on hover or keyboard focus. A count that needs a look becomes a dot on its icon, in its tone. On the rail every group shows and the headings step out of the tab order.
- When the rows outgrow the screen the list scrolls, its top or bottom edge fading over one row where more wait.
- The rail and the closed groups are kept on the device (`hermes.sidebar.docs`, `hermes.sidebar.admin`). Docs puts them back before its first paint, so nothing jumps.
- Under 1024px the same sidebar opens in a drawer from the left, over the dimmed page (`SidebarDrawer`): 296px wide, at most 85% of the screen, the × on the right of its top band. Escape, the × or a tap on the page closes it, focus stays inside while it is open and goes back to the button that opened it.
- Keyboard and screen readers: the sidebar is a `navigation` with a label, a heading is a button with `aria-expanded`, a folded group is `inert`, the rail toggle says which way it goes ("Collapse sidebar", "Expand sidebar"), and a count carries its meaning in hidden text ("Routes, 1 paused or hidden").
- Reduced motion: nothing animates; groups and the rail change at once.
- Code: `frontend/components/sidebar/sidebar.tsx` (`Sidebar`, `SidebarSection`, `SidebarRow`, `SidebarScroll`, `SidebarRailToggle`, `useSidebarState`), `sidebar-restore.ts`, `.sb` in `frontend/app/globals.css`. Used by `frontend/components/docs/docs-shell.tsx` and `frontend/components/admin/admin-shell.tsx`.
