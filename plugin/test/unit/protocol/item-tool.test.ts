import { describe, test } from "node:test";
import { expect } from "expect";
import { Ajv } from "ajv";
import fc from "fast-check";

import { isObject } from "../../../src/json/fields.ts";
import { boardItems, boardRefused, refusedCount } from "../../../src/items/board.ts";
import { fold, step } from "../../../src/items/fold.ts";
import { isResponse, verbsFor } from "../../../src/protocol/item-model.ts";
import {
  ENVELOPE_KEYS,
  ITEM_ACTOR,
  ITEM_TOOL,
  PAYLOAD_SCHEMA,
  RESPONSE_SCHEMA,
  declaredBy,
  itemToolDescription,
  itemToolSchema,
  steppedOf,
} from "../../../src/protocol/item-tool.ts";
import type { Schema } from "../../../src/protocol/item-tool.ts";
import { requiredArgs } from "../../../src/protocol/primitives.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import { RENAMED_ACTOR, RENAMED_ITEM } from "../../fixtures/item-spec.ts";
import { eventArb, logArb, wildEventArb } from "../../fixtures/events.ts";
import { verdictFaults } from "../../fixtures/verdicts.ts";
import type { EventOf, ItemShape, Json } from "../../../types/index.d.ts";

const MODEL: ItemShape = SPEC.item;
const RENAMED: ItemShape = RENAMED_ITEM;

/** A schema's value at a path of keys. */
const at = (schema: unknown, ...path: readonly (string | number)[]): unknown =>
  path.reduce<unknown>(
    (value, key) => (typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined),
    schema,
  );

/** The schema's shape of each verb, by verb. */
const byVerb = (schema: Schema): Readonly<Record<string, unknown>> =>
  (at(schema, "$defs") as Readonly<Record<string, unknown>> | undefined) ?? {};

/** A strict validator, as the build step compiles the spec's schema with. */
const strict = (): Ajv => new Ajv({ allErrors: true, strict: true });

const STAMP = { by: "agent:main", in: "t1", evidence: "toolu_1" } as const;

/** A raise by the agent, with `args`, as a call of the tool declares it. */
const raised = (args: Readonly<Record<string, Json>>, verb = "raise"): EventOf => ({ verb, by: "agent:main", in: "t1", args });

describe("the item tool's name and actor", () => {
  test("are the spec's", () => {
    expect([ITEM_TOOL, ITEM_ACTOR]).toEqual([SPEC["item-tool"].name, SPEC["item-tool"].actor]);
  });
});

describe("verbsFor", () => {
  test("gives the verbs the agent may fire, leaving out the person's, the observer's and the session's", () => {
    expect(verbsFor(MODEL, "agent:main")).toEqual([
      "raise",
      "start",
      "pause",
      "assign",
      "resolve",
      "assume",
      "withdraw",
      "reopen",
      "link",
      "note",
      "keep",
      "edit",
    ]);
  });

  test("reads the verbs of a model with other names, its added verb among them", () => {
    expect(verbsFor(RENAMED, RENAMED_ACTOR)).toEqual([
      "file",
      "begin",
      "hold",
      "park",
      "hand",
      "settle",
      "presume",
      "retract",
      "revive",
      "tie",
      "remark",
      "retain",
      "amend",
    ]);
  });

  test("gives the person's verbs to the person, and the observer's to the observer", () => {
    expect(verbsFor(MODEL, "user")).toContain("reassess");
    expect(verbsFor(MODEL, "external:github")).toEqual(expect.arrayContaining(["observe", "record"]));
  });
});

