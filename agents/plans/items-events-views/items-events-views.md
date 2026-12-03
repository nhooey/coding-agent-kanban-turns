---
state: approved
observed-commit: 92cbb643
needs:
  - item-event-reducer
  - item-reference-grammar
  - item-tool-declares-events
  - harness-observations-as-events
  - item-renderer-densities
  - pane-view-state
  - pane-facet-tree
  - pane-windowed-render
  - reply-refers-to-items
  - commands-run-where-the-agent-sees
  - reassess-holds-items-until-done
  - derived-skill-follows-items
  - reply-prose-readers-retired
---

# Items are one type changed only by events, and every view is a pure function of them and the view state

## Observed state

The model validation checks (`lists-fit-filter-table`, `list-moves-fit-transitions`, `task-list-matches-pending`) and the spec schema (`item-model-in-spec`) are merged on `master`.
The runtime plugin still parses items from 9 prose lists in replies, maintains separate list-specific settlers and pane branches, and keeps six UI atoms outside `PaneState`.
The underlying refactor plan (`items-events-views-refactor`) clears hook wiring, compact tool rows, and unused exports alongside these nodes.

## Desired state

- Everything one actor owes another in a session is one `Item` type (`kind`: `task` or `question`; optional `preset`: `decision`, `approval`, or `review`; `raised-by`, `owner`, `state`: `open` | `active` | `closed`, `resolution` iff `closed`, ordinal `#id`, and typed `links`), with `blocked`, `ready`, `stale`, `new`, `queued`, and `reassessing` derived rather than stored.
- Items change only through events (`{verb, item, by, in, at, args, evidence}`) sourced from the agent's item tool, the user's controls or ordinal references (`12.B`, `12 done`), and harness/tracker observations, with the session transcript as the sole log so rewinds, forks, and resumes stay consistent.
- Kinds, presets, states, outcomes, verbs, relations, facets, controls, and the three named `special` cases (`options`, `blocks-agent`, `reassessing`) live in `plugin/spec/kanban.yaml`; no code hardcodes their names.
- Every view (reply references, cards under replies, tool digests, the facet-grouped pane tree, and the count line) is a pure function of folded/projected items and item-free view state (`order`, `folds`, `draft`, `focus`), where queued picks equal the live parse of the prompt draft and Submit cements only what the submitted prompt contains.
- Legacy 9-list prose readers, settlers, roll-ups, `kanban_options`, and pre-cutover compatibility paths are deleted, with the refactor plan's layer and unused-exports checks passing with zero exceptions.
