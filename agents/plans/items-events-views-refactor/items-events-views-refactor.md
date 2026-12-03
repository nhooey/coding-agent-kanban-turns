---
state: approved
observed-commit: 92cbb643
needs:
  - hooks-split-by-concern
  - plugin-tool-rows-compact
  - unused-exports-checked
---

# The plugin's code is one module per layer with imports one way, effects only in the hooks, and nothing kept for what came before or left unused

## Observed state

Compatibility code, refactor oracles, and layered core folders with dependency-cruiser checks are already merged on `master`.
Remaining cleanup before the `items-events-views` model lands: `plugin/hooks/register.tsx` is still monolithic, plugin tool rows still show raw input or per-tool special cases, and unused files/exports are not yet enforced in `nix flake check`.

## Desired state

- `plugin/src/` holds one module per layer (`protocol/`, `harness/`, `artefacts/`, `items/`, `views/`) plus support folders (`config/`, `text/`, `json/`) with one-way imports and zero cycles enforced by `nix flake check`.
- Effects live only in `plugin/hooks/`, with `register.tsx` reduced to imports and registrations and no hooks module exceeding 400 lines.
- Every registered plugin tool draws its compact transcript call row as one line (name and short result summary) by a single rule, keeping the full engine row on errors, interruptions, and ctrl+o.
- An unused-exports check runs in `nix flake check` with zero unused files, exports, or dependencies (any temporary exception names the `items-events-views` node that removes it, reaching zero exceptions at cutover).
- `tests`, `typecheck`, `typecheck-plugin`, and `plugin-test` pass.
