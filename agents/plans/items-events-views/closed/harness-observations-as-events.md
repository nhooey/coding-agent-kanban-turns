---
title: What the harness and the trackers report, a finished shell, a subagent's end or a merged pull request, reaches the fold as observations
state: implemented
implemented-by: items-events-views-build
kind: implementation
part-of: items-events-views
needs: [item-event-reducer, task-list-matches-pending]
touches: [plugin/src/harness/claude-code.ts, plugin/src/items/, plugin/src/views/pane-state.ts, plugin/hooks/, plugin/spec/kanban.yaml, plugin/cli/neutral.ts, plugin/types/index.d.ts, plugin/test/unit/, plugin/test/engine/]
---

# What the harness and the trackers report, a finished shell, a subagent's end or a merged pull request, reaches the fold as observations

The agent's tool call and the person's answers are 2 of the 3 event sources.
The third is what the harness and the trackers report, and without it an item owned by something external, or a review of a pull request, can never close deterministically.

- **An item links, and never copies.**
  An item names a harness entity or an artefact in a `blocked-by` or an `about` link, and holds none of its state.
  The target's status is read live and drawn in the item's status clause.
- **The link targets are typed in the spec.**
  Each target type has a form, such as `shell:<id>`, `agent:<id>` or `github:<owner>/<repo>#<n>`, its statuses, and its watch rule: which status closes the item, and with what outcome.

  | Target                          | Statuses                                              | Watch rule                                               |
  | ------------------------------- | ----------------------------------------------------- | -------------------------------------------------------- |
  | A background shell, a workflow  | running; completed, failed, killed                    | `completed` unblocks; `failed` or `killed` unblocks, and says so |
  | A subagent or a teammate        | pending, running, waiting, idle; completed, failed, killed | The same                                            |
  | A monitor, a scheduled wakeup   | running or scheduled; expired, fired, stopped         | `fired` or `expired` unblocks                            |
  | A pull request                  | open; merged, closed                                  | `merged` resolves a review as `done`; `closed` as `dropped`, and says so; `open` or `merged` after `closed` undoes it |
  | A CI run                        | running; passed, failed                               | `passed` unblocks; `failed` unblocks, and says so        |

  A target type added to the spec is watched with no code changed, where its status comes from a source the adapter or the poll already reads; the adapter and the readers take the model as a parameter.
  A source's own word, such as `gh`'s `MERGED` or a notification's `stopped`, maps to a status by the status's `reads` in the spec, and to the status of its own name where it gives none.
  A `resolves` names the preset of the items it closes, and the loader refuses one whose outcome carries a payload or that no event lets the observer close an item of that preset with.
  An item is watched only by a target linked through a relation its watch rule acts through, and an item about several targets resolves only once every one of them resolves it the same way.
  The item model's `closed` resolution of a review lives in the spec alone; the count line, the roll-up and `kanban_outstanding` settle a Review item on a merge alone, so a closed pull request is asked about again at each refresh.
