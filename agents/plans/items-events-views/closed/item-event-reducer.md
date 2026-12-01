---
title: One pure fold over the event log gives the session's items, and refuses an event the transition table doesn't allow
state: implemented
implemented-by: items-events-views-build
kind: implementation
part-of: items-events-views
needs: [item-model-in-spec, core-folders-are-layers]
touches: [plugin/src/items/, plugin/src/protocol/item-model.ts, plugin/src/protocol/spec.ts, plugin/types/index.d.ts, plugin/spec/kanban.yaml, plugin/spec/kanban.schema.yaml, plugin/spec/kanban.json, plugin/skills/coding-agent-kanban-turn-responses/scripts/kanban.js, plugin/spec/cases/, plugin/spec/cases/case.schema.yaml, plugin/tools/spec/cases.ts, plugin/tools/spec/load.ts, plugin/cli/neutral.ts, plugin/test/unit/items/, plugin/test/unit/protocol/, plugin/test/unit/cli/, plugin/test/fixtures/, plugin/vendor/immutable/, nix/scripts/vendor/, nix/scripts/cli/bundle.sh, nix/scripts/skill/build.sh, flake.nix, plugin/package.json, plugin/package-lock.json, plugin/.dependency-cruiser.json, plugin/src/views/render.ts, plugin/test/unit/layers.test.ts, plugin/test/unit/views/, plugin/test/unit/harness/, plugin/test/engine/, plugin/test/types/vendor-types.ts, plugin/tools/plugin-test.sh, AGENTS.md, README.md]
---

# One pure fold over the event log gives the session's items, and refuses an event the transition table doesn't allow

- **The types.**
  `plugin/types/index.d.ts` holds `ItemOf<M>` and `EventOf<M>`, as [the end state](../open/items-events-views.md) gives them, typed by the item model `M` they're given; it stays self-contained, as `claude plugin validate` asks.
  `plugin/src/protocol/item-model.ts` gives one `Item` and one `Event`, the two typed by the spec's own model.
  An item is a sum over the state's category: an open item has no resolution field and a closed one must have one, so an item closed without saying why can't be built.
  Its kind, preset, state, outcome and verb are the model's names, typed from the generated module for the spec's, never a union written by hand.
- **The log.**
  A neutral turn (`Turn`) carries `events`, in the order they happened.
  A session's log is its turns' events in turn order, each turn closed by its end, which says whether it ended with a final response; the running turn has no end yet.
  The golden cases and the CLI's stdin take the same field.
- **The person's words about an item.**
  A turn's events and the log hold `ItemWords`, beside `EventOf` in `plugin/types/index.d.ts`: the person's words about an item, `12: words` in their own text, with no verb, as the item, the actor, the turn, the time where known, the words and the evidence.
  What they are rests on the item's kind, which the text can't give, so the fold decides it: `eventOfWords(model, kind, words)` in `plugin/src/protocol/item-model.ts` reads the kind's `words`, and judges each event and outcome for the person, the actor whose words they are.
  Where they say an answer, the words are the one event and outcome that answer the kind for the person, the event on the item that closes it with an outcome argument and takes a payload, the outcome the kind's whose payload is an answer, the words its payload's words.
  Where they say a note, the words are the one event a control of the form `words` fires on the kind that the person may fire, the words in its argument of type `words`.
  No kind's or event's name is in the code, and the build step refuses a kind whose words decide no one event for the person: none, or more than one.
  `step` decides the words by the item's kind, then judges the event they decide as any event: roles, conditions, payload; a pending one is decided and judged the same way, and the view's pending entries carry words as they carry events.
  The board's accepted events hold the event the words decided, so notes and the derived fields read it as any event; a refusal lists that event too, and the words as given where they decide none: refused as `role` where their actor's class isn't the person's, as `item` where the log hasn't raised the item, as `verb` where its kind's words decide no event.
  Words on a superseded question decide an answer, which goes on to its head as the person's event with a response does.
  Words exactly a pick, on a question with options, decide an answer of their letters, whether or not it takes them, so it's refused as letters typed so are; on one with no options, an answer in words.
  A line that asks a question reaches the fold as a `note` already decided, which the person may fire on any kind, a question among them, the item left open; on a superseded question it goes on to the head as the person's event with a response does.