describe("requiredArgs", () => {
  test("reads, from each rule's effects, the argument a set or a close names, and that of an effect acting through one alone", () => {
    expect(Object.fromEntries(Object.entries(MODEL.events).map(([verb, rule]) => [verb, requiredArgs(rule)]))).toEqual({
      raise: [],
      start: [],
      pause: [],
      assign: ["owner"],
      resolve: ["outcome"],
      assume: [],
      withdraw: [],
      reopen: [],
      link: ["link"],
      note: ["words"],
      keep: [],
      edit: [],
      reassess: [],
      observe: [],
      record: [],
    });
    expect([requiredArgs(RENAMED.events["hand"] ?? { by: [] }), requiredArgs(RENAMED.events["tie"] ?? { by: [] })]).toEqual([
      ["owner"],
      ["link"],
    ]);
  });

  test("are what the fold refuses an event without, as `payload`", () => {
    const board = fold(MODEL, [raised({ kind: "task", owner: "agent:main", summary: "Rotate the key" })]);

    expect(
      ["assign", "resolve", "link", "note"].map(
        (verb) => refusedCount(step(MODEL, board, { verb, item: 1, by: "agent:main", in: "t1", args: {} })) - refusedCount(board),
      ),
    ).toEqual([1, 1, 1, 1]);
  });
});

describe("itemToolDescription", () => {
  test("names the verbs the actor may fire, and those alone, the model's, in its order, and those that name no item, by the model's names", () => {
    expect(itemToolDescription(MODEL, ITEM_ACTOR)).toContain(
      "as events in order: raise, start, pause, assign, resolve, assume, withdraw, reopen, link, note, keep or edit, each naming the item by its id but raise, which names none.",
    );
    expect(itemToolDescription(RENAMED, RENAMED_ACTOR)).toContain(
      "as events in order: file, begin, hold, park, hand, settle, presume, retract, revive, tie, remark, retain or amend, each naming the item by its id but file, which names none.",
    );
    expect(itemToolDescription(MODEL, "user")).toContain(
      "as events in order: raise, start, assign, resolve, withdraw, reopen, note or reassess, each naming the item by its id but raise and reassess, which name none.",
    );
  });

  test("says what a refusal does, what the result gives, what a call with no events gives and which calls are denied", () => {
    expect(itemToolDescription(MODEL, ITEM_ACTOR)).toContain(
      "a refused one changes nothing and the result says why, and the events around it stand.",
    );
    expect(itemToolDescription(MODEL, ITEM_ACTOR)).toContain("The result opens on a line counting what the call did");
    expect(itemToolDescription(MODEL, ITEM_ACTOR)).toContain("A call with no events gives the board");
    expect(itemToolDescription(MODEL, ITEM_ACTOR)).toContain("a subagent's call, or one while no turn runs, is denied.");
  });
});

