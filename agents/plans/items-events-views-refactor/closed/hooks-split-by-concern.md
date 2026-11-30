---
title: The hooks are a module per concern, and `register.tsx` only registers them
state: implemented
implemented-by: items-events-views-build
kind: implementation
part-of: items-events-views-refactor
needs: [core-folders-are-layers]
touches: [plugin/hooks/, plugin/src/views/, plugin/src/harness/, plugin/src/items/answers.ts, plugin/test/unit/, plugin/test/fixtures/, plugin/test/engine/, plugin/tsconfig.plugin.json, flake.nix, AGENTS.md, README.md]
---

# The hooks are a module per concern, and `register.tsx` only registers them

`plugin/hooks/register.tsx` is one file of 2,259 lines and 74 top-level declarations: the atoms, the effects' interpreter, the pane's elements, a reply's drawing, the line above the prompt, the tools and their rows, the instructions, the turn's-end lint, the commands and the registration itself.
Almost every node of the [items-events-views](../../items-events-views/open/items-events-views.md) plan changes the hooks, so as one file it's where their work would collide, and where a decision can hide among elements.
It's split before they start, so the item tool, the renderer and the tree each land in a file of their own, and the old pane's files are deleted whole when the tree replaces them.

## What is true when it's done

- **One module per concern** under `plugin/hooks/`:

  | Module              | Holds                                                                                                                                      |
  | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
  | `register.tsx`      | The registration alone: each hook, tool and command, by name                                                                               |
  | `state.ts`          | The atoms, each read and written here alone, since `claude plugin validate` reads an atom only in the file whose const made it; the pane's state stepped in one update; the draft kept as the box holds it |
  | `effects.ts`        | `dispatch` and the interpreter that runs each effect `step` returns, which call each other; the reads they run; the pane opened, closed and scrolled |
  | `presses.ts`        | What a press runs: the draft rewritten, the focus ring moved, a toggle flipped, the pane opened at an item                                 |
  | `elements.tsx`      | What every drawing shares: the elements, what an item's box draws from, a hanging line, code spans                                         |
  | `answers.tsx`       | An item's answers by its list's feedback, `ANSWER_VIEWS`                                                                                   |
  | `item-box.tsx`      | An item's box, under a reply and in the pane alike, and the line that links it to another item                                             |
  | `reply.tsx`         | A reply's drawing: its lists cut out for their items' boxes, and its summaries' links                                                      |
  | `pane.tsx`          | The pane's frame: its header, keys panel and footer, its ring and its close                                                                |
  | `pane-sections.tsx` | The pane's branches, their turns and lists, and a Done item's row                                                                          |
  | `prompt-line.tsx`   | The line above the prompt                                                                                                                  |
  | `tools.tsx`         | The tools' handlers and their rows                                                                                                         |
  | `instructions.ts`   | What reaches the agent's context, and the turn's-end lint's note                                                                           |
  | `commands.ts`       | The slash commands                                                                                                                         |
  | `session.ts`        | The session's start, which registers the commands and tools, and a main-loop turn's start                                                  |
  | `settings.ts`       | The settings files' read                                                                                                                   |

- **`register.tsx` is wiring.**
  It imports the modules and registers what they export, and holds no element, no atom, no effect and no function with a decision in it.
- **A hooks module maps or runs.**
  Each maps what a pure function of the core returns onto the engine's elements, or runs one effect and dispatches its result.
  A condition there that isn't about the engine's API and outlives the drawing that holds it is a pure function of the core with a test: the turn's end on an answer, the settings' problems as the outstanding tool's why, the empty pieces of the line above the prompt, the Reassess glyph, whether Submit, `↑ Previous` and `↓ Next` are dim, and the keys panel's column width.
- **What the old drawings still decide goes with them.**
  These conditions stay in the hooks that draw the pane's branches, a reply's cut lists and an item's box, and the node that replaces that drawing moves each into the core as a pure function with a test, or deletes it with the drawing it belongs to.
  This table is the one list of them; the plan's other nodes point at it:

  | Decision                                                                                          | Held in             | Replaced by                                                                      |
  | ------------------------------------------------------------------------------------------------- | ------------------- | -------------------------------------------------------------------------------- |
  | The pane's open count, open and queued, and what reads it: the answered count, `Nothing open`     | `pane.tsx`          | [pane-facet-tree](../../items-events-views/open/pane-facet-tree.md), a node's count and the footer's pending events |
  | A branch's top margin, none for the first while items are open                                    | `pane.tsx`          | [pane-facet-tree](../../items-events-views/open/pane-facet-tree.md), the tree's nodes |
  | A turn group's top margin, none for a branch's first                                              | `pane-sections.tsx` | [pane-facet-tree](../../items-events-views/open/pane-facet-tree.md), the tree's nodes |
  | Which list's boxes go in a cut list's place, by its header, and none for a list with no items     | `reply.tsx`         | [item-renderer-densities](../../items-events-views/closed/item-renderer-densities.md), the cards under a reply |
  | A Done item's settlement and note, by `isDone`, and no note's press once it's Done                | `item-box.tsx`      | [item-renderer-densities](../../items-events-views/closed/item-renderer-densities.md), a closed item's line and its controls |
  | Whether an item's notes field takes the focus, by the ref `✏️ Add a note` opened the pane at      | `item-box.tsx`      | [item-renderer-densities](../../items-events-views/closed/item-renderer-densities.md), a card's controls |
  | Whether an option or an action is chosen or sent                                                  | `answers.tsx`       | [item-renderer-densities](../../items-events-views/closed/item-renderer-densities.md), a pending event drawn the same everywhere |
  | A separator only where there's something to part: after a line's prefix, before an option's consequence | `answers.tsx`       | [item-renderer-densities](../../items-events-views/closed/item-renderer-densities.md), one shape for every control |

  Two things there that look like conditions are none: `hasOptions(item)` before an option's press narrows the item's type for `answer`, and the space after an action's lead is drawn always, joining two pieces of one line.

- **The table that picks an answer's view by a list's feedback,** `ANSWER_VIEWS`, moves with the reply's and the pane's elements, and goes when [item-renderer-densities](../../items-events-views/closed/item-renderer-densities.md) draws every control by one function.
- **Nothing changes from outside.**
  The hooks, tools and commands register under the same names, in the same order.
  `claude plugin validate` lists the two `command.run` hooks as gating hooks without a `.catch`, since its scanner follows a hook named by an identifier only within the registering file; they answer their own command as before.

Checks:

- `plugin/hooks/register.tsx` holds imports and registrations alone: a test parses it and finds no JSX element, no `atom(` and no function body other than the registering one;
- no module under `plugin/hooks/` is over 400 lines;
- the dependency check finds no cycle among the hooks' modules, and none imported by `plugin/src/`;
- the engine tests in `plugin/test/engine/` pass unchanged, and `typecheck-plugin` and `plugin-test` pass in the dev shell;
- each condition moved into the core has a unit test, named in the commit message;
- `AGENTS.md`'s line on `hooks/` and `README.md`'s file table name the modules.
