// The core's functions that answers.test.ts reaches only through others:
// each tested on its own here.

import { describe, test } from "node:test";
import { expect } from "expect";

import { answersIn, answerTo, lettersAfter } from "../../../src/items/answers.ts";
import { glyphOf, markOf, optionMark, picksAny } from "../../../src/items/items.ts";
import { itemsOf, refOf } from "../../../src/protocol/options-input.ts";
import type { DecideItem } from "../../../types/index.d.ts";
import { SETTINGS } from "../../fixtures/settings.ts";

const MARKS = SETTINGS.marks;

const radio: DecideItem = {
  turn: "9efb08a1",
  list: "Decide",
  number: 1,
  summary: "Which cache to keep",
  kind: "radio",
  ref: "9efb08a1.Decide.1",
  options: [
    { letter: "A", name: "Disk" },
    { letter: "B", name: "Memory", glyph: "🔵" },
  ],
};
const checkbox: DecideItem = {
  ...radio,
  number: 2,
  kind: "checkbox",
  ref: "9efb08a1.Decide.2",
  options: [
    { letter: "A", name: "Matchers" },
    { letter: "B", name: "Dead code" },
    { letter: "C", name: "Stale render" },
  ],
};
const yesOrNo: DecideItem = {
  ...radio,
  number: 3,
  ref: "9efb08a1.Decide.3",
  options: [
    { letter: "Y", name: "Ship" },
    { letter: "N", name: "Hold" },
  ],
};

describe("reading the answers in a draft", () => {
  test("each answer is found with where it sits, its letters and its note", () => {
    expect(answersIn("ok 9efb08a1.Decide.2.{A,C} then 9efb08.Decide.1: why")).toEqual([
      { start: 3, end: 26, turn: "9efb08a1", list: "Decide", number: 2, letters: ["A", "C"], word: "", note: "" },
      { start: 32, end: 52, turn: "9efb08", list: "Decide", number: 1, letters: [], word: "", note: "why" },
    ]);
  });

  test("a note of letters alone is read as the letters", () => {
    expect(answersIn("9efb08a1.Decide.2: {A,C}")[0]?.letters).toEqual(["A", "C"]);
    expect(answersIn("9efb08a1.Decide.2: B")[0]?.letters).toEqual(["B"]);
  });

  test("letters listed outside braces read as the same letters braced", () => {
    expect(answersIn("0f311c94.Decide.3.A,C")[0]?.letters).toEqual(["A", "C"]);
    expect(answersIn("0f311c94.Decide.3: A,C")[0]?.letters).toEqual(["A", "C"]);
  });

  test("after a colon, letters listed with spaces round the comma read as the letters", () => {
    expect(answersIn("0f311c94.Decide.3: A, C")[0]?.letters).toEqual(["A", "C"]);
    expect(answersIn("0f311c94.Decide.3: {A, C}")[0]?.letters).toEqual(["A", "C"]);
    expect(answersIn("0f311c94.Decide.3: A, C")[0]?.note).toBe("");
  });

  test("one letter in braces reads as the letter, and letters out of order as the same pick", () => {
    expect(answersIn("0f311c94.Decide.3.{B}")[0]?.letters).toEqual(["B"]);
    expect(answersIn("0f311c94.Decide.3.{C,A}")[0]?.letters).toEqual(["A", "C"]);
  });

  test("a bare reference with no letters and no note is no answer", () => {
    expect(answersIn("see 9efb08a1.Decide.2 above")).toEqual([]);
  });

  test("the answer to an item is the one with its number and turn", () => {
    expect(answerTo("0f311c94.Decide.1.A 9efb08a1.Decide.1.B", radio)?.letters).toEqual(["B"]);
    expect(answerTo("0f311c94.Decide.1.A", radio)).toBeUndefined();
  });
});

describe("the letters a click leaves", () => {
  test("a radio item takes the clicked letter alone, whatever its letters", () => {
    expect(lettersAfter(radio, ["A"], "B")).toEqual(["B"]);
    expect(lettersAfter(yesOrNo, [], "N")).toEqual(["N"]);
  });

  test("a click on the chosen letter of a radio item unchooses it", () => {
    expect(lettersAfter(radio, ["A"], "A")).toEqual([]);
    expect(lettersAfter(yesOrNo, ["Y"], "Y")).toEqual([]);
  });

  test("a checkbox item toggles the letter and keeps option order", () => {
    expect(lettersAfter(checkbox, ["C"], "A")).toEqual(["A", "C"]);
    expect(lettersAfter(checkbox, ["A", "C"], "A")).toEqual(["C"]);
  });
});

describe("the items themselves", () => {
  test("a ref left empty is made from the turn and number", () => {
    expect(refOf({ ...radio, ref: "" })).toBe("9efb08a1.Decide.1");
    expect(refOf(radio)).toBe("9efb08a1.Decide.1");
  });

  test("an option's own glyph wins, else its item kind's", () => {
    expect(glyphOf(radio, "B")).toBe("🔵");
    expect(glyphOf(radio, "A")).toBe("🔘");
    expect(glyphOf(checkbox, "A")).toBe("🔲");
    expect(glyphOf(yesOrNo, "Y")).toBe("🔘");
  });

  test("an item read with a kind the spec doesn't name takes the default kind, radio, and draws and picks as one", () => {
    const given = { turn: "9efb08a1", number: 1, summary: "Ship tonight?", options: [{ letter: "Y", name: "Ship" }] };
    const [read] = itemsOf({ items: [{ ...given, kind: "binary" }] });

    expect(read?.kind).toBe("radio");
    expect(read === undefined ? undefined : glyphOf(read, "Y")).toBe("🔘");
    expect(read === undefined ? undefined : picksAny(read)).toBe(false);
  });

  test("a chosen option is marked ✅, the others keep their glyph", () => {
    expect(markOf(radio, "A", true, MARKS.chosen)).toBe("✅");
    expect(markOf(checkbox, "A", true, MARKS.chosen)).toBe("✅");
    expect(markOf(radio, "A", false, MARKS.chosen)).toBe("🔘");
    expect(markOf(yesOrNo, "N", false, MARKS.chosen)).toBe("🔘");
  });

  test("a chosen option is marked with the chosen mark it's given", () => {
    expect(markOf(radio, "A", true, "C")).toBe("C");
    expect(markOf(radio, "A", false, "C")).toBe("🔘");
  });

  test("an option is ✅ while chosen, else the sent mark where a Done item's answer picked it, else its glyph", () => {
    expect(optionMark(radio, "A", { chosen: true, sent: true }, MARKS)).toBe("✅");
    expect(optionMark(radio, "A", { chosen: false, sent: true }, MARKS)).toBe("✅");
    expect(optionMark(radio, "A", { chosen: false, sent: false }, MARKS)).toBe("🔘");
  });

  test("an option takes the chosen and sent marks it's given", () => {
    const marks = { chosen: "C", sent: "S" };
    expect(optionMark(radio, "A", { chosen: true, sent: true }, marks)).toBe("C");
    expect(optionMark(radio, "A", { chosen: false, sent: true }, marks)).toBe("S");
    expect(optionMark(radio, "B", { chosen: false, sent: false }, marks)).toBe("🔵");
  });
});

