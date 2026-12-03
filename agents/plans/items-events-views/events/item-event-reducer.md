---
state: approved
observed-commit: 92cbb643
touches:
  - plugin/src/items/
  - plugin/types/index.d.ts
  - plugin/spec/cases/
  - plugin/spec/cases/case.schema.yaml
  - plugin/tools/spec/cases.ts
  - plugin/cli/neutral.ts
  - plugin/test/unit/items/
  - plugin/test/fixtures/
---

# One pure fold over the event log gives the session's items, and refuses an event the transition table doesn't allow

## Observed state

`plugin/spec/kanban.yaml` holds the item model schema and transition table, and `plugin/src/items/` sits in the layered core.
No pure `Item`/`Event` fold or pending-event projection exists yet; the core still computes open items from reply prose lists.

## Desired state

- `plugin/types/index.d.ts` defines one `Item` sum type (open items have no `resolution`; closed items require `resolution`) and one `Event` type, with names derived from the generated spec module.
- Neutral `Turn` values, golden cases, and CLI stdin carry turn `events` in order.
- `step(items, event)` interprets guards and effects from the spec without hardcoding kind, state, or verb names, returning updated items or leaving items unchanged with a refusal reason.
- `fold(events)` is total, deterministic, and incremental; accepted `raise` events assign sequential 1-based ordinals, `supersedes` closes earlier items and supports `headOf` resolution when option letters match, question options are immutable, and `project(items, pending)` steps pending events through the same `step` function so `queued` is purely derived.
- Derived predicates (`blocked`, `ready`, `new`, `stale`, `queued`, `reassessing`, and inverse `frees`) are pure functions with no stored state.
- `fast-check` property tests, refusal unit tests, golden cases (core and CLI), and a renamed fixture-spec test all pass.

## Transition

1. Add `Item`, `Event`, and `Turn.events` types in `plugin/types/index.d.ts` and update `plugin/cli/neutral.ts`, `plugin/spec/cases/case.schema.yaml`, and `plugin/tools/spec/cases.ts`.
2. Implement spec-driven `step`, `fold`, `project`, `headOf`, and derived-field functions in `plugin/src/items/`.
3. Add property tests, refusal unit tests, fixture-spec tests, and golden cases in `plugin/test/unit/items/` and `plugin/spec/cases/`.
