import { describe, test } from "node:test";
import { expect } from "expect";

import {
  ANSWER_IN_WORDS,
  answerRuleOf,
  argOfType,
  classOf,
  drawnOn,
  eventOfWords,
  guardRefusal,
  isOptions,
  isResponse,
  mayHold,
  movesState,
  mustChange,
  personMay,
  personRoles,
  setFields,
} from "../../../src/protocol/item-model.ts";
import type { Firing } from "../../../src/protocol/item-model.ts";
import { answerOfWords } from "../../../src/protocol/picks.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import type { EventRule, ItemWords } from "../../../types/index.d.ts";
import { RENAMED_ITEM } from "../../fixtures/item-spec.ts";

const MODEL = SPEC.item;

describe("classOf", () => {
  test("gives the part before the colon, or the whole of a bare class", () => {
    expect([classOf("agent:main"), classOf("user")]).toEqual(["agent", "user"]);
  });
});

describe("drawnOn", () => {
  test("draws a control on every kind, or on the kinds its `when` names alone", () => {
    expect([
      drawnOn(MODEL.controls.done, "question"),
      drawnOn(MODEL.controls.note, "task"),
      drawnOn(MODEL.controls.note, "question"),
      drawnOn(RENAMED_ITEM.controls.remark, "alarm"),
      drawnOn(RENAMED_ITEM.controls.remark, "query"),
    ]).toEqual([true, true, false, true, false]);
  });
});

describe("eventOfWords", () => {
  const WORDS: ItemWords = { item: 3, by: "user", in: "a0000001", words: "Keep it simple", evidence: "prompt-a0000001" };
  const SAID = { item: 3, by: "user", in: "a0000001", evidence: "prompt-a0000001" };

  test("decides each kind of the spec's model by its words: a note on a task, an answer to a question", () => {
    expect(Object.keys(MODEL.kinds).map((kind) => [kind, eventOfWords(MODEL, kind, WORDS, ANSWER_IN_WORDS)])).toEqual([
      ["task", { verb: "note", ...SAID, args: { words: "Keep it simple" } }],
      ["question", { verb: "resolve", ...SAID, args: { outcome: "answered", payload: { words: "Keep it simple" } } }],
    ]);
  });

  test("decides each kind of the fixture's model, with other names, the same way", () => {
    expect(Object.keys(RENAMED_ITEM.kinds).map((kind) => [kind, eventOfWords(RENAMED_ITEM, kind, WORDS, ANSWER_IN_WORDS)])).toEqual([
      ["chore", { verb: "remark", ...SAID, args: { words: "Keep it simple" } }],
      ["query", { verb: "settle", ...SAID, args: { outcome: "replied", payload: { words: "Keep it simple" } } }],
      ["alarm", { verb: "remark", ...SAID, args: { words: "Keep it simple" } }],
    ]);
  });

  test("by answerOfWords, words that are exactly a pick answer a question with its letters, and are a task's note as they are, a bare letter included", () => {
    const picked = (words: string) => ({ ...WORDS, words });

    expect(eventOfWords(MODEL, "question", picked("A, C"), answerOfWords)).toEqual({
      verb: "resolve",
      ...SAID,
      args: { outcome: "answered", payload: { letters: ["A", "C"] } },
    });
    expect(eventOfWords(MODEL, "question", picked("{C,A}"), answerOfWords)?.args).toEqual({
      outcome: "answered",
      payload: { letters: ["A", "C"] },
    });
    expect(eventOfWords(MODEL, "question", picked("B"), answerOfWords)?.args).toEqual({ outcome: "answered", payload: { letters: ["B"] } });
    expect(eventOfWords(MODEL, "question", picked("I think so"), answerOfWords)?.args).toEqual({
      outcome: "answered",
      payload: { words: "I think so" },
    });
    expect(eventOfWords(MODEL, "task", picked("A"), answerOfWords)).toEqual({ verb: "note", ...SAID, args: { words: "A" } });
    expect(eventOfWords(MODEL, "task", picked("A, C"), answerOfWords)?.args).toEqual({ words: "A, C" });
  });

  test("by ANSWER_IN_WORDS, an answer's words stay words, and the event decided is the same", () => {
    const picked = { ...WORDS, words: "A, C" };

    expect(eventOfWords(MODEL, "question", picked, ANSWER_IN_WORDS)?.args).toEqual({ outcome: "answered", payload: { words: "A, C" } });
    expect(eventOfWords(MODEL, "question", picked, ANSWER_IN_WORDS)?.verb).toBe(eventOfWords(MODEL, "question", picked, answerOfWords)?.verb);
  });

  test("decides nothing for a kind the model lacks, and keeps the time where the words give one", () => {
    expect(eventOfWords(MODEL, "poll", WORDS, ANSWER_IN_WORDS)).toBeUndefined();
    expect(eventOfWords(MODEL, "task", { ...WORDS, at: "2026-11-28T10:00:00Z" }, ANSWER_IN_WORDS)).toEqual({
      verb: "note",
      ...SAID,
      at: "2026-11-28T10:00:00Z",
      args: { words: "Keep it simple" },
    });
  });
});

