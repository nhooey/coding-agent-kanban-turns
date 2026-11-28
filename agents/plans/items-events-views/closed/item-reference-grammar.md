---
title: The person's own text names an item by its ordinal, and one parser reads each reference, such as `12.B` or `12 done`, as one entry of the log
state: implemented
implemented-by: items-events-views-build
kind: implementation
part-of: items-events-views
needs: [item-model-in-spec]
touches: [AGENTS.md, plugin/spec/kanban.yaml, plugin/spec/kanban.schema.yaml, plugin/spec/kanban.json, plugin/spec/cases/, plugin/src/protocol/, plugin/src/items/, plugin/src/harness/, plugin/src/views/, plugin/src/text/, plugin/src/json/, plugin/tools/spec/, plugin/skills/, plugin/test/unit/protocol/, plugin/test/unit/items/, plugin/test/unit/harness/, plugin/test/unit/views/, plugin/test/engine/, plugin/test/fixtures/, README.md]
---

# The person's own text names an item by its ordinal, and one parser reads each reference, such as `12.B` or `12 done`, as one entry of the log

- **The forms.**
  A reference is an item's ordinal, then what the person does to it:

  | The person writes              | The entry                                                                                                 |
  | ------------------------------ | --------------------------------------------------------------------------------------------------------- |
  | `12.B`, `12.{A,C}`             | `resolve`, outcome `answered`, the letters                                                                |
  | `12.B: words`                  | `resolve`, outcome `answered`, the letters, with the words as the answer's note                           |
  | `12: words`                    | one entry of the person's words, which the fold decides by the item's kind: an answer in words to a question, a note on a task |
  | `12: B`, `12: A, C`            | the same: on a question, words that are exactly a pick are the answer with its letters; on a task, a note of them, a bare letter too |
  | `12 done`, `12 skip`           | the control with that word: `resolve` with its outcome                                                    |
  | `12 done: words`               | the same, with the words in its event's words                                                             |
  | `12 to agent`                  | the control with that word: `assign`                                                                      |
  | `12 reopen`                    | `reopen`                                                                                                  |

  The words are the spec's `controls`, so a control added there is typed with no parser changed.
  A reference's words run to the separator before the next reference on the line, which ends them; anything else they hold, a pick, a control's word, a note mark or a separator no reference follows, is words.
  The one place words that are exactly a pick become letters is `answerOfWords` in `plugin/src/protocol/picks.ts`, beside the pick grammar: the fold, and the draft's writer, pass it to `eventOfWords` in `plugin/src/protocol/item-model.ts`, which decides the event by the model and the kind alone and, with no reading given, leaves an answer's words as words.
  So the item model, and the spec's compiler that imports it, never load the generated spec module at run time; a unit test in `plugin/test/unit/layers.test.ts` holds that.
- **Several letters are braced.**
  One letter is written bare, `12.B`.
  2 or more are written between braces, parted by commas with no space, in the item's option order: `12.{A,C}`.
  The writer never braces one letter; a hand edit that leaves one, `12.{B}`, reads as `12.B`, and letters typed out of order read as the same pick.
  Letters listed outside braces, `12.A,C`, read as `12.{A,C}`, in an ordinal reference and a `<turn>.<List>.<n>` one, `0f311c94.Decide.3.A,C`, alike, since a hand edit leaves a list so, and reading only its first letter would cut the pick short.
  In an ordinal reference, after the dot, a further letter follows the comma with no space and ends a word, so the comma that parts two references, `12.A, 13 done`, and prose after one, `12.A, and then the tests`, leave the pick at `A`.
  That rule is the ordinal grammar's alone: the old readers of a `<turn>.<List>.<n>` reference allow spaces round the comma after its dot as after a colon or a space, so `Decide.2.A, C`, `Decide.2.A ,C`, `Decide.2: A, C` and `2. A, C` each pick A and C.
  A `<turn>.<List>.<n>` reference takes the same form, `0f311c94.Decide.3.{A,C}`: the draft's writer writes it, every reader of an answer reads it, and the pane draws held and settled letters in it.
  No writer or drawing writes letters listed outside braces.
  The plugin's skill is built from the spec and the golden cases, so `refresh-skill` carries the form into its text and its worked examples.