describe("itemToolSchema", () => {
  test("describes an event per verb the actor may fire, each naming its item where it's on one and requiring what its effects need", () => {
    const verbs = byVerb(itemToolSchema(MODEL, "agent:main"));

    expect(Object.keys(verbs)).toEqual(verbsFor(MODEL, "agent:main"));
    expect(at(verbs["raise"], "required")).toEqual(["verb"]);
    expect(at(verbs["start"], "required")).toEqual(["verb", "item"]);
    expect(at(verbs["resolve"], "required")).toEqual(["verb", "item", "args"]);
    expect(at(verbs["resolve"], "properties", "args", "required")).toEqual(["outcome"]);
    expect(at(verbs["note"], "properties", "args", "required")).toEqual(["words"]);
    expect(at(verbs["withdraw"], "properties", "args", "required")).toBeUndefined();
    expect(at(verbs["raise"], "properties", "item")).toBeUndefined();
    expect(at(verbs["resolve"], "properties", "verb", "description")).toBe("resolve: fires from open or active, into closed.");
    expect(at(verbs["raise"], "properties", "verb", "description")).toBe("raise: creates an item, into open.");
  });

  test("holds no entry of the list to a shape, so an entry that fits none is refused alone", () => {
    const schema = itemToolSchema(MODEL, "agent:main");
    const validate = strict().compile(schema);

    expect(at(schema, "properties", "events", "items")).toEqual({ description: expect.any(String) });
    expect(validate({ events: ["raise", { verb: 7 }, { verb: "start", item: "one" }, {}] })).toBe(true);
    expect(validate({})).toBe(true);
    expect(at(schema, "required")).toBeUndefined();
  });

  test("says what a created item needs: its kind unless a preset gives it, its owner unless the preset's defaults do, by the model's names", () => {
    const args = at(byVerb(itemToolSchema(MODEL, "agent:main"))["raise"], "properties", "args", "properties");
    const renamed = at(byVerb(itemToolSchema(RENAMED, RENAMED_ACTOR))["file"], "properties", "args", "properties");

    expect(at(args, "kind", "description")).toBe("Needed, unless `preset` names a preset, which gives it.");
    expect(at(args, "owner", "description")).toBe(
      "Needed, unless `preset` names a preset whose defaults give it: `decision`, `approval` or `review`.",
    );
    expect(at(args, "summary", "description")).toBeUndefined();
    expect(at(renamed, "kind", "description")).toBe("Needed, unless `template` names a preset, which gives it.");
    expect(at(renamed, "owner", "description")).toBe(
      "Needed, unless `template` names a preset whose defaults give it: `choice`, `permit` or `check`.",
    );
  });

  test("gives a raise the item's fields beside its own arguments, but those the fold sets", () => {
    const args = at(byVerb(itemToolSchema(MODEL, "agent:main"))["raise"], "properties", "args", "properties");

    expect(Object.keys(args as object)).toEqual([
      "kind",
      "preset",
      "summary",
      "body",
      "owner",
      "response",
      "urgency",
      "refused",
      "links",
      "supersedes",
      "frees",
    ]);
    expect(at(args, "kind", "enum")).toEqual(["task", "question"]);
    expect(at(args, "preset", "enum")).toEqual(["decision", "approval", "review"]);
    expect(at(args, "urgency", "enum")).toEqual(["now", "turn-end"]);
    expect(at(args, "frees")).toEqual({ type: "array", items: { type: "integer", minimum: 1 } });
    expect(at(args, "links", "items", "properties", "rel", "enum")).toEqual(["blocked-by", "supersedes", "about"]);
    expect(at(args, "links", "items", "properties", "remove")).toBeUndefined();
  });

  test("types each argument by its rule: the outcomes it may close with, an actor of the model's classes, a link that may be taken off", () => {
    const verbs = byVerb(itemToolSchema(MODEL, "agent:main"));
    const owner = at(verbs["assign"], "properties", "args", "properties", "owner", "pattern") as string;

    expect(at(verbs["resolve"], "properties", "args", "properties", "outcome", "enum")).toEqual([
      "done",
      "dropped",
      "failed",
      "transferred",
      "answered",
    ]);
    expect(["user", "agent:main", "external:github"].map((actor) => new RegExp(owner).test(actor))).toEqual([true, true, true]);
    expect(["robot", "agent:", "agent:a:b"].map((actor) => new RegExp(owner).test(actor))).toEqual([false, false, false]);
    expect(at(verbs["link"], "properties", "args", "properties", "link", "properties", "remove")).toEqual({
      type: "boolean",
      description: "Takes the link off, where true.",
    });
  });

  test("is built from a model with other names, its added kind, verb and preset among them, with no code changed", () => {
    const verbs = byVerb(itemToolSchema(RENAMED, RENAMED_ACTOR));
    const args = at(verbs["file"], "properties", "args", "properties");

    expect(Object.keys(verbs)).toContain("park");
    expect(at(args, "kind", "enum")).toEqual(["chore", "query", "alarm"]);
    expect(at(args, "template", "enum")).toEqual(["choice", "permit", "check"]);
    expect(Object.keys(args as object)).toEqual(expect.arrayContaining(["replaces", "unblocks"]));
    expect(at(verbs["settle"], "properties", "args", "properties", "proof")).toEqual({ type: "string", minLength: 1 });
    expect(at(verbs["settle"], "properties", "item", "description")).toBe("The item's id, №12 as 12.");
  });

  test("holds an edit and its arguments, from the spec and from the model with other names, each optional and one at least given", () => {
    const shapes = [byVerb(itemToolSchema(MODEL, "agent:main"))["edit"], byVerb(itemToolSchema(RENAMED, RENAMED_ACTOR))["amend"]];

    expect(shapes.map((shape) => at(shape, "required"))).toEqual([
      ["verb", "item", "args"],
      ["verb", "item", "args"],
    ]);
    expect(shapes.map((shape) => Object.keys(at(shape, "properties", "args", "properties") as object))).toEqual([
      ["summary", "body", "options", "default"],
      ["summary", "body", "choices", "fallback"],
    ]);
    expect(shapes.map((shape) => [at(shape, "properties", "args", "minProperties"), at(shape, "properties", "args", "required")])).toEqual([
      [1, undefined],
      [1, undefined],
    ]);
    expect(at(shapes[1], "properties", "args", "properties", "choices")).toEqual(at(shapes[0], "properties", "args", "properties", "options"));
    expect(at(shapes[1], "properties", "args", "properties", "fallback")).toEqual(at(shapes[0], "properties", "args", "properties", "default"));
    expect(at(shapes[0], "properties", "args", "properties", "default", "type")).toBe("string");
  });

  test("types each argument a set sets by its field's schema, as a raise gives the field and the fold reads it", () => {
    const verbs = byVerb(itemToolSchema(MODEL, "agent:main"));
    const field = (name: string) => at(verbs["raise"], "properties", "args", "properties", name);
    const listed = byVerb(
      itemToolSchema(
        {
          ...MODEL,
          events: {
            ...MODEL.events,
            edit: { from: ["open"], by: ["raiser"], args: { urgency: "text" }, effects: [{ set: "urgency", optional: true }, "keep"] },
          },
        },
        "agent:main",
      ),
    );
    const validate = strict().compile(verbs["edit"] as object);

    expect([
      at(verbs["edit"], "properties", "args", "properties", "summary"),
      at(verbs["edit"], "properties", "args", "properties", "body"),
      at(verbs["assign"], "properties", "args", "properties", "owner", "pattern"),
    ]).toEqual([field("summary"), field("body"), at(field("owner"), "pattern")]);
    expect(at(listed["edit"], "properties", "args", "properties", "urgency")).toEqual({ enum: ["now", "turn-end"] });
    expect(
      [
        { verb: "edit", item: 1, args: { summary: "Run it on staging" } },
        { verb: "edit", item: 1, args: { options: [{ letter: "C", name: "Keep both" }] } },
        { verb: "edit", item: 1 },
        { verb: "edit", item: 1, args: {} },
        { verb: "edit", item: 1, args: { summary: "" } },
        { verb: "edit", item: 1, args: { options: [] } },
        { verb: "edit", item: 1, args: { options: [{ letter: "", name: "Keep both" }] } },
        { verb: "edit", item: 1, args: { owner: "user" } },
        { verb: "edit", item: 1, args: { options: [{ letter: "C", name: "Keep both", note: "for now" }] } },
        { verb: "edit", item: 1, args: { default: "B" } },
        { verb: "edit", item: 1, args: { default: "" } },
      ].map((entry) => validate(entry)),
    ).toEqual([true, true, false, false, false, false, false, false, false, true, false]);
  });

  test("refuses an argument a verb doesn't take, and a key an option doesn't, as the fold does", () => {
    const verbs = byVerb(itemToolSchema(MODEL, "agent:main"));
    const ajv = strict();
    const board = fold(MODEL, [
      raised({
        preset: "decision",
        summary: "Which loader",
        response: { picks: "one", options: [{ letter: "A", name: "Fast" }, { letter: "B", name: "Safe" }] },
      }),
    ]);
    const events: readonly EventOf[] = [
      { verb: "edit", item: 1, by: "agent:main", in: "t1", args: { owner: "user" } },
      { verb: "edit", item: 1, by: "agent:main", in: "t1", args: { options: [{ letter: "C", name: "Keep both", note: "for now" }] } },
      raised({ kind: "task", owner: "agent:main", summary: "Sweep", colour: "red" }),
    ];
    const entryOf = (event: EventOf) => ({ verb: event.verb, ...(event.item === undefined ? {} : { item: event.item }), args: event.args });
    const validators = new Map(Object.entries(verbs).map(([verb, shape]) => [verb, ajv.compile(shape as object)]));

    expect(events.map((event) => validators.get(event.verb)?.(entryOf(event)))).toEqual([false, false, false]);
    expect(events.map((event) => refusedCount(step(MODEL, board, event)) > refusedCount(board))).toEqual([true, true, true]);
  });

  test("takes an option's letter and a default only among the reference grammar's letters, as the fold does, in a raise's response and an edit's options and default", () => {
    const verbs = byVerb(itemToolSchema(MODEL, "agent:main"));
    const ajv = strict();
    const validators = new Map(Object.entries(verbs).map(([verb, shape]) => [verb, ajv.compile(shape as object)]));
    const board = fold(MODEL, [
      raised({
        preset: "decision",
        summary: "Which loader",
        response: { picks: "one", options: [{ letter: "A", name: "Fast" }, { letter: "B", name: "Safe" }] },
      }),
    ]);
    const events: readonly EventOf[] = [
      raised({ preset: "decision", summary: "Which loader", response: { picks: "one", options: [{ letter: "a", name: "Fast" }] } }),
      { verb: "edit", item: 1, by: "agent:main", in: "t1", args: { options: [{ letter: "A", name: "Fast" }, { letter: "c", name: "Both" }] } },
      { verb: "edit", item: 1, by: "agent:main", in: "t1", args: { default: "b" } },
      { verb: "edit", item: 1, by: "agent:main", in: "t1", args: { options: [{ letter: "A", name: "Fast" }, { letter: "CD", name: "Both" }] } },
      { verb: "edit", item: 1, by: "agent:main", in: "t1", args: { options: [{ letter: "A", name: "Fast" }, { letter: "Z", name: "Both" }] } },
    ];
    const entryOf = (event: EventOf) => ({ verb: event.verb, ...(event.item === undefined ? {} : { item: event.item }), args: event.args });

    expect(events.map((event) => validators.get(event.verb)?.(entryOf(event)))).toEqual([false, false, false, false, true]);
    expect(events.map((event) => refusedCount(step(MODEL, board, event)) > refusedCount(board))).toEqual([true, true, true, true, false]);
    expect(strict().compile(RESPONSE_SCHEMA)({ picks: "one", options: [{ letter: "A", name: "Disk" }], default: "a" })).toBe(false);
  });

  test("compiles under a strict validator, each verb's shape with it", () => {
    const ajv = strict();

    expect(() => ajv.compile(itemToolSchema(MODEL, "agent:main"))).not.toThrow();
    expect(() => ajv.compile(itemToolSchema(RENAMED, RENAMED_ACTOR))).not.toThrow();
    expect(Object.values(byVerb(itemToolSchema(MODEL, "agent:main"))).map((shape) => typeof strict().compile(shape as object))).toEqual(
      verbsFor(MODEL, "agent:main").map(() => "function"),
    );
  });

  test("describes every event the fold accepts from the actor by its verb's shape", () => {
    const shapes = byVerb(itemToolSchema(MODEL, ITEM_ACTOR));
    const ajv = strict();
    const validators = new Map(Object.entries(shapes).map(([verb, shape]) => [verb, ajv.compile(shape as object)]));

    fc.assert(
      fc.property(logArb(MODEL), eventArb(MODEL), (log, random) => {
        const board = fold(MODEL, log);
        const event = { ...random, by: ITEM_ACTOR };
        const accepted = refusedCount(step(MODEL, board, event)) === refusedCount(board);
        const entry = {
          verb: event.verb,
          ...(event.item === undefined ? {} : { item: event.item }),
          ...(event.args === undefined ? {} : { args: event.args }),
        };

        expect(!accepted || validators.get(event.verb)?.(entry) === true).toBe(true);
      }),
    );
  });

  test("takes a call with no events, which gives the board", () => {
    expect(at(itemToolSchema(MODEL, "agent:main"), "required")).toBeUndefined();
  });
});