- **One step.**
  `step(model, board, entry)` returns the board after a log entry.
  The board is the items, each accepted event with the items it names, and each refused event with why: the table has no such verb, no such item, a state the verb doesn't fire from, an actor without the role, on the item or on a link's target where the link's relation names who may add it, a condition unmet, an outcome the kind doesn't have, a payload of the wrong shape, an answer's letter its question offers no option for, `option`, named before more of an answer's letters than its question picks, `picks`, a link that would close a cycle, or a superseded question whose head differs.
  A payload of the wrong shape takes in an event that would leave the open item it acts on without what its preset `requires`, whether it raises it, opens it again with a `reopen` or changes it, and a link's removal that would leave an open item it served, its own or its target, without it, a closed item never being checked; a `link` with no link, a `link` that would change nothing, a `link` that takes off a link of a relation that closes its target, as the removal can't open the target again, and a `note` with no words; a link to a target that opens as an item's, whatever its case and the space around it, but names no whole id, such as `item:01` or `Item:1`; and a `resolve` with no payload where its outcome takes one.
  The `raiser` role is held by the actor that raised the item and no other, matched exactly; a bare class names any actor of it only as an owner.
  Only an event's own links pass the link checks, so the build step refuses a `link-from` by a relation that closes its target or says who may link by it, and a `set` of the field of type `links`.
  The fold trusts the fields it keeps itself, those its primitives read by name and the preset, so the build step refuses a `set` of any of them but `owner` and an `unset` of any but `resolution`, the two the transition table needs.
  An event's roles and conditions are judged before the outcome its item's kind lacks.
  A refused event leaves the items unchanged.
  The cycle check is pure, and searches only where a cycle can close: a link the event adds closes one only where some item links to the link's own item by its relation, or the link is to that item, so a raise's own links, which no item links to yet, cost no search.
  Where it searches, it walks from each link's target, by the relation, back toward the link's item, by a persistent stack and a persistent set of the ids seen, and costs n log n in the items, as a growth test holds at 2,500 and 10,000 items.
  It reads the guards and effects from the model it's given and interprets its primitives, comparing a name only with another name the spec gives.
  An event's guard reads its outcome from its outcome argument, or from its rule's fixed `close` where it has one.
- **Raises.**
  A `raise` needs an owner, from its arguments or its preset's defaults; an owner that is a bare class, such as `user`, names any actor of that class.
  It names its preset by the field of the type `preset`, whatever the model calls that field.
  Its `links` field passes the checks a `link` does: each item it names exists and is earlier, and is open where the relation closes it; no link closes a cycle; and the items the field names are among those the event names.
  Each link is stored once, and a repeat, within the field or of an argument such as `supersedes`, is the same link.
  A response picks `one` or `any`, and an answer to one that picks `one` gives at most one letter.
- **The fold.**
  `fold(model, log)` is `step` over the log from no items.
  It's total: a refused event changes nothing and is listed among the refused, so replaying a log gives the same items and the same refusals.
- **Ids.**
  A `raise` the fold accepts takes the next ordinal, from 1, in log order.
  A refused `raise` takes none.
- **Supersedes.**
  A `raise` that carries `supersedes` closes each item it names as `superseded`, its payload the newer item, and only an earlier, open item can be named.
  Only the older item's raiser and the user may supersede it, by a raise's `supersedes`, the argument or the links field, or by a `link` that adds `supersedes`: the relation's `by` in the spec names the roles, `raiser` and `user`, one of which the actor must hold on the target item.
  Anyone else's supersede is refused as `role`, with the target's id, and leaves the item open.
  The fold judges every link's target by its relation's `by` alike, with no branch that names `supersedes`.
  `headOf(model, board, id)` follows the chain to the item that stands for it, each step the newest item that supersedes the one before, read from the board's index of the items linking to each, in a loop bounded by the items, so a long chain can't overflow the stack.
  An event the person addresses to a superseded item with a response applies to its head only when the head picks as it does and its options are the same, option for option, in letter, name, consequence, pros and cons; otherwise it's refused as `superseded`, with the head's id, and where the head is in a state the verb doesn't fire from, it's refused as `state`, with the head's id; an event so redirected and refused there for any other reason, as an answer of a letter the head doesn't offer, `option`, or more than it picks, `picks`, names the head's id too: the draft's writer reads it to take the reference back from the head it was applied to, and a view may read it.
  An event on a superseded item with no response is judged on that item.
- **A question's options never change.**
  No event edits `response`, and the build step refuses an event that `set`s it; a changed question is a new item that supersedes the old.
  A `resolve` with no payload is refused where its outcome takes one; only a rule that takes no payload argument, such as `assume`, closes with the question's default.
- **Reassess.**
  A `reassess` is the person's event, about the session and no one item; the items it covers are those its `covers` predicate holds of as it lands.
  At the end of its turn, with a final response, every item it covers that is still open and that no event with the `keep` effect touched since closes into the spec's `to` with its `close` outcome, `withdrawn`, with the reassess prompt as its evidence; a turn that ends with none withdraws nothing.
  A turn whose `unanswered` is left out ended with a final response, as the `Turn` contract says.
  A session event has no effect but `close`, and the build step refuses one with another.
  [reassess-holds-items-until-done](reassess-holds-items-until-done.md) holds the rule and what the items are meanwhile.