- **What the transcript holds becomes events.**
  The Claude Code adapter reads, into a turn's `events`, each as an `observe` by `external:<source>` with the record as its evidence:
  - a task notification for a finished shell, workflow or expired monitor;
  - an agent's or another session's message that reports on a subagent or a branch an item links to;
  - a `TaskCreate` or a `TaskUpdate` call, as evidence alone, which raises, closes and unblocks no item and is no link target, since the agent raises its own tasks through [the tool](../open/item-tool-declares-events.md), as [task-list-matches-pending](../../../reports/2026-11-27-task-list-matches-pending.md) found;
  - an `AskUserQuestion` call and its answer, as a question raised and resolved in one, so the history is whole (open question 11 in [the end state](../open/items-events-views.md)): the spec's `record` event, which the fold accepts only from the observer's class and only as a question born closed as `answered`, its words the answer the result gives.
    A recorded item of a preset carries what the preset requires, as a raised one does, so the user's reopen of any recorded item is taken, and a card's reopen control is one the fold accepts.
  - a scheduled wakeup's call, and the prompt it fires, as the wakeup's `scheduled` and `fired`.

  A record's stamped origin decides how it's read: a task notification's only as a notification, and a peer's only as a message, its session's name from the stamp, never from the text.
  An agent's message names the agent by its `from`, the agent's id; a `peer-send-message` origin gets no reading, as no fixture shows one.
  A notification is read only where it's the text's first element, and only for a call in the transcript of a tool that starts that kind of task:
  - Its fields are its own children, in the order the harness writes them: the task id, the call id, the output file, the status and the summary, then a note, the result and the usage.
    The id, call and status come from those before the first of its summary, its result or its `event`, so a status in a subagent's result or in a monitored command's output is never the notification's.
  - A monitor's notification reads its word from the `event` element's own text alone, whether the `event` stands before the summary or after; which it does isn't known from a real notification, so both are read.
    An `event` after the summary leaves room for the command's output to hold a forged `<event>` of its own after it, which the first `event` among the notification's own children then reads.
    That reaches only the monitor's word, `fired` or `expired`, both final and both unblocking; reading the event at its known place, once a real notification pins the order, closes it.
  - A repeat, sent when an agent stops again, holds the task id, output file, status and summary, and no call id: it's read by the call of the earliest notification-stamped record that named its task with one, never by a peer's or the user's text, and gives nothing where none did.
  - An agent's summary that opens with the harness's own sentence, `Agent "<name>" is waiting on its own background work`, its name the `description` of the call that started the agent, the repeat's by the call an earlier notification named, whatever follows, gives the agent no status; no other target's summary is read for it.
    Where no call's description is known, as on the list path, which reads a notification's text alone, or where the summary doesn't open with `Agent "<description>"`, as when the harness names the agent otherwise than its call does, the summary need only open as the sentence does and hold its ending after that opening; so on the list path an agent whose own description holds the sentence reads as still waiting.
    The sentence is taken from the fixtures.
  - Only the first notification of a record is read.
    The fixtures show one notification to a record, so a second is left out; were the harness to batch several into one record, every one after the first would be lost, and the reading would need to walk each top-level notification.
  A scheduled prompt fires, among the wakeup calls before it not yet fired whose prompt is the fired text, the one due nearest its time, the call's time plus its `delaySeconds`, where the records hold both, else the earliest of them; with none, the earliest call not yet fired.
  A call that never fires, its prompt another's, shifts no later firing of its own prompt, and one replaced by a call of the same prompt shifts none where the times tell them apart; where they don't, the earlier is taken and every later firing of that prompt is a call behind.
  No fixture shows whether a later call replaces one still pending, or that the fired text is the call's prompt, so both are unverified.
  A call whose result is an error schedules nothing, and a scheduled prompt the file repeats with the same prompt id, as a continuation does, fires once.
  An `AskUserQuestion` call that asked one question records that question, answered by the whole result; one that asked several records one question of them all, their summaries joined and no options, as the result answers them together in a form no fixture shows how to split.
  A result that isn't an error is recorded as the answer: a decline the harness doesn't mark as an error would be recorded as one, and no fixture shows one.
  The user may reopen a recorded question, as any question answered, and answer it again by its letters.
  A record's observations and the person's messages queued while a turn ran stand in the turn's events in the order they came.

  The fold turns an `observe` into a `resolve` or an unblocking by the target's watch rule, with no code for any one target.
