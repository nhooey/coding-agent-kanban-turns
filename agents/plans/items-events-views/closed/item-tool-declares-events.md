---
title: The agent declares items and their changes through one tool, which checks each event against the transition table and gives back the ids
state: implemented
implemented-by: items-events-views-build
kind: implementation
part-of: items-events-views
needs: [item-event-reducer, task-list-matches-pending, hooks-split-by-concern, item-renderer-densities, harness-observations-as-events]
touches: [plugin/hooks/, plugin/cli/neutral.ts, plugin/src/protocol/item-tool.ts, plugin/src/protocol/item-model.ts, plugin/src/protocol/primitives.ts, plugin/src/protocol/tool-names.ts, plugin/src/protocol/tools.ts, plugin/src/protocol/instructions.ts, plugin/src/protocol/prose.ts, plugin/src/protocol/rules.ts, plugin/src/protocol/targets.ts, plugin/src/protocol/spec.ts, plugin/src/protocol/fragments.ts, plugin/src/harness/claude-code.ts, plugin/src/harness/observations.ts, plugin/src/harness/turns.ts, plugin/src/harness/instructed.ts, plugin/src/harness/lint-note.ts, plugin/src/items/actors.ts, plugin/src/items/board.ts, plugin/src/items/derived.ts, plugin/src/items/shapes.ts, plugin/src/items/predicates.ts, plugin/src/items/fold.ts, plugin/src/views/item-tool.ts, plugin/src/views/render.ts, plugin/src/views/tools.ts, plugin/types/index.d.ts, plugin/spec/kanban.yaml, plugin/spec/kanban.schema.yaml, plugin/spec/kanban.json, plugin/spec/fragments/item-tool.md, plugin/spec/cases/, plugin/skills/, plugin/tools/spec/load.ts, plugin/tools/skill/render.ts, plugin/defaults/config.yaml, plugin/test/fixtures/, plugin/test/unit/hooks.test.ts, plugin/test/unit/cli/, plugin/test/unit/config/, plugin/test/unit/protocol/, plugin/test/unit/harness/, plugin/test/unit/items/, plugin/test/unit/views/, plugin/test/engine/tools.test.tsx, plugin/test/engine/item-renderer.test.tsx, plugin/test/engine/pane.test.tsx, README.md, AGENTS.md]
---

# The agent declares items and their changes through one tool, which checks each event against the transition table and gives back the ids

- **One tool.**
  The plugin registers the item tool, `kanban_item`, beside its other tools; the spec names it and the actor its events are by, `agent:main`.
  The build step refuses a name another of the plugin's tools takes, one the engine can't register, and an actor that may fire no verb.
  A call takes a list of events in order, each `{verb, item, args}`: a `raise` carries the kind, an optional preset, the summary, the body, the owner, a question's `response`, the urgency, the links, what it supersedes and what it `frees`, the items it holds up, which the fold gives a `blocked-by` link to it.
- **The schema comes from the spec.**
  The tool's input schema is built from the item model: one shape per verb the actor may fire, under `$defs`, each naming its item where it's on one and requiring the arguments its effects need, and a raise's fields by their types, its kind and owner described as needed unless its preset gives them.
  A verb, a kind, a preset or an argument added to the spec is in the schema with no code changed.
  The shapes describe and constrain nothing: the list takes any entry, so one bad entry is refused alone and never the whole call.
  The tool's description names the verbs the actor may fire, and those of them that name no item, from the same model.
- **Checked when written.**
  The tool folds the transcript's log, then steps each event of the call through [the fold](item-event-reducer.md)'s `step`, as `agent:main`, in the running turn, citing the call's id.
  The tool and the adapter read a call by one reader, which passes over the engine's envelope keys, `tool`, `tool_use_id`, `agentId` and `requestMeta`, at the input's top level, so the tool's answer and the log's events agree for every input the hook is handed as the model sent it.
  The reader refuses an entry of no event's shape as `payload`, and an input holding any other key besides `events`, or an `events` that is no list, whole, in a result that is no error; the fold judges every other entry.
  An event the fold refuses changes nothing, and the result says which rule refused it and what in the event was wrong, so the agent corrects the call and nothing is linted after the fact.
  The events before and after a refused one stand, and a call some of whose events are refused is no error.
  The tool's verdict on every event is `step`'s: the tool has no rule of its own.
  The fold looks a verb, an argument, a relation, a field and a preset up by the model's own keys, so an input naming `constructor` is refused rather than read through a prototype.
