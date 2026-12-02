import { describe, test } from "node:test";
import { expect } from "expect";
import { readFileSync, readdirSync } from "node:fs";

import { SPEC } from "../../../src/protocol/spec.ts";
import { mayFire } from "../../../src/protocol/item-model.ts";
import { FRAGMENTS_DIR, SCHEMA_FILE, SPEC_FILE, compiled } from "../../../tools/spec/load.ts";
import { RENAMED_ACTOR, RENAMED_ITEM, specTextWith } from "../../fixtures/item-spec.ts";
import type { ItemShape } from "../../../types/index.d.ts";

const read = (path: string): string =>
  readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");

const schemaText = read(SCHEMA_FILE);

/** The committed fragments' text, by name, as the build step reads them. */
const fragments: Readonly<Record<string, string>> = Object.fromEntries(
  readdirSync(new URL(`../../../${FRAGMENTS_DIR}`, import.meta.url))
    .filter((file) => file.endsWith(".md"))
    .toSorted()
    .map((file) => [file.slice(0, -".md".length), read(`${FRAGMENTS_DIR}/${file}`)]),
);

/** The problems the build step refuses the spec with `item` as its item section, and the item tool's events by `actor`; none when it compiles. */
const problemsWith = (item: unknown, actor?: string): readonly string[] => {
  const result = compiled(specTextWith(item, actor), schemaText, fragments);

  return "problems" in result ? result.problems : [];
};

/** A problem the build step names the spec in. */
const inSpec = (problem: string): string => `${SPEC_FILE}: ${problem}`;

const item = SPEC.item;
const { task, question } = item.kinds;
const { resolve, withdraw, raise } = item.events;

