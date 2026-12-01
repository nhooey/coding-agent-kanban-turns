---
title: One renderer draws an item as a chip, a line or a card, its marks from the spec and its controls from the transition table
state: implemented
implemented-by: items-events-views-build
kind: implementation
part-of: items-events-views
needs: [item-event-reducer, hooks-split-by-concern]
touches: [plugin/src/views/, plugin/src/items/, plugin/src/protocol/, plugin/hooks/, plugin/defaults/config.yaml, plugin/src/config/config.ts, plugin/types/index.d.ts, plugin/test/unit/views/, plugin/test/unit/items/, plugin/test/unit/protocol/, plugin/test/unit/hooks.test.ts, plugin/test/fixtures/events.ts, plugin/test/engine/, AGENTS.md]
---

# One renderer draws an item as a chip, a line or a card, its marks from the spec and its controls from the transition table

- **One row grammar everywhere.**
  `<state> <kind> #<id> <summary> · <owner> · <status clause>`, such as `○ ? #12 Which loader to keep · you · frees #14`.
- **One visual channel per field.**
  The state is its mark and, for a closed item, dimming; the kind is its glyph, or its preset's where it has one; the owner is the word after the summary, left out under a node that already groups by owner.
  No glyph stands for two fields at once.
- **Three densities of one function.**
  `render(item, density, scene)` gives a neutral layout, which the hooks map onto the engine's elements and the tool's result writes as text, from a scene, `sceneOf(view)`, that reads the view once for every item a site draws: the draft parsed and stepped onto the board, each item's derived fields and the links to each item.
  Every row's key opens on the view's `site`, so two sites' rows never share a key:
  - a **chip**: the mark, the glyph and the id, with the summary, which the renderer gives whole and the site that draws the chip cuts to the room it has;
  - a **line**: the row grammar;
  - a **card**: the line, the body, and the controls.

  Each density holds everything the one before it does.
  The pane, a reply's references, the cards under a reply, the tool's row and the count line all call it, so an item looks the same wherever it's drawn.
- **A field is drawn by its type.**
  The summary and the body as text, with their code spans; an actor as its class's label, `you`, `agent` or the external's name; a link as its status clause; a question's `response` as its options.
  The card draws the item's fields, in the item's order, and no field is copied into another shape first.