- **An open item owned outside the session is watched.**
  The item model's invariant `unwatched`, in the spec's `item.invariants`: an item whose category is open and whose owner is `external` always has a link to a target a watch rule acts through, since a report alone closes it.
  A link whose target only unblocks the item counts.
  `brokenBy` in `src/items/predicates.ts` reads every invariant, comparing no verb's name, on the item as the event leaves it; the fold checks it last, after every other rule, so the other refusals keep their order, and refuses an event that breaks it as `unwatched`: a raise with no such link, an `assign` to an external owner of an item with none, and taking off the last one alike.
  Every item is held to it from a log's first event, so a log written without the invariant refolds with such a raise refused and the later ids shifted.
  A card draws no control whose event would break it.
- **Calls answered before their results are written.**
  The tool keeps the running turn's calls it answered, each with the events it stepped, and steps the next call onto those the turns hold no result for, an error's included; a call of an ended turn is dropped, so once its turn ends a call whose result is an error, or never written, leaves nothing behind.
  A call is answered inside the one update that keeps it, and replaces a kept call of its id.
  The engine's types give a registered tool no flag to run its calls together (`isConcurrencySafe` is on `tool.list`'s entries alone: "a call may run beside other such calls, even while one of them waits on its permission prompt"), so its calls are taken to run one at a time.
  The ids the tool gives match the log's where the calls' results lie in the transcript in the order the calls were answered and the read holds every entry of the running turn the log will, as the limits below say.
  The kept calls are pruned by a read of the transcript taken before the update, so a read older than the running turn's prompt record keeps none of the turn's calls.
- **The result.**
  Plain text, opening on a line counting what the call did, `1 item, 1 refused`, which the call's row shows: then each item an accepted event acted on, once, at line density, with its id, as [the renderer](item-renderer-densities.md) writes a line as text, then each refusal by its place in the call, its verb, its item and why, in the settings' words, with what was wrong: the item's state for `state`, the conditions for `condition`, the arguments missing or not the verb's for `payload`, and the item a link or a superseding names.
  A transcript read without the plugin shows the items there.
- **A call with no events gives the board:** how many items are open, then every item that isn't closed, at line density, grouped by its owner's class, which is how the agent reads the ids back after a compaction.
  After a compaction the plugin also gives the conversation it opened the board, after a line saying why, since the log is read from the file and the model's context doesn't hold it, in the context of the first prompt submitted between turns that enters the conversation.
  A prompt submitted while a turn runs carries that turn's id and reaches the model in the turn or after it, so it leaves the board owed: a board worked out then could arrive after the agent's own later results.
  Once per conversation: the conversation is marked once the board is worked out, a board or none where no item is open, and a record of it whose prompt context carries the board marks it too, as after a resume; a board that can't be worked out, before the settings are read or where the read fails, leaves it owed while the instructions still go; a refused prompt leaves it owed; and nothing is given in a conversation `/clear` opened.
  The board is worked out only for a prompt whose event carries no turn's id, so it folds every turn's end into the log and steps no call kept, as the next turn's first call finds them, whatever the pane's Submit, which can lag, says.
  Each hook reads and parses the transcript once, for the instructions, the board and the turns.
- **A subagent's call** is denied, so it reads as an error and declares nothing: a subagent's report is an observation.
  A call while no turn runs, as in a headless session or an SDK session whose prompts open none, is denied with the settings' `item-tool.no-turn`, since the log is read by turn.
- **The adapter.**
  The Claude Code adapter reads each call of the tool into its turn's `events` through the tool's own reader, at the call's first result in the session's own records, where that first result isn't an error, in the turn that result lies in, each `by: agent:main` and `evidence` the call's id.
  A record's events, its observations' and its calls' alike, lie in the order of its blocks.
  A result written twice is read once; a sidechain's calls and results are left out (open question 12 in [the end state](../open/items-events-views.md)).
  A turn also names, as `answeredCalls`, each item tool call whose first result it holds, an error's included, which the tool reads to step a kept call no more.