describe("the build step's item section", () => {
  test("compiles the spec's own", () => {
    expect(problemsWith(item)).toEqual([]);
  });

  test("compiles the fixture with other names, a kind and a state added, the item tool's events by an actor of its classes", () => {
    expect(problemsWith(RENAMED_ITEM, RENAMED_ACTOR)).toEqual([]);
    expect(problemsWith(RENAMED_ITEM)).toEqual([
      inSpec(`the item tool's actor, ${SPEC["item-tool"].actor}, is of no actor class the item model names`),
    ]);
  });

  test("says who may supersede an item: the roles an actor must hold on a superseding link's target, its raiser and the user", () => {
    expect([item.relations.supersedes.by, RENAMED_ITEM.relations.replaces.by]).toEqual([
      ["raiser", "user"],
      ["raiser", "user"],
    ]);
  });

  test("refuses a link-from by a relation that closes its target or says who may link by it, whose checks only an event's own links get", () => {
    expect(
      problemsWith({
        ...item,
        events: { ...item.events, raise: { ...raise, effects: [...raise.effects, { "link-from": "frees", rel: "supersedes" }] } },
      }),
    ).toEqual([
      inSpec(
        "the event raise's link-from links by supersedes, which closes its target or says who may link by it: only an event's own links are checked for those",
      ),
    ]);
  });

  test("refuses a kind whose words decide no one event: an answer with no outcome of an answer, or a note with no control of words", () => {
    const { note: _note, ...controls } = item.controls;

    expect(problemsWith({ ...item, kinds: { ...item.kinds, task: { ...task, words: "answer" } } })).toContain(
      inSpec("the kind task's words, answer, decide no one event that the person's words about a task could be"),
    );
    expect(problemsWith({ ...item, controls })).toContain(
      inSpec("the kind task's words, note, decide no one event that the person's words about a task could be"),
    );
  });

  test("refuses a set or an unset of a field the fold keeps itself, but the set of the owner and the unset of the resolution", () => {
    const { assign, reopen } = item.events;
    const setting = (field: string) =>
      problemsWith({
        ...item,
        events: { ...item.events, assign: { ...assign, args: { ...assign.args, [field]: "actor" }, effects: [{ set: field }] } },
      });
    const unsetting = (field: string) =>
      problemsWith({ ...item, events: { ...item.events, reopen: { ...reopen, effects: [...reopen.effects, { unset: field }] } } });

    expect(["raised-by", "kind", "preset", "id", "state"].map((field) => setting(field).filter((each) => each.includes("keeps itself")))).toEqual(
      ["raised-by", "kind", "preset", "id", "state"].map((field) => [
        inSpec(`the event assign sets ${field}, a field the fold keeps itself: of those, an event sets only owner`),
      ]),
    );
    expect(["links", "owner", "kind", "raised-in"].map((field) => unsetting(field))).toEqual(
      ["links", "owner", "kind", "raised-in"].map((field) => [
        inSpec(`the event reopen unsets ${field}, a field the fold keeps itself: of those, an event unsets only resolution`),
      ]),
    );
    expect([problemsWith(item), problemsWith(RENAMED_ITEM, RENAMED_ACTOR)]).toEqual([[], []]);
  });

  test("judges the person's words for the person: an outcome of an answer only an agent may give leaves one meaning", () => {
    const { resolve: rule } = item.events;
    const confirmed = {
      ...item,
      kinds: { ...item.kinds, question: { ...question, outcomes: [...question.outcomes, "confirmed"] } },
      outcomes: { ...item.outcomes, confirmed: { payload: "answer" } },
      events: {
        ...item.events,
        resolve: { ...rule, when: { outcome: [...(rule.when?.outcome ?? []), "confirmed"] } },
      },
    };

    expect(problemsWith(confirmed)).toEqual([]);
  });

  test("refuses a question the person's words can't answer, where only an agent may answer it", () => {
    const { resolve: rule } = item.events;

    expect(
      problemsWith({
        ...item,
        events: {
          ...item.events,
          resolve: {
            ...rule,
            by: rule.by.map((entry) =>
              typeof entry !== "string" && entry.role === "user" ? { role: "user", when: { outcome: ["done", "dropped"] } } : entry,
            ),
          },
        },
      }),
    ).toContain(inSpec("the kind question's words, answer, decide no one event that the person's words about a question could be"));
  });

  test("refuses a question the person's words answer two ways", () => {
    const { resolve: rule } = item.events;

    expect(
      problemsWith({
        ...item,
        kinds: { ...item.kinds, question: { ...question, outcomes: [...question.outcomes, "confirmed"] } },
        outcomes: { ...item.outcomes, confirmed: { payload: "answer" } },
        events: {
          ...item.events,
          resolve: {
            ...rule,
            when: { outcome: [...(rule.when?.outcome ?? []), "confirmed"] },
            by: rule.by.map((entry) =>
              typeof entry !== "string" && entry.role === "user"
                ? { role: "user", when: { outcome: [...(entry.when?.outcome ?? []), "confirmed"] } }
                : entry,
            ),
          },
        },
      }),
    ).toContain(inSpec("the kind question's words, answer, decide no one event that the person's words about a question could be"));
  });

  test("refuses an event that sets the item's links field, which only a link effect adds, past its checks", () => {
    const { assign } = item.events;

    expect(
      problemsWith({
        ...item,
        events: { ...item.events, assign: { ...assign, args: { ...assign.args, links: "link" }, effects: [{ set: "links" }] } },
      }),
    ).toContain(inSpec("the event assign sets links, the item's links, which only a link effect adds, so that each passes its checks"));
  });

  test("refuses a relation's roles where it names a role the model lacks, or where the relation takes no item, whose roles they'd be", () => {
    const { about, supersedes } = item.relations;

    expect(
      problemsWith({ ...item, relations: { ...item.relations, supersedes: { ...supersedes, by: ["boss"] } } }),
    ).toContain(inSpec("/item/relations/supersedes/by/0 must be equal to one of the allowed values"));
    expect(problemsWith({ ...item, relations: { ...item.relations, about: { ...about, by: ["raiser"] } } })).toEqual([
      inSpec("the relation about says who may link by it, yet takes no item, on which an actor holds a role"),
    ]);
  });

  test("refuses a relation's released label where no unblocking status acts through the relation, so no link of it is released", () => {
    const { about } = item.relations;

    expect(item.relations["blocked-by"].released).toBe("after");
    expect(problemsWith({ ...item, relations: { ...item.relations, about: { ...about, released: "after" } } })).toEqual([
      inSpec(
        "the relation about names the released label after, yet no derived field reads a target's category through it, so no status unblocks a link of it",
      ),
    ]);
  });

  test("refuses a relation's released label where no target type the relation takes has a status that unblocks with a warning, so no link of it is released", () => {
    const targets: ItemShape["targets"] = item.targets;
    const quiet = Object.fromEntries(
      Object.entries(targets).map(([name, type]) => [
        name,
        type.statuses === undefined
          ? type
          : {
              ...type,
              statuses: Object.fromEntries(
                Object.entries(type.statuses).map(([status, rule]) => [
                  status,
                  rule.unblocks === true ? (({ warns: _, ...quieted }) => quieted)(rule) : rule,
                ]),
              ),
            },
      ]),
    );

    expect(problemsWith({ ...item, targets: quiet })).toEqual([
      inSpec(
        "the relation blocked-by names the released label after, yet no target type it takes has a status that unblocks with a warning, so no link of it is released",
      ),
    ]);
  });

  test("refuses a relation's released label that is a relation's own name or an inverse", () => {
    const blockedBy = item.relations["blocked-by"];

    expect(problemsWith({ ...item, relations: { ...item.relations, "blocked-by": { ...blockedBy, released: "blocked-by" } } })).toEqual([
      inSpec("the relation blocked-by names the released label blocked-by, which is a relation's name or an inverse already"),
    ]);
    expect(problemsWith({ ...item, relations: { ...item.relations, "blocked-by": { ...blockedBy, released: "frees" } } })).toEqual([
      inSpec("the relation blocked-by names the released label frees, which is a relation's name or an inverse already"),
    ]);
  });

  test("refuses a kind naming a state or an outcome the section doesn't define", () => {
    expect(
      problemsWith({ ...item, kinds: { ...item.kinds, task: { ...task, states: [...task.states, "parked"] } } }),
    ).toEqual([inSpec("the kind task names the state parked, which the item section doesn't define")]);
    expect(
      problemsWith({
        ...item,
        kinds: { ...item.kinds, task: { ...task, outcomes: [...task.outcomes, "lost"] } },
      }),
    ).toEqual([inSpec("the kind task names the outcome lost, which the item section doesn't define")]);
  });

  test("refuses an outcome that belongs to no kind", () => {
    expect(
      problemsWith({ ...item, outcomes: { ...item.outcomes, lost: { payload: "none" } } }),
    ).toEqual([inSpec("the outcome lost belongs to no kind")]);
  });

  test("refuses a state of a kind that no event reaches", () => {
    expect(
      problemsWith({
        ...item,
        kinds: { ...item.kinds, task: { ...task, states: [...task.states, "parked"] } },
        states: { ...item.states, parked: { mark: "◌", category: "open" } },
      }),
    ).toEqual([inSpec("the state parked of the kind task is reachable by no event")]);
  });

  test("refuses a closed state no event moves an item into", () => {
    expect(
      problemsWith({ ...item, states: { ...item.states, archived: { mark: "◍", category: "closed" } } }),
    ).toEqual([inSpec("the closed state archived has no event into it")]);
  });

  test("refuses a preset that names no kind, or sets a field the item doesn't have", () => {
    const { decision } = item.presets;

    expect(
      problemsWith({ ...item, presets: { ...item.presets, decision: { ...decision, kind: "poll" } } }),
    ).toEqual([inSpec("the preset decision names the kind poll, which the item section doesn't define")]);
    expect(
      problemsWith({
        ...item,
        presets: { ...item.presets, decision: { ...decision, defaults: { owner: "user", colour: "blue" } } },
      }),
    ).toEqual([inSpec("the preset decision sets colour, which isn't an item field")]);
  });

  test("refuses a preset that requires, or any of whose any-of is, no relation, no inverse and no field", () => {
    const { approval, review } = item.presets;

    expect(
      problemsWith({ ...item, presets: { ...item.presets, review: { ...review, requires: ["mentions"] } } }),
    ).toEqual([
      inSpec("the preset review requires mentions, which names no relation, no relation's inverse and no item field"),
    ]);
    expect(
      problemsWith({
        ...item,
        presets: { ...item.presets, approval: { ...approval, requires: { "any-of": ["about", "blocks"] } } },
      }),
    ).toEqual([
      inSpec("the preset approval requires blocks, which names no relation, no relation's inverse and no item field"),
    ]);
  });

  test("refuses a link-from or link-to naming an argument the event doesn't take, or a relation with no item target", () => {
    expect(
      problemsWith({
        ...item,
        events: {
          ...item.events,
          raise: { ...raise, args: { supersedes: "items" } },
        },
      }),
    ).toEqual([inSpec("the event raise's link-from names frees, which isn't an argument of items it takes")]);
    expect(
      problemsWith({
        ...item,
        events: {
          ...item.events,
          raise: { ...raise, effects: ["create", { "link-to": "supersedes", rel: "about" }, raise.effects[2]] },
        },
      }),
    ).toEqual([
      inSpec("the event raise's link-to links by about, which names no relation whose targets include an item"),
    ]);
  });

  test("refuses an event naming a role, a condition or an effect outside the primitives", () => {
    const { start } = item.events;

    expect(
      problemsWith({ ...item, events: { ...item.events, start: { ...start, by: ["boss"] } } }),
    ).toContain(inSpec("/item/events/start/by/0 must be equal to one of the allowed values"));
    expect(
      problemsWith({
        ...item,
        events: { ...item.events, start: { ...start, by: [{ role: "owner", when: { weekday: ["monday"] } }] } },
      }),
    ).toContain(inSpec("/item/events/start/by/0/when must NOT have additional properties: weekday"));
    expect(
      problemsWith({ ...item, events: { ...item.events, start: { ...start, effects: ["teleport"] } } }),
    ).toContain(inSpec("/item/events/start/effects/0 must be equal to one of the allowed values"));
  });

  test("refuses a condition naming a kind, an outcome or an actor the section doesn't define", () => {
    expect(
      problemsWith({
        ...item,
        events: {
          ...item.events,
          resolve: { ...resolve, by: [...resolve.by, { role: "raiser", when: { kind: ["chore"], actor: ["robot"] } }] },
        },
      }),
    ).toEqual([
      inSpec("the event resolve's condition names the kind chore, which the item section doesn't define"),
      inSpec("the event resolve's condition names the actor robot, which the item section doesn't define"),
    ]);
  });

  test("refuses an event that closes an item with an outcome the item's kind doesn't hold", () => {
    expect(
      problemsWith({
        ...item,
        kinds: { ...item.kinds, task: { ...task, outcomes: task.outcomes.filter((outcome) => outcome !== "withdrawn") } },
      }),
    ).toEqual([
      inSpec("the event withdraw closes a task as withdrawn, an outcome a task doesn't hold"),
      inSpec("the event reassess closes a task as withdrawn, an outcome a task doesn't hold"),
    ]);
  });

  test("refuses an event about the session that closes the items it covers into a state or with an outcome a kind doesn't hold", () => {
    const { reassess } = item.events;

    expect(
      problemsWith({ ...item, events: { ...item.events, reassess: { ...reassess, effects: [{ close: "done" }] } } }),
    ).toEqual([inSpec("the event reassess closes a question as done, an outcome a question doesn't hold")]);
    expect(
      problemsWith({
        ...item,
        kinds: { ...item.kinds, question: { ...question, states: ["open", "shut"] } },
        states: { ...item.states, shut: { mark: "◍", category: "closed" } },
      }),
    ).toContain(inSpec("the event reassess moves a question it covers to closed, a state a question doesn't hold"));
  });

  test("refuses an event that closes an item into no closed state, or moves it into one without closing it", () => {
    expect(
      problemsWith({ ...item, events: { ...item.events, withdraw: { ...withdraw, effects: ["note"] } } }),
    ).toEqual([inSpec("the event withdraw moves the item to the closed state closed without closing it")]);
  });

  test("refuses a control that names no event, gives an argument the event doesn't take, or a value outside its type", () => {
    const { done } = item.controls;

    expect(
      problemsWith({ ...item, controls: { ...item.controls, done: { ...done, event: "finish" } } }),
    ).toContain(inSpec("the control done names the event finish, which the item section doesn't define"));
    expect(
      problemsWith({
        ...item,
        controls: { ...item.controls, done: { ...done, args: { outcome: "done", owner: "agent" } } },
      }),
    ).toEqual([inSpec("the control done gives owner, an argument resolve doesn't take")]);
    expect(
      problemsWith({ ...item, controls: { ...item.controls, "hand-over": { ...item.controls["hand-over"], args: { owner: "robot" } } } }),
    ).toEqual([inSpec("the control hand-over gives owner the value robot, which isn't an actor")]);
  });

  test("refuses a control's word another control or a command shares, and a command the spec doesn't define", () => {
    expect(
      problemsWith({ ...item, controls: { ...item.controls, skip: { ...item.controls.skip, word: "done" } } }),
    ).toEqual([inSpec('the word "done" types more than one control: done and skip')]);
    expect(
      problemsWith({ ...item, controls: { ...item.controls, reopen: { ...item.controls.reopen, word: "open" } } }),
    ).toEqual([inSpec('the word "open" of the control reopen is a command\'s name')]);
    expect(
      problemsWith({ ...item, controls: { ...item.controls, reassess: { event: "reassess", command: "rethink" } } }),
    ).toEqual([inSpec("the control reassess is typed as the command rethink, which the spec doesn't define")]);
  });

  test("refuses a transition the person may fire with no control, or with two", () => {
    const withoutSkip = Object.fromEntries(
      Object.entries(item.controls).filter(([name]) => name !== "skip"),
    );

    expect(problemsWith({ ...item, controls: withoutSkip })).toEqual([
      inSpec("the person may fire resolve as dropped, which has no control"),
    ]);
    expect(
      problemsWith({
        ...item,
        controls: { ...item.controls, finish: { event: "resolve", args: { outcome: "done" }, word: "finish" } },
      }),
    ).toEqual([inSpec("the person may fire resolve as done, which has 2 controls, done and finish")]);
  });

  test("refuses a control on a question's answer that gives no answer of its own, and one on a transition the person may not fire", () => {
    expect(
      problemsWith({
        ...item,
        controls: { ...item.controls, answer: { event: "resolve", args: { outcome: "answered" }, word: "answer" } },
      }),
    ).toEqual([
      inSpec("the control answer fires resolve as answered with no answer of its own, beside the options special.options draws"),
    ]);
    expect(
      problemsWith({ ...item, controls: { ...item.controls, pause: { event: "pause", word: "pause" } } }),
    ).toEqual([inSpec("the control pause fires pause, which the person may not fire")]);
  });

  test("compiles a control that answers a question with words of its own, beside the options", () => {
    expect(
      problemsWith({
        ...item,
        controls: {
          ...item.controls,
          "ran-it": { event: "resolve", args: { outcome: "answered", words: "ran it myself" }, word: "ran it" },
        },
      }),
    ).toEqual([]);
  });

  test("refuses two controls typed the same way: two typed as words alone, or two as one command", () => {
    expect(
      problemsWith({ ...item, controls: { ...item.controls, memo: { event: "note", form: "words" } } }),
    ).toContain(inSpec("the form words types more than one control: note and memo"));
    expect(
      problemsWith({ ...item, controls: { ...item.controls, rethink: { event: "reassess", command: "reassess" } } }),
    ).toContain(inSpec("the command reassess types more than one control: reassess and rethink"));
  });

  test("refuses a control typed as words alone, drawn on a kind whose words answer it, where the person may fire its event there", () => {
    expect(
      problemsWith({ ...item, controls: { ...item.controls, note: { event: "note", form: "words" } } }),
    ).toEqual([inSpec("the control note is typed as words alone, which answer a question instead of firing note")]);
  });

  test("lets the person note a question, typed as a line that asks one, while the note's control is drawn on a task alone", () => {
    expect([item.events.note.by, item.controls.note]).toEqual([
      [{ role: "any", when: { actor: ["agent", "external"] } }, "user"],
      { event: "note", form: "words", when: { kind: ["task"] } },
    ]);
  });

  test("refuses a control drawn on a kind the section doesn't define", () => {
    expect(
      problemsWith({ ...item, controls: { ...item.controls, note: { ...item.controls.note, when: { kind: ["chore"] } } } }),
    ).toEqual([inSpec("the control note is drawn on the kind chore, which the item section doesn't define")]);
  });

  test("refuses an event naming a state the section doesn't define", () => {
    expect(
      problemsWith({ ...item, events: { ...item.events, start: { ...item.events.start, to: "busy" } } }),
    ).toContain(inSpec("the event start names the state busy, which the item section doesn't define"));
  });

  test("refuses a set of a field the item doesn't have, and a set from an argument the event doesn't take", () => {
    const { assign } = item.events;

    expect(
      problemsWith({ ...item, events: { ...item.events, assign: { ...assign, effects: [{ set: "boss" }] } } }),
    ).toEqual([
      inSpec("the event assign sets boss, which isn't an item field"),
      inSpec("the event assign sets boss from an argument it doesn't take"),
    ]);
    expect(
      problemsWith({ ...item, events: { ...item.events, assign: { ...assign, effects: [{ set: "summary" }] } } }),
    ).toEqual([inSpec("the event assign sets summary from an argument it doesn't take")]);
  });

  test("refuses a set from an argument of another type than the field's, and an optional set on an event that creates the item", () => {
    const { edit } = item.events;

    expect(problemsWith({ ...item, events: { ...item.events, edit: { ...edit, args: { ...edit.args, body: "words" } } } })).toEqual([
      inSpec("the event edit sets body from an argument of the type words, not the field's, text"),
    ]);
    expect(
      problemsWith({
        ...item,
        events: {
          ...item.events,
          raise: { ...raise, args: { ...raise.args, body: "text" }, effects: [...raise.effects, { set: "body", optional: true }] },
        },
      }),
    ).toEqual([
      inSpec("the event raise creates the item, yet sets body optionally: the fields of an item it creates are its arguments already"),
    ]);
  });

  test("lets the raiser edit an item's words in place: an optional set of each, the options effect with the options and a default's letter, and the keep effect, as the fixture with other names does", () => {
    expect(item.events.edit).toEqual({
      from: ["open", "active"],
      by: [{ role: "raiser", when: { actor: ["agent"] } }],
      args: { summary: "text", body: "text", options: "options", default: "letter" },
      effects: [{ set: "summary", optional: true }, { set: "body", optional: true }, "options", "keep"],
    });
    expect(problemsWith(RENAMED_ITEM, RENAMED_ACTOR)).toEqual([]);
  });

  test("refuses an argument of the type letter on an event without the options effect, which alone reads it, and more than one on an event", () => {
    const { edit, note } = item.events;

    expect(problemsWith({ ...item, events: { ...item.events, note: { ...note, args: { ...note.args, pick: "letter" } } } })).toEqual([
      inSpec("the event note takes pick, a letter, yet has no options effect, which alone reads a letter, as the default"),
    ]);
    expect(problemsWith({ ...item, events: { ...item.events, edit: { ...edit, args: { ...edit.args, fallback: "letter" } } } })).toEqual([
      inSpec("the event edit takes more than one letter, default and fallback, where the options effect reads one default"),
    ]);
  });

  test("refuses the options effect on an event that takes no argument of the type options, and on one that creates the item", () => {
    const { edit } = item.events;

    expect(problemsWith({ ...item, events: { ...item.events, edit: { ...edit, args: { summary: "text", body: "text" } } } })).toEqual([
      inSpec("the event edit has the options effect, yet takes no argument of the type options"),
    ]);
    expect(
      problemsWith({
        ...item,
        events: { ...item.events, raise: { ...raise, args: { ...raise.args, choices: "options" }, effects: [...raise.effects, "options"] } },
      }),
    ).toEqual([inSpec("the event raise creates the item, yet has the options effect: a raise gives its response whole")]);
  });

  test("refuses an argument of an event that must change its item that none of the effects changing it reads, which given alone would change nothing", () => {
    const { edit } = item.events;

    expect(problemsWith({ ...item, events: { ...item.events, edit: { ...edit, args: { ...edit.args, reason: "text" } } } })).toEqual([
      inSpec("the event edit must change its item, yet takes reason, which none of the effects changing it reads: given alone, it would change nothing"),
    ]);
  });

  test("holds an event with an optional set beside an effect that acts whatever is given to no rule of change, its other argument read by that effect", () => {
    const { edit } = item.events;
    const noted = { ...edit, args: { ...edit.args, words: "words" }, effects: [...edit.effects, "note"] };

    expect(problemsWith({ ...item, events: { ...item.events, edit: noted } }).filter((problem) => problem.includes("must change"))).toEqual(
      [],
    );
  });

  test("the schema refuses an optional set that isn't true, and optional beside any effect but a set", () => {
    const { edit } = item.events;
    const withEffects = (effects: readonly unknown[]) => problemsWith({ ...item, events: { ...item.events, edit: { ...edit, effects } } });

    expect(withEffects([{ set: "summary", optional: false }, "keep"])).not.toEqual([]);
    expect(withEffects([{ unset: "summary", optional: true }, "keep"])).not.toEqual([]);
  });

  test("refuses an unset of a field the item doesn't have", () => {
    expect(
      problemsWith({ ...item, events: { ...item.events, reopen: { ...item.events.reopen, effects: [{ unset: "verdict" }] } } }),
    ).toEqual([inSpec("the event reopen unsets verdict, which isn't an item field")]);
  });

  test("refuses a close with an outcome the section doesn't define", () => {
    expect(
      problemsWith({ ...item, events: { ...item.events, assume: { ...item.events.assume, effects: [{ close: "guessed" }] } } }),
    ).toContain(inSpec("the event assume closes with the outcome guessed, which the item section doesn't define"));
  });

  test("refuses a close-with on an argument that isn't an outcome", () => {
    expect(
      problemsWith({
        ...item,
        events: { ...item.events, resolve: { ...resolve, effects: [{ "close-with": "words" }, "note"] } },
      }),
    ).toContain(inSpec("the event resolve closes with words, which isn't an outcome argument it takes"));
  });

  test("refuses an event that closes the item into no closed state", () => {
    expect(
      problemsWith({ ...item, events: { ...item.events, withdraw: { ...withdraw, to: "open" } } }),
    ).toContain(inSpec("the event withdraw closes the item, yet moves it to no closed state"));
  });

  test("refuses an evidence test on an event that takes no argument of evidence", () => {
    const { cites: _, ...args } = resolve.args;

    expect(
      problemsWith({ ...item, events: { ...item.events, resolve: { ...resolve, args } } }),
    ).toEqual([inSpec("the event resolve's condition asks for evidence, yet it takes no argument of evidence")]);
  });

  test("refuses an item's fields that lack one the primitives read by name, or give it another type", () => {
    const lacking = Object.keys(item.fields).filter((field) =>
      problemsWith({
        ...item,
        fields: Object.fromEntries(Object.entries(item.fields).filter(([name]) => name !== field)),
      }).includes(inSpec(`the fields lack ${field}, which the primitives read by name`)),
    );

    expect(lacking).toEqual(["id", "kind", "raised-by", "raised-in", "owner", "state", "resolution", "response", "links"]);
    expect(problemsWith({ ...item, fields: { ...item.fields, owner: "text" } })).toContain(
      inSpec('the field owner is of the type "text", where the primitives read the type actor'),
    );
  });

  test("finds the preset field by its type: refuses presets with no field of that type, or two, and takes it renamed", () => {
    const { preset: _preset, ...unpreset } = item.fields;

    expect(problemsWith({ ...item, fields: unpreset, facets: { ...item.facets, preset: { of: "kind" } } })).toEqual([
      inSpec("the fields have none of the type preset, which a raise names its preset by"),
    ]);
    expect(problemsWith({ ...item, fields: { ...item.fields, template: "preset" } })).toEqual([
      inSpec("the fields preset and template are each of the type preset, where a raise names its preset by one"),
    ]);
    expect(problemsWith(RENAMED_ITEM, RENAMED_ACTOR)).toEqual([]);
  });

  test("refuses an event that sets the response, which only the options effect edits", () => {
    const { assign } = item.events;

    expect(
      problemsWith({
        ...item,
        events: { ...item.events, assign: { ...assign, args: { response: "words" }, effects: [{ set: "response" }] } },
        controls: { ...item.controls, "hand-over": { event: "assign", word: "to agent" } },
      }),
    ).toContain(inSpec("the event assign sets response, a response, which only the options effect edits, so that no letter names two options"));
  });

  test("refuses an event about the session with an effect but a close, which the fold applies to none", () => {
    const { reassess } = item.events;

    expect(
      problemsWith({ ...item, events: { ...item.events, reassess: { ...reassess, effects: [{ close: "withdrawn" }, "keep"] } } }),
    ).toEqual([
      inSpec('the event reassess is about the session, yet has the effect "keep", which the fold applies to no session event'),
    ]);
  });

  test("refuses a preset default that isn't a value of its field's type", () => {
    const { decision, approval } = item.presets;

    expect(
      problemsWith({ ...item, presets: { ...item.presets, decision: { ...decision, defaults: { owner: "robot" } } } }),
    ).toEqual([inSpec('the preset decision sets owner to "robot", which isn\'t a value of its type')]);
    expect(
      problemsWith({
        ...item,
        presets: {
          ...item.presets,
          approval: { ...approval, defaults: { ...approval.defaults, response: { picks: "one", options: ["Yes", "No"] } } },
        },
      }),
    ).toEqual([
      inSpec('the preset approval sets response to {"picks":"one","options":["Yes","No"]}, which isn\'t a value of its type'),
    ]);
  });

  test("refuses a preset's default response whose option names a letter outside the reference grammar's, which every raise of the preset would be refused for", () => {
    const { approval } = item.presets;
    const strayed = {
      ...item,
      presets: {
        ...item.presets,
        approval: {
          ...approval,
          defaults: { ...approval.defaults, response: { picks: "one", options: [{ letter: "A", name: "Yes" }, { letter: "b", name: "No" }] } },
        },
      },
    };

    expect(problemsWith(strayed)).toEqual([inSpec("the preset approval sets response to options with the letter b, which isn't one of A to Z")]);
  });

  test("refuses a derived field that reads itself through the derived fields it reads", () => {
    expect(
      problemsWith({ ...item, derived: { ...item.derived, blocked: { ...item.derived.blocked, ready: true } } }),
    ).toEqual([
      inSpec("the derived field blocked reads itself, through the derived fields it reads"),
      inSpec("the derived field ready reads itself, through the derived fields it reads"),
    ]);
  });

  test("holds the spec's one invariant: an open item owned outside the session has a link a watch rule acts through", () => {
    expect(item.invariants).toEqual({ unwatched: { of: { category: "open", owner: "external" }, needs: { watch: "linked" } } });
  });

  test("refuses an invariant naming what the section doesn't define, or testing more than the item and the log", () => {
    expect(
      problemsWith({
        ...item,
        invariants: {
          unwatched: { of: { category: "open", owner: "robot" }, needs: { watch: "silent" } },
          fresh: { of: { "raised-in": "latest-turn", ready: true }, needs: { "any-link": "about", target: "open" } },
        },
      }),
    ).toEqual([
      inSpec("the invariant unwatched's of names the actor robot, which the item section doesn't define"),
      inSpec('the invariant unwatched\'s needs tests watch: "silent", which reads more than the item and the log'),
      inSpec('the invariant fresh\'s of tests raised-in: "latest-turn", which reads more than the item and the log'),
      inSpec("the invariant fresh's of tests ready: true, which reads more than the item and the log"),
      inSpec('the invariant fresh\'s needs tests any-link: "about", which reads more than the item and the log'),
      inSpec('the invariant fresh\'s needs tests target: "open", which reads more than the item and the log'),
    ]);
  });

  test("the schema refuses an invariant without both its predicates", () => {
    expect(problemsWith({ ...item, invariants: { unwatched: { of: { category: "open" } } } })).toEqual([
      inSpec("/item/invariants/unwatched must have required property 'needs'"),
    ]);
  });

  test("refuses a linked-from test naming a relation or an actor the section doesn't define", () => {
    expect(
      problemsWith({
        ...item,
        derived: { ...item.derived, "blocks-agent": { "linked-from": { rel: "waits-on", owner: "robot" } } },
      }),
    ).toEqual([
      inSpec("the derived field blocks-agent names the relation waits-on, which the item section doesn't define"),
      inSpec("the derived field blocks-agent names the actor robot, which the item section doesn't define"),
    ]);
  });

  test("refuses a special case that reads no derived field of its name and names no item field, or names what's no field", () => {
    const { "blocks-agent": _, ...derived } = item.derived;

    expect(problemsWith({ ...item, derived })).toEqual([
      inSpec("the special case blocks-agent reads no derived field of its name, and names no item field"),
    ]);
    expect(
      problemsWith({ ...item, special: { ...item.special, options: { ...item.special.options, field: "answers" } } }),
    ).toEqual([inSpec("the special case options reads answers, which isn't an item field")]);
  });

  test("refuses a facet that names no item field and no derived field, or orders a value its field doesn't hold", () => {
    expect(
      problemsWith({ ...item, facets: { ...item.facets, colour: { of: "colour" } } }),
    ).toEqual([inSpec("the facet colour is of colour, which names no item field and no derived field")]);
    expect(
      problemsWith({
        ...item,
        facets: { ...item.facets, owner: { ...item.facets.owner, values: ["user", "robot"] } },
      }),
    ).toEqual([inSpec("the facet owner orders robot, which isn't a value of owner")]);
  });

  test("refuses a derived field or a covers that names what the section doesn't define", () => {
    expect(
      problemsWith({ ...item, derived: { ...item.derived, ready: { state: "idle", stuck: false } } }),
    ).toEqual([
      inSpec("the derived field ready names the state idle, which the item section doesn't define"),
      inSpec("the derived field ready names the derived field stuck, which the item section doesn't define"),
    ]);
    expect(
      problemsWith({
        ...item,
        events: { ...item.events, reassess: { ...item.events.reassess, covers: { category: "open", "raised-by": "robot" } } },
      }),
    ).toEqual([inSpec("the event reassess's covers names the actor robot, which the item section doesn't define")]);
  });

  test("refuses a person who isn't an actor, and a relation that closes its target into what a kind doesn't hold", () => {
    expect(problemsWith({ ...item, person: "human" })).toEqual([
      inSpec("the person, human, isn't one of the actors"),
    ]);
    expect(
      problemsWith({
        ...item,
        relations: {
          ...item.relations,
          supersedes: { ...item.relations.supersedes, closes: { state: "open", outcome: "dropped" } },
        },
      }),
    ).toEqual([
      inSpec("the relation supersedes closes its target into open, which isn't a closed state every kind holds"),
      inSpec("the relation supersedes closes a question as dropped, an outcome a question doesn't hold"),
    ]);
  });

  test("refuses a special entry with no reason, and a fourth entry", () => {
    expect(
      problemsWith({ ...item, special: { ...item.special, options: {} } }),
    ).toEqual([inSpec("/item/special/options must have required property 'reason'")]);
    expect(
      problemsWith({ ...item, special: { ...item.special, urgent: { reason: "it can't wait" } } }),
    ).toEqual([inSpec("/item/special must NOT have additional properties: urgent")]);
  });

  test("refuses an event about the session that fires from a state", () => {
    expect(
      problemsWith({ ...item, events: { ...item.events, reassess: { ...item.events.reassess, from: ["open"] } } }),
    ).toContain(inSpec("/item/events/reassess must NOT have additional properties: from"));
  });
});

