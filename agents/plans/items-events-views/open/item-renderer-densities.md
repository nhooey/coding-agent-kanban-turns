---
title: One renderer draws an item as a chip, a line or a card, its marks from the spec and its controls from the transition table
state: approved
kind: implementation
part-of: items-events-views
needs: [item-event-reducer, hooks-split-by-concern]
touches: [plugin/src/views/, plugin/hooks/, plugin/defaults/config.yaml, plugin/src/config/config.ts, plugin/types/index.d.ts, plugin/test/unit/views/, plugin/test/engine/]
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
  A card draws one control for each of the spec's `controls` whose event the person may fire on the item, as [the fold](item-event-reducer.md)'s guards say, in the spec's order.
  The guards are asked of the item as the log has it, so a queued item, drawn in the state its pending event gives it, keeps the controls it had, and its pick is changed or taken back with one press.
  A press gives what its row stands for, and nothing else: the renderer writes no draft and sends nothing.
  `Press` is one of:
  - `{ event }`: the person's event, which the fold accepts as given;
  - `{ ask: { event, arg, takes } }`: an event that takes the person's words, the note's row's and the answer in words', which `askedWith` completes with them in its argument `arg`, whose type in the model `takes` names: `words` for a note, `payload` for an answer, whose words are read as no pick, so words that read as a letter are refused where they're written, with the writer's reason, and never turned into letters by the renderer;
  - `{ unqueue }`: a second press on a row the draft picks, which takes the pick back: every entry of the draft it stands for, as the draft's parse read them, their words with them, so a row two lines queue is taken back by one press; on a checkbox option with other letters picked, the press is an `event` answering with the rest instead;
  - `{ unsay }`: a press on the answer in words' row where the queued answer picks letters too: the entry whose words come off, the letters kept and still chosen;
  - `{ open }`: the item a chip or a line opens.

  The caller writes the draft from the press and the view's board, which it already holds.
  A press on an option the draft picks takes the answer's words back with it, `2: fine`, then B, then B again leaving the draft empty; while a closed item's reopen is queued, its card offers Reopen alone, the one control a closed item has; and once a note is queued, the note's row is its take-back.
  A row the draft picks says so, `chosen`, and the renderer decides what its press is.
  A person's control the spec's guards let them fire is offered even where it changes nothing, `↪️ To agent` on a task the agent already owns among them: the guard on `assign` is [the fold](item-event-reducer.md)'s to tighten, and the card follows it with no change of its own.
- **One shape for every control.**
  Each control is a line of its own that opens on its emoji, then its label, and a card's controls are a column of such lines, whatever the item's kind:

  ```text
  ○ ☐ #13 Rotate the deploy token · you
      The old one expires on Friday.
      ✅ Done
      🚫 Skip
      ↪️ To agent
      ✏️ Add a note

  ○ ? #12 Which loader to keep · you · frees #14
      Both are built; this only picks the default.
      🔘 A  Keep the fast loader: it survives restarts
            ➕ faster cold starts
            ➖ disk use
      🔘 B  Keep the small loader: simpler
            ➕ less code
            ➖ slow cold starts
      ✏️ Answer in words
  ```

  A task's Done, Skip and note and a question's options are the same thing drawn the same way: a row per transition the person may fire, laid out by one function that takes a control and never a kind.
  So no kind has a layout of its own, and a kind or a control added to the spec is drawn in this shape with no code changed.
  A control's emoji and label are settings, under `actions` in `plugin/defaults/config.yaml`, keyed by the control's name; an option's emoji is its option kind's, from the spec.
- **A row that takes a press is one target.**
  The whole line presses and lights as one: its emoji or mark and its letter, with the text beside them, under one hover and at one focus stop.
  That holds for every row a press reaches: a control, an option with its ➕ and ➖ lines, and a chip or a line that opens its item.
  The layout names a row's target once, lead and text together, and the hooks draw it.
  Where the engine's pressable element holds text alone, the lead is drawn as a press of its own that gives the same event, in the row's hover group and at the row's focus stop, never as plain text beside the target.