- **The limits.**
  The fold judges a call on the log as it lies when the result is written, and the tool on the transcript as it read it: an entry of the running turn the read lacks, such as a status read, the running turn's prompt record not yet written, or a question's answer the transcript doesn't hold yet, can change a verdict or an id between the tool's answer and the log's.
  A message that calls `AskUserQuestion` and then raises through the tool is the case to watch: where the question's result isn't written when the tool reads, the tool gives the raise #N and the log, in block order, gives the question #N and the raise #N+1.
  Whether the engine writes a result before the next call's hook runs is to be checked in a live session; if the case is reachable, the fix is to deny the item tool's call while the running turn holds a question the read has no answer for.
  The same live session checks what the types leave open about the call's input, each of which could make the tool's answer and the log's events differ: whose `tool_use_id` or `agentId` the hook's event holds when the model's input names one; whether another hook's rewrite of the events reaches the transcript; whether `consent`, which `$.tool.call` reserves, reaches the event; and whether a non-finite number, such as `1e400`, survives the transcript.
  Until [reply-refers-to-items](../open/reply-refers-to-items.md), the reply's lists number their items from 1 each turn while the tool's ids run through the session, so a typed `1.B` or `1 done` is read against the log's item #1, which may not be the item the reply listed first.
  The integration branch isn't merged or offered as the plugin while this stands.
  The board a compaction owes arrives with the next prompt submitted between turns, so the rest of a turn a compaction cut into rests on the instructions, which tell the agent to call the tool with no events after a compaction.
- **The instructions.**
  `plugin/spec/fragments/item-tool.md`, in `INSTRUCTION_FRAGMENTS`, teaches the tool from the spec's names: when to raise, that an item is raised once and changed by later events, that the id in the result is what the reply and the person refer to, what the result opens on, and what each refusal means.
  The agent raises its own turn-level tasks through the tool, where the model has the task tools and where it doesn't, and the harness's task list stands for none of them, as [task-list-matches-pending](../../../reports/2026-11-27-task-list-matches-pending.md) found.
  The CLI's `item` subcommand, and the skill's teaching of it, are [derived-skill-follows-items](../open/derived-skill-follows-items.md)'s.
- **`kanban_options` stays** registered and read until [reply-prose-readers-retired](../open/reply-prose-readers-retired.md).

Checks:

- unit tests in `plugin/test/unit/protocol/` for the schema built from the spec, and from the fixture spec with other names, held by a strict JSON Schema validator, an accepted event fitting its verb's shape, the reader's whole-input refusals, and the description's verbs written out;
- unit tests in `plugin/test/unit/items/` for the invariant: a raise, an `assign` to an external owner with and without a watched link, taking off one of two watched links and the last, an item that stops being open, and a property that no accepted sequence by the tool's actor leaves an open external item unwatched; and for inputs naming a prototype's keys, refused and never thrown on;
- a golden case, `fold-unwatched-external-item`, holding each of the invariant's refusals;
- unit tests in `plugin/test/unit/harness/` for the adapter: a call's events in order, two calls in one message, results in another order or a later turn, an errored call left out and named answered, a result written twice read once, a sidechain's result left out, and a record's events in block order;
- unit tests in `plugin/test/unit/views/` for the answer: the count line, each refusal's detail, the whole-input refusals, a subagent's and a no-turn call denied, statuses read live, a kept call with an errored result stepped no more, an ended turn's calls dropped, a call of a repeated id stepped once, an input holding an envelope key read alike by the tool and the adapter, and properties that the answers from kept calls equal those the adapter gives from the transcript's records with the results written in order, envelope keys and other keys among the inputs, that only the running turn's calls are kept, and that the board's count is the items listed under their owners' classes;
- unit tests in `plugin/test/unit/views/` for the board after a compaction: between turns it equals what the next turn's call with no events gives, after a `reassess` turn and with a call kept;
- a unit test in `plugin/test/unit/protocol/` that the build step refuses a placeholder that fills with no words;
- a unit test in `plugin/test/unit/hooks.test.ts` that the answer is worked out inside the update of the kept calls;
- engine tests in `plugin/test/engine/tools.test.tsx` that raise an item and read its id from the result, send an illegal event and read the refusal in a result that is no error, raise an `external` item with no watch and read that refusal, answer three calls at once and read three ids, call with no events and read the board, deny a subagent's call, deny a call with unusable settings or an unreadable transcript, give #1 again after a call whose result is an error, add the board to the first prompt after a compaction, once, again after a refused prompt, and not where no item is open or after a `/clear`, leave it owed past a prompt submitted while a turn runs, step no kept call into it while the pane's Submit still says a turn runs, and give the instructions without it where the settings can't be used, then the board with a prompt once they can;
- unit tests in `plugin/test/unit/harness/` for when the board is owed, a record that carries it already, when a hook marks the conversation, and where a prompt's context holds it;
- a property test that the tool's verdict on an event equals `step`'s.