- **The grammar is in the spec.**
  `reference` in `plugin/spec/kanban.yaml` holds the forms' pieces: the ordinal, the letters' range, the braces around several letters and what parts them, the separators, what parts a note from a word, and the fences of a code block; `commands.trailing-punctuation` is what a reference may end on.
- **Where a reference stands.**
  At the start of a line, or after one of the spec's separators that follows a reference and is followed by white space, so several share a line, `12.B, 13 done`, `12.B; 13 done`, `12.B / 13 done`.
  A separator in prose, `Thanks, 4 done`, or with no white space after it, `Tests 3/5 done`, opens no reference.
  Anything else in the prompt is the person's prose, and is read as no entry.
- **What ends a reference.**
  One without words ends at the line's end or at such a separator, the white space and the punctuation a command may end on before it aside, `12 done.`, `3.B.`.
  The note mark is followed by white space or the line's end, so `12:30 works for me`, `3:import foo` and `10:15:02 started` are prose.
  Words run to the line's end, or to the separator before the next reference; the white space after the note mark and at the words' end is any Unicode white space.
- **A fenced code block is prose.**
  Every line from a fence, `` ``` `` or `~~~`, to the line that closes it, or to the text's end, holds no reference, as CommonMark reads fences: a fence stands 3 spaces in at most; it closes on a run of its own character at least as long as the one that opened it, alone on its line; and a backtick run whose info string holds a backtick is inline code, `` ```x``` ``, which opens no block.
- **Context in parentheses is skipped.**
  A reference may carry the item's context after it, `12.B (Which loader to keep → Keep the small loader)`, which the draft writes so the prompt reads alone, and which every reader skips.
  A context holds no parenthesis of its own, and one left open, or holding one, leaves the reference prose; a separator inside it parts nothing.
- **A line that asks a question answers nothing.**
  `12: how would B work?` is a note, the item stays open, and the agent answers it and raises the question again where it has changed.
- **The person's own text alone.**
  The parser runs over a prompt the person typed and one the pane's Submit sent, and messages they sent while a turn ran.
  An agent's message, another session's, a task notification, a scheduled prompt and another plugin's prompt hold no entry of the person's.
  The line naming the plugin that opens a draft is left out first.
- **One parser.**
  `eventsOf(text)` parses the text into candidate entries, each `by: user`, with the line it came from, by a parser over the grammar and never a regular expression per form.
  `12: words` is one entry of the person's words, with no verb, which [the fold](../open/item-event-reducer.md) decides by the item's kind; whether an entry is legal is the fold's to say, not the parser's.
- **A writer of the draft by the same grammar.**
  `withEvent(draft, entry)` in `plugin/src/items/draft-references.ts` writes an entry's reference into a draft's text, and `withoutItem(draft, item)` takes an item's references out, each keeping what the person typed around them where it was.
  It normalises first: letters once each, in order, and words trimmed, each run of white space, a line break among them, one space.
  It leaves the draft naming the item once: the item's other references come out, and the new one takes the place of its last where that stands alone on its line, else goes on a line of its own at the draft's end.
  Where it takes a reference's place, it keeps what that one typed that one reference can state beside the new: `12.B: words` after `12: words`, `12 done: words` after `12 done`.
  An answer in words and a note on a task are both written `12: words`, and read back as the entry; what it writes is compared with the entry by the item's kind where the caller gives it, and otherwise as entries, the person's words standing for either.
  `eventsOf(withEvent("", entry))` is the entry exactly, for every entry a reference can state; an entry none can, such as an answer in words that are exactly a pick, which the fold reads as the letters, leaves the draft as it is.
- **The draft's rules, as functions.**
  This node delivers the parser and the writer, and holds the draft's rules as properties of the two: a draft's text reads as `eventsOf` of it, whatever wrote each line, so a line changed by hand is the entry it now reads as, a line deleted is no entry, a line the person types is an entry as a press's is, and a line that doesn't parse is prose.
  No code in `plugin/hooks/` or `plugin/src/views/` calls either yet: [pane-view-state](../open/pane-view-state.md) wires a press to `withEvent`, the queue to `eventsOf` of the draft, and Submit to `eventsOf` of the text it sends, with no list of presses consulted.
- **A sent prompt is scanned.**
  The adapter reads the entries of a prompt and of each message as sent, by `eventsOf` of its text, whatever sent it: a pick the person deleted from the draft before sending is in no entry, and its item stays outstanding.
  That half holds today; the pane's own keeping of what Submit sent is [pane-view-state](../open/pane-view-state.md)'s.
- **The commands stay.**
  `reassess` and `open` are read as they are, from the prompt's first word or, for `reassess`, its last line.
- **The adapter.**
  A turn's `events` hold the person's entries, each with the prompt's id as evidence: its prompt's before the agent's events of that turn, and its messages' after them, since a turn's shape keeps its messages apart from its events and gives no place among them.
  A golden case's turns are built alike.
- **The old references stay readable** by the old readers until [reply-prose-readers-retired](../open/reply-prose-readers-retired.md): `<turn>.<List>.<n>` names no item of the log.
  `2.B` reads both as an ordinal reference and as a numbered answer to the turn before until [reply-refers-to-items](../open/reply-refers-to-items.md), which gives it one reading.

Checks:

- unit tests in `plugin/test/unit/protocol/` for each form, for two references on a line by each separator, for a context holding `:` or `→`, for a line that asks a question, and for prose that opens on a number, `12 of the tests fail`, which is no reference unless a control's word follows the number;
- unit tests that `12:30 works for me`, `3:import foo`, `10:15:02 started`, `Tests 3/5 done`, `1/2 done` and a fenced code block read as nothing, and that `12 done.` and `3.B.` read as without the stop;
- unit tests that one letter is written bare and several in braces in option order, that `12.{C,A}` and `12.{B}` read as their letters, and that `12.A,C` and `0f311c94.Decide.3.A,C` each read as their letters;
- unit tests that a further letter is told from what follows a comma, for `12.A,C`, `12.A,C, 13 done`, `12.A, 13.B`, `12.A,C: words` and `12.A, and then the tests`;
- unit tests that `12: B`, `12: A, C` and `12: {A,C}` are the person's words, that `answerOfWords` reads words that are exactly a pick as its letters and `12: I think so` as words, that `eventOfWords` gives such words as the answer's letters on a question and as a note on a task, a bare letter too, and that `12.B: A, C` and `12 done: B, C` keep their words;
- unit tests that the old readers read `Decide.2: A, C`, `9efb08a1.Decide.2: A, C`, `2. A, C`, `Decide.2.A, C from 9efb08a1`, `Decide.2.A, C`, `9efb08a1.Decide.2.A, C` and `Decide.2.A ,C` as A and C;
- unit tests that a fence closes only on a run of its character at least as long as the one that opened it, that a backtick line whose info string holds a backtick opens none, and that a fence 4 spaces in is none;
- a unit test in `plugin/test/unit/views/` that the pane's line for held and for settled letters writes several in braces;
- unit tests of the writer's normalising, of what it keeps of the item's line, of the item's other references taken out, and of comparing an answer in words and a note on a task by kind and as entries;
- `README.md`, the golden cases and the skill built from them write several letters in braces, and none holds the comma form;
- a property test of the exact round trip, over entries whose letters and words are untidy and hold the grammar's marks, that the writer writes nothing just where a check of the test's own says no reference can state the entry, and of several references with untidy words sharing a line by each of the spec's separators;
- a property test over drafts built by random mixes of `withEvent` and hand edits, a line changed, deleted, typed or broken, a reference changed or taken off a line it shares, words untidy and lines shared by each separator, that `eventsOf` gives exactly the entries of the references that still parse, a press's merge with the item's line modelled by the test on its own, and that a deleted line's item is in none;
- property tests that reading costs time linear in a text's lines, in one line's length, in the white space inside a reference's words, and in a text of fences;
- golden cases in `plugin/spec/cases/` for each form, for a message answering what the agent raised in the same turn, and for words alone answering a question and noting a task, run by the core's tests and through the CLI's reading of neutral turns; the CLI has no command that prints the entries a text reads as or the items they fold to, so no check shows a form's entries on its command line;
- a control added to the fixture spec is read by its word with no code changed.
