---
title: The spec holds the item model as data, its kinds, presets, states, outcomes, events and who may fire them, relations, facets, controls and what's special
state: implemented
implemented-by: items-events-views-build
kind: implementation
part-of: items-events-views
needs: [lists-fit-filter-table, list-moves-fit-transitions, compatibility-code-deleted]
touches: [plugin/spec/kanban.yaml, plugin/spec/kanban.schema.yaml, plugin/spec/kanban.json, plugin/src/protocol/spec.ts, plugin/tools/spec/load.ts, plugin/test/unit/protocol/, plugin/test/fixtures/item-spec.ts, plugin/skills/coding-agent-kanban-turn-responses/scripts/kanban.js, AGENTS.md]
---

# The spec holds the item model as data, its kinds, presets, states, outcomes, events and who may fire them, relations, facets, controls and what's special

`plugin/spec/kanban.yaml` gains an `item` section that names everything the fold, the tool, the grammar, the renderer and the tree read, so a kind or a state is added or renamed there and nowhere else.
The section sits beside the `lists` it replaces until [reply-prose-readers-retired](../open/reply-prose-readers-retired.md) takes those out.

## What the spec names, and what the code knows

The split that keeps names out of the code: the spec names things, and the code knows only a small closed set of primitives they're built from.

| The spec names                        | Built from the primitives the code knows                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kinds, with their states and outcomes | A set of states, a set of outcomes, and what the person's bare words after an id are: a `note` or an `answer`                                                                                                                                                                                                                                                                                                                                                                 |
| Presets                               | Default field values, and what an item must carry: a list, every one of it, or an `any-of`, any one of it; each a relation, a relation's inverse or an item field                                                                                                                                                                                                                                                                                                             |
| Item fields                           | A type: `id`, `kind`, `preset`, `text`, `actor`, `turn`, `state`, `resolution`, `response`, `links`, or the list of its values. The primitives read `kind`, `state`, `resolution`, `links`, `owner`, `raised-by`, `raised-in` and `response` by those names, so the build step refuses fields that lack one of them or give it another type than its own                                                                                                                |
| States, with marks                    | A category, `open` or `closed`; a closed state carries a resolution                                                                                                                                                                                                                                                                                                                                                                                                           |
| Outcomes                              | A payload shape: `none`, `answer` (letters, words or both), `text`, `link` or `item`                                                                                                                                                                                                                                                                                                                                                                                          |
| Actors, and which is the person       | The `user` role, which names the person's class                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Events                                | A scope, one item or the session. Guards: the states it fires from, the roles that may fire it, each with a condition of its own, and a condition on every firing; a condition tests the item's kind, the event's outcome, the actor's class, whether the event gives its argument of type `evidence`, and whether the question has a default. Arguments, each typed: `outcome`, `payload`, `actor`, `items`, `link`, `words` or `evidence`, what the event cites apart from the record it's read from. Effects: create, set or unset a field, add or remove a link, give the item a link to the items an argument names or give those items a link to it, close with an outcome or with the outcome an argument holds, keep words as a note, keep the item through a reassess, watch a link target |
| Roles                                 | `any`, `owner`, `raiser`, `user`, `observer`: a relation between the event's actor and the item                                                                                                                                                                                                                                                                                                                                                                               |
| Relations                             | The target types a link may name, `item`, `entity` or `artefact`, whether it's acyclic, its inverse's label, the state and outcome a link of it closes its target with, and who may add a link of it: the roles one of which the actor must hold on the target item, any actor where it names none                                                                                                                                                                            |
| Derived fields                        | A predicate over an item, its links and their targets, the items that link to it (`linked-from`, by a relation, with the linking item's owner's class and its state's category), the pending events and a turn's status; none reads itself through the others                                                                                                                                                                                                            |
| Facets                                | An item field or derived field, and the order of its values. The labels its values are drawn with are settings, in `plugin/defaults/config.yaml`, which the node that first draws them adds                                                                                                                                                                                                                                                                                  |
| Controls                              | An event with its arguments, fixed, and what the person types for it: a word, the words alone, or a command whose names type it; each is drawn as one line that opens on its emoji                                                                                                                                                                                                                                                                                           |
| What's special                        | A name the renderer or the tree looks up, its reason, and what it reads: the derived field of its name, or the item field its `field` names                                                                                                                                                                                                                                                                                                                                  |

A primitive is added in code, with a test; everything named is added in the spec.

An approval names what it gates in one of three ways, so its preset requires any one of them:

- an `about` link to a typed target, such as the pull requests a merge token unlocks;
- the items it holds up, which its `raise` carries as `frees` and the fold gives a `blocked-by` link to it, as a `raise`'s `supersedes` closes the item it names;
- the refused call's text, the item field `refused`, which [commands-run-where-the-agent-sees](../open/commands-run-where-the-agent-sees.md) records for an action the harness or a classifier refused.

[The item tool](../open/item-tool-declares-events.md) refuses an approval's `raise` that carries none of the three.

No watch rule closes an approval, since an observation never answers a question: a pull request it's `about` shows its status in the approval's status clause, and the pull request's rule resolves only a review.

## The section

The section as `plugin/spec/kanban.yaml` holds it, whose comments say what each key means:

```yaml
item:
  kinds:
    task:
      glyph: ☐
      states: [open, active, closed]
      outcomes: [done, dropped, failed, transferred, superseded, withdrawn]
      words: note # what the person's bare words after its id are
    question:
      glyph: "?"
      states: [open, closed]
      outcomes: [answered, assumed, withdrawn, superseded]
      words: answer
  presets:
    decision:
      kind: question
      glyph: 🧠
      defaults: { owner: user }
    approval:
      kind: question
      glyph: 🔑
      defaults:
        owner: user
        response:
          picks: one
          options: [{ letter: A, name: "Yes" }, { letter: B, name: "No" }]
      requires: { any-of: [about, frees, refused] } # what it gates, as the section above says
    review:
      kind: task
      glyph: 🔍
      defaults: { owner: user }
      requires: [about]
  fields:
    id: id
    kind: kind
    preset: preset
    summary: text
    body: text
    raised-by: actor
    raised-in: turn
    owner: actor
    state: state
    resolution: resolution
    response: response
    urgency: [now, turn-end]
    refused: text
    links: links
  states:
    open: { mark: ○, category: open }
    active: { mark: ◐, category: open }
    closed: { mark: ●, category: closed }
  outcomes:
    done: { payload: none }
    dropped: { payload: none }
    failed: { payload: text }
    transferred: { payload: link }
    superseded: { payload: item }
    answered: { payload: answer }
    assumed: { payload: answer }
    withdrawn: { payload: none }
  actors: [user, agent, external]
  person: user # the class the `user` role names
  events:
    raise:
      from: []
      to: open
      by: [any]
      args: { supersedes: items, frees: items }
      effects:
        - create
        - { link-to: supersedes, rel: supersedes } # the supersedes relation closes each as superseded
        - { link-from: frees, rel: blocked-by } # each item its `frees` names gets a `blocked-by` link to the new item
    start: { from: [open], to: active, by: [owner] }
    pause:
      from: [active]
      to: open
      by: [{ role: owner, when: { actor: [agent] } }]
    assign:
      from: [open, active]
      to: open
      by: [owner, raiser, user]
      args: { owner: actor }
      effects: [{ set: owner }]
    resolve:
      from: [open, active]
      to: closed
      by:
        - { role: owner, when: { actor: [agent] } }
        - { role: user, when: { outcome: [done, dropped, answered] } }
        - { role: observer, when: { kind: [task] } } # an observation never answers a question
        - role: raiser
          when: { kind: [task], outcome: [done], evidence: true } # evidence: the event gives `cites`
      when: { outcome: [done, dropped, failed, transferred, answered] }
      args:
        outcome: outcome
        payload: payload
        words: words
        cites: evidence # what it cites: a command's output record, or the actor's own check of the state
      effects: [{ close-with: outcome }, note] # note: the words after its word, if any; a question's answer is letters, words or both
    assume:
      from: [open]
      to: closed
      by: [{ role: raiser, when: { actor: [agent] } }]
      when: { kind: [question], has-default: true }
      effects: [{ close: assumed }]
    withdraw:
      from: [open, active]
      to: closed
      by:
        - { role: raiser, when: { actor: [agent] } }
        - { role: user, when: { kind: [question] } }
      args: { words: words }
      effects: [{ close: withdrawn }, note]
    reopen:
      from: [closed]
      to: open
      by: [user, { role: owner, when: { actor: [agent], kind: [task] } }]
      effects: [{ unset: resolution }]
    link:
      from: [open, active]
      by:
        - { role: raiser, when: { actor: [agent] } }
        - { role: owner, when: { actor: [agent] } }
      args: { link: link }
      effects: [link]
    note:
      from: [open, active]
      by:
        - { role: any, when: { actor: [agent, external] } }
        - user # a line that asks a question notes a question; the person's other words on one answer it
      args: { words: words }
      effects: [note] # the same effect carries the words of a resolve, a withdraw or a keep
    keep:
      from: [open, active]
      by: [{ role: raiser, when: { actor: [agent] } }]
      args: { words: words }
      effects: [keep, note] # note: the item's progress, if any
    reassess:
      scope: session
      by: [user]
      covers: { category: open, raised-by: agent, watched: false }
    observe:
      from: [open, active]
      by: [observer]
      effects: [watch]
  relations:
    blocked-by:
      to: [item, entity, artefact]
      acyclic: true
      inverse: frees
    supersedes:
      to: [item]
      acyclic: true
      by: [raiser, user]
      closes: { state: closed, outcome: superseded }
    about:
      to: [entity, artefact]
  derived:
    blocked: { category: open, any-link: blocked-by, target: open }
    ready: { state: open, blocked: false }
    new: { raised-in: latest-turn }
    stale: { owner: external, watch: silent }
    watched: { watch: any } # an observer's watch rule may close it
    queued: { pending-event: accepted } # the draft's text holds an event for it
    reassessing: { covered-by: reassess, turn: running, unless: keep }
    blocks-agent: # an open item that an open item an agent owns is blocked by
      category: open
      linked-from: { rel: blocked-by, owner: agent, category: open }
  facets:
    owner: { of: owner, by: class, values: [user, agent, external] }
    state: { of: state }
    kind: { of: kind }
    preset: { of: preset }
    turn: { of: raised-in, order: newest-first }
    urgency: { of: urgency }
    blocked: { of: blocked }
    queued: { of: queued }
  controls:
    done: { event: resolve, args: { outcome: done }, word: done }
    skip: { event: resolve, args: { outcome: dropped }, word: skip }
    start: { event: start, word: start }
    withdraw: { event: withdraw, word: withdraw }
    hand-over: { event: assign, args: { owner: agent }, word: to agent }
    reopen: { event: reopen, word: reopen }
    note: { event: note, form: words, when: { kind: [task] } } # typed as `12: words`, with no word of its own; drawn on the kinds its `when` names
    reassess: { event: reassess, command: reassess } # typed as the command, by its names; the event's scope is the session, so it's drawn once, in the footer
  special:
    options:
      field: response # it reads the item's response; the other two read the derived field of their name
      reason: each option of a question is a target of its own, so its resolve draws one control per option
    blocks-agent:
      reason: an item that blocks the agent costs the most to leave, so it sorts first in its node
    reassessing:
      reason: an item a pending reassess covers needs no action until it completes, so it has no controls and sits under one node ahead of the person's order
```

Every transition the person may fire has one control, as [list-moves-fit-transitions](list-moves-fit-transitions.md) finds the transcripts need:

- **Who the person is.**
  The person fires a transition through the `user` or `any` role, as the item's owner, or as its raiser, since `raise` lets any actor raise an item; never as an observer.
  A transition is an event, by the outcome it closes the item with where the outcome is its argument: `resolve as done` and `resolve as dropped` are two.
- **`start`** has a control of its own, which [commands-run-where-the-agent-sees](../open/commands-run-where-the-agent-sees.md) makes a command's run control.
- **`withdraw`** is the raiser's, when an agent, on any item, and the user's on a question, with a control there; the person drops a task with `skip`.
- **`pause`, `link`, `keep` and `assume`** are an agent's alone, so none has a control.
- **`assign`** is one transition, whatever owner it names, so it has one control, `hand-over`.
- **A task the person started returns to open only by handing it over**, since `pause` is an agent's: the person's `assign` moves it to open.
- **A task closes as `transferred` or `failed` on the person's word in two events**: its raiser, an agent, assigns it to itself, then resolves it as its owner.
- **A question's answer** is drawn by `special.options`, one control per option, which the one-control count leaves aside.
  A control in `controls` may sit beside the options where it gives an answer of its own, fixed, as its payload or its words: Grant and Run it yourself in [commands-run-where-the-agent-sees](../open/commands-run-where-the-agent-sees.md) are such controls, Run it yourself a `resolve` as `answered` with the words `ran it myself`.
  A control on the answer that gives neither repeats an option, and the build step refuses it.
- **The raiser's `resolve`** is a task's, as `done` alone, and only where the event gives `cites`, its argument of type `evidence`: the output record of the command it ran, or its own check of the state.
  The `evidence` condition holds exactly where that argument is given, so a resolve that cites nothing is refused by the guard, and the tool call the event is read from is never the evidence.
  Decision afc43b98.Decide.1.A supersedes misfit 4 of [the report](../../../reports/2026-11-27-list-moves-fit-transitions.md) on this; the report stands as written.
- **An observer resolves a task alone**, since an observation never answers a question.
  An `AskUserQuestion`'s answer, which [harness-observations-as-events](harness-observations-as-events.md) records as a question raised and resolved in one, is the person's own text, so its `resolve` is the user's, citing the record, and open question 11 in [the end state](../open/items-events-views.md) needs no observer on a question.
- **The person's bare words after an id** are a note on a task and an answer on a question, as each kind's `words` says; the person may `note` any kind, a line that asks a question noting a question, and a control is drawn on the kinds its `when` names, the `note` control's on a task alone, so its words never meet a question's.
  `note` fires from `open` and `active`, so a closed item offers the person `reopen` alone, as [item-renderer-densities](item-renderer-densities.md) holds.
- **Each `special` entry reads what its name or its `field` says**: `options` reads the item's `response`; `blocks-agent` reads the derived field of its name, an open item that an open item an agent owns is `blocked-by`, by the `linked-from` primitive; and `reassessing` reads the derived field of its name.
- **`reassess`** is typed as the command of its name, so its control has no word of its own and shares none with a command.

## The transition table

The `events` above are this table, which [list-moves-fit-transitions](list-moves-fit-transitions.md) tests:

| Verb       | From → to                 | Who may fire it                                                                                                         | Notes                                                                                                                                                                                                                                                                                                                                                                             |
| ---------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `raise`    | nothing → open            | any actor                                                                                                               | May carry `supersedes`, which closes the older item as `superseded` where the actor is that item's raiser or the user, and is refused as `role`, naming the item, where not; and `frees`, the items it holds up, each of which the fold gives a `blocked-by` link to it                                                                                                           |
| `start`    | open → active             | owner                                                                                                                   | Only a kind with an `active` state, so tasks; the person's has a control, a command's run control where the item has a command                                                                                                                                                                                                                                                   |
| `pause`    | active → open             | the owner, when an agent                                                                                                | The same kinds; the person never pauses, so it has no control                                                                                                                                                                                                                                                                                                                    |
| `assign`   | open or active → open     | owner, raiser, user                                                                                                     | Sets `owner`                                                                                                                                                                                                                                                                                                                                                                      |
| `resolve`  | open or active → closed   | the owner, when an agent; the user, as `done`, `dropped` or `answered`; an observer through a watch, on a task; the raiser, on a task, as `done`, giving `cites` | Carries one of the kind's outcomes and its payload, the words after its word as a note, so `done: rotated it` is one event, and `cites`, what it cites; a question's answer is its letters, words or both, whatever its `picks`. The raiser's `cites` is the bash output's record or its own check of the state, so a task whose command has run, or whose target is already in place, closes without the person writing `done`. `superseded`, `withdrawn` and `assumed` are other events' outcomes, never a resolve's |
| `assume`   | open → closed (`assumed`) | the raiser, when an agent, only when the question has a `default`                                                       | The agent goes on with the default; the person may reopen                                                                                                                                                                                                                                                                                                                         |
| `withdraw` | open or active → closed   | the raiser, when an agent; the user, on a question                                                                      | Outcome `withdrawn`, which a task's outcomes hold as a question's do, since a reassess withdraws tasks too; the person drops a task with `skip`, and withdraws a question with a control of its own                                                                                                                                                                                |
| `reopen`   | closed → open             | user on anything; an agent on tasks it owns                                                                             | An agent never reopens a question the person answered; it raises another                                                                                                                                                                                                                                                                                                          |
| `link`     | no state change           | the raiser or the owner, when an agent                                                                                  | Adds or takes off a link of any relation, the one its argument names; taking off a link of a relation that closes its target is refused, as it can't open the target again                                                                                                                                                                                                        |
| `note`     | no state change           | an agent or an external actor; the user, on any kind                                                                    | From open or active; words kept on the item; rests on open question 6 in [the end state](../open/items-events-views.md); the words a `resolve`, a `withdraw` or a `keep` carries are kept the same way                                                                                                                                                                                                         |
| `keep`     | no state change           | the raiser, when an agent                                                                                               | In a reassess turn, takes the item out of `reassessing`, so the turn's end doesn't withdraw it; the item's progress rides on it as a note, so a restatement with a new body is one event                                                                                                                                                                                          |
| `reassess` | none, of itself           | user                                                                                                                    | About the session, not one item; it covers the items an agent raised that aren't closed and that no watch will close (open question 20 in [the end state](../open/items-events-views.md)); what it does to them is [reassess-holds-items-until-done](../open/reassess-holds-items-until-done.md)'s                                                                                                |
| `observe`  | no state change by itself | the harness, the plugin's poll, or a peer agent's report                                                                | Records a link target's status; a watch rule may turn it into `resolve`                                                                                                                                                                                                                                                                                                          |

## What the build step holds the section to

Its JSON Schema refuses a section where an event names a role, a condition test, an argument type or an effect outside the primitives, or is about the session and fires from a state; a control is typed by none or more than one of a word, its words alone and a command; or a `special` entry has no `reason`, or there's a fourth.

Beyond its schema, `spec-build` refuses a section where:

- a kind names a state or an outcome the section doesn't define, or an outcome belongs to no kind;
- the fields lack one the primitives read by name, or give it another type than its own;
- a state of a kind is reachable by no event, or a closed state has no event into it;
- a preset names no kind, sets a field the item doesn't have, or sets one to what isn't a value of its type: an actor, a kind, a state or a preset the section names, text, a response whose options are each a letter and a name, or one of a list's values;
- a preset's `requires`, or an entry of its `any-of`, names no relation, no relation's inverse and no item field;
- the person isn't one of the actors;
- an event's `link-from` or `link-to` names an argument of items the event doesn't take, or a relation whose targets don't include an item, or its `link-from`, whose links no link check sees, names a relation that closes its target or says who may link by it;
- an event names a state, a kind, an outcome, an actor, a field or an argument the section doesn't define, sets a field from an argument it doesn't take, or sets the field of type `links`, which only a link effect adds;
- an event's condition asks for evidence and the event takes no argument of type `evidence`;
- an event closes an item with an outcome the section doesn't define or the item's kind doesn't hold, closes with an argument that isn't an outcome, closes it into no closed state, or moves it into a closed state without closing it;
- a relation closes its target into what's no closed state every kind holds, or with an outcome a kind doesn't hold, or says who may link by it, by the roles an actor holds on the target, while it takes no item target;
- a kind's `words` decide no one event the person's bare words about its item could be: an answer with no one event and outcome that answer it, or a note with no one control of words whose event fires on it;
- a derived field, or an event's `covers`, names a state, an actor, a relation, an event or a derived field the section doesn't define, or a derived field reads itself through the others;
- a control names no event, gives an argument the event doesn't take or a value outside the argument's type, is typed as a command the spec doesn't define, shares its word, its words alone or its command with another control or its word with a command, or is typed as words alone where the person may fire its event on a kind whose words are an answer;
- a transition the person may fire has no control, or has two, a question's options aside, which `special.options` covers; or a control fires a question's answer with no answer of its own, or a transition the person may not fire;
- a facet names no item field and no derived field, or orders a value its field doesn't hold;
- a `special` entry reads no derived field of its name and names no item field, or names one that isn't an item field.

**Refactored as it goes:** the build step's consistency rules in `plugin/tools/spec/load.ts` are one function per section of the spec, each with its own test, so the `item` section's rules join as one more and the `lists` section's leave as one.

Checks:

- the build step's tests in `plugin/test/unit/protocol/` refuse each of those, one fixture each, and compile a control that answers a question with words of its own;
- a test of the guards, `mayFire` in `plugin/tools/spec/load.ts`, that lets the raiser's `done` on a task through where it gives `cites` and refuses it where it doesn't, lets an observer resolve a task and no question, and lets the person fire `reopen` alone on a closed item;
- the generated module and the JSON copy are up to date, as `checks.spec` holds them;
- the fixture spec [the end state](../open/items-events-views.md)'s check compiles, with other names and a kind and a state added, passes the build step;
- `AGENTS.md`'s line on what the spec holds names the `item` section.
