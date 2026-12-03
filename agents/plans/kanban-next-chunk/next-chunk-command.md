---
state: proposed
observed-commit: 92cbb643
needs:
  - next-chunk-pick
  - mod-draws-item-links
touches:
  - plugin/hooks/register.tsx
  - plugin/src/items/chunk.ts
  - plugin/types/index.d.ts
---

# /next-chunk starts a run of chunks, and the plugin submits the next one when a chunk settles

## Observed state

No slash command or turn-completion state machine drives multi-chunk loops or maps `AskUserQuestion` tool results back to chunk items.

## Desired state

- `/next-chunk` stores the current chunk's refs in a `chunking` atom and submits `next-chunk` as a prompt; `/next-chunk stop` or a `next-chunk stop` prompt clears it.
- On each `turn.complete` while `chunking` is active, once none of the chunk's refs remain open, the plugin picks the next chunk and submits `next-chunk`, or clears `chunking` when nothing remains open.
- `AskUserQuestion` tool results in the transcript settle matching Decide items via short headers (`<turn>.D<n>`) and letter-prefixed options (`A. ...`).
- A pure `chunkStep(chunking, event)` transition in `plugin/src/items/chunk.ts` governs start, settle, and stop rules, verified by property tests.

## Transition

1. Implement pure `chunkStep(chunking, event)` and `AskUserQuestion` answer matching in `plugin/src/items/chunk.ts` with property tests.
2. Wire `/next-chunk`, `/next-chunk stop`, and `turn.complete` auto-advance in `plugin/hooks/` and `plugin/types/index.d.ts`.