describe("the response and payload shapes", () => {
  test("a response takes what the model's responses hold, and refuses one with no options or a picks the model doesn't name", () => {
    const validate = strict().compile(RESPONSE_SCHEMA);
    const responses: readonly unknown[] = [
      { picks: "one", options: [{ letter: "A", name: "Disk", consequence: "it survives", pros: ["safe"], cons: [] }], default: "A" },
      { picks: "any", options: [{ letter: "A", name: "Disk" }, { letter: "B", name: "Memory" }] },
      { picks: "some", options: [{ letter: "A", name: "Disk" }] },
      { picks: "one" },
      { picks: "one", options: [{ letter: "A" }] },
      { picks: "one", options: [] },
      { picks: "one", options: [{ letter: "", name: "Disk" }] },
      { picks: "one", options: [{ letter: "A", name: "" }] },
      { picks: "one", options: [{ letter: "A", name: "Disk" }], retired: ["B"] },
      { picks: "one", options: [{ letter: "A", name: "Disk", note: "fast" }] },
    ];

    expect(responses.map((response) => validate(response))).toEqual([true, true, false, false, false, false, false, false, false, false]);
    expect(responses.map(isResponse)).toEqual([true, true, false, false, false, false, false, false, false, false]);
  });

  test("a payload takes an answer's letters and words, text, and an item's id, and refuses another value", () => {
    const validate = strict().compile(PAYLOAD_SCHEMA);

    expect(
      [{ letters: ["A", "C"] }, { words: "for now" }, { letters: ["B"], words: "for now" }, "nhooey/kanban#21", 3, 0, true, null].map(
        (payload) => validate(payload),
      ),
    ).toEqual([true, true, true, true, true, false, false, false]);
  });
});