describe("the build step's link targets", () => {
  const { shell, github, monitor } = item.targets;
  const withTargets = (more: Readonly<Record<string, unknown>>) =>
    problemsWith({ ...item, targets: { ...item.targets, ...more } });

  test("refuses an observer who isn't an actor", () => {
    expect(problemsWith({ ...item, observer: "tracker" })).toEqual([
      inSpec("the observer, tracker, isn't one of the actors"),
      inSpec("the event record raises a question already answered, yet an actor other than the observer may fire it"),
    ]);
  });

  test("refuses a form that doesn't open with its type's name, or names parts its source doesn't fill", () => {
    expect(withTargets({ shell: { ...shell, form: "bash:<id>" } })).toEqual([
      inSpec("the target type shell's form, bash:<id>, doesn't open with its name and a colon"),
    ]);
    expect(withTargets({ shell: { ...shell, form: "shell:<name>" } })).toEqual([
      inSpec("the target type shell's form names the parts name, where its source, shell, fills id"),
    ]);
    expect(withTargets({ github: { ...github, form: "github:<owner><repo>#<number>" } })).toEqual([
      inSpec("the target type github's form, github:<owner><repo>#<number>, holds two parts with nothing between them, which no target parts"),
    ]);
  });

  test("refuses a form outside the schema's shape, and a source no adapter or reader knows", () => {
    expect(withTargets({ shell: { ...shell, form: "shell: <id>" } })).toContain(
      inSpec('/item/targets/shell/form must match pattern "^[a-z]+(-[a-z]+)*:(<[a-z]+>|[^<>\\s])+$"'),
    );
    expect(withTargets({ shell: { ...shell, source: "pager" } })).toContain(
      inSpec("/item/targets/shell/source must be equal to one of the allowed values"),
    );
  });

  test("refuses a watch rule on an open status, and a word two statuses read", () => {
    expect(withTargets({ shell: { ...shell, statuses: { ...shell.statuses, running: { category: "open", unblocks: true } } } })).toEqual([
      inSpec("the target type shell's status running has a watch rule, yet is open: only a closed status, which stays until a status that undoes it comes, has one"),
    ]);
    expect(withTargets({ monitor: { ...monitor, statuses: { ...monitor.statuses, expired: { category: "closed", reads: ["killed"] } } } })).toEqual([
      inSpec("the target type monitor reads killed as more than one status"),
    ]);
  });

  test("refuses an undone-by on an open status, or naming the status itself or one its type doesn't hold", () => {
    const closed = github.statuses.closed;
    const undone = (status: string, rule: unknown) => withTargets({ github: { ...github, statuses: { ...github.statuses, [status]: rule } } });

    expect(undone("open", { category: "open", reads: ["OPEN"], "undone-by": ["merged"] })).toEqual([
      inSpec("the target type github's status open names the statuses that undo it, yet is open, which any status reported after it replaces"),
    ]);
    expect(undone("closed", { ...closed, "undone-by": ["closed", "reopened", "open"] })).toEqual([
      inSpec("the target type github's status closed is undone by closed, which is no other status of its type"),
      inSpec("the target type github's status closed is undone by reopened, which is no other status of its type"),
    ]);
    expect(undone("closed", { ...closed, "undone-by": [] })).toEqual([inSpec("/item/targets/github/statuses/closed/undone-by must NOT have fewer than 1 items")]);
  });

  test("refuses a resolve by a relation that takes no target of its type, or as an outcome no event lets the observer close an item of its preset with", () => {
    const merged = github.statuses.merged;
    const resolving = (resolves: unknown) => withTargets({ github: { ...github, statuses: { ...github.statuses, merged: { ...merged, resolves } } } });

    expect(resolving({ rel: "supersedes", outcome: "done", preset: "review" })).toEqual([
      inSpec("the target type github's status merged resolves by supersedes, which names no relation whose targets include an artefact"),
    ]);
    expect(resolving({ rel: "about", outcome: "withdrawn", preset: "review" })).toEqual([
      inSpec("the target type github's status merged resolves as withdrawn, which no event lets the observer close an item of the preset review with"),
    ]);
    expect(resolving({ rel: "about", outcome: "lost", preset: "review" })).toEqual([
      inSpec("the target type github's status merged resolves as lost, which no event lets the observer close an item of the preset review with"),
    ]);
  });

  test("refuses a resolve that names no preset, or one the model doesn't name, or with an outcome that carries a payload", () => {
    const merged = github.statuses.merged;
    const resolving = (resolves: unknown) => withTargets({ github: { ...github, statuses: { ...github.statuses, merged: { ...merged, resolves } } } });

    expect(resolving({ rel: "about", outcome: "done" })).toEqual([
      inSpec("/item/targets/github/statuses/merged/resolves must have required property 'preset'"),
    ]);
    expect(resolving({ rel: "about", outcome: "done", preset: "chore" })).toEqual([
      inSpec("the target type github's status merged resolves the preset chore, which the model doesn't name"),
    ]);
    expect(resolving({ rel: "about", outcome: "answered", preset: "decision" })).toEqual([
      inSpec("the target type github's status merged resolves as answered, which carries a payload, answer, no report gives"),
      inSpec("the target type github's status merged resolves as answered, which no event lets the observer close an item of the preset decision with"),
    ]);
  });

  test("refuses a form that names a part twice, and two types one source reports", () => {
    const { ci } = item.targets;

    expect(withTargets({ ci: { ...ci, form: "ci:<owner>/<owner>/<run>" } })).toEqual([
      inSpec("the target type ci's form names the part owner more than once"),
    ]);
    expect(withTargets({ job: { ...shell, form: "job:<id>" } })).toEqual([
      inSpec("the target types shell and job are all reported by the source shell, which reports one type"),
    ]);
  });

  test("refuses an observer of the person's class, a watch event another class may fire, and an observer that may close a question", () => {
    expect(problemsWith({ ...item, observer: "user" })).toContain(inSpec("the observer, user, is the person's class"));
    const byAgent = { role: "raiser", when: { actor: ["agent"] } };

    expect(problemsWith({ ...item, events: { ...item.events, observe: { ...item.events.observe, by: ["observer", byAgent] } } })).toEqual([
      inSpec("the event observe watches a target, yet a role other than the observer may fire it"),
    ]);
    expect(problemsWith({ ...item, events: { ...item.events, observe: { ...item.events.observe, by: ["observer", "user"] } } })).toContain(
      inSpec("the event observe watches a target, yet a role other than the observer may fire it"),
    );
    expect(
      problemsWith({ ...item, events: { ...item.events, withdraw: { ...item.events.withdraw, by: [...item.events.withdraw.by, "observer"] } } }),
    ).toEqual([inSpec("the observer may close a question by withdraw, whose answer is the person's alone")]);
  });

  test("refuses every watch event another class may fire, a second one after the watch rule's among them", () => {
    const byAgent = { role: "raiser", when: { actor: ["agent"] } };
    const witness = { ...item.events.observe, by: ["observer", byAgent] };

    expect(problemsWith({ ...item, events: { ...item.events, witness } })).toEqual([
      inSpec("the event witness watches a target, yet a role other than the observer may fire it"),
    ]);
    expect(problemsWith({ ...item, events: { ...item.events, witness: item.events.observe } })).toEqual([]);
  });

  test("refuses a record of a question already answered that an actor other than the observer may fire", () => {
    const record = item.events.record;

    expect(problemsWith({ ...item, events: { ...item.events, record: { ...record, by: [{ role: "raiser", when: { actor: ["agent"] } }] } } })).toEqual([
      inSpec("the event record raises a question already answered, yet an actor other than the observer may fire it"),
    ]);
    expect(problemsWith({ ...item, events: { ...item.events, record: { ...record, by: ["raiser"] } } })).toEqual([
      inSpec("the event record raises a question already answered, yet an actor other than the observer may fire it"),
    ]);
  });

  test("refuses statuses no event watches, by the watch effect and an argument of a target", () => {
    const { observe: _observe, ...events } = item.events;

    expect(problemsWith({ ...item, events })).toEqual([
      inSpec("the target types have statuses, yet no event watches a target: none has the watch effect and takes an argument of the type target"),
    ]);
  });

  test("compiles a target type added with a watch rule, as the fixture's own, in place of the one its source reported", () => {
    const { wakeup: _wakeup, ...others } = item.targets;

    expect(
      problemsWith({
        ...item,
        targets: {
          ...others,
          clock: {
            of: "entity",
            form: "clock:<id>",
            source: "wakeup",
            statuses: { ticking: { category: "open" }, rang: { category: "closed", resolves: { rel: "about", outcome: "done", preset: "review" } } },
          },
        },
      }),
    ).toEqual([]);
  });
});

