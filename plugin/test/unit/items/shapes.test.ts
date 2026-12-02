import { describe, test } from "node:test";
import { expect } from "expect";

import {
  answerFault,
  answerReadingOf,
  editedResponse,
  isAnswer,
  isArg,
  isFieldValue,
  isId,
  isIds,
  isLink,
  isPayload,
  isSameOptions,
  isSameResponse,
  lettersOf,
  linkedItems,
  namedIds,
  OPTION_LETTERS,
  optionsFault,
  strayLetter,
} from "../../../src/items/shapes.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import type { Response } from "../../../types/index.d.ts";

const MODEL = SPEC.item;

const RESPONSE: Response = {
  picks: "one",
  options: [
    { letter: "A", name: "Keep it" },
    { letter: "B", name: "Drop it" },
  ],
  default: "A",
};

describe("isId and isIds", () => {
  test("take a whole number, 1 or more, and lists of them", () => {
    expect([isId(1), isId(0), isId(1.5), isId("1"), isIds([1, 2]), isIds([1, 0]), isIds([])]).toEqual([
      true,
      false,
      false,
      false,
      true,
      false,
      true,
    ]);
  });
});

describe("strayLetter", () => {
  test("names the first letter that isn't one of the reference grammar's, A to Z, and none where each is", () => {
    expect(OPTION_LETTERS).toEqual(SPEC.reference.letters);
    expect([
      strayLetter(["A", "Z"]),
      strayLetter(["A", "b", "c"]),
      strayLetter(["AB"]),
      strayLetter(["1"]),
      strayLetter([""]),
      strayLetter([]),
    ]).toEqual([undefined, "b", "AB", "1", "", undefined]);
  });
});

describe("lettersOf and isSameOptions", () => {
  test("give a response's letters, and none for no response", () => {
    expect([lettersOf(RESPONSE), lettersOf(undefined)]).toEqual([["A", "B"], []]);
  });

  test("tell options the same only letter for letter and word for word", () => {
    const renamed = { ...RESPONSE, options: [{ letter: "A", name: "Keep all" }, { letter: "B", name: "Drop it" }] };
    const pro = { ...RESPONSE, options: [{ letter: "A", name: "Keep it", pros: ["fast"] }, { letter: "B", name: "Drop it" }] };

    expect([
      isSameOptions(RESPONSE, { ...RESPONSE, default: "B" }),
      isSameOptions(RESPONSE, renamed),
      isSameOptions(RESPONSE, pro),
      isSameOptions(undefined, undefined),
    ]).toEqual([true, false, false, true]);
  });

  test("tell options the same where they differ only in what's drawn of none: an empty consequence, empty pros or empty cons", () => {
    const blank = {
      ...RESPONSE,
      options: [{ letter: "A", name: "Keep it", consequence: "", pros: [], cons: [] }, { letter: "B", name: "Drop it" }],
    };

    expect(isSameOptions(RESPONSE, blank)).toBe(true);
  });
});

describe("isSameResponse", () => {
  const blank = { ...RESPONSE, options: [{ letter: "A", name: "Keep it", pros: [] }, { letter: "B", name: "Drop it" }] };

  test("tells two responses the same where their picks, default, retired letters and options are, the options as isSameOptions reads them", () => {
    expect([
      isSameResponse(RESPONSE, { ...RESPONSE }),
      isSameResponse(RESPONSE, blank),
      isSameResponse(undefined, undefined),
    ]).toEqual([true, true, true]);
  });

  test("tells them apart where any of those differ, or one is none", () => {
    expect([
      isSameResponse(RESPONSE, { ...RESPONSE, picks: "any" }),
      isSameResponse(RESPONSE, { ...RESPONSE, default: "B" }),
      isSameResponse(RESPONSE, { ...RESPONSE, retired: ["C"] }),
      isSameResponse(RESPONSE, { ...RESPONSE, options: [{ letter: "A", name: "Keep all" }, { letter: "B", name: "Drop it" }] }),
      isSameResponse(RESPONSE, undefined),
    ]).toEqual([false, false, false, false, false]);
  });
});

