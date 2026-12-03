---
state: approved
observed-commit: 92cbb643
needs:
  - item-event-reducer
  - items-events-views-refactor/hooks-split-by-concern
touches:
  - plugin/src/views/
  - plugin/hooks/
  - plugin/defaults/config.yaml
  - plugin/src/config/config.ts
  - plugin/types/index.d.ts
  - plugin/test/unit/views/
  - plugin/test/engine/
---

# One renderer draws an item as a chip, a line or a card, its marks from the spec and its controls from the transition table

## Observed state

Item rendering is split across list-specific view helpers and `ANSWER_VIEWS` in the hooks, rather than one density-parameterised renderer reading marks and controls from the spec.

## Desired state

- One pure function `render(item, density, view)` produces a neutral layout at `chip`, `line` (`<state> <kind> #<id> <summary> · <owner> · <status clause>`), and `card` densities, used by the pane, reply references, reply cards, tool rows, and count line.
- Every control (tasks and questions alike) renders as one line opening on its emoji via a single control-layout function taking the control and mark (never an item, kind, or preset), derived from the transition table's guards on the unprojected log item.
- Only the three spec `special` entries (`options`, `blocks-agent`, `reassessing`) have special-case table entries, with no other branches on item kind or preset.
- Pending-event marks (`marks.chosen` and `queued: ...` status clauses) derive solely from `eventsOf(draft)`, and every rendered reference stays live as items close.
- Unit tests, property tests (controls equal legal transitions, uniform control layout, density inclusion), special-case table tests, fixture-spec tests, and engine press tests pass.

## Transition

1. Implement `render(item, density, view)` and the single control-layout function in `plugin/src/views/`, reading marks from the spec and labels/colours from `plugin/defaults/config.yaml`.
2. Map neutral layouts to engine elements in `plugin/hooks/`, wiring control presses to emit candidate events without mutating drafts directly.
3. Add unit, property, fixture-spec, and engine tests in `plugin/test/unit/views/` and `plugin/test/engine/`.
