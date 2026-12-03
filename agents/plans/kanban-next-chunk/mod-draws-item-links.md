---
state: proposed
observed-commit: 92cbb643
needs:
  - items-events-views/item-renderer-densities
touches:
  - plugin/src/views/layout.ts
  - plugin/hooks/register.tsx
  - plugin/test/unit/views/layout.test.ts
---

# The pane and the buttons under a reply draw an item's links as links that open on a click

## Observed state

Inline layout splits text and code spans, but Markdown links (`[label](url)`) inside item summaries, notes, option names, consequences, and pro/con lines are not rendered as clickable link elements.

## Desired state

- Item text preserves Markdown links `[label](url)` across summaries, notes, options, and pro/con lines.
- `plugin/src/views/layout.ts` parses inline runs into text, code spans, and links.
- Hooks render each link with the engine's link element (underlined in the theme's link colour) so clicking opens the URL without toggling the surrounding option.

## Transition

1. Extend `plugin/src/views/layout.ts` to split inline text into text, code spans, and Markdown links with unit tests in `plugin/test/unit/views/layout.test.ts`.
2. Render link runs using the engine's link element in the hooks without triggering parent button presses.
