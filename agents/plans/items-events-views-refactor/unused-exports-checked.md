---
state: approved
observed-commit: 92cbb643
needs:
  - hooks-split-by-concern
touches:
  - plugin/src/
  - plugin/hooks/
  - plugin/cli/
  - plugin/tools/
  - plugin/test/
  - plugin/package.json
  - plugin/package-lock.json
  - flake.nix
  - AGENTS.md
---

# Every file and export is used, and a check fails the build on one that isn't

## Observed state

Core modules export functions freely for unit tests, so a test import keeps an export looking alive after its last production caller is deleted.
No automated check currently fails the build on unused files, exports, or dependencies.

## Desired state

- An unused-code checker (knip unless a better fit is chosen) runs in `nix flake check` with entry points at `plugin/hooks/register.tsx`, `plugin/cli/kanban.ts`, `plugin/tools/`, and tests.
- A second pass without tests as entry points catches exports reached only by tests; each is either deleted with its test or explicitly listed with a reason naming the `items-events-views` node that removes it.
- Unused files, dead exports, and unused `plugin/package.json` dependencies are removed.
- A configuration test confirms the check fails on an unimported fixture module and on a test-only fixture export.
- `tests`, `typecheck`, `typecheck-plugin`, and `plugin-test` pass.

## Transition

1. Configure knip (or equivalent) for both full-entry and production-only passes and wire it into `nix flake check`.
2. Delete dead exports, unused files, and unused dependencies found by the check, documenting any temporary exceptions with the removing node ID.
3. Add fixture tests verifying the check rejects unimported modules and test-only exports, and update `AGENTS.md`.
