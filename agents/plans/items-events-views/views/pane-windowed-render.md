---
state: approved
observed-commit: 92cbb643
needs:
  - pane-facet-tree
touches:
  - plugin/hooks/
  - plugin/src/views/window.ts
  - plugin/src/views/layout.ts
  - plugin/defaults/config.yaml
  - plugin/test/engine/
  - plugin/test/unit/
---

# The pane draws only the items in or near its scroll window, from cached item heights

## Observed state

The pane renders every visible node and item in the tree regardless of scroll offset, which does not scale cleanly to sessions with thousands of closed items when expanded.

## Desired state

- Pane rendering reads `SiteScroll` (`offset`, `bodyRows`) and renders only tree nodes and items inside the scroll window plus a configurable margin in `plugin/defaults/config.yaml`, replacing omitted rows above and below with exact-height spacers.
- Header and footer stay outside the windowed slice, matching `pane-controls-stay-visible`.
- Pure height calculation caches item and node heights per item and width so scrolling and refreshes only lay out new/changed or visible items, while jump scrolling computes exact offsets for off-window targets.
- Unit tests verify height and spacer sums, and a stress test with 2,000 closed items and 20 open items renders only the windowed subset without visible lag.

## Transition

1. Add pure height estimation, height caching, and window-slicing logic in `plugin/src/views/window.ts` and add the margin setting to `plugin/defaults/config.yaml`.
2. Connect `SiteScroll` slicing and spacer rows in `plugin/hooks/pane.tsx`.
3. Add unit tests and a 2,000-item engine/render test verifying windowed rendering and jump scroll offsets.