describe("isAnswer", () => {
  test("takes letters the response offers, words, or both", () => {
    expect(
      [{ letters: ["B"] }, { words: "neither" }, { letters: ["A"], words: "for now" }].every((answer) =>
        isAnswer(answer, RESPONSE),
      ),
    ).toBe(true);
  });

  test("refuses a letter it doesn't offer, one twice, nothing, or another key", () => {
    expect(
      [{ letters: ["C"] }, { letters: ["A", "A"] }, {}, { letters: [] }, { pick: "A" }].some((answer) =>
        isAnswer(answer, RESPONSE),
      ),
    ).toBe(false);
  });

  test("takes one letter where the response picks one, and any number where it picks any", () => {
    expect([isAnswer({ letters: ["A", "B"] }, RESPONSE), isAnswer({ letters: ["A", "B"] }, { ...RESPONSE, picks: "any" })]).toEqual([
      false,
      true,
    ]);
  });
});

describe("answerFault", () => {
  test("names a letter the response doesn't offer as option, ahead of more letters than it picks, which is picks", () => {
    expect([
      answerFault({ letters: ["C"] }, RESPONSE),
      answerFault({ letters: ["A", "C"] }, RESPONSE),
      answerFault({ letters: ["A", "B"] }, RESPONSE),
    ]).toEqual(["option", "option", "picks"]);
  });

  test("names a letter the response has retired as edited, ahead of a letter it never offered and of more letters than it picks", () => {
    const retired: Response = { ...RESPONSE, retired: ["C"] };

    expect([
      answerFault({ letters: ["C"] }, retired),
      answerFault({ letters: ["D", "C"] }, retired),
      answerFault({ letters: ["A", "C"] }, retired),
      answerFault({ letters: ["D"] }, retired),
      answerFault({ letters: ["A"] }, retired),
    ]).toEqual(["edited", "edited", "edited", "option", undefined]);
  });

  test("names no fault in an answer the response takes, nor in one of another shape, which the payload's test refuses", () => {
    expect([
      answerFault({ letters: ["B"] }, RESPONSE),
      answerFault({ letters: ["A", "B"] }, { ...RESPONSE, picks: "any" }),
      answerFault({ words: "neither" }, RESPONSE),
      answerFault({ pick: "A" }, RESPONSE),
    ]).toEqual([undefined, undefined, undefined, undefined]);
  });

  test("names no fault in letters of an answer badly shaped anyway, a key beside them, a letter twice or words that aren't text, which stay the payload's", () => {
    expect([
      answerFault({ letters: ["C"], colour: "blue" }, RESPONSE),
      answerFault({ letters: ["A", "A"] }, RESPONSE),
      answerFault({ letters: ["A", "A"] }, { ...RESPONSE, picks: "any" }),
      answerFault({ letters: ["C"], words: 3 }, RESPONSE),
    ]).toEqual([undefined, undefined, undefined, undefined]);
  });
});

describe("editedResponse", () => {
  const [KEEP, DROP] = RESPONSE.options;
  const OTHER = { letter: "C", name: "Keep both" };

  test("gives the options in their order, each letter dropped retired after those retired before, the picks and the default kept", () => {
    expect([
      editedResponse(RESPONSE, [DROP, KEEP]),
      editedResponse(RESPONSE, [KEEP, OTHER]),
      editedResponse({ ...RESPONSE, retired: ["D"] }, [KEEP]),
    ]).toEqual([
      { ...RESPONSE, options: [DROP, KEEP] },
      { ...RESPONSE, options: [KEEP, OTHER], retired: ["B"] },
      { ...RESPONSE, options: [KEEP], retired: ["D", "B"] },
    ]);
  });

  test("gives none for no response, no options or options of another shape, a letter twice, a letter the response has given other words, a retired letter, or the default's letter dropped", () => {
    expect([
      editedResponse(undefined, [KEEP]),
      editedResponse(RESPONSE, []),
      editedResponse(RESPONSE, [{ letter: "A" }]),
      editedResponse(RESPONSE, "A"),
      editedResponse(RESPONSE, [KEEP, { ...OTHER, letter: "A" }]),
      editedResponse(RESPONSE, [KEEP, { ...DROP, name: "Drop it all" }]),
      editedResponse({ ...RESPONSE, retired: ["C"] }, [KEEP, OTHER]),
      editedResponse(RESPONSE, [DROP]),
    ]).toEqual([undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined]);
  });

  test("gives the default chosen, with the options given or those held, the default's letter left out where another takes its place, and none to a response with no default", () => {
    expect([
      editedResponse(RESPONSE, [DROP, OTHER], "C"),
      editedResponse(RESPONSE, undefined, "B"),
      editedResponse({ picks: "one", options: RESPONSE.options }, undefined, "B"),
    ]).toEqual([{ ...RESPONSE, options: [DROP, OTHER], default: "C", retired: ["A"] }, { ...RESPONSE, default: "B" }, undefined]);
  });
});