- **The controls come from the transition table.**
  A card draws one control for each of the spec's `controls` drawn on the item's kind, every kind or those its `when` names, whose event the person may fire on the item, as [the fold](item-event-reducer.md)'s guards say, in the spec's order: the note's on a task alone, as the person may note any kind but a question's words answer it, its note being a line that asks a question, typed.
  The guards are asked of the item as the log has it, so a queued item, drawn in the state its pending event gives it, keeps the controls it had, and its pick is changed or taken back with one press.
  A press gives what its row stands for, and nothing else: the renderer writes no draft and sends nothing.
  `Press` is one of:
  - `{ event }`: the person's event, which the fold accepts as given;
  - `{ ask: { event, arg, takes } }`: an event that takes the person's words, the note's row's and the answer in words', which `askedWith` completes with them in its argument `arg`, whose type in the model `takes` names, `words` for a note or `payload` for an answer, whose words are read as no pick, so words that read as a letter are refused where they're written, with the writer's reason, and never turned into letters by the renderer;
  - `{ unqueue }`: a second press on a control's row or a note's row the draft picks, which takes the pick back: every entry of the draft it stands for, as the draft's parse read them, their words with them, so a row two lines queue is taken back by one press;
  - `{ unpick: { item, letter } }`: a press on an option the draft picks, which takes its letter back off every answer of the item in the draft, the writer's `withoutLetter`, keeping each answer's other letters and words, an answer left with no letter going, words and all: `1.A` then `1.{A,C}`, then A, leaves `1.C`;
  - `{ unsay: { item } }`: a press on the answer in words' row while the draft's answer has words, which takes the words back off every answer of the item in the draft, the writer's `withoutAnswerWords`, keeping each answer's letters, an answer in words alone going: `1: fine` then `1: other` leaves nothing, and `1.B: fine` leaves `1.B`, B still chosen;
  - `{ open }`: the item a chip or a line opens.

  The caller writes the draft from the press and the view's board, which it already holds, and says where the writer refused a press or names an answer it kept, one it couldn't change on its line, where the row stays chosen.
  A take-back of any kind, a control's, a note's, a letter's or the words', is kept exactly where the pressed row is still chosen once the draft after is read: the caller draws the item again from `sceneOf` on that draft and looks the row up by the key the drawing hands it with the press, and what stayed is, for a control's or a note's, the entries the row stands for there, and, for a letter's or the words', the answers the writer names kept, which name references alone and never decide whether the take-back was kept: after `2.A`, `2.B`, then `1: rotated it, 2.A, thanks`, a press on A leaves `2.B` and that line, the writer naming the `2.A` between words kept, yet B is chosen and A not, so nothing is kept.
  `withoutEvent` takes out each reference the writer can, its words set aside, and leaves one between words, so after `1 done: because`, then `2: rotated it, 1 done, thanks`, a press on Done leaves `2: rotated it, 1 done, thanks` with Done still chosen, and after `1 done`, `1 skip`, then `2: rotated it, 1 done, thanks` it leaves `1 skip` and that line, Skip chosen and Done not, so nothing is kept.
  While a reference stays between words, a press that would replace it, one moving the item's state, is written where it stands, as the writer rewrites it, and a note is written on a line above: on `2: rotated it, 1 done, thanks`, Skip writes `2: rotated it, 1 skip, thanks`, Skip chosen and Done not, and Add a note writes `1: …` before the line.
  Every other reference the press replaces that comes off its line is taken off, before or after the one between words: on `1: rotated it, 2.A, thanks` then `2.B`, C writes `1: rotated it, 2.C, thanks`.
  Such a press is refused, `unaccepted`, where the reference left between words closes the item before it: where the press's words, or words typed on another reference it replaces, would run on into the words after it, as an answer in words would on `1: rotated it, 2.A, thanks`, or where more than one stays between words, as on `1: rotated it, 2.A, thanks` then `1: rotated it, 2.B, thanks` pressed C, the press taking one place only.
  A card's option rows offer only the question's letters, as many as it picks, so the one answer its question can't take a card can give is Answer in words typed as a pick, `D` or `A, B` on a question of options A and B that picks one: the fold reads such words as letters and refuses them as `option` or `picks`, so no reference states the answer in words, and `pressed` refuses it as `unstated`.
  Nor is it written in a reference's place where the fold would then refuse an entry of the item's typed after it that the press at the draft's end leaves accepted, as a note on a task the press closes: on `2: rotated it, 1 start, thanks` then `1: half way`, Skip writes `1 skip` at the draft's end.
  The item a take-back names is the one the card draws, so for a question that superseded another, the answers the fold redirects to it are reached too.
  A press that moves the head's state replaces every reference the fold applies to the head, an answer under the superseded question's id among them, whether the fold accepted it or refused it for the head's state, and is written on the head's id: with 6 superseding 5 with the same options, on `5: B`, A, Withdraw and To agent on item 6's card write `6.A`, `6 withdraw` and `6 to agent`, and B takes the pick back; on `6.A\n5: B`, B, Withdraw and To agent write `6.B`, `6 withdraw` and `6 to agent`, `5: B` taken out with `6.A`, as it would answer item 6 after the press.
  A take-back reaches answers the fold didn't read, so what shows picked after one can be a pick the fold read nowhere before: after `1.A` then `1.{A,C}`, a press on A leaves `1.C`, and C shows picked though the fold read only A before.
  A press on an option the draft picks takes the answer's words back with it, `2: fine`, then B, then B again leaving the draft empty; while a closed item's reopen is queued, its card offers Reopen alone, the one control a closed item has; and once a note is queued, the note's row is its take-back.
  A row the draft picks says so, `chosen`, and the renderer decides what its press is.
  A person's control the spec's guards let them fire is offered even where it changes nothing, `🔀 To agent` on a task the agent already owns among them: the guard on `assign` is [the fold](item-event-reducer.md)'s to tighten, and the card follows it with no change of its own.
