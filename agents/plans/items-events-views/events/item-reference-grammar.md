---
state: approved
observed-commit: 92cbb643
touches:
  - plugin/spec/kanban.yaml
  - plugin/spec/kanban.schema.yaml
  - plugin/spec/cases/
  - plugin/src/items/
  - plugin/src/harness/
  - plugin/test/unit/items/
---

# The person's own text names an item by its ordinal, and one parser reads each reference, such as `12.B` or `12 done`, as one event

## Observed state

User answers currently use `<turn>.<List>.<n>[.<letters>]` syntax parsed by list-specific readers rather than ordinal references tied to spec `controls`.

## Desired state

- `reference` in `plugin/spec/kanban.yaml` specifies the ordinal reference grammar (`12.B`, `12.A,C`, `12.B: words`, `12: words`, `12 done`, `12 skip`, `12 to agent`, `12 reopen`, with optional parenthesised context skipped and trailing questions treated as notes rather than answers).
- One grammar parser `eventsOf(text)` parses only user-authored prompts/messages into candidate `by: user` events without per-form regular expressions, leaving legality checks to `item-event-reducer`.
- `withEvent(draft, event)` writes, updates, or removes an event line in the prompt draft while preserving surrounding prose; `eventsOf` is the sole source of queued events on draft edits and of cemented events on Submit.
- The Claude Code adapter places user prompt events into each turn's `events` before agent events, keeping `reassess` and `open` commands working.
- Unit tests, round-trip and mixed-edit property tests, golden cases, and a fixture-spec added-control test pass.

## Transition

1. Add the `reference` grammar definition to `plugin/spec/kanban.yaml` and `plugin/spec/kanban.schema.yaml`.
2. Implement `eventsOf` and `withEvent` in `plugin/src/items/` and wire user-prompt event extraction into the harness adapter.
3. Add unit tests, `fast-check` round-trip and draft-edit property tests, golden cases, and a fixture-spec test.