describe("the spec's item section", () => {
  test("lets the raiser close a task as done on evidence, so a task whose command has run closes without the person", () => {
    expect(resolve.by).toContainEqual({
      role: "raiser",
      when: { kind: ["task"], outcome: ["done"], evidence: true },
    });
  });

  test("has a control for start, and none for pause, which only an agent fires", () => {
    expect(item.controls.start).toEqual({ event: "start", word: "start" });
    expect(Object.values(item.controls).map((control) => control.event)).not.toContain("pause");
  });

  test("lets the person withdraw a question, with a control, and drop a task with skip", () => {
    expect(withdraw.by).toContainEqual({ role: "user", when: { kind: ["question"] } });
    expect(item.controls.withdraw).toEqual({ event: "withdraw", word: "withdraw" });
  });

  test("covers with a reassess only what an agent raised and no watch will close", () => {
    expect(item.events.reassess.covers).toEqual({ category: "open", "raised-by": "agent", watched: false });
  });

  test("names three special cases, each with its reason, reading the response or the derived field of its name", () => {
    expect(Object.keys(item.special)).toEqual(["options", "blocks-agent", "reassessing"]);
    expect(item.special.options.field).toBe("response");
    expect(item.derived["blocks-agent"]).toEqual({
      category: "open",
      "linked-from": { rel: "blocked-by", owner: "agent", category: "open" },
    });
    expect(item.derived.reassessing).toBeDefined();
    expect(question.words).toBe("answer");
    expect(task.words).toBe("note");
  });

  test("lets an observer resolve a task alone, since only the person's text answers a question", () => {
    expect(resolve.by).toContainEqual({ role: "observer", when: { kind: ["task"] } });
    expect(resolve.by).not.toContain("observer");
  });

  test("gives the approval's options as letters and names", () => {
    expect(item.presets.approval.defaults.response.options).toEqual([
      { letter: "A", name: "Yes" },
      { letter: "B", name: "No" },
    ]);
  });
});

