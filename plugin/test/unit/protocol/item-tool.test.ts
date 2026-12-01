import { describe, test } from "node:test";
import { expect } from "expect";
import { Ajv } from "ajv";
import fc from "fast-check";

import { acceptedCount, boardItems, boardRefused, refusedCount } from "../../../src/items/board.ts";
import { fold, step } from "../../../src/items/fold.ts";
import { isResponse, verbsFor } from "../../../src/protocol/item-model.ts";
import {
  ITEM_ACTOR,
  ITEM_TOOL,
  PAYLOAD_SCHEMA,
  RESPONSE_SCHEMA,
  declaredBy,
  itemToolSchema,
  steppedOf,
} from "../../../src/protocol/item-tool.ts";
import type { Schema } from "../../../src/protocol/item-tool.ts";
import { requiredArgs } from "../../../src/protocol/primitives.ts";
import { PLUGIN } from "../../../src/protocol/instructions.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import { calledAs } from "../../../src/protocol/tools.ts";
import { RENAMED_ACTOR, RENAMED_ITEM } from "../../fixtures/item-spec.ts";
import { eventArb, logArb, wildEventArb } from "../../fixtures/events.ts";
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
    expect(at(verbs["settle"], "properties", "args", "properties", "proof")).toEqual({ type: "string" });
    expect(at(verbs["settle"], "properties", "item", "description")).toBe("The item's id, №12 as 12.");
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
    ];

    expect(responses.map((response) => validate(response))).toEqual([true, true, false, false, false]);
    expect(responses.map(isResponse)).toEqual([true, true, false, false, false]);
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
  test("never throws, whatever the input, and accepts or refuses each event it steps", () => {
    const input = fc.oneof(
      fc.anything(),
      fc.record({ events: fc.array(fc.oneof(fc.anything(), wildEventArb(MODEL)), { maxLength: 8 }) }),
    );

    fc.assert(
      fc.property(fc.array(eventArb(MODEL), { maxLength: 10 }), input, (log, x) => {
        const stepped = steppedOf(declaredBy(x, STAMP));
        const board = fold(MODEL, [...log, ...stepped]);

        expect(acceptedCount(board) + refusedCount(board)).toBe(log.length + stepped.length);
      }),
      { numRuns: 300 },
    );
  });
});

describe("declaredBy", () => {
  test("reads each entry of a call, in order, into its event, stamped with the actor, the turn and the call, leaving the input's other keys", () => {
    const input = {
      tool: calledAs(PLUGIN, ITEM_TOOL),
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

  test("declares nothing for a call with no events, and refuses as payload an entry of no event's shape", () => {
    expect(declaredBy({}, STAMP)).toEqual([]);
    expect(declaredBy({ events: [] }, STAMP)).toEqual([]);
    expect(declaredBy({ events: "raise" }, STAMP)).toEqual([{ refused: "payload" }]);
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
      { refused: "payload", item: 1 },
      { refused: "payload", verb: "start" },
      { refused: "payload", verb: "note", item: 2 },
      { refused: "payload", verb: "start", item: 3 },
    ]);
  });

  test("never throws, and reads one entry for each of a list's", () => {
    fc.assert(
      fc.property(fc.anything(), (input) => {
        const events = (input as { events?: unknown } | null | undefined)?.events;
        const entries = declaredBy(input, STAMP);

        expect(entries).toHaveLength(Array.isArray(events) ? events.length : events === undefined ? 0 : 1);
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
