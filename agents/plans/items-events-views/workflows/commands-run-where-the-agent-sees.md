---
state: approved
observed-commit: 92cbb643
needs:
  - item-renderer-densities
  - item-tool-declares-events
  - item-reference-grammar
  - pane-view-state
touches:
  - plugin/spec/kanban.yaml
  - plugin/spec/kanban.schema.yaml
  - plugin/spec/fragments/
  - plugin/src/items/
  - plugin/src/harness/
  - plugin/src/views/
  - plugin/hooks/
  - plugin/cli/
  - plugin/defaults/config.yaml
  - plugin/types/index.d.ts
  - plugin/test/unit/
  - plugin/test/engine/
  - README.md
---

# A command the person is asked to run is a control that fills the prompt with it as a `!` line, so its output lands where the agent reads it, and a refused action also offers its grant

## Observed state

When an item asks the user to run a command or grant a refused action, the user must copy the command manually and report its output or completion back to the agent.

## Desired state

- Items requesting a command carry it as a field in `raise`, drawn as a `start` control in the uniform control shape that fills an empty prompt draft with `! <cmd>` (showing a hint without overwriting when the draft is non-empty); an initial probe confirms whether `$.prompt.fill("! cmd")` enters shell mode.
- The draft parser and Claude Code adapter recognize an exact `! <cmd>` match as the item's `start` (or on an approval preset, `resolve` as `answered` with note `ran it myself`), and agent instructions resolve items `done` by checking the resulting effect or already-satisfied target state.
- Commands that genuinely require another shell use a tested wrapper script printing concise terminal status lines and writing full output to a log file, paired with a `Started` control firing `start` so the agent monitors the log.
- Refused actions use the `approval` preset carrying verbatim refused text and draw three controls: `Grant` (appending `I give you permission to <refused>` verbatim), `Run it yourself`, and `No` (with no separate `Yes`).
- Pure core functions generate and parse back every command and grant line; unit, property, wrapper, and engine tests pass, and `README.md` documents command execution and grants.

## Transition

1. Run an engine probe (and note live verification) for `$.prompt.fill("! cmd")` shell-mode behaviour.
2. Add command, external-shell, and refused-text fields to `plugin/spec/kanban.yaml`, implement pure line generation/parsing and adapter extraction, and add the external-shell wrapper script.
3. Wire controls and settings in `plugin/defaults/config.yaml` and `plugin/hooks/`, update `plugin/spec/fragments/` and `README.md`, and add unit, property, and engine tests.