describe("mayFire", () => {
  const raiserDone = {
    state: "open",
    kind: "task",
    roles: ["raiser"],
    actor: "agent",
    outcome: "done",
  } as const;

  test("lets the raiser resolve a task as done when it cites evidence", () => {
    expect(mayFire(item, "resolve", { ...raiserDone, args: ["outcome", "cites"] })).toBe(true);
  });

  test("refuses the raiser's done on a task when it cites nothing", () => {
    expect(mayFire(item, "resolve", { ...raiserDone, args: ["outcome"] })).toBe(false);
  });

  test("refuses the raiser's resolve of a task as anything but done, and of a question", () => {
    expect(mayFire(item, "resolve", { ...raiserDone, outcome: "dropped", args: ["outcome", "cites"] })).toBe(false);
    expect(
      mayFire(item, "resolve", { ...raiserDone, kind: "question", outcome: "answered", args: ["outcome", "cites"] }),
    ).toBe(false);
  });

  test("lets the person fire only reopen on a closed item of either kind", () => {
    const person = { state: "closed", roles: ["user", "any", "owner", "raiser"], actor: "user", args: [] };

    expect(
      Object.keys(item.kinds).map((kind) =>
        Object.keys(item.events).filter((verb) => mayFire(item, verb, { ...person, kind })),
      ),
    ).toEqual([["reopen"], ["reopen"]]);
  });

  test("lets an observer resolve a task, and never a question", () => {
    const observer = { state: "open", roles: ["observer"], actor: "external", args: ["outcome"] };

    expect(mayFire(item, "resolve", { ...observer, kind: "task", outcome: "done" })).toBe(true);
    expect(mayFire(item, "resolve", { ...observer, kind: "question", outcome: "answered" })).toBe(false);
  });
});
