---
state: approved
observed-commit: 92cbb643
needs:
  - item-event-reducer
  - item-reference-grammar
touches:
  - plugin/src/views/pane-state.ts
  - plugin/hooks/
  - plugin/defaults/config.yaml
  - plugin/types/index.d.ts
  - plugin/test/unit/views/
  - plugin/test/engine/
  - plugin/test/fixtures/
---

# The view state, the facet order, the folded nodes, the draft and the focus, is part of the pane's one state, and only its step function moves it

## Observed state

`PaneState` handles Submit, transcript refresh, and settings in a monolithic `plugin/src/views/pane-state.ts` (~900 lines), while six UI atoms (`folds`, `focused`, `held`, `isKeysOpen`, `noting`, `draft`) live outside it in the hooks.

## Desired state

- `PaneState` holds a `view` of four item-free fields (`order`, `folds` keyed by unordered facet-filter sets, `draft`, `focus` including keys-panel state), moved solely through `dispatch` and pure `step(state, event)` with all six loose atoms removed.
- Queued events equal `eventsOf(draft)` on every change; control presses emit an effect filling the prompt with `withEvent(draft, event)`, hand edits count identically, views draw `project(logItems, [...sent, ...draftEvents])`, and Submit cements `eventsOf(submitted)` until the transcript read observes the prompt.
- Facet order initializes from `pane.facets`, persists in `$.store`, and `pane.folded` sets initial folds; reordering preserves folds whose filter still exists.
- `plugin/src/views/pane-state.ts` is split by concern (Submit, refresh, settings, view) composed by `step`.
- Unit tests, `fast-check` property tests (draft edits, Submit parity, fold preservation), a type-level item-free `view` test, and engine tests pass.

## Transition

1. Split `plugin/src/views/pane-state.ts` into composable sub-reducers (Submit, refresh, settings, view) and add `pane.facets` and `pane.folded` to `plugin/defaults/config.yaml`.
2. Move `folds`, `focused`, `held`, `isKeysOpen`, `noting`, and `draft` into `PaneState.view`, projecting items through `item-event-reducer`'s `project` and `eventsOf(draft)`.
3. Add unit, property, type-level, and engine tests and verify `tests`, `typecheck`, `typecheck-plugin`, and `plugin-test` pass.
