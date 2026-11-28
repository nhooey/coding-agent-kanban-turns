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
  The one place words that are exactly a pick become letters is `answerOfWords` in `plugin/src/protocol/picks.ts`, beside the pick grammar; `eventOfWords` in `plugin/src/protocol/item-model.ts` decides the event by the model and the kind alone, and takes the reading of an answer's words from its caller: the draft's writer passes `answerOfWords`, the spec's compiler `ANSWER_IN_WORDS`, which leaves them words.
  The fold passes `answerReadingOf` the item's response in `plugin/src/items/shapes.ts`, which reads a pick as letters only where it's an answer the question takes, letters it offers and as many as it picks, so `12: A` on a question with no options, or `12: A, C` on one that picks one, is an answer in words.
  So the item model, and the spec's compiler that imports it, never load the generated spec module at run time; a unit test in `plugin/test/unit/layers.test.ts` holds that, reading which imports are erased from each module's syntax, since an inline type import loads its module under `verbatimModuleSyntax`, and counting the module a dynamic import or a require made by `createRequire` names by a string, resolved from the module's folder.
- **Several letters are braced.**
  One letter is written bare, `12.B`.
  2 or more are written between braces, parted by commas with no space, in the item's option order: `12.{A,C}`.
  The writer never braces one letter; a hand edit that leaves one, `12.{B}`, reads as `12.B`, and letters typed out of order read as the same pick.
  Letters listed outside braces, `12.A,C`, read as `12.{A,C}`, in an ordinal reference and a `<turn>.<List>.<n>` one, `0f311c94.Decide.3.A,C`, alike, since a hand edit leaves a list so, and reading only its first letter would cut the pick short.
  In an ordinal reference, after the dot, a further letter follows the comma with no space and ends a word, so the comma that parts two references, `12.A, 13 done`, and prose after one, `12.A, and then the tests`, leave the pick at `A`.
  That rule is the ordinal grammar's alone: the old reader of a `<turn>.<List>.<n>` reference in the user's lines, `plugin/src/items/answer-lines.ts`, allows spaces round the comma after its dot as after a colon or a space, so `Decide.2.A, C`, `Decide.2.A ,C`, `Decide.2: A, C` and `2. A, C` each pick A and C; the draft's reader, `plugin/src/items/word-answers.ts`, takes no space after the comma that follows a dot.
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
  Every line from a fence, `` ``` `` or `~~~`, to the line that closes it, or to the text's end, holds no reference, as CommonMark reads fences outside a list item or block quote: a fence stands 3 spaces in at most; it closes on a run of its own character at least as long as the one that opened it, alone on its line; and a backtick run whose info string holds a backtick is inline code, `` ```x``` ``, which opens no block.
  A fence after a list item's marker, `-`, `*`, `+`, `1.` or `1)`, or a block quote's `>`, opens a block too, which the next fence line of its character, as long or longer, closes, whatever its indent or the marks before it, so `` - ``` `` then `12 done` then `` ``` ``, each line after the first indented under the marker, holds no reference and the line after it does.
  Such a block also ends where its container does, closed or not: a block quote's at a non-blank line that doesn't open on `>`, past white space, and a list item's at a non-blank line indented no further than its marker, the next item's marker among them; that line is read as any other, so it may hold references or open a block of its own, and a fence in the next list item opens one rather than closing the last.
  That is all of a list item's or block quote's structure the grammar reads, and the marks are the spec's `reference.fences.containers`.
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
  `withEvent(draft, entry, { board, context? })` in `plugin/src/items/draft-references.ts` writes an entry's reference into a draft's text, `withoutEvent(draft, entry, { board })` takes back the reference that reads as an entry, and `withoutItem(draft, item)` takes an item's references out, each keeping what the person typed around them where it was.
  The board is the one the draft's entries are stepped onto, and is required: the item on it gives its kind, which decides what the person's words are, its response, which decides whether words that are exactly a pick are its letters, as the fold reads them by `answerReadingOf`, and its state, which decides whether the fold accepts a press at all.
  It normalises first: letters once each, in order, and words trimmed, each run of white space, a line break among them, one space.
  A press changes only what it replaces: an entry that moves the item to a state, an answer or a control's outcome, the event's `to`, replaces the item's references that do too and whose events fire from a state the press's event fires from, the model's `from`, wherever they stand; so a reopen, which fires from closed, stays before an answer, a start or a done, and the item's notes, words the fold reads as a note on its kind among them, and every other item's references stay as typed.
  A reference is taken off its line only where every other reference, on that line and after it, then reads as it did; the references a press replaces are taken off in one pass where that holds of them all, else one at a time, one that can't be staying, and the new one written after it.
  The new one takes the place of the last one it replaces where that stands alone on its line, else goes on a line of its own at the draft's end; a note goes on a line of its own after the item's last reference that opens it, to a state the note fires from, before the first after that one that moves it to another, so the fold steps it while the item is open, or at the draft's end where none does.
  Where it takes a reference's place, it keeps what that one typed that one reference can state beside the new and that leaves the press's event and arguments, its payload and words aside, as they are: `12.B: words` after `12: words`, `12.{A,C}: words` after `12.B: words`; never words the fold reads as a pick, `12.B` after `12: A`, and never the line's letters beside new words that are a pick.
  Words typed on a reference the press took off, but words the fold reads as a pick, go with the new one where it gives none and one reference states both: `12 done: rotated the key` then `12 skip`, pressed done, is `12 done: rotated the key`.
  The fold is the judge: a press is written only where, the draft's entries stepped onto the board, the fold accepts the entry written, as the item's last accepted that moves its state, the item then in the state its event moves it to, or, for a note, once more than before.
  `pressed` gives the draft, or the reason it writes none: `unstated` where no reference states the entry on its item, or the board holds no such item; `unplaced` where the draft wouldn't read what's written, as at the end of a fenced code block left open; and `unaccepted` where the fold wouldn't accept it where it's written, as an answer to a closed question, or past a reference that can't be taken off its line and closes the item first; `withEvent` leaves the draft as it is for each.
  `withoutEvent` takes out the last reference that reads as the entry, both decided as the fold decides them on the item, so `12: B` is taken back as the answer B, its words with it, as the user typed them after an answer's letters, and its separator, on the same rule: only where every other reference then reads as it did, and the draft as it is where none reads as the entry; the board then is as it would be with that entry never queued.
  `withoutItem` takes each of the item's references off on the same rule, one that can't be staying; nothing calls it yet, and [pane-view-state](../open/pane-view-state.md) names `withEvent` and `withoutEvent` alone.
  An answer in words and a note on a task are both written `12: words`, and read back as the entry; what it writes is compared with the entry as the fold decides it on the item.
  `eventsOf(withEvent("", entry, { board }))` is the entry exactly, for every entry a reference can state on its item that the fold accepts there; an entry none can, such as an answer in words that are exactly a pick the question takes, which the fold reads as the letters, or a note on a question whose words ask none, leaves the draft as it is.
- **The draft's rules, as functions.**
  This node delivers the parser and the writer, and holds the draft's rules as properties of the two: a draft's text reads as `eventsOf` of it, whatever wrote each line, so a line changed by hand is the entry it now reads as, a line deleted is no entry, a line the person types is an entry as a press's is, and a line that doesn't parse is prose.
  No code in `plugin/hooks/` or `plugin/src/views/` calls either yet: [pane-view-state](../open/pane-view-state.md) wires a press to `withEvent`, a press on a row already picked to `withoutEvent`, the queue to `eventsOf` of the draft, and Submit to `eventsOf` of the text it sends, with no list of presses consulted.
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
- unit tests that `answerReadingOf` reads a pick a question doesn't take, a letter it doesn't offer, more than it picks, or any on a question with no options, as words, and that the fold answers with such words;
- unit tests that `answer-lines.ts` reads `Decide.2: A, C`, `9efb08a1.Decide.2: A, C`, `2. A, C`, `Decide.2.A, C from 9efb08a1`, `Decide.2.A, C`, `9efb08a1.Decide.2.A, C` and `Decide.2.A ,C` as A and C;
- unit tests that a fence closes only on a run of its character at least as long as the one that opened it, that a backtick line whose info string holds a backtick opens none, that a fence 4 spaces in is none, that a fence after a list item's marker or a block quote's holds its lines as prose and leaves the line after it read, and that such a block never closed ends where its container does, a fence in the next list item opening one of its own and a fence after a block quote's opening a new block;
- a unit test that the spec's compiler refuses an inline-code character no fence opens on;
- a unit test in `plugin/test/unit/views/` that the pane's line for held and for settled letters writes several in braces;
- unit tests of the writer's normalising, of what it keeps of the item's line and of a reference it took off, of the item's other references that move its state from where the press's does taken out, a reopen and its notes left, of a note placed after a reopen, of a press refused with each reason, of comparing an answer in words and a note on a task as the fold decides them, and of `withoutEvent` taking back a pick from its own line and a shared one, a queued `done` beside the item's note, an answer's words with it, an entry typed as words, and nothing where no reference reads as the entry;
- unit tests that `withEvent` and `withoutEvent` cost time linear in a draft's references to the item;
- `README.md`, the golden cases and the skill built from them write several letters in braces, and none holds the comma form;
- a property test of the exact round trip, over entries whose letters and words are untidy and hold the grammar's marks, that the writer writes nothing just where a check of the test's own says no reference can state the entry, and of several references with untidy words sharing a line by each of the spec's separators;
- a property test over drafts built by random mixes of `withEvent` and hand edits, a line changed, deleted, typed or broken, a reference changed or taken off a line it shares, words untidy and lines shared by each separator, that `eventsOf` gives exactly the entries of the references that still parse, and that a deleted line's item is in none;
- property tests, over boards of each kind of item in each state and over such drafts, fenced ones among them, that a press is refused, or the fold, stepping the draft's entries onto the board, accepts its entry as the item's last that moves its state, the item then in the state the event moves it to, or accepts a note's; that a press removes or supersedes only the references it replaces, leaving every other item's entries and the item's notes as they were, with words or letters only the press or the item's line gave; that a press taken back leaves the board as it would be with that entry never queued; and that each refusal is reached;
- property tests that reading costs time linear in a text's lines, in one line's length and in a text of fences, and no more than linear in the white space inside a reference's words, at runs a quadratic reader finishes;
- golden cases in `plugin/spec/cases/` for each form, for a message answering what the agent raised in the same turn, and for words alone answering a question and noting a task, run by the core's tests and through the CLI's reading of neutral turns; the CLI has no command that prints the entries a text reads as or the items they fold to, so no check shows a form's entries on its command line;
- a control added to the fixture spec is read by its word, and written against a board of the fixture model, with no code changed.
