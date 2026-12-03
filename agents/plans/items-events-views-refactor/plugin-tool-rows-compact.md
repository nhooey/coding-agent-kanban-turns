---
state: approved
observed-commit: 92cbb643
needs:
  - hooks-split-by-concern
touches:
  - plugin/hooks/
  - plugin/src/protocol/
  - plugin/src/views/
  - plugin/test/unit/
  - plugin/test/engine/
  - AGENTS.md
  - README.md
---

# Every tool the plugin registers draws its call as one line, its name and a short summary of its result, by one rule

## Observed state

The engine's default tool call row prints the full call input (for example, `kanban_lint` prints a whole draft reply), while `kanban_options` has a one-off special case in the `ToolUse` and `ToolResult` hooks.

## Desired state

- In compact transcript view, every tool registered by the plugin renders as one line containing the tool's name and a short summary of its result (never its input), driven by one generic rule with no per-tool branches in `ToolUse` or `ToolResult`.
- Errors, interrupted calls, and expanded view (ctrl+o) continue to draw the engine's full row.
- Separate result lines in compact view draw nothing since the call row carries the summary.
- Each tool definition supplies a pure summary function from its result, and both the row-selection rule and each summary function live in `plugin/src/` with unit tests.
- Engine tests verify compact one-line rendering, full rows for error/interrupted/ctrl+o, and generic handling of a fixture tool; `README.md` documents how tool calls are drawn.

## Transition

1. Add pure tool-summary and row-selection functions in `plugin/src/protocol/` and `plugin/src/views/` with unit tests.
2. Replace the `kanban_options`-specific hook branches in `plugin/hooks/tools.tsx` with the single generic rule for all plugin tools.
3. Add engine tests in `plugin/test/engine/`, update `README.md`, and verify `tests`, `typecheck`, `typecheck-plugin`, and `plugin-test` pass.
