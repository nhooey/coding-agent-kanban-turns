---
state: approved
observed-commit: 92cbb643
touches:
  - plugin/hooks/register.tsx
  - plugin/test/engine/
  - README.md
---

# The pane's header row and footer stay in sight while its items scroll

## Observed state

The Claude Code plugin engine scrolls the pane's entire component tree, so the header row (`🖥️ Kanban · 📌 <count line>`, `n of m answered`, `↑ Previous`, `↓ Next`, `? Keys`) and footer (draft summary, `🔄 Reassess`, `📤 Submit`) scroll out of view with the items.
`SiteScroll { offset, bodyRows }` is engine-owned and the pane hook is not re-invoked on every scroll, so the plugin cannot reliably pin controls at window edges itself.
This plan waits on an upstream Claude Code engine feature providing fixed pane header and footer slots outside the scrolled body.

## Desired state

- The pane's header row stays fixed at the top of the pane while the user scrolls items.
- The pane's footer stays fixed at the bottom of the pane.
- Only the item body scrolls, and `items-events-views/pane-windowed-render` slices the scrolled body alone.
- An engine test in `plugin/test/engine/` scrolls a pane taller than its site and confirms the header row and footer remain drawn at every offset, and `README.md` reflects that they stay visible.

## Transition

1. Once Claude Code ships fixed pane header and footer slots, move the header row and footer out of the scrolled body into those engine slots.
2. Add an engine test in `plugin/test/engine/` verifying both remain visible across scroll offsets.
3. Update `README.md` to state that the header row and footer stay in sight while scrolling.
