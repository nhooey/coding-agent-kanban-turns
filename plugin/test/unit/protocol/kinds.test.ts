import { describe, test } from "node:test";
import { expect } from "expect";

import {
  firstLetters,
  glyphsInWords,
  isLetterIn,
  letterClass,
  letterRangeInWords,
  lettersInWords,
  optionGlyphs,
  strayLetterIn,
} from "../../../src/protocol/kinds.ts";
import { LETTER } from "../../../src/protocol/rules.ts";
import { SPEC } from "../../../src/protocol/spec.ts";

const KINDS = SPEC.options.kinds;
const { radio } = KINDS;

describe("isLetterIn and letterRangeInWords", () => {
  test("take one letter of the range, its first, its last or one between, and nothing else", () => {
    const range = { first: "B", last: "D" };

    expect(["B", "C", "D", "A", "E", "c", "BC", "", 3].map((value) => isLetterIn(range, value))).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  test("name the range by its first and last letters, the reference grammar's A to Z", () => {
    expect([letterRangeInWords({ first: "B", last: "D" }), letterRangeInWords(SPEC.reference.letters)]).toEqual(["B to D", "A to Z"]);
  });
});

describe("letterClass", () => {
  test("is a regular expression's class for the range, each end escaped, and the reference grammar's pattern for one option letter", () => {
    expect([letterClass({ first: "B", last: "D" }), letterClass({ first: "[", last: "]" }), letterClass(SPEC.reference.letters)]).toEqual([
      "[B-D]",
      "[\\[-\\]]",
      LETTER,
    ]);
    expect(["B", "C", "D", "A", "c"].map((value) => new RegExp(`^${letterClass({ first: "B", last: "D" })}$`).test(value))).toEqual(
      ["B", "C", "D", "A", "c"].map((value) => isLetterIn({ first: "B", last: "D" }, value)),
    );
  });
});

describe("strayLetterIn", () => {
  test("names the first value that isn't one letter of the range, and none where each is", () => {
    const range = { first: "B", last: "D" };

    expect([strayLetterIn(range, ["B", "D"]), strayLetterIn(range, ["C", "A", "E"]), strayLetterIn(range, ["c"]), strayLetterIn(range, [])]).toEqual([
      undefined,
      "A",
      "c",
      undefined,
    ]);
  });
});

describe("optionGlyphs", () => {
  test("holds each kind's glyph, once each", () => {
    expect(optionGlyphs(KINDS)).toEqual(["🔘", "🔲"]);
    expect(optionGlyphs({ radio, again: radio })).toEqual(["🔘"]);
  });
});

describe("firstLetters", () => {
  test("counts on from the first letter, 3 unless told", () => {
    expect(firstLetters("A")).toEqual(["A", "B", "C"]);
    expect(firstLetters("X", 2)).toEqual(["X", "Y"]);
  });
});

describe("lettersInWords", () => {
  test("names the first few letters, parted by commas", () => {
    expect(lettersInWords("A")).toBe("A, B, C");
  });

  test("marks each letter as it is told", () => {
    expect(lettersInWords("A", (letter) => `\`${letter}\``)).toBe("`A`, `B`, `C`");
  });
});

describe("glyphsInWords", () => {
  test("joins the kinds' glyphs by `or`, once each", () => {
    expect(glyphsInWords(KINDS)).toBe("🔘 or 🔲");
    expect(glyphsInWords({ radio, again: radio })).toBe("🔘");
    expect(glyphsInWords({})).toBe("");
  });
});