describe("movesState", () => {
  test("holds for each event that moves the item to a state, and not for a note, a link, a kept item or an edit", () => {
    expect(Object.entries(MODEL.events).flatMap(([verb, rule]) => (movesState(rule) ? [] : [verb]))).toEqual(["link", "note", "keep", "edit", "observe"]);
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

describe("isOptions", () => {
  const keep = { letter: "A", name: "Keep it" };
  const drop = { letter: "B", name: "Drop it", consequence: "it's gone", pros: ["smaller"], cons: [] };

  test("takes one option or more, each a letter and a name with what it says of itself, each letter once", () => {
    expect([isOptions([keep]), isOptions([keep, drop])]).toEqual([true, true]);
  });

  test("refuses none, a letter twice, an option without a letter or a name, empty ones, another key, words of another type, or no list", () => {
    expect(
      [
        [],
        [keep, { ...drop, letter: "A" }],
        [{ letter: "A" }],
        [{ name: "Keep it" }],
        [{ letter: "", name: "Keep it" }],
        [{ letter: "A", name: "" }],
        [{ ...keep, note: "fast" }],
        [{ ...keep, pros: "smaller" }],
        [{ ...keep, consequence: 3 }],
        keep,
        "A",
      ].map(isOptions),
    ).toEqual([false, false, false, false, false, false, false, false, false, false, false]);
  });
});

describe("setFields", () => {
  test("gives the fields an event's sets set, in order: those it must give, or those it may leave out", () => {
    const rule: EventRule = {
      from: ["open"],
      by: ["raiser"],
      effects: [{ set: "owner" }, { set: "summary", optional: true }, "keep", { set: "body", optional: true }, { unset: "resolution" }],
    };

    expect([setFields(rule, false), setFields(rule, true), setFields(MODEL.events.edit, true), setFields(MODEL.events.assign, false)]).toEqual([
      ["owner"],
      ["summary", "body"],
      ["summary", "body"],
      ["owner"],
    ]);
  });
});

describe("mustChange", () => {
  const rule = (effects: EventRule["effects"], more: Partial<EventRule> = {}): EventRule => ({
    from: ["open"],
    by: ["raiser"],
    effects,
    ...more,
  });

  test("holds where each effect changes the item only by an argument given, an optional set or options, beside keep alone", () => {
    expect([
      mustChange(MODEL.events.edit),
      mustChange(RENAMED_ITEM.events.amend),
      mustChange(rule(["options"])),
      mustChange(rule([{ set: "summary", optional: true }])),
      mustChange(rule(["options", "keep"])),
    ]).toEqual([true, true, true, true, true]);
  });

  test("doesn't hold where an effect acts whatever is given, the event moves the item, or no effect changes it by an argument", () => {
    expect([
      mustChange(rule([{ set: "summary", optional: true }, "note"])),
      mustChange(rule([{ set: "summary", optional: true }, { set: "owner" }])),
      mustChange(rule(["options", "link"])),
      mustChange(rule([{ set: "summary", optional: true }], { to: "active" })),
      mustChange(rule(["keep"])),
      mustChange(rule([])),
      mustChange(MODEL.events.raise),
      mustChange(MODEL.events.keep),
    ]).toEqual([false, false, false, false, false, false, false, false]);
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

describe("the person's roles", () => {
  test("are the user, any actor and the owner, and the raiser only where the person may raise an item", () => {
    expect(personRoles(MODEL)).toEqual(["user", "any", "owner", "raiser"]);
    expect(
      personRoles({ ...MODEL, events: { ...MODEL.events, raise: { ...MODEL.events.raise, by: [{ role: "any", when: { actor: ["agent"] } }] } } }),
    ).toEqual(["user", "any", "owner"]);
  });

  test("let the person fire what a role of theirs allows on the facts", () => {
    expect(personMay(MODEL, MODEL.events.resolve, { kind: "question", outcome: "answered" })).toBe(true);
    expect(personMay(MODEL, MODEL.events.resolve, { kind: "task", outcome: "failed" })).toBe(false);
    expect(personMay(MODEL, MODEL.events.assume, { kind: "question" })).toBe(false);
  });
});

describe("argOfType", () => {
  test("names an event's first argument of a type, or none", () => {
    expect(argOfType(MODEL.events.resolve, "payload")).toBe("payload");
    expect(argOfType(MODEL.events.resolve, "evidence")).toBe("cites");
    expect(argOfType(MODEL.events.start, "words")).toBeUndefined();
  });
});

describe("answerRuleOf", () => {
  test("is the event and outcome the person answers a question with, and the arguments it takes them by", () => {
    expect(answerRuleOf(MODEL)).toEqual({ verb: "resolve", outcome: "answered", outcomeArg: "outcome", payloadArg: "payload" });
  });

  test("is none for a model in which the person may close nothing with an answer", () => {
    const resolve = { ...MODEL.events.resolve, by: [{ role: "owner", when: { actor: ["agent"] } }] };

    expect(answerRuleOf({ ...MODEL, events: { ...MODEL.events, resolve } })).toBeUndefined();
  });
});