describe("the fold of what a call declares", () => {
  test("never throws, whatever the input, and judges each event it steps as the fold's verdicts must", () => {
    const input = fc.oneof(
      fc.anything(),
      fc.record({ events: fc.array(fc.oneof(fc.anything(), wildEventArb(MODEL)), { maxLength: 8 }) }),
    );

    fc.assert(
      fc.property(fc.array(eventArb(MODEL), { maxLength: 10 }), input, (log, x) => {
        expect(verdictFaults(MODEL, [...log, ...steppedOf(declaredBy(x, STAMP))])).toEqual([]);
      }),
      { numRuns: 300 },
    );
  });
});

describe("declaredBy", () => {
  test("reads each entry of a call, in order, into its event, stamped with the actor, the turn and the call", () => {
    const input = {
      events: [
        { verb: "raise", args: { kind: "task", owner: "agent", summary: "Rework the loader" } },
        { verb: "start", item: 1 },
      ],
    };

    expect(declaredBy(input, { ...STAMP, at: "2026-12-01T10:00:00Z" })).toEqual([
      {
        event: {
          verb: "raise",
          by: "agent:main",
          in: "t1",
          at: "2026-12-01T10:00:00Z",
          args: { kind: "task", owner: "agent", summary: "Rework the loader" },
          evidence: "toolu_1",
        },
      },
      { event: { verb: "start", item: 1, by: "agent:main", in: "t1", at: "2026-12-01T10:00:00Z", evidence: "toolu_1" } },
    ]);
  });

  test("declares nothing for a call with no events, and refuses as payload an entry of no event's shape, by the key it's wrong at", () => {
    expect(declaredBy({}, STAMP)).toEqual([]);
    expect(declaredBy({ events: [] }, STAMP)).toEqual([]);
    expect(declaredBy({ events: "raise" }, STAMP)).toEqual([{ refused: "payload", key: "events", whole: true }]);
    expect(declaredBy({ verb: "raise", args: {} }, STAMP)).toEqual([{ refused: "payload", key: "verb", whole: true }]);
    expect(declaredBy({ events: [], note: "x" }, STAMP)).toEqual([{ refused: "payload", key: "note", whole: true }]);
    expect(
      declaredBy(
        {
          events: [
            "raise",
            { item: 1 },
            { verb: "start", item: "1" },
            { verb: "note", item: 2, args: "words" },
            { verb: "start", item: 3, by: "user" },
          ],
        },
        STAMP,
      ),
    ).toEqual([
      { refused: "payload" },
      { refused: "payload", item: 1, key: "verb" },
      { refused: "payload", verb: "start", key: "item" },
      { refused: "payload", verb: "note", item: 2, key: "args" },
      { refused: "payload", verb: "start", item: 3, key: "by" },
    ]);
  });

  test("passes over the envelope's keys, whichever an input holds, and refuses any other key besides its events", () => {
    const events = [{ verb: "raise", args: { kind: "task", summary: "Rotate the key" } }];
    const bare = declaredBy({ events }, STAMP);

    expect(
      ENVELOPE_KEYS.map((key) => declaredBy({ events, [key]: {} }, STAMP)),
    ).toEqual(ENVELOPE_KEYS.map(() => bare));
    expect(declaredBy({ events, tool: "x", tool_use_id: "toolu_1", agentId: "a1", requestMeta: {} }, STAMP)).toEqual(bare);
    expect(declaredBy({ events, requestMeta: {}, note: "x" }, STAMP)).toEqual([{ refused: "payload", key: "note", whole: true }]);
  });

  test("never throws, and reads one entry for each of a list's, or one for an input of any other shape", () => {
    fc.assert(
      fc.property(fc.anything(), (input) => {
        const events = (input as { events?: unknown } | null | undefined)?.events;
        const other = isObject(input) && Object.keys(input).some((key) => key !== "events");
        const entries = declaredBy(input, STAMP);

        expect(entries).toHaveLength(other ? 1 : Array.isArray(events) ? events.length : events === undefined ? 0 : 1);
      }),
    );
    fc.assert(
      fc.property(fc.array(fc.anything()), (events) => {
        expect(declaredBy({ events }, STAMP)).toHaveLength(events.length);
      }),
    );
  });

  test("gives back any event of the model by the tool's actor as it was sent, but for the stamp", () => {
    fc.assert(
      fc.property(eventArb(MODEL), (random) => {
        const sent = {
          verb: random.verb,
          ...(random.item === undefined ? {} : { item: random.item }),
          ...(random.args === undefined ? {} : { args: random.args }),
        };
        const [entry] = declaredBy({ events: [sent] }, STAMP);

        expect(entry !== undefined && "event" in entry ? entry.event : undefined).toEqual({ ...sent, ...STAMP });
      }),
    );
  });

  test("leaves a verb the model doesn't hold, or an item no raise took, to the fold", () => {
    expect(steppedOf(declaredBy({ events: [{ verb: "explode", item: 99 }] }, STAMP))).toEqual([
      { verb: "explode", item: 99, by: "agent:main", in: "t1", evidence: "toolu_1" },
    ]);
  });

  test("steps a raise owned outside the session with no watched link, which the fold refuses alone as its invariant says", () => {
    const entries = declaredBy(
      {
        events: [
          { verb: "raise", args: { kind: "task", owner: "external:ci", summary: "The nightly build" } },
          {
            verb: "raise",
            args: {
              kind: "task",
              owner: "external:ci",
              summary: "The nightly build",
              links: [{ rel: "blocked-by", to: "ci:o/r/7" }],
            },
          },
          { verb: "link", item: 1, args: { link: { rel: "blocked-by", to: "ci:o/r/7", remove: true } } },
          { verb: "raise", args: { kind: "task", owner: "agent:main", summary: "Tag the release" } },
        ],
      },
      STAMP,
    );
    const board = fold(MODEL, steppedOf(entries));

    expect(steppedOf(entries).map((event) => event.verb)).toEqual(["raise", "raise", "link", "raise"]);
    expect(boardRefused(board).map((refusal) => refusal.reason)).toEqual(["unwatched", "unwatched"]);
    expect(boardItems(board).map((item) => [item.owner, item.links.length])).toEqual([
      ["external:ci", 1],
      ["agent:main", 0],
    ]);
  });
});
