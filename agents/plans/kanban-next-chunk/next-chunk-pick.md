---
state: proposed
observed-commit: 92cbb643
needs:
  - mod-open-items-state
touches:
  - plugin/spec/kanban.yaml
  - plugin/spec/cases/
  - plugin/src/items/chunk.ts
  - plugin/test/unit/items/chunk.test.ts
  - plugin/cli/
  - plugin/hooks/register.tsx
---

# The chunk is picked by a pure function over the open items, what they free and what earlier chunks showed

## Observed state

No spec entry, pure picker function, plugin tool, or CLI subcommand exists for selecting sticky chunks of open items by freed-work count.

## Desired state

- `plugin/spec/kanban.yaml` defines the `next-chunk` command, its `stop` form, default chunk size (7), eligible filters, and tie-break order.
- `nextChunk(items, shown, size)` in `plugin/src/items/chunk.ts` returns every still-open ref from `shown` in its original order, then fills up to `size` ranked by transitive open items freed (counting cycles once), then oldest first, then spec tie-break order; if more than `size` shown items remain open, all are kept.
- Thin edges expose `nextChunk` through the `kanban_next_chunk` plugin tool and the CLI `chunk` subcommand (deriving `shown` from earlier `next-chunk` turns).
- Property tests verify idempotence, stickiness, settle-only eviction, and fill behaviour, and golden cases in `plugin/spec/cases/` run through core, tool, and CLI.

## Transition

1. Add `next-chunk` command and ranking rules to `plugin/spec/kanban.yaml` and rebuild the spec.
2. Implement `nextChunk` in `plugin/src/items/chunk.ts` with property tests in `plugin/test/unit/items/chunk.test.ts`.
3. Add `kanban_next_chunk` tool wiring, the CLI `chunk` subcommand, and golden cases in `plugin/spec/cases/`.