- **One shape for every control.**
  Each control is a line of its own that opens on its emoji, then its label, and a card's controls are a column of such lines, whatever the item's kind:

  ```text
  ○ ☐ #13 Rotate the deploy token · you
      The old one expires on Friday.
      ✅ Done
      🚫 Skip
      🔀 To agent
      💬 Add a note

  ○ ? #12 Which loader to keep · you · frees #14
      Both are built; this only picks the default.
      🔘 A  Keep the fast loader: it survives restarts
            ➕ faster cold starts
            ➖ disk use
      🔘 B  Keep the small loader: simpler
            ➕ less code
            ➖ slow cold starts
      💬 Answer in words
  ```

  A task's Done, Skip and note and a question's options are the same thing drawn the same way: a row per transition the person may fire, laid out by one function that takes a control and never a kind.
  So no kind has a layout of its own, and a kind or a control added to the spec is drawn in this shape with no code changed.
  A control's emoji and label are settings, under `actions` in `plugin/defaults/config.yaml`, keyed by the control's name; an option's emoji is its option kind's, from the spec.
- **A row that takes a press is one target.**
  The whole line presses and lights as one: its emoji or mark and its letter, with the text beside them, under one hover and at one focus stop.
  That holds for every row a press reaches: a control, an option with its ➕ and ➖ lines, and a chip or a line that opens its item.
  The layout names a row's target once, lead and text together, and the hooks draw it.
  The engine's pressable element holds text alone, so a row is one pressable element holding its lead and its text, both as text, never a lead pressed apart from its text or left as plain text beside the target, and its wrapped lines start under the lead's first cell, its emoji or mark, with no hanging indent.
- **What's special, by the spec's `special` entries.**
  - **A question's options.**
    Its `resolve` gives one control per option in place of one for the transition, each in the shape above, with the option's ➕ and ➖ lines under its row as part of the same target.
    A field for an answer in words follows where `picks` allows it, as a note's row follows a task's controls.
  - **An item that blocks the agent** carries that in its status clause, and the tree sorts it first.
  - **An item being reassessed** is drawn dim, at line density whatever density it's asked for, a chip's and a card's alike, with the clause `being reassessed` and no control, wherever it's drawn ([reassess-holds-items-until-done](../open/reassess-holds-items-until-done.md)).

  The renderer looks each up by its name in a table whose keys are the spec's `special` entries, and has no other branch on what an item is.
- **A pending event is drawn the same everywhere.**
  A row the draft picks is chosen, and the card underlines a chosen row in one unbroken run, whatever row it is: from the first cell of its mark, or of its letter or its label where it has no mark, through the last character of its text, the padding that fills the mark's column and the gap before the text among it.
  What stands before that run, such as the pad of a row with no mark, what follows the text, and the lines under the row, such as an option's ➕ and ➖ lines, are plain.
  A control keeps its own emoji, `✅ Done` or `🚫 Skip`, underlined; an option, the one row whose glyph turns, through the spec's `special` entry `options`, opens on the chosen mark, `marks.chosen`, beside its letter.
  The item's status clause says what is queued, `queued: B` or `queued: done`, which is all the text form, with no underline, shows of a pick of a control.
  Both the marks and the clause come from the parse of the draft's text, [the grammar](item-reference-grammar.md)'s `eventsOf`, and from nothing a press stored, so a line the person edits or deletes by hand changes the marks as a press does.
- **Every drawing is live.**
  The renderer takes the item as the fold has it, so an old reply's row for an item since closed is dim and carries its resolution, `answered B`.
