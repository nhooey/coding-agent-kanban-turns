---
state: approved
observed-commit: 92cbb643
needs:
  - item-tool-declares-events
  - item-renderer-densities
  - item-reference-grammar
touches:
  - plugin/src/harness/reply.ts
  - plugin/src/views/links.ts
  - plugin/src/harness/reply-lint.ts
  - plugin/hooks/
  - plugin/spec/kanban.yaml
  - plugin/spec/fragments/
  - plugin/src/protocol/instructions.ts
  - plugin/test/unit/
  - plugin/test/engine/
  - README.md
---

# A reply refers to items by id, each reference drawn from the events as a link to its item, and its prose restates nothing the events hold

## Observed state

Replies currently restate items in 9 prose lists and a `📌` roll-up, which are parsed back out and checked by list-layout lint rules.

## Desired state

- Replies refer to items by bare ordinal `#12` (outside links, code spans, code blocks, and `owner/repo#12`), parsed over reply blocks rather than raw regexes.
- Each valid reference renders live as the item's clickable `chip` (opening the pane focused at the item with its ancestor nodes opened), and cards for referenced open user-actionable items render once each under the reply in first-reference order without altering stored reply text.
- The item tool's row renders its call's events at `line` density grouped by verb.
- Turn-end checking (`lint.turn-end`) checks only for references to nonexistent items and open user-owned items from the turn left unreferenced.
- `plugin/spec/fragments/` teaches prose-with-references and drops hand-typed lists/roll-ups; unit tests, parity property tests (reference rendering equals pane rendering), and engine tests pass, and `README.md` is updated.

## Transition

1. Implement block-based `#<id>` reference parsing, under-reply card selection, and reference-only turn-end checks as pure functions in `plugin/src/`.
2. Wire live chip links, under-reply cards, and tool-row event digests in `plugin/hooks/`, and update `plugin/spec/fragments/` and `README.md`.
3. Add unit, property, and engine tests verifying link rendering, pane jump focus, control presses, and live dimming on close.
