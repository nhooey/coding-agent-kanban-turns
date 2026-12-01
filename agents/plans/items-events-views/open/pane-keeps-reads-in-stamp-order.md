---
title: The pane keeps each target's reads in the order their stamps place them, so the live fold and the log's agree on every story
state: approved
kind: implementation
part-of: items-events-views
needs: [pane-view-state]
touches: [plugin/src/items/fold.ts, plugin/src/items/statuses.ts, plugin/src/views/pane-refresh.ts, plugin/src/views/pane-events.ts, plugin/src/views/pane-state.ts, plugin/hooks/effects.ts, plugin/hooks/tools.tsx, plugin/hooks/state.ts, plugin/types/index.d.ts, plugin/test/unit/views/, plugin/test/unit/items/, plugin/test/engine/, plugin/test/fixtures/]
---

# The pane keeps each target's reads in the order their stamps place them, so the live fold and the log's agree on every story

The pane folds the statuses it reads live, and [harness-observations-as-events](../closed/harness-observations-as-events.md) holds that the same statuses read from the log fold to the same items.
One class of story breaks that: the torn story, an open read stamped between two closes, the later of which the pane dropped as a repeat of the earlier.
The slow open read then lets go of the only close the pane holds, so the live fold gives the review open where the log, which places each read by its stamp, drops it again at the later close.
This node makes the pane's kept reads exact, so no story is torn.

- **A list in stamp order.**
  For each target and conversation the pane keeps its reads in the order their stamps place them in the log, in place of one merge, one other final status and one open read.
  What it passes to the fold is what the log would hold: the list folded in that order by the spec's `undone-by`, through `keeps` and `undoes`, giving the first read of its last run, and a merge, which nothing undoes, collapsing the list to the earliest merge.
- **Pruned by the asks in flight.**
  An ask's stamp is fixed when it is made, and a new ask stamps at the log's end, so no answer can land at or before the stamp of the oldest ask still in flight.
  The reads stamped at or before it collapse to the first read of their last run.
  The list is bounded by the asks answered since the oldest one in flight, about the refreshes within one `gh` timeout.
- **The pane knows its asks in flight.**
  Each ask carries an id, on the refresh's `ask-statuses` effect and on `statuses-found`.
  `kanban_outstanding`, which asks `gh` itself, dispatches a `statuses-asked` event before it calls, and an ask that fails without an answer dispatches `statuses-dropped`.
  `PaneState` holds the asks in flight, each with its stamp and the time it was made.
- **An ask that never answers is let go.**
  A `gh` call killed at `counts.gh-timeout-ms` answers, every target unreadable.
  An ask lost to a reload or a restart leaves its record behind, as the pane's state outlives the reload; it is let go once it is older than the timeout, by the time on the next event that carries one, so it never pins the list.
- **A read with no stamp is stamped at its turn.**
  A read with no stamp, which only `whereLogStood` in a conversation's first turn makes while that turn holds no event, stands after every entry of its turn, as the fold's `placeOf` puts it, so a close read then can't be let go by an open read stamped later in the same turn.
  This node stamps such a read at its turn with nothing held, and the fold places a stamp in a turn that holds no entry yet, so neither side needs the after-every-entry placement.
  To tell a turn that holds no entry yet from another conversation's turn, whose reads it drops, `foldStatuses` takes, beside the log, the conversation's turn ids the log is read from, as `foldedReads` takes them.
  `readPlace` and the fold's `placeOf` place a read alike where `held` runs past the turn's entries or below 0, and in a turn listed that the log holds no entry of; and the pane's `standsIn` files a read in a conversation as `readPlace` places it among that conversation's turns, where a read with no stamp whose turn isn't among them is filed as another conversation's and placed after every turn; stamping every read at its turn leaves no such read.
- **No name compared.**
  Which status undoes which is the spec's; the pane compares no status's, target type's or preset's name.

## The number to bring to 0

Of 20,000 random stories of one review about one pull request (seed 20261201: open, closed and merged reads, slow reads, and the person's acts), compared live against the log by the board's items, with the status undo rule and before it at 0bbb234, torn as `tornClass` in `plugin/test/unit/items/observations.test.ts` defines it:

| With the undo rule / before it | All stories | Of them torn |
| ------------------------------ | ----------- | ------------ |
| Agree / agree                  | 18,983      | 20           |
| Agree / disagree               | 1,005       | 2            |
| Disagree / agree               | 8           | 8            |
| Disagree / disagree            | 4           | 4            |

Every story that disagrees with the undo rule is torn: 12 of 20,000, the number this node brings to 0.
The 4 that disagree either way are the plain form, `[closed, closed, open slow 3]`.
The 8 that the undo rule brings in have the person acting after the first close, `[closed, the person reopens, closed, open slow 2]`: the log drops the review again at the second close, as a close after a reopened pull request is a status it didn't hold, and live keeps it open.

[The pane's facet tree](pane-facet-tree.md)'s cut-over, which gives the fold its production caller, needs this node, so no person sees a torn story's live fold.

Checks:

- the observation property in `plugin/test/unit/items/observations.test.ts` draws every story and excludes none, and the live fold equals the log's on each;
- the census over the same 20,000 stories gives 0 that disagree;
- unit tests of the smallest torn stories, `[closed, closed, open slow 3]`, `[closed, the person reopens, closed, open slow 2]` and `[open, closed, open slow 2, closed, open slow 2]`, each folding live as the log does, state, outcome and the resolution's turn;
- a property test over random asks, answers in any order, dropped asks and asks that never answer, that the kept list never holds more than one read beside those stamped after the oldest ask in flight, and that an ask older than the timeout pins nothing;
- a growth test that a refresh's step stays linear in the reads kept;
- unit tests that a read from a conversation's first turn is stamped at its turn with nothing held, so an open read stamped later in that turn lets its close go, that `readPlace` and the fold's `placeOf` place a read alike where `held` runs past the turn's entries or below 0, and in a turn listed that the log holds no entry of; and that the pane's `standsIn` files in a conversation exactly the reads `readPlace` places among its turns;
- the engine tests of the refresh and of `kanban_outstanding` pass with the ask's id, and `typecheck-plugin` and `plugin-test` pass in the dev shell.