describe("optionsFault", () => {
  const [KEEP, DROP] = RESPONSE.options;
  const OTHER = { letter: "C", name: "Keep both" };

  test("names why options can't be a response's, with the letter at fault, first that it has none, then their shape, a retired letter, a letter given other words and the default's left out", () => {
    expect([
      optionsFault(undefined, [KEEP]),
      optionsFault(RESPONSE, [KEEP, KEEP]),
      optionsFault({ ...RESPONSE, retired: ["C"] }, [KEEP, OTHER, { ...DROP, name: "Drop it all" }]),
      optionsFault(RESPONSE, [KEEP, { ...DROP, name: "Drop it all" }]),
      optionsFault(RESPONSE, [DROP, OTHER]),
    ]).toEqual([
      { fault: "none" },
      { fault: "shape" },
      { fault: "retired", letter: "C" },
      { fault: "reworded", letter: "B" },
      { fault: "default", letter: "A" },
    ]);
  });

  test("names a default given that no option after the edit has, or a retired one, and none where a default given takes the place of the one left out", () => {
    expect([
      optionsFault(RESPONSE, [DROP, OTHER], "C"),
      optionsFault(RESPONSE, undefined, "B"),
      optionsFault(RESPONSE, [DROP, OTHER], "A"),
      optionsFault(RESPONSE, undefined, "C"),
      optionsFault(RESPONSE, undefined, 3),
      optionsFault({ ...RESPONSE, retired: ["C"] }, undefined, "C"),
      optionsFault(undefined, undefined, "A"),
    ]).toEqual([
      undefined,
      undefined,
      { fault: "unoffered", letter: "A" },
      { fault: "unoffered", letter: "C" },
      { fault: "unoffered" },
      { fault: "retired", letter: "C" },
      { fault: "none" },
    ]);
  });

  test("names a default given to a response that has none, with the options or alone, before a stray letter, and none where only options are given", () => {
    const UNDEFAULTED: Response = { picks: "one", options: RESPONSE.options };

    expect([
      optionsFault(UNDEFAULTED, undefined, "B"),
      optionsFault(UNDEFAULTED, [KEEP, DROP, OTHER], "C"),
      optionsFault(UNDEFAULTED, undefined, "b"),
      optionsFault(UNDEFAULTED, undefined, 3),
      optionsFault(UNDEFAULTED, [KEEP, OTHER]),
    ]).toEqual([
      { fault: "undefaulted", letter: "B" },
      { fault: "undefaulted", letter: "C" },
      { fault: "undefaulted", letter: "b" },
      { fault: "undefaulted" },
      undefined,
    ]);
  });

  test("names a letter, among the options or as the default, that isn't one of the reference grammar's, before a retired one", () => {
    expect([
      optionsFault(RESPONSE, [KEEP, DROP, { ...OTHER, letter: "c" }]),
      optionsFault({ ...RESPONSE, retired: ["C"] }, [KEEP, OTHER, { ...OTHER, letter: "CC" }]),
      optionsFault(RESPONSE, undefined, "b"),
      optionsFault(RESPONSE, [KEEP, DROP, { ...OTHER, letter: "Z" }]),
    ]).toEqual([{ fault: "stray", letter: "c" }, { fault: "stray", letter: "CC" }, { fault: "stray", letter: "b" }, undefined]);
  });

  test("names no letter given other words where an option only adds what's drawn of none: an empty consequence, empty pros or empty cons", () => {
    expect([
      optionsFault(RESPONSE, [{ ...KEEP, consequence: "" }, DROP]),
      optionsFault(RESPONSE, [{ ...KEEP, pros: [], cons: [] }, DROP]),
    ]).toEqual([undefined, undefined]);
  });

  test("names none for options editedResponse takes, and only for those", () => {
    const cases: readonly (readonly [Response | undefined, unknown])[] = [
      [RESPONSE, [DROP, KEEP]],
      [RESPONSE, [KEEP, OTHER]],
      [undefined, [KEEP]],
      [RESPONSE, []],
      [{ ...RESPONSE, retired: ["C"] }, [KEEP, OTHER]],
    ];

    expect(cases.map(([response, given]) => optionsFault(response, given) === undefined)).toEqual(
      cases.map(([response, given]) => editedResponse(response, given) !== undefined),
    );
  });
});

