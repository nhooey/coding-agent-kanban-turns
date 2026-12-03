---
state: approved
observed-commit: 92cbb643
needs:
  - item-event-reducer
touches:
  - plugin/src/harness/claude-code.ts
  - plugin/src/artefacts/pull-requests.ts
  - plugin/src/items/
  - plugin/src/views/pane-state.ts
  - plugin/hooks/
  - plugin/spec/kanban.yaml
  - plugin/cli/neutral.ts
  - plugin/types/index.d.ts
  - plugin/test/unit/
  - plugin/test/engine/
---

# What the harness and the trackers report, a finished shell, a subagent's end or a merged pull request, reaches the fold as observations

## Observed state

Pull request state is checked through `plugin/src/artefacts/pull-requests.ts` for legacy review lists, while background shells, subagents, monitors, CI runs, `AskUserQuestion` answers, and peer-session messages are not modelled as typed link targets or fold observations.

## Desired state

- `plugin/spec/kanban.yaml` defines typed link targets (`shell:<id>`, `agent:<id>`, `github:<owner>/<repo>#<n>`, `session:<id>`, monitors, CI runs), their statuses, and watch rules (with `session:<id>` carrying no automatic status source so peer reports record an `observe` without auto-closing).
- The Claude Code adapter emits `observe` events (`by: external:<source>`) from task notifications, subagent/peer messages, `TaskCreate`/`TaskUpdate` (evidence only), and `AskUserQuestion` call/answer pairs (raised and resolved in one), never allowing observations to answer user questions or run commands.
- Live external statuses (PR/CI via `gh` within `counts.gh-timeout-ms`, running shells/agents from the engine) enter the fold as a second input without a separate store; unreadable statuses change nothing and report the reason in the pane, and silent external watches derive `stale`.
- `plugin/src/artefacts/pull-requests.ts` becomes the `github` link-target status reader beside matching harness status readers.
- Unit tests, order-independence property tests, a fixture-spec new-target test, and engine tests for `gh` success and failure pass.

## Transition

1. Add link-target types and watch rules to `plugin/spec/kanban.yaml` and teach the fold to accept live target statuses and apply watch rules generically.
2. Refactor `plugin/src/artefacts/pull-requests.ts` into the `github` status reader, add harness status readers, and emit `observe` events in `plugin/src/harness/claude-code.ts`.
3. Add unit, property, fixture-spec, and engine tests for transcript observations and live status polls.
