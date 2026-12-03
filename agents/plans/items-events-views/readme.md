# Items, events, and views

Unified item/event model replacing the 9-list reply-parsing protocol with a single transcript-backed event log and pure views.

## Domains

- `events/`: the event fold, ordinal reference grammar, agent item tool, and harness/tracker observations.
- `views/`: the density-based item renderer, unified pane view state, facet tree, windowed rendering, and reply item references.
- `workflows/`: prompt-command execution controls and derived reassess holding.
- `cutover/`: updating the derived skill and CLI to the item model and retiring legacy list prose readers.
