---
title: The agent edits an item in place with an `edit` event, the item keeping its id and state, and a letter never naming two options
state: implemented
implemented-by: items-events-views-build
kind: implementation
part-of: items-events-views
needs: [item-tool-declares-events]
touches: [plugin/spec/kanban.yaml, plugin/spec/kanban.schema.yaml, plugin/spec/kanban.json, plugin/spec/fragments/item-tool.md, plugin/spec/cases/, plugin/src/items/, plugin/src/protocol/, plugin/src/views/item-tool.ts, plugin/tools/spec/load.ts, plugin/types/index.d.ts, plugin/defaults/config.yaml, plugin/skills/coding-agent-kanban-turn-responses/scripts/kanban.js, plugin/test/fixtures/, plugin/test/unit/items/, plugin/test/unit/protocol/, plugin/test/unit/views/, plugin/test/engine/, README.md, AGENTS.md]
---

# The agent edits an item in place with an `edit` event, the item keeping its id and state, and a letter never naming two options

An item whose words are wrong, a summary that misleads, a body missing a fact, an option that should read otherwise, is still the same item.
Raising it again closes it as superseded and gives the person a second id for one question.
An `edit` changes the item's words under the id it has.

- **One event, for every kind.**
  The spec's `events` holds `edit`, from `open` and `active`, with no `to`: the item's state, owner, links and id stay.
  Its arguments are a `summary`, a `body` and, on a question, the `options` of its response and its `default`, each optional, at least one given.
  The event names its item by its id, as every event of [the item tool](item-tool-declares-events.md) does.
  The spec builds it from primitives: a `set` marked `optional`, which leaves the field as it was where its argument is absent, the argument types `text`, `options` and `letter`, and the effect `options`, the one effect that changes a response's options and default, the default by its argument of the type `letter`.
  `load.ts` refuses a `set` whose argument's type differs from its field's, an `optional` set or an `options` effect on a creating event, an `options` effect with no argument of the type `options`, an argument of the type `letter` on an event without the `options` effect, and more than one on an event.
- **Only the raiser.**
  `by` is the raiser, an agent.
  The person changes no item's words, and no agent edits an item another raised.
- **What the fold does.**
  Each argument given replaces the item's field, by the `set` effect, and the options given replace the response's options, in their order.
  An edit that leaves every field as it was is refused by the rule `payload`, so each accepted `edit` is a change.
  The rule holds for every event that moves its item to no state and whose effects are only `optional` sets, `options` and `keep`, one of the first two at least, read from the spec, so the core compares no verb's name; an event with an effect that acts whatever is given, a `note` or a `link`, is a change of its own and isn't held to it.
  `load.ts` refuses an argument of an event held to the rule that none of those effects reads, which given alone would change nothing.
- **A letter names one option for the item's whole life.**
  An option is its letter and its words, all it's drawn with, so an empty consequence, empty pros and empty cons are none, for the letter check and the no-change check alike.
  An `edit` may add an option under a letter the item never had, take an option away, and put the options in another order.
  An option whose words change takes a letter the item never had, and the fold refuses by the rule `payload` an `edit` that gives a letter the item has had to other words or gives a retired letter again.
- **An option's letter is one of the reference grammar's.**
  An option's letter and a default are each one letter of the spec's `reference.letters`, `A` to `Z`, the letters an answer's `1.B` names, read through `isLetterIn` in `kinds.ts`, never a pattern in the fold.
  The fold refuses by the rule `payload` a raise whose response names another letter, a small one, two letters or a digit, and an `edit` whose options or `default` do, and the tool's result names the letter and the range an option takes.
  So an item has 26 letters for its whole life, held or retired, and an item edited often can run out of them: once every letter is held or retired, an `edit` that changes an option's words has no letter left to give it, and the fold refuses it by the rule `payload` as it refuses any letter reused, retired or outside the range.
  Such an item can still be edited in every way that takes no new letter, its summary, its body, its options' order, an option taken away and its default moved, and a question that needs other options from then on is raised again with `supersedes`.
  The build step refuses a preset whose default response names another letter, by the spec's own `reference.letters`, so no preset's raise is refused for it.
- **The default is a letter of the options the item holds.**
  An `edit` names the default by its `default`, the letter of an option the item holds after it: one of the options it gives, or of those held where it gives none.
  An `edit` whose options leave out the default's letter gives `default` in its place, so the default option's words change as any option's do: a new letter, the old one left out and retired, and `default` naming the new one.
  An `edit` giving `default` alone moves the default among the options held; giving the letter it already is changes nothing, and is refused as every edit that changes nothing is.
  The same default given again is refused only where nothing else in the edit changes the item, and the tool's result says what was wrong as `it leaves #1 as it was`; given beside another change, such as a new summary, it stands with that change.
  One meaning of the same options, `isSameOptions` in `shapes.ts`, each option letter for letter and word for word in the same order, decides both whether an edit changes the options and whether the person's answer to a superseded question goes on to the question that superseded it.
  The `options` effect acts through either of its arguments, the options or the default's letter, so in a model whose event has `options` as its only effect and takes both, neither is required and the default given alone is a change, while an event giving neither is refused as one that changes nothing.
  An `edit` moves only a default the person was already shown: it gives none to a question raised without one, so a question the person saw with no default never becomes one the agent may `assume` for them, and it never takes a default away.
  The fold refuses by the rule `payload` a `default` on an item whose response has none, given alone or beside options, a `default` no option after the edit has, a retired one, one on an item with no options, and options that leave out the default's letter with no `default` given.
  `assume` answers with the response's default, so after an edit with the letter the edit gave.
  The response holds the letters it has retired, `retired`, beside its options, only where it has retired one; the fold alone sets it, and a raise that gives it is refused.
