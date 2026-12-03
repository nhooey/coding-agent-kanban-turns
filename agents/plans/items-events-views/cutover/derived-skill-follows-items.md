---
state: approved
observed-commit: 92cbb643
needs:
  - item-tool-declares-events
  - reply-refers-to-items
touches:
  - plugin/cli/
  - plugin/tools/skill/render.ts
  - plugin/tools/skill/build.ts
  - plugin/src/harness/claude-code.ts
  - plugin/spec/fragments/
  - plugin/spec/cases/
  - plugin/skills/
  - plugin/test/unit/cli/
  - plugin/test/built/
  - README.md
  - AGENTS.md
---

# The derived skill teaches the item model and declares events through the CLI, built from the same spec, fragments and cases

## Observed state

The derived skill (`plugin/skills/coding-agent-kanban-turn-responses/`) and CLI (`plugin/cli/`) still teach and execute the legacy 9-list commands (`count`, `rollup`, `due`, `lint`).

## Desired state

- `plugin/tools/skill/render.ts` generates `SKILL.md` and worked examples from the item-model spec, fragments, and golden cases with no mention of legacy lists or retired commands.
- `kanban item` validates and steps events through `item-event-reducer`, prints line-density results plus one marked JSON line per accepted event (read back by the Claude Code adapter so the transcript stays the sole log), and exits 0 when all succeed or 1 on any refusal.
- `kanban board` prints open items grouped by the first facet (or JSON with `--json`), and `kanban turn-id` remains.
- `packages.plugin`, `packages.skill-standalone`, and committed `plugin/skills/` stay reproducibly in sync under `nix flake check`, with unit and built-CLI tests passing on all golden cases.

## Transition

1. Implement `kanban item` and `kanban board` in `plugin/cli/` and read marked `kanban item` output lines in `plugin/src/harness/claude-code.ts`.
2. Update `plugin/tools/skill/render.ts` and `plugin/spec/fragments/` to generate item-model `SKILL.md` and examples, then run `refresh-skill`.
3. Add CLI unit tests, `SKILL.md` content checks, and built-CLI golden tests, and verify `nix flake check` passes.
