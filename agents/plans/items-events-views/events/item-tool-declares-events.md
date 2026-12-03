---
state: approved
observed-commit: 92cbb643
needs:
  - item-event-reducer
  - items-events-views-refactor/hooks-split-by-concern
touches:
  - plugin/hooks/
  - plugin/src/protocol/tools.ts
  - plugin/src/harness/claude-code.ts
  - plugin/spec/kanban.yaml
  - plugin/spec/fragments/tool.md
  - plugin/src/protocol/instructions.ts
  - plugin/test/unit/protocol/
  - plugin/test/unit/harness/
  - plugin/test/engine/tools.test.tsx
---

# The agent declares items and their changes through one tool, which checks each event against the transition table and gives back the ids

## Observed state

Agents currently raise Decide options through `kanban_options` and write other items as prose lists checked after the fact by `kanban_lint`.

## Desired state

- One spec-named item tool accepts an ordered list of events (or an empty list to return the open board grouped by owner, also injected after compaction), with its input schema generated from `plugin/spec/kanban.yaml`.
- Each event is stepped through `item-event-reducer` as `agent:main`, enforcing extra tool rules (external-owned raises require a watched link; preset `requires` must be met; agents may resolve unowned items only via `assume`, citing the owner's prompt, or raiser `done` with evidence), returning plain-text line-density results with assigned IDs and any refusals.
- The Claude Code adapter reads non-errored main-loop tool calls into each turn's `events` (excluding sidechain calls).
- `plugin/spec/fragments/tool.md` teaches the tool from spec names, while `kanban_options` remains registered until cutover.
- Unit tests (spec and fixture-spec schemas, adapter ordering/filtering), a property test matching tool verdicts to `step`, and engine tests in `plugin/test/engine/tools.test.tsx` pass.

## Transition

1. Build the spec-driven item tool schema and handler in `plugin/src/protocol/tools.ts` and `plugin/hooks/tools.tsx`, plus post-compaction board context injection.
2. Update `plugin/src/harness/claude-code.ts` to extract main-loop item tool calls into turn `events` and add `plugin/spec/fragments/tool.md`.
3. Add unit, property, and engine tests covering raises, refusals, external-watch checks, and board reads.