- **What's special, by the spec's `special` entries.**
  - **A question's options.**
    Its `resolve` gives one control per option in place of one for the transition, each in the shape above, with the option's ➕ and ➖ lines under its row as part of the same target.
    A field for an answer in words follows where `picks` allows it, as a note's row follows a task's controls.
  - **An item that blocks the agent** carries that in its status clause, and the tree sorts it first.
  - **An item being reassessed** is drawn dim, at line density whatever density it's asked for, a chip's and a card's alike, with the clause `being reassessed` and no control, wherever it's drawn ([reassess-holds-items-until-done](reassess-holds-items-until-done.md)).

  The renderer looks each up by its name in a table whose keys are the spec's `special` entries, and has no other branch on what an item is.
- **A pending event is drawn the same everywhere.**
  A control the draft picks, an option or any other, has its emoji turned to the chosen mark, `marks.chosen`, and the item's status clause says what is queued, `queued: B` or `queued: done`.
  Both come from the parse of the draft's text, [the grammar](../closed/item-reference-grammar.md)'s `eventsOf`, and from nothing a press stored, so a line the person edits or deletes by hand changes the marks as a press does.
- **Every drawing is live.**
  The renderer takes the item as the fold has it, so an old reply's row for an item since closed is dim and carries its resolution, `answered B`.
- **The status clause** names what the item's links point at, with the target's live state: `blocked by #12`, `blocked by shell b3f1 (running 2m)`, `frees #14`, `PR open, checks passing`.
  A harness entity or an artefact is drawn nowhere else: it gets no row of its own.
  A link is live while its target is open, or where its relation is one that closes its target: a closed blocker blocks nothing, and its clause is left out.
  The clause naming what links to an item reads the linker's end the same way: a closed item that waited on it is freed by nothing, and is left out, unless its relation is one that closes its target.
  The clause names an item target by its id; a harness or artefact target is named by its type's own form once [harness-observations-as-events](../closed/harness-observations-as-events.md) gives the model its target types, and that node wires the form into the clause.
- **Marks.**
  A kind's, a preset's and a state's glyph and the mark an id opens on, `#`, the spec's `item.id-mark`, are the protocol's, from the spec; the marks the pane adds, such as the chosen mark, the separators the clauses are joined by, `labels.separators`, and every colour are settings.
  A card's row's emoji is padded to the widest of its card's emojis and the chosen mark, so a pick moves no text.

**Refactored as it goes:** the decisions [hooks-split-by-concern](../../items-events-views-refactor/closed/hooks-split-by-concern.md)'s table leaves in an item's box and a reply's cut lists, which list's boxes go in a cut list's place and none for a list with no items, a Done item's settlement, note and note's press, whether an item's notes field takes the focus, whether an option or an action is chosen or sent, and a separator only where there's something to part, each move into the core as a pure function with a test, or are deleted with the box they belong to.

Checks:

- `reply.tsx`, `item-box.tsx`, `answers.tsx`, `elements.tsx` and `item-card.tsx` import none of the box's readers, by the name each is exported as, nor a reader's module whole, and hold no conditional, if, switch, comparison, logical expression, `!`, search, computed lookup, optional chain or default but those each module's allow-list names, each one expression written out whole with its reason: a shape the engine or the core hands them narrowed, never a choice of what an item shows;

- unit tests in `plugin/test/unit/views/` for each density of a task and a question, open, active and closed, and as text;
- a property test over random items that a card's controls are the transitions the person may fire on it, one control each, and that a closed item offers `reopen` alone;
- a property test over random items of every kind that each control of a card is one row, alone on its line, opening on its emoji, and that a task's rows and a question's come from the one layout function;
- a test that the control's layout function takes a control and its mark, and no item, kind or preset;
- a property test that a card's layout holds its line's, and a line's its chip's;
- a test that the renderer's special-case table has the spec's `special` names as its keys, and no other;
- the fixture spec with other names, and a kind, a state and a control added, is drawn with no code changed;
- engine tests in `plugin/test/engine/` that press a control and read its event, and press an option and read its mark;
- engine tests that a press on a row's lead, its emoji or mark and its letter, gives the event a press on its text gives, and that the lead and the text share one hover group and one focus stop, for a control, an option and a row that opens its item;
- a unit test that the layout of every row with a press holds its lead inside the row's target.