- **What the transcript doesn't hold is read live.**
  A pull request's state and a CI run's are asked of `gh` at a refresh, within `counts.gh-timeout-ms`, and a running shell's or agent's of the engine.
  The readers for all four are built and tested here, and the `github` one is wired to the refresh and to `kanban_outstanding`; [the pane's facet tree](../open/pane-facet-tree.md) asks the others at its refresh.
  A `ci:` link comes from the item tool alone; no CI target is read from reply text.
  They're a second input to the fold, the statuses by target (open question 4):
  - The hooks stamp each read with its turn, the latest, and where the log stood: the latest turn and its events, or, where it holds none yet, the turn before it, its events and its end.
  - The fold steps each read in right after the entries its stamp's turn held, so an entry that came after the read, such as the user's reopen sent in the same turn, stays after it.
  - A read whose stamp names a turn the log doesn't hold is dropped: a read the pane kept from another conversation, after a clear or a resume, closes nothing in this one.
    Nor does the list path count it known: a kept merge counts only where the turns read hold its stamp's turn, so its pull request is asked about again, and the read found is kept beside the other conversation's, which stays as it was, so a resume of that conversation within the same host session finds its own read and its place.
  - A read with no stamp goes after its turn's last entry, or after the whole log where it has none or the log doesn't hold it.
  A status acts on an item once for each item and target, kept on the board whether it resolves the item or not: when it first reaches the target, or, known already, when a link to the target by the relation its watch rule resolves through is added to the item, as a review raised about a pull request known merged, or linked `about` one it was already `blocked-by`.
  A later report of the same status, a report after a final one of a status that doesn't undo it, a link to the same target by another relation, and a removed link added back change nothing, so a person's reopen holds across later folds and a reload.
  A person's reopen holds against a repeat close with no open read between, and not against a close after the pull request read open again: the pull request closing, reopening and closing again is new information, so that close drops the review again.
  A closed status's `undone-by`, in the spec, names the statuses that undo it, a pull request's `open` and `merged` undoing its `closed`: one reported after it takes its place, opens again each item the closed status's watch rule resolved whose resolution it still is, in the state it resolved it from, and lets the closed status act again on every item, reported again or by a link added later, so a link to the pull request removed after the open read and added back after a later close or merge resolves the review.
  The fold keeps, for each item a watch rule resolved, that state and the resolution it gave, so an item the person opened again, or closed by their own event since, is left as it is; the undoing status's own watch rule then acts, so a merge after a close resolves the review as `done`.
  A closed status with no `undone-by` of its own, a merge among them, stays once given, and nothing after it changes the item.
  A report refused on the items it would open again opens none of them.
  An item about several targets counts only the links whose type has a status that resolves by the same relation and preset, so a review about a pull request and a branch resolves by the pull request.
  A status from the log and the same status read live fold to the same items, and the pane keeps what folds them the same way again, each read's target, word, status, observer, turn and stamp, of each target and conversation, a conversation's being the reads whose stamp's turn its turns hold:
  - a merge's earliest-stamped read, which the count line, the roll-up and `kanban_outstanding` settle on, the one state they settle a Review item by;
  - another final status's earliest-stamped read, such as a closed pull request's, for the fold alone, the list path asking about it again at each refresh: read again, it keeps its first read, so a reopen sent after it holds and its resolution's turn stays; read as a status its `undone-by` names, open, stamped no earlier, it's let go, so the fold opens the review it dropped again and a second close is a new status; an open read stamped before it, as a slow answer to an earlier ask is, opens nothing; read merged, it becomes the merge.
    It's kept by its status's category, closed, and never by the watch rule that resolves a review on it, which lives in the spec alone.
  - an open status's latest-stamped read: a closed read stamped before it, which it undoes, keeps nothing, as the log holds that close before the open, so the fold takes the open read; the fold takes the merge, else the closed read, else the open one.
  - An answer is kept in the conversation of the ask's turns, so a late answer to an ask made before a clear lands in the conversation that asked.
  - Answers are ordered by the log position their stamps name, the later answer after the earlier at the same position, as reads of one batch are: a slow open answer with the same stamp as a closed one kept lets it go, and a slow closed answer stamped before an open one kept keeps nothing.
  - One class of stories the pane folds otherwise than the log: an open read stamped between two closes, the later of which the pane dropped as a repeat, lets go of the earlier close, so live leaves the review open where the log drops it again at the later close, after the open; where a close stamped no earlier than the close the pane dropped arrives after the open read, live drops the review in that close's turn, still apart from the log, which drops it at the close the pane dropped.
    Where no act of the person's comes after the first close, a fold that held a close final once given would fold these apart as well, `[closed, closed, open slow 2]` the smallest; where one does, as in `[closed, the person reopens, closed, open slow 2]`, such a fold would leave the review as the person did, so those fold apart only because an open read undoes the close.
    [pane-keeps-reads-in-stamp-order](../open/pane-keeps-reads-in-stamp-order.md) makes the pane's kept reads exact.
  - A conversation is told by its turns' ids; no fixture shows whether a forked session keeps the prompt ids it copies, which would let one conversation's reads stand in the fork.
  The kept reads live in the pane's state, which lasts as long as the host session's: within one host session a reopen holds against later reads and a resume finds its conversation's own read, and after a restart the pane starts with none, so a first read stamped after a reopen acts on the item again.
  Nothing lets go of a read kept in another conversation, as it may be resumed, so the pane keeps at most one merge, one other final status and one open status of each target for each conversation of the host session that read it.
  [The pane's facet tree](../open/pane-facet-tree.md)'s cut-over gives the fold its production caller only once the kept reads outlast the host session.
  `gh`'s exit code is said of each target it gave no state, and the first line of its error output, any token hidden, once of the call, as an error may name one pull request or none.
  A status that can't be read closes nothing and reopens nothing, and the pane says why.
- **Nothing the harness draws is drawn again.**
  A permission prompt, a plan awaiting approval and a picker are the harness's own, and get no item while they're up.
  A shell, an agent or a pull request gets no row of its own: it shows as the status clause of the item that links to it.
  An `AskUserQuestion` picker is the harness's while it's up, so its question is recorded only once it's answered, and born closed, so the pane never draws it as open.
- **An external item needs a watch.**
  An item owned by `external` has a link whose target has a watch rule, or [the tool](../open/item-tool-declares-events.md) refuses it.
- **Stale.**
  An item owned by `external` whose watch has reported nothing for longer than `watch.stale-after-minutes` allows is `stale`, a derived field the status clause says.
  The silence counts from the watch's last report, or from when the item was raised or last given an owner where no report came since; a report or an event with no time is never silent, and a setting of 0 or less makes no item stale.
- **Only the person's text answers.**
  An observation never answers a question and never runs a command: a peer's report is an `observe`, whatever it says.

**Refactored as it goes:** the one `gh` call's arguments and the read of its answer, in the artefacts layer's `plugin/src/artefacts/pull-requests.ts`, become the link target `github`'s status reader; the harness's statuses, a shell's or an agent's, get a reader each in the harness layer, behind the same shape.

Checks:

- unit tests for the adapter, one per record kind, each giving the `observe` it should and no event of the person's;
- unit tests for the fold with the statuses as its second input: a merged pull request closes its review as `done`, a closed one as `dropped`, a finished shell unblocks the item it blocked, and an unreadable status changes nothing;
- a property test that folding a log with the statuses known gives the same items whatever order the statuses arrived in;
- unit tests for the fold that a pull request read open after it closed opens again the review the close dropped, as it stood, by the observer; that a later close drops it again and a later merge, or a merge straight after the close, resolves it as `done`; that a merge is final; that a review the person opened again or closed since is left as it is; that a review raised once the close was known, or about two closed pull requests, opens again; that a link to the pull request removed after the open read and added back after a later close or merge resolves the review as `dropped` or `done`; that an open read stamped before the kept closed one opens nothing, and a closed read stamped before a kept open one keeps nothing, as the same reads in the log do; that a person's reopen holds against a repeat close and not against a close after an open read; and that reads of one batch stand in the order their stamps place them, a read placed as the fold steps it in;
- unit tests that the board's marks of the items a status acted on are kept by target and taken off a target's for every item at once;
- a property test over random stories of one pull request's open, closed and merged reads, any of them slow, with the person's reopens and resolves between, that the review is as a small oracle says, that the log and the reads live fold to the same items, and that nothing read after a merge changes the review, leaving out the torn stories, each of its two classes named with its smallest story, and a test of those;
- the golden case `fold-observation-reopens-review`, a review dropped by a close and opened again by an open read;
- a target type added to the fixture spec, with a watch rule, closes its item with no code changed;
- a unit test that every target type in the spec has a reading the adapter makes of a record or a read a status reader makes;
- growth tests that the adapter reads a session, and the fold steps observations and live reads, in time linear in them, the targets growing with them, the items as the square root of the observations, and the live reads spread over a fixed number of turns: the fold judges a report against the items it scans, and a turn's end looks at every event accepted before it, so items growing with the reports, or turns with the reads, grow its time as their product, and a test can't hold the live reads' places growing with them linear;
- engine tests in `plugin/test/engine/` that a `gh` answer of a merge closes a review in the pane and the count line, that a closed one leaves the count line as it was, and that a `gh` that fails closes nothing and is said.
