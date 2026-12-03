---
state: approved
observed-commit: 92cbb643
touches:
  - plugin/hooks/
  - plugin/src/views/
  - plugin/test/unit/
  - plugin/test/engine/
  - plugin/tsconfig.plugin.json
  - flake.nix
  - AGENTS.md
  - README.md
---

# The hooks are a module per concern, and `register.tsx` only registers them

## Observed state

`plugin/hooks/register.tsx` combines atoms, effect interpretation, pane elements, reply rendering, the prompt line, tools and their rows, instructions, turn-end lint, slash commands, and hook registration in one large file.
Almost every `items-events-views` node edits hooks, so keeping them in one file invites collisions and lets pure decisions hide among JSX elements.

## Desired state

- `plugin/hooks/` is split into one module per concern (`register.tsx`, `state.ts`, `effects.ts`, `pane.tsx`, `reply.tsx`, `prompt-line.tsx`, `tools.tsx`, `instructions.ts`, `commands.ts`, `settings.ts`), none exceeding 400 lines.
- `plugin/hooks/register.tsx` contains imports and registrations alone (no JSX elements, no `atom(`, and no non-registration function bodies), verified by a test.
- Each hooks module only maps core outputs onto engine elements or runs effects; any non-API decision logic moves into `plugin/src/` with unit tests.
- Dependency checks find no cycles among hook modules and no imports of `hooks/` from `plugin/src/`.
- Hooks, tools, and commands register under the same names and order; `plugin/test/engine/`, `typecheck-plugin`, and `plugin-test` pass, and `AGENTS.md` and `README.md` name the modules.

## Transition

1. Extract `state.ts`, `effects.ts`, `pane.tsx`, `reply.tsx`, `prompt-line.tsx`, `tools.tsx`, `instructions.ts`, and `commands.ts` from `plugin/hooks/register.tsx`, moving any non-API conditions into `plugin/src/` with unit tests.
2. Add a test parsing `plugin/hooks/register.tsx` to enforce wiring-only contents and the 400-line cap across `plugin/hooks/`.
3. Update `AGENTS.md` and `README.md` and verify `tests`, `layers`, `typecheck`, `typecheck-plugin`, and `plugin-test` pass.
