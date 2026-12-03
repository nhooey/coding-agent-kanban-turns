---
state: approved
observed-commit: 92cbb643
needs:
  - item-renderer-densities
  - pane-view-state
  - item-tool-declares-events
touches:
  - plugin/src/views/
  - plugin/hooks/
  - plugin/defaults/config.yaml
  - plugin/src/config/config.ts
  - plugin/types/index.d.ts
  - plugin/test/unit/views/
  - plugin/test/engine/
  - README.md
  - AGENTS.md
---

# The pane is a group-by tree over facets in the order the person sets, each level one facet and each node one value, and the count line is its first level

## Observed state

The pane renders fixed branches (Open, Queued, Done), turn groups, and a filter row from `plugin/src/views/sections.ts` built on the legacy 9-list model.

## Desired state

- Pure `tree(items, order)` groups projected items recursively by any spec-defined facet order (defaulting to owner, state, turn), reading facet definitions from the spec and labels from `plugin/defaults/config.yaml` with no per-facet branches in code.
- Every node is a toggle (folded nodes show count and a chip line with no child elements); empty nodes are omitted, `special.reassessing` groups reassessing items first under one folded node, and `special.blocks-agent` sorts blocking items first within each node.
- Pressing a control moves the projected item immediately to its new node while preserving surviving folds and updating focus cleanly.
- The count line above the prompt and the pane header reflect the tree's first level plus queued count, keyboard navigation follows visible tree stops (plus sibling-node jumps at the focused level), and the pane, count line, and `/answers` cut over to the event fold.
- Property tests (partitioning, empty order, facet removal, press movement), unit tests, fixture-spec tests, and engine tests pass, and `README.md` and `AGENTS.md` describe the facet tree.

## Transition

1. Implement pure `tree`, node-key, stop-navigation, and count-line builders in `plugin/src/views/`.
2. Wire the facet-order header controls, toggleable tree nodes, and count line in `plugin/hooks/`, cutting the pane and `/answers` over to the fold.
3. Add unit, property, fixture-spec, and engine tests and update `README.md` and `AGENTS.md`.
