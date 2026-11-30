// The letters a reference picks: one written bare, several between braces,
// and the rules a pick is read by, each in a test of its own, so a change
// to one shows here alone.

import { describe, test } from "node:test";
import { expect } from "expect";
import fc from "fast-check";

import {
  PICK_PATTERN,
  PICK_TOKEN,
  answerOfWords,
  asPick,
  pickEnd,
  pickInWords,
  pickOf,
  pickText,
  upperLetters,
} from "../../../src/protocol/picks.ts";
import { SPEC } from "../../../src/protocol/spec.ts";

const LETTERS = SPEC.reference.letters;

describe("pickText", () => {
  test("writes one letter bare", () => {
    expect(pickText(["B"])).toBe("B");
  });

  test("writes several between braces, parted by commas with no space, in the order given", () => {
    expect(pickText(["A", "C"])).toBe("{A,C}");
    expect(pickText(["A", "B", "D"])).toBe("{A,B,D}");
  });

  test("writes nothing for no letters", () => {
    expect(pickText([])).toBe("");
  });

  test("writes by the spec's braces and separator", () => {
    expect(pickText(["A", "C"], { ...LETTERS, braces: { open: "<", close: ">" }, separator: "+" })).toBe("<A+C>");
  });
});

describe("asPick", () => {
  test("is the letters once each, in the letters' order", () => {
    expect(asPick(["C", "A", "C"])).toEqual(["A", "C"]);
    expect(asPick([])).toEqual([]);
  });
});

