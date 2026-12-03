---
state: approved
observed-commit: 92cbb643
needs:
  - pane-facet-tree
  - item-tool-declares-events
touches:
  - plugin/spec/kanban.yaml
  - plugin/spec/kanban.schema.yaml
  - plugin/spec/fragments/
  - plugin/spec/cases/
  - plugin/src/items/
  - plugin/src/views/
  - plugin/src/protocol/
  - plugin/hooks/
  - plugin/defaults/config.yaml
  - plugin/test/unit/
  - plugin/test/engine/
  - README.md
---

# A submitted reassess closes the pane and holds every item it covers as being reassessed until its turn ends, when each comes back open or closes as withdrawn

## Observed state

Submitting `reassess` does not currently derive a `reassessing` hold condition across covered agent-raised items or close and conditionally reopen the pane around the reassess turn.

## Desired state

- `reassess` is a session-scoped user event in `plugin/spec/kanban.yaml` covering all not-closed agent-raised items (excluding observed subagent/external items), and `reassessing` is derived from a pending reassess turn rather than stored as an item state.
- While the reassess turn runs, covered items not yet kept, superseded, or resolved appear under one folded `special.reassessing` node (`▸ ⟳ Reassessing… (N)`) ahead of the facet order with no controls, dimmed references, and `Board · ⟳ reassessing N` on the count line; submitting `reassess` closes the pane immediately.
- When the reassess turn finishes with a final response, any remaining covered items close as `withdrawn` in the fold, and the pane reopens without stealing keyboard focus if any item awaits the user.
- If the reassess turn lapses (interrupted, errored, or refused), no uncovered item is withdrawn; items return open with controls and the pane reopens with an interrupted-reassess notice.
- Unit tests, `fast-check` property tests, golden cases (completed and lapsed), `special.reassessing` table checks, and engine tests pass.

## Transition

1. Add session-scoped `reassess`, `keep`, and `special.reassessing` rules to `plugin/spec/kanban.yaml` and implement derived `reassessing` and turn-boundary withdrawal in the fold.
2. Wire pane close-on-submit, conditional reopen-on-complete/lapse, the top folded `Reassessing…` node, and tool-result reminders of unreassessed items.
3. Add unit, property, golden, and engine tests and update `README.md`.
