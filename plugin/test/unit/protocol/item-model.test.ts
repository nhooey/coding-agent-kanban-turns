import { describe, test } from "node:test";
import { expect } from "expect";

import { eventOfWords, guardRefusal, isResponse, mayHold } from "../../../src/protocol/item-model.ts";
import type { Firing } from "../../../src/protocol/item-model.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import type { ItemWords } from "../../../types/index.d.ts";
import { RENAMED_ITEM } from "../../fixtures/item-spec.ts";

const MODEL = SPEC.item;

describe("eventOfWords", () => {
  const WORDS: ItemWords = { item: 3, by: "user", in: "a0000001", words: "Keep it simple", evidence: "prompt-a0000001" };
  const SAID = { item: 3, by: "user", in: "a0000001", evidence: "prompt-a0000001" };

  test("decides each kind of the spec's model by its words: a note on a task, an answer to a question", () => {
    expect(Object.keys(MODEL.kinds).map((kind) => [kind, eventOfWords(MODEL, kind, WORDS)])).toEqual([
      ["task", { verb: "note", ...SAID, args: { words: "Keep it simple" } }],
      ["question", { verb: "resolve", ...SAID, args: { outcome: "answered", payload: { words: "Keep it simple" } } }],
    ]);
  });

  test("decides each kind of the fixture's model, with other names, the same way", () => {
    expect(Object.keys(RENAMED_ITEM.kinds).map((kind) => [kind, eventOfWords(RENAMED_ITEM, kind, WORDS)])).toEqual([
      ["chore", { verb: "remark", ...SAID, args: { words: "Keep it simple" } }],
      ["query", { verb: "settle", ...SAID, args: { outcome: "replied", payload: { words: "Keep it simple" } } }],
      ["alarm", { verb: "remark", ...SAID, args: { words: "Keep it simple" } }],
    ]);
  });

  test("decides nothing for a kind the model lacks, and keeps the time where the words give one", () => {
    expect(eventOfWords(MODEL, "poll", WORDS)).toBeUndefined();
    expect(eventOfWords(MODEL, "task", { ...WORDS, at: "2026-11-28T10:00:00Z" })).toEqual({
      verb: "note",
      ...SAID,
      at: "2026-11-28T10:00:00Z",
      args: { words: "Keep it simple" },
    });
  });
});

/** The agent's firing on an open question it raised, with a default. */
const FIRING: Firing = {
  state: "open",
  kind: "question",
  roles: ["any", "raiser"],
  actor: "agent",
  args: [],
  hasDefault: true,
};

describe("isResponse", () => {
  const response = {
    picks: "one",
    options: [
      { letter: "A", name: "Keep it" },
      { letter: "B", name: "Drop it" },
    ],
    default: "A",
  };

  test("takes a response that picks one or any, with options of unique letters and a default among them", () => {
    expect([isResponse(response), isResponse({ ...response, picks: "any" })]).toEqual([true, true]);
  });

  test("refuses another picks, no options, a letter twice, a default no option has, or a key the shape doesn't name", () => {
    const first = response.options[0] ?? {};

    expect(
      [
        { ...response, picks: "many" },
        { ...response, options: [] },
        { ...response, options: [first, first] },
        { ...response, default: "C" },
        { ...response, colour: "red" },
      ].some(isResponse),
    ).toBe(false);
  });
});

describe("mayHold", () => {
  test("holds where the response's default a condition asks for is there or not known, and not where it's missing", () => {
    expect([
      mayHold({ "has-default": true }, { hasDefault: true }),
      mayHold({ "has-default": true }, {}),
      mayHold({ "has-default": true }, { hasDefault: false }),
    ]).toEqual([true, true, false]);
  });
});

describe("guardRefusal", () => {
  test("lets through a firing every guard allows", () => {
    expect(guardRefusal(MODEL, "assume", FIRING)).toBeUndefined();
  });

  test("refuses a state the verb doesn't fire from, a verb or kind the model doesn't name, as state", () => {
    expect([
      guardRefusal(MODEL, "assume", { ...FIRING, state: "closed" }),
      guardRefusal(MODEL, "shout", FIRING),
      guardRefusal(MODEL, "assume", { ...FIRING, kind: "chore" }),
    ]).toEqual(["state", "state", "state"]);
  });

  test("refuses an actor that holds no role the verb allows, as role", () => {
    expect(guardRefusal(MODEL, "assume", { ...FIRING, roles: ["any"] })).toBe("role");
  });

  test("refuses a condition unmet, of the verb or of the role the actor holds, as condition", () => {
    expect([
      guardRefusal(MODEL, "assume", { ...FIRING, hasDefault: false }),
      guardRefusal(MODEL, "assume", { ...FIRING, kind: "task" }),
      guardRefusal(MODEL, "assume", { ...FIRING, actor: "user" }),
    ]).toEqual(["condition", "condition", "condition"]);
  });
});
