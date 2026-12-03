---
state: proposed
observed-commit: 92cbb643
needs:
  - mod-open-items-state
  - mod-draws-item-links
  - next-chunk-pick
  - next-chunk-command
---

# next-chunk shows the open items that free the most work, a chunk at a time, until none are open

## Observed state

Sessions with many open items lack a command that surfaces a small, sticky batch ordered by how much blocked work each item frees.
Under `items-events-views`, open items come from the event fold, what an item frees is the inverse of `blocked-by` links, item references are ordinals, and picker answers are observations.
This plan is proposed and awaits approval on whether chunk size lives in the spec or settings and how `AskUserQuestion` results enter neutral turns.

## Desired state

- `/next-chunk` (or `next-chunk` typed as a prompt) shows a sticky chunk of 5 to 7 open items freeing the most other open work; `/next-chunk stop` (or `next-chunk stop`) ends the loop.
- Chunk rules (command name, `stop` form, default size, eligible filters, and tie-break order) live in `plugin/spec/kanban.yaml` and prose fragments.
- Simple Decide items (up to 4 needing no external links opened) may open in `AskUserQuestion`, whose answers settle them; every Decide item gets plugin buttons with clickable Markdown links in the pane and under the reply.
- Once every item in the current chunk settles, the plugin submits `next-chunk` again automatically until no items remain open or the user stops.
- Where plugin hooks do not load, the derived skill runs the CLI `chunk` subcommand and prints one chunk at a time.
- Unit tests, property tests, and golden cases in `plugin/spec/cases/` cover chunk selection and picker answers through both core and CLI.