describe("answerReadingOf", () => {
  test("reads words that are exactly a pick the question takes as its letters", () => {
    expect(answerReadingOf(RESPONSE)("B")).toEqual({ letters: ["B"] });
    expect(answerReadingOf({ ...RESPONSE, picks: "any" })("B, A")).toEqual({ letters: ["A", "B"] });
  });

  test("reads a pick a question with options doesn't take as its letters too, a letter it doesn't offer or more than it picks, for the fold to refuse", () => {
    expect(answerReadingOf(RESPONSE)("C")).toEqual({ letters: ["C"] });
    expect(answerReadingOf(RESPONSE)("A, B")).toEqual({ letters: ["A", "B"] });
  });

  test("reads a pick on a question with no options as words, as it has no letters to miss", () => {
    expect(answerReadingOf(undefined)("A")).toEqual({ words: "A" });
    expect(answerReadingOf(undefined)("b")).toEqual({ words: "b" });
  });

  test("reads a pick typed in lower case as its letters upper-cased, one it takes or not", () => {
    expect([answerReadingOf(RESPONSE)("b"), answerReadingOf(RESPONSE)("d"), answerReadingOf(RESPONSE)("a, b")]).toEqual([
      { letters: ["B"] },
      { letters: ["D"] },
      { letters: ["A", "B"] },
    ]);
  });

  test("reads other words as words", () => {
    expect(answerReadingOf(RESPONSE)("keep it")).toEqual({ words: "keep it" });
  });
});

describe("isLink, linkedItems and namedIds", () => {
  test("take a link of a relation the model names, to a target of a type it takes", () => {
    expect([
      isLink(MODEL, { rel: "blocked-by", to: "item:2" }),
      isLink(MODEL, { rel: "blocked-by", to: "github:o/r#1", remove: true }),
      isLink(MODEL, { rel: "supersedes", to: "github:o/r#1" }),
      isLink(MODEL, { rel: "about", to: "item:2" }),
      isLink(MODEL, { rel: "follows", to: "item:2" }),
      isLink(MODEL, { rel: "blocked-by", to: "item:01" }),
      isLink(MODEL, { rel: "blocked-by", to: "item:0" }),
    ]).toEqual([true, true, false, false, false, false, false]);
  });

  test("take a target that's no item only of a type the spec gives, whose class the relation takes, and of its form", () => {
    expect([
      isLink(MODEL, { rel: "blocked-by", to: "shell:b3f1" }),
      isLink(MODEL, { rel: "about", to: "ci:o/r/7" }),
      isLink(MODEL, { rel: "blocked-by", to: "task:3" }),
      isLink(MODEL, { rel: "about", to: "ask:toolu_1" }),
      isLink(MODEL, { rel: "blocked-by", to: "pager:x" }),
      isLink(MODEL, { rel: "blocked-by", to: "github:o/r" }),
      isLink(MODEL, { rel: "blocked-by", to: "just words" }),
    ]).toEqual([true, true, false, false, false, false, false]);
  });

  test("refuse a target that looks like an item's but for its case or a space around it, rather than take it as an entity", () => {
    expect(
      ["Item:1", "ITEM:2", " item:1", "item:1 "].flatMap((to) => [
        isLink(MODEL, { rel: "blocked-by", to }),
        isLink(MODEL, { rel: "about", to }),
      ]),
    ).toEqual(Array.from({ length: 8 }, () => false));
  });

  test("name the items a link, a list of links or a list of ids names", () => {
    expect([
      linkedItems([{ rel: "about", to: "item:2" }, { rel: "about", to: "github:o/r#1" }]),
      namedIds("link", { rel: "about", to: "item:3" }),
      namedIds("items", [4, 5]),
      namedIds("words", "item:6"),
    ]).toEqual([[2], [3], [4, 5], []]);
  });
});