- **A draft answer naming a changed option is refused.**
  An answer that picks a retired letter is refused by the rule `edited`, drawn `edited since` by the setting `labels.refusals.edited`, where a letter the item never had is `no such option`.
  The rule is the fold's and reads the item alone, so it holds for a pick queued before the edit, one typed after it and one pressed on an option drawn before it, with no memory of when a draft's line was written, and the live fold and the log's agree.
  The card draws the reason under the item, as it does [every refusal of the draft's answer](item-renderer-densities.md), and the item's own card shows the option under its letter to pick.
- **An edit in a reassess turn keeps the item.**
  `edit` has the `keep` effect beside its `set` effects, so an item edited in the turn of a `reassess` that covers it is out of `reassessing` and isn't withdrawn at the turn's end, as [the reassess](../open/reassess-holds-items-until-done.md) reads that effect and no verb's name.
- **What the person sees.**
  Every view draws an item from the fold, so the pane and each reply that refers to the item show its words as edited, under the same id and with the controls its state gives.
  A queued answer stays queued where every letter it names is one the edit left as it was.
  An answer naming a retired letter is refused whole, its other letters with it, as one naming a letter the item never had is; the person picks again from the options the card shows.
- **The tool's result and the instructions.**
  An accepted `edit` is in the tool's result as the item's line, as every accepted event is, and a refused one names its rule and, for `payload`, what was wrong: no argument given, the item left as it was, options given to an item with none, a letter outside the reference grammar's, reused or retired, a `default` on an item raised with none, a `default` no option after the edit has, or the default's letter left out with no `default` given.
  The tool's schema types each `set` argument by its field's schema in the spec and each `options` argument as a non-empty list of letters and names, each letter and each default one of the reference grammar's by a pattern built from the spec's `reference.letters`, takes no argument a verb's rule doesn't and no key an option or a response doesn't, and asks an event held to the `payload` rule for at least one argument.
  So the schema refuses nothing the fold accepts, and the fold still refuses what the schema can't say, a letter given twice among them.
  `plugin/spec/fragments/item-tool.md` says when to edit and when to raise again: an `edit` corrects the words of the same question or task, and a `raise` that supersedes replaces it with another; changing the default option's words takes the new letter and `default` naming it, and `default` only moves a default the question was raised with.

Checks:

- unit tests in `plugin/test/unit/items/` for `step` on an `edit`:
  - a summary, a body and the options each changed, alone and together, the id, state, owner and links kept;
  - an edit by an agent that didn't raise the item, by the person, on a closed item, of a task's options, and one that changes nothing, each refused by its rule;
  - an option's words changed under its old letter refused, under a letter the item never had accepted, and a retired letter given again refused;
- unit tests that an edit gives the default: the default option's words under a new letter with `default` naming it, the whole item compared, `default` alone moving it, `assume` after it answering with the new letter, each refusal of a `default` by its rule, and a `default` on a question raised without one refused in both models, with `assume` still refused after it;
- a property test over random runs that an item has a default just where its raise gave one;
- unit tests that a raise and an `edit` naming a letter outside the reference grammar's, `b` among them, are refused by `payload` in the spec's model and the fixture's with other names, that the tool's schema refuses them too, and that the tool's result names the letter;
- unit tests that an answer naming a retired letter is refused by `edited`, one naming a letter the item never had by `option`, and one naming an option the edit left alone accepted;
- a property test over random runs of `raise`, `edit` and answers that no letter of an item ever names two options, and that an answer is accepted only where its letters name options the item holds;
- a property test that the queued marks and the projected items equal the fold of the log with the draft's events after it, over runs that hold an `edit` between a pick and Submit;
- a golden case in `plugin/spec/cases/` of an item edited, a queued pick refused and the pick made again;
- a unit test that an item edited in a reassess turn is open after the turn's end, and one left alone is withdrawn;
- engine tests in `plugin/test/engine/tools.test.tsx` that edit an item and read its line with the same id from the result, and send an edit that reuses a letter and read the refusal;
- a unit test in `plugin/test/unit/protocol/` that the tool's schema holds `edit` and its arguments from the spec, and from the fixture spec with other names.