describe("pickOf", () => {
  test("reads one bare letter", () => {
    expect(pickOf("B")).toEqual(["B"]);
  });

  test("reads several letters between braces", () => {
    expect(pickOf("{A,C}")).toEqual(["A", "C"]);
  });

  test("reads no letter outside the spec's range, no lowercase letter, no empty braces and no space among them", () => {
    for (const text of ["b", "1", "{}", "{A,}", "{A,,C}", "{A C}", "{A, C}", "{A,C", "AB", "A, C"]) {
      expect([text, pickOf(text)]).toEqual([text, undefined]);
    }
  });

  test("reads what pickText writes, for any letters in order", () => {
    const letters = fc
      .uniqueArray(fc.constantFrom(..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"), { minLength: 1, maxLength: 6 })
      .map((each) => each.toSorted());

    fc.assert(fc.property(letters, (each) => expect(pickOf(pickText(each))).toEqual(each)));
  });
});

describe("the brace form's rules", () => {
  test("letters listed outside braces read as the same letters braced", () => {
    expect(pickOf("A,C")).toEqual(["A", "C"]);
    expect(pickOf("A,C")).toEqual(pickOf("{A,C}"));
    expect(pickOf("C,A,C")).toEqual(["A", "C"]);
  });

  test("one letter left in braces by a hand edit reads as the letter bare", () => {
    expect(pickOf("{B}")).toEqual(["B"]);
  });

  test("letters typed out of order, or twice, read as the same pick", () => {
    expect(pickOf("{C,A}")).toEqual(["A", "C"]);
    expect(pickOf("{C,A,C}")).toEqual(["A", "C"]);
  });
});

describe("the comma rule after a dot: a further letter follows the comma with no space, and ends a word", () => {
  test("ends a pick after its last further letter", () => {
    expect(pickEnd("A,C", 0)).toBe(3);
    expect(pickEnd("A,C,D, 4 done", 0)).toBe(5);
    expect(pickEnd("A,C: words", 0)).toBe(3);
    expect(pickEnd("A,C, 13 done", 0)).toBe(3);
  });

  test("ends a pick at its letter where the comma is followed by a space, a number or a longer word", () => {
    expect(pickEnd("A, 13.B", 0)).toBe(1);
    expect(pickEnd("A, and then the tests", 0)).toBe(1);
    expect(pickEnd("A, C", 0)).toBe(1);
    expect(pickEnd("A,Carol", 0)).toBe(1);
    expect(pickEnd("A,C1", 0)).toBe(1);
    expect(pickEnd("A,C,Dave", 0)).toBe(3);
    expect(pickEnd("A;C", 0)).toBe(1);
  });

  test("ends a braced pick at its closing brace, and none whose braces hold anything but letters and commas", () => {
    expect(pickEnd("{A,C}: more", 0)).toBe(5);
    expect(pickEnd("12.{C,A} x", 3)).toBe(8);
    expect(pickEnd("{A, C}", 0)).toBeUndefined();
    expect(pickEnd("{A,C", 0)).toBeUndefined();
  });

  test("is undefined where no letter or brace opens a pick", () => {
    expect(pickEnd("x", 0)).toBeUndefined();
    expect(pickEnd("", 0)).toBeUndefined();
  });

  test("is PICK_PATTERN's match, so a reply's reference after a dot reads its letters alike", () => {
    expect(new RegExp(`^(?:${PICK_PATTERN})`).exec("A,C,Dave")?.[0]).toBe("A,C");
    expect(new RegExp(`^(?:${PICK_PATTERN})`).exec("A, C")?.[0]).toBe("A");
  });
});

describe("words that are exactly a pick are the pick", () => {
  test("one letter, letters listed with or without spaces round the comma, and letters between braces", () => {
    expect(pickInWords("B")).toEqual(["B"]);
    expect(pickInWords(" B ")).toEqual(["B"]);
    expect(pickInWords("A,C")).toEqual(["A", "C"]);
    expect(pickInWords("A, C")).toEqual(["A", "C"]);
    expect(pickInWords("C ,A")).toEqual(["A", "C"]);
    expect(pickInWords("{A,C}")).toEqual(["A", "C"]);
    expect(pickInWords("{A, C}")).toEqual(["A", "C"]);
  });

  test("words that open on a capital, or hold anything else, are words", () => {
    for (const text of ["I think so", "A, Carol", "B?", "A or C", "", "b"]) {
      expect([text, pickInWords(text)]).toEqual([text, undefined]);
    }
  });
});

describe("answerOfWords, the one place an answer in words becomes letters", () => {
  test("is the letters of words that are exactly a pick, else the words", () => {
    expect(answerOfWords("A, C")).toEqual({ letters: ["A", "C"] });
    expect(answerOfWords(" B ")).toEqual({ letters: ["B"] });
    expect(answerOfWords("{C, A}")).toEqual({ letters: ["A", "C"] });
    expect(answerOfWords("A, Carol")).toEqual({ words: "A, Carol" });
    expect(answerOfWords("I think so")).toEqual({ words: "I think so" });
  });

  test("reads a pick in either case as its letters upper-cased, and other words as typed", () => {
    expect([answerOfWords("b"), answerOfWords("a, c"), answerOfWords("{c, A}"), answerOfWords("a, carol"), answerOfWords("i think so")]).toEqual([
      { letters: ["B"] },
      { letters: ["A", "C"] },
      { letters: ["A", "C"] },
      { words: "a, carol" },
      { words: "i think so" },
    ]);
  });

  test("leaves a pick after a dot and in a reply's reference upper case alone", () => {
    expect([pickOf("b"), pickInWords("b"), pickEnd("b", 0)]).toEqual([undefined, undefined, undefined]);
  });
});

describe("upperLetters", () => {
  test("upper-cases the range's letters typed in lower case, and no other character", () => {
    expect([upperLetters("a, b"), upperLetters("{a,C}"), upperLetters("ı ß é 1")]).toEqual(["A, B", "{A,C}", "ı ß é 1"]);
  });
});

describe("PICK_TOKEN", () => {
  test("takes a pick after a colon or a space, letters listed with spaces among them, for pickInWords to judge", () => {
    const token = new RegExp(`^(?:${PICK_TOKEN})$`);

    expect(["B", "{A,C}", "{C,A}", "{B}", "A,C", "A, C", "{A, C}"].filter((each) => token.test(each))).toEqual([
      "B",
      "{A,C}",
      "{C,A}",
      "{B}",
      "A,C",
      "A, C",
      "{A, C}",
    ]);
    expect(token.test("b")).toBe(false);
  });
});
