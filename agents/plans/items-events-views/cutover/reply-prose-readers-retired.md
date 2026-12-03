---
state: approved
observed-commit: 92cbb643
needs:
  - pane-facet-tree
  - reply-refers-to-items
  - harness-observations-as-events
  - derived-skill-follows-items
  - reassess-holds-items-until-done
  - items-events-views-refactor/unused-exports-checked
touches:
  - plugin/src/items/
  - plugin/src/views/
  - plugin/src/harness/
  - plugin/src/protocol/
  - plugin/hooks/
  - plugin/cli/
  - plugin/spec/kanban.yaml
  - plugin/spec/kanban.schema.yaml
  - plugin/spec/fragments/
  - plugin/spec/cases/
  - plugin/defaults/config.yaml
  - plugin/types/index.d.ts
  - plugin/test/
  - README.md
  - AGENTS.md
---

# No reader takes an item from a reply's prose, and the list readers, the settlers, the roll-up and `kanban_options` are gone

## Observed state

Legacy 9-list reply readers, per-list settlers, subject keys, `Frees:` parsing, roll-up drafts, `kanban_options`, `kanban_outstanding`, `kanban_lint`, and old CLI commands remain in the codebase until the item-model views and derived skill cut over.

## Desired state

- All legacy reply-list readers, settlers, roll-up logic, old pane branches/turn groups, and legacy tools (`kanban_options`, `kanban_outstanding`, `kanban_lint`) and CLI subcommands (`count`, `rollup`, `due`, `lint`) are deleted.
- `plugin/spec/kanban.yaml` drops `lists`, `frees`, `subject`, `roll-up`, `tag`, and header-underline characters, moving option kinds under `response`; legacy fragments, settings, types (`DecideItem`, `TodoItem`, `ListedItem`, `HowSettled`, `Settlement`), and tests are deleted with no pre-cutover compatibility code kept.
- `plugin/src/harness/reply.ts` reads reply blocks solely for `#<id>` references, and `README.md` and `AGENTS.md` describe the item model alone.
- Layer checks and `items-events-views-refactor/unused-exports-checked` pass with zero exceptions, and `nix flake check`, `typecheck-plugin`, and `plugin-test` pass.

## Transition

1. Delete legacy list readers, settlers, roll-up code, old pane branch views, retired tools, retired CLI subcommands, legacy spec sections, fragments, settings, types, and obsolete unit tests.
2. Bump the stored pane state shape tag so older shapes are declined cleanly, and update `README.md` and `AGENTS.md`.
3. Remove all remaining exceptions from the unused-exports configuration and verify `nix flake check`, `typecheck-plugin`, and `plugin-test` pass.