- **The status clause** names what the item's links point at, with the target's live state: `blocked by #12`, `blocked by shell:b3f1 (running)`, `frees #14`, `about github:o/r#12 (open)`.
  A harness entity or an artefact is drawn nowhere else: it gets no row of its own.
  A link is live while its target is open, or where its relation is one that closes its target: a closed blocker blocks nothing, and its clause is left out.
  A harness or artefact target's link is left out only where its relation is one an unblocking status acts through, the one the derived fields read a target's category through, `blocked-by`; its target's latest status is one its type's statuses say unblocks, a shell's `completed` among them; and that status doesn't warn.
  So `about github:o/r#12 (merged)` is drawn, since no status unblocks through `about`.
  A link whose target's status unblocks the item with a warning is released: it is drawn by its relation's released name, `released` beside `inverse` in the spec's relation, `after` on `blocked-by`, whose words are the `labels.relations` setting by that name, with its status and the warning mark, `marks.warns`: `after shell:b1 (failed) ❗`, a failed or a killed shell unblocking with a warning.
  Where the relation has a released name, the blocking word is the clause of a blocker still blocking alone, `blocked by shell:b1 (running)`; a relation's holding links come before its released ones, `blocked by shell:b2 (running) · after shell:b1 (failed) ❗`.
  A relation the model gives no released name draws its released links by its own label, with the status and the warning mark, so the warning stays; the build step refuses a released name on a relation no unblocking status acts through, on one no target type of which has a status that unblocks with a warning, and one that is a relation's name or an inverse.
  The warning mark follows every status that warns, whether or not it unblocks: a status that warns without unblocking keeps its relation's word, `blocked by github:o/r#12 (closed) ❗`, `about github:o/r#12 (closed) ❗`.
  The clause naming what links to an item reads the linker's end the same way: a closed item that waited on it is freed by nothing, and is left out, unless its relation is one that closes its target.
  The clause names an item target by its id, and a harness or artefact target as the link holds it, in its type's form from the spec's `item.targets`, `shell:b1`, with its latest status in brackets, `blocked by shell:b1 (running)`.
- **What the fold refuses of the draft** is drawn in the status clause, after what is queued: each refused entry, then why in brackets, `refused: D (no such option)` for `12.D` on a question with A and B, `refused: {A,B} (too many picks)` for `12.{A,B}` on one with A and B that picks one.
  A refused event is named as the queued clause names one: an answer by its letters and words, a control's event by the control's word, or its spec key where it has none; words that decide no event are drawn as they were typed.
  The question stays open, and none of its rows is chosen.
  The words for each reason are the `labels.refusals` setting, keyed by the fold's reason, and the clause's opening is `labels.refused`; a reason the settings give no words draws as itself.
  A refusal the fold judged on a superseded question's head is drawn on the head's card, as an answer redirected there is queued on it, after the id of the question typed, `refused: #12 D (no such option)`, and not on the question's.
  Every other refusal is drawn on the card of the item it names, so each refused entry is drawn on one card: the head's, or the item's own where the fold names no head.
  An entry naming an item the board doesn't hold, refused as `item`, has no card to draw it.
  The line and the card draw it, as they draw the whole status clause; the chip, which draws none, doesn't.
- **Marks.**
  A kind's, a preset's and a state's glyph and the mark an id opens on, `#`, the spec's `item.id-mark`, are the protocol's, from the spec; the marks the pane adds, such as the chosen mark, the separators the clauses are joined by, `labels.separators`, and every colour are settings.
  A card's row's emoji is padded to the widest of its card's emojis and, where the card has an option, the chosen mark, so a pick moves no text.
  A control whose emoji is empty draws its label alone, with no lead: no lead holds an empty part.
  A row keeps its mark apart from its letter, so the blank that lines its letter and its label up with the others' stands where the mark's column ends, mark or no mark.
  On a card where another row has an emoji, a row with no mark has that blank as its pad, drawn plain, before its underline starts; a row whose mark is narrower than the card's widest has it after its mark, inside its underline while chosen; on a card where no row has an emoji, every label starts at the row's start, with no lead, blank or gap before it, as text and in the pane alike.
  An emoji or a chosen mark that is only white space, `" "`, draws as an empty one, so a chosen row with such a mark has its underline open on its letter or its label.

**Refactored as it goes:** the decisions [hooks-split-by-concern](../../items-events-views-refactor/closed/hooks-split-by-concern.md)'s table leaves in an item's box and a reply's cut lists, which list's boxes go in a cut list's place and none for a list with no items, a Done item's settlement, note and note's press, whether an item's notes field takes the focus, whether an option or an action is chosen or sent, and a separator only where there's something to part, each move into the core as a pure function with a test, or are deleted with the box they belong to.