describe("isArg", () => {
  test("judges an actor, items, a link and a string by their type, and leaves an outcome and a payload to the fold", () => {
    expect([
      isArg(MODEL, "actor", "agent:main"),
      isArg(MODEL, "actor", "robot"),
      isArg(MODEL, "items", [1]),
      isArg(MODEL, "link", { rel: "about", to: "github:o/r#1" }),
      isArg(MODEL, "words", ""),
      isArg(MODEL, "outcome", 7),
      isArg(MODEL, "payload", {}),
    ]).toEqual([true, false, true, true, false, true, true]);
  });

  test("judges options as a response's: one or more, each a letter and a name, and each letter once", () => {
    expect([
      isArg(MODEL, "options", RESPONSE.options),
      isArg(MODEL, "options", []),
      isArg(MODEL, "options", [{ letter: "A" }]),
      isArg(MODEL, "options", [RESPONSE.options[0], RESPONSE.options[0]]),
      isArg(MODEL, "options", "A"),
    ]).toEqual([true, false, false, false, false]);
  });

  test("judges a target by the types the spec gives, and leaves a status to the fold, which reads it by its target's type", () => {
    expect([
      isArg(MODEL, "target", "shell:b3f1"),
      isArg(MODEL, "target", "task:3"),
      isArg(MODEL, "target", "pager:x"),
      isArg(MODEL, "target", 7),
      isArg(MODEL, "status", "completed"),
      isArg(MODEL, "status", ""),
    ]).toEqual([true, true, false, false, true, false]);
  });
});

describe("isPayload", () => {
  test("takes none, an answer, text and an item among the items, by the outcome's type", () => {
    expect([
      isPayload("none", undefined, undefined, 0),
      isPayload("none", "x", undefined, 0),
      isPayload("answer", { letters: ["A"] }, RESPONSE, 0),
      isPayload("text", "broke on CI", undefined, 0),
      isPayload("item", 2, undefined, 2),
      isPayload("item", 3, undefined, 2),
    ]).toEqual([true, false, true, true, true, false]);
  });
});

describe("isFieldValue", () => {
  test("judges a field's value by its type: an actor, a kind, a preset, a response, links, text, or one of a list", () => {
    expect([
      isFieldValue(MODEL, "actor", "user"),
      isFieldValue(MODEL, "kind", "task"),
      isFieldValue(MODEL, "kind", "chore"),
      isFieldValue(MODEL, "preset", "decision"),
      isFieldValue(MODEL, "response", RESPONSE),
      isFieldValue(MODEL, "links", [{ rel: "blocked-by", to: "item:1" }]),
      isFieldValue(MODEL, "links", [{ rel: "blocked-by", to: "item:1", remove: true }]),
      isFieldValue(MODEL, "text", "Deploy"),
      isFieldValue(MODEL, ["low", "high"], "high"),
      isFieldValue(MODEL, "id", 1),
    ]).toEqual([true, true, false, true, true, true, false, true, true, false]);
  });

  test("takes a response only where each option's letter is one of the reference grammar's", () => {
    expect([
      isFieldValue(MODEL, "response", { ...RESPONSE, options: [{ letter: "A", name: "Keep it" }, { letter: "Z", name: "Drop it" }] }),
      isFieldValue(MODEL, "response", { ...RESPONSE, options: [{ letter: "A", name: "Keep it" }, { letter: "b", name: "Drop it" }] }),
      isFieldValue(MODEL, "response", { picks: "one", options: [{ letter: "a", name: "Keep it" }], default: "a" }),
    ]).toEqual([true, false, false]);
  });
});