- **Pending events are stepped by the same function.**
  `project(model, board, pending)` is `step` over the pending events and the person's pending words about items, in order, onto the folded board: the items as they will be once the draft is sent.
  There is one transition function, so a queued answer and a sent one can't be judged differently.
  A pending event the table refuses changes nothing, and is listed among the refused, as in the fold.
- **Queued is derived.**
  An item is `queued` exactly when a pending event names it and `step` accepts that event.
  Nothing about a queued answer is stored on the item or anywhere else: take the event out of the pending list and the item is as the log has it.
- **Derived, never stored.**
  `blocked`, `ready`, `new`, `stale`, `queued` and `reassessing` are pure functions of the board, the link targets' statuses, the pending events and the turn's status, by the spec's `derived` entries; a watch, a keep and a reassess's cover are read from the board's accepted events, through its indexes.
  A link target's status is a second input, read live; a target with no status source reads as open.
  What an item frees is the inverse of `blocked-by`, read from the board's index of the items linking to each.
  An item's notes are read from its accepted events with the `note` effect, `notesOf(model, board, id)`, through the board's index of the events on each item, and the item holds none: the board's accepted events already hold them, and a second copy could drift from them.
- **Incremental.**
  Folding the turns added since the last fold onto its items gives the same as folding the whole log.
- **Near-linear.**
  Folding a whole session's log costs near-linear time in its items and events, with no step that scans every item or every accepted event, but a reassess, which judges its cover on each item once.
  The board holds its items, its accepted and refused events, the targets' statuses and what has acted in the persistent collections of Immutable.js, bundled in `plugin/vendor/immutable/`, so a step makes a new board that shares the old one's structure, in time logarithmic in it, and copies no list.
  It keeps, as each item and accepted event is added, an index of the items linking to each link target by each relation, and one of the places of the accepted events on each item, of those naming each item, and of those on no item by their turn; the fold, `headOf`, the cycle check and the derived fields read these, and readers in `board.ts` give callers the items and events as arrays.
  A growth test folds a session of 2,500 raises and of 10,000, each with the events a real one holds beside it, and holds the ratio inside the growth helper's linear window; another holds every item's derived fields at those sizes.
- **Pure, and unreached.**
  No I/O and no `claude-code` import.
  The hooks keep reading the lists until [pane-facet-tree](pane-facet-tree.md) switches the pane.

## The invariants, each a property test over random event sequences

1. Every item has exactly one kind, one owner and one state.
2. An item is closed exactly when it has a resolution.
3. An agent's `resolve` on an item it doesn't own is refused, except `assume`, a resolve citing the item owner's prompt, and the raiser's resolve of a task as `done` citing evidence.
4. `blocked-by` and `supersedes` hold no cycle.
5. An item's response after any sequence is its response at `raise`, its own or its preset's default.
6. The fold of a log equals the fold of the same log again, and the fold of a prefix then its rest.
7. Every id is the count of accepted `raise` events up to and including its own.
8. `project(model, board, pending)` equals the fold of the log with the pending events after it, and `project(model, board, [])` is `board`.
9. The queued items are exactly those an accepted pending event names; with a pending event taken out, its item is as the fold alone has it.
10. Every item a relation with `by` closed was closed by an actor holding one of the roles its `by` names on it.
11. The board's indexes, after a fold and after a projection, are what a scan of its items and accepted events gives.

Checks:

- the property tests above, in `plugin/test/unit/items/`, with `fast-check`, over logs whose actors include bare classes and whose entries, and pending entries, include words about items, mostly the person's and now and then another actor's, and a test that the random logs reach each one's cases: accepted links, `cycle` refusals, accepted supersedes by the raiser and by the user, supersedes by another agent refused as `role`, among them one of an item a bare class raised, the person's words accepted and refused, a reassess withdrawing at its turn's end, and accepted pending events;
- a test of `eventOfWords` on each kind of the spec's model and of the fixture's;
- a unit test for each refusal, and for `headOf` over a chain and a fork;
- a test that the cycle check's cost grows with the items, not with the paths through them, at 2,500 and 10,000 items;
- a growth test that folds a session of 2,500 raises and of 10,000, of the kinds a real session holds (raises with presets and links, resolves, supersedes, notes, keeps, user drops, words, a reassess and its turn's end), and holds the ratio inside the growth helper's linear window, and one that reads every item's derived fields on the boards of those sessions;
- golden cases in `plugin/spec/cases/`, each a log and the items it folds to, run by the core's tests, their turns read by the CLI's stdin reader and folded;
- the fixture spec with other names folds a log written in those names, with no code changed.