Checks:

- `reply.tsx`, `item-box.tsx`, `answers.tsx`, `elements.tsx`, `item-card.tsx`, `presses.ts` and `state.ts`, and only these of the hooks, are parsed by `test/unit/hooks.test.ts` and checked: each imports none of the box's readers, by the name each is exported as, nor a reader's module whole, and holds none of the forms the check finds but those its allow-list names, each one expression written out whole with its reason, a shape the engine or the core hands it narrowed, never a choice of what an item shows.
  The forms the check finds are a conditional, an if, a switch, a `while`, `do` or `for` loop, a `try`, a comparison, a logical expression or assignment, an `in`, an `instanceof`, a `!`, a call of a method that searches, looks up, compares, tests, orders or picks among values, `DECIDING_METHODS` in the test, `includes`, `get`, `Object.is`, `localeCompare`, `Array.isArray`, `matchAll`, `hasOwnProperty`, `sort`, `toSorted`, `Math.min` and `Math.max` among them, read through `call` and `apply`, a `.catch`, a `then` given a rejection's function, a computed lookup or destructure, an optional chain, and a default, a parameter's or a destructured property's.
  A decision in another form, or in a hooks module the check doesn't parse, goes unchecked: `effects.ts`, `settings.ts`, `tools.tsx`, `commands.ts`, `session.ts`, `prompt-line.tsx`, `instructions.ts`, `tool-rows.tsx` and `register.tsx` are not parsed for decisions, and `pane.tsx` and `pane-sections.tsx` hold decisions of their own, which move to the core with the pane's tree;
- a card's rows are keyed by their role, `control`, `option` or `words`, then their name, and every other element of a card by its role before the row's key, `row:`, `lead:`, `text-0:`, so no two share a key whatever the model names its controls;

- unit tests in `plugin/test/unit/views/` for each density of a task and a question, open, active and closed, and as text;
- a property test over random items that a card's controls are the transitions the person may fire on it, one control each where its control is drawn on the item's kind, and that a closed item offers `reopen` alone;
- a property test over random items of every kind that each control of a card is one row, alone on its line, opening on its emoji, and that a task's rows and a question's come from the one layout function;
- a test that the control's layout function takes a control and its mark, and no item, kind or preset;
- a property test that a card's layout holds its line's, and a line's its chip's;
- a test that the renderer's special-case table has the spec's `special` names as its keys, and no other;
- the fixture spec with other names, and a kind, a state and a control added, is drawn with no code changed;
- engine tests in `plugin/test/engine/` that press a control and read its event, and press an option and read its mark;
- engine tests that each row a press reaches is one pressable element, so one focus stop, holding its lead, its emoji or mark and its letter, then its text, with no pressable element of a lead's alone, and that a press on it gives the row's event, for a control, an option with its ➕ and ➖ lines inside its one pressable element, and a row that opens its item;
- a unit test that the layout of every row with a press holds its lead inside the row's target;
- unit tests in `plugin/test/unit/views/render.test.ts` that a letter no option has, more letters than a question picks, and words naming a letter no option has draw a refused clause with the reason's label, the question open and no row chosen; that a queued and a refused entry draw both clauses; that a refusal judged on a head is drawn on the head's card after the id of the question typed, and not on the question's; that the line draws the clause and the chip doesn't; and that every reason the fold refuses for, and every reason the schema lists, has a label in the shipped defaults;
- a property test over random views that every refused entry is drawn once, in the refused clause of the head the fold judged it on, else of the item it names, as the id of the item typed where that isn't the item drawn, what was typed and its reason's label, and that nothing else is drawn as refused, with a reach test that the views refuse a letter no option has, more letters than a question picks, and an answer judged on a head;
- engine tests in `plugin/test/engine/item-renderer.test.tsx` that a card's head draws the refused clause, no option row of the questions it names underlined, and that a refusal judged on a head is drawn on the head's card.
