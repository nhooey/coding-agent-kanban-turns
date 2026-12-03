---
state: proposed
observed-commit: 92cbb643
needs:
  - items-events-views/item-event-reducer
touches:
  - plugin/spec/kanban.yaml
  - plugin/src/items/items.ts
  - plugin/cli/
  - plugin/hooks/register.tsx
  - plugin/types/index.d.ts
  - plugin/defaults/
---

# The plugin keeps every open item as state, and next-chunk and the review queue read it from there

## Observed state

External tools and chunk selection have no shared incremental snapshot of a session's open items written to disk.

## Desired state

- A `$.state` atom holds every open item (with ref, summary, links, freed items, raising turn, and earlier-shown chunk refs), updated incrementally at each `turn.complete` and prompt without rereading the full transcript.
- After each update, the plugin atomically writes (write-temp-then-rename) the open-items JSON to a per-session file under `$XDG_STATE_HOME/coding-agent-kanban-turns/` (configured in `plugin/defaults/`), naming the session and turn.
- `plugin/spec/kanban.yaml` defines the open-items file schema, and the CLI prints the identical shape from a transcript or neutral turns.
- `nextChunk` reads the atom, while external review-queue tooling reads the file and falls back to the CLI when the file is missing or stale.
- A differential property test verifies incremental updates match full rereads over random turn sequences, schema tests validate file and CLI output, and an engine test checks the written file.

## Transition

1. Define the open-items schema in `plugin/spec/kanban.yaml` and add the state-file path setting to `plugin/defaults/config.yaml`.
2. Implement the pure incremental open-items updater in `plugin/src/items/items.ts` with a differential property test against full fold rereads.
3. Wire atomic state-file writes in `plugin/hooks/` and matching JSON output in `plugin/cli/`, with unit and engine tests.
