// The person's entries written into a draft as references, by the one
// grammar eventsOf reads them by: where a reference goes, what is kept of
// one already there, and what an entry is compared with once written.

import { describe, test } from "node:test";
import { expect } from "expect";

import { normalized, referenceOf, withEvent, withoutItem } from "../../../src/items/draft-references.ts";
import { GRAMMAR } from "../../../src/protocol/reference-grammar.ts";
import { eventsOf } from "../../../src/protocol/references.ts";
import type { Candidate } from "../../../src/protocol/references.ts";
import { SPEC } from "../../../src/protocol/spec.ts";

const MODEL = SPEC.item;

/** The entries a text reads as, without their lines. */
const entries = (text: string): readonly Candidate["entry"][] => eventsOf(text).map((candidate) => candidate.entry);

const answer = { verb: "resolve", item: 12, by: "user", args: { outcome: "answered", payload: { letters: ["B"] } } } as const;
const both = { ...answer, args: { outcome: "answered", payload: { letters: ["A", "C"] } } } as const;
const done = { verb: "resolve", item: 13, by: "user", args: { outcome: "done" } } as const;
const inWords = { verb: "resolve", item: 12, by: "user", args: { outcome: "answered", payload: { words: "fine" } } } as const;
const note = { verb: "note", item: 12, by: "user", args: { words: "rotated it" } } as const;

describe("withEvent", () => {
  test("adds an entry's line at the draft's end, on a line of its own", () => {
    expect(withEvent("", answer)).toBe("12.B\n");
    expect(withEvent("Some thoughts", answer)).toBe("Some thoughts\n12.B\n");
    expect(withEvent("Some thoughts\n", answer)).toBe("Some thoughts\n12.B\n");
  });

  test("writes one letter bare and several between braces", () => {
    expect(withEvent("", both)).toBe("12.{A,C}\n");
  });

  test("writes the item's context after its reference, where it's given", () => {
    expect(withEvent("", answer, { context: "Which loader to keep → Keep the small loader" })).toBe(
      "12.B (Which loader to keep → Keep the small loader)\n",
    );
  });

  test("replaces the item's earlier line where it was, keeping what's around it", () => {
    expect(withEvent("Before\n12.B\nAfter\n", both)).toBe("Before\n12.{A,C}\nAfter\n");
  });

  test("moves the item's earlier reference off a line it shares, to a line of its own, the rest of the line kept", () => {
    expect(withEvent("12.B, 13 done\n", { ...done, item: 12 })).toBe("13 done\n12 done\n");
    expect(withEvent("13 done, 12.B\n", { ...done, item: 12 })).toBe("13 done\n12 done\n");
  });

  test("takes the item's other references out, so the draft reads as the new one alone for it", () => {
    const pickA = { ...answer, args: { outcome: "answered", payload: { letters: ["A"] } } };

    expect(withEvent("12.B\n12.C, 13 done\n", pickA)).toBe("13 done\n12.A\n");
    expect(withEvent("12.B, 14 skip\nmore\n12.C\n", pickA)).toBe("14 skip\nmore\n12.A\n");
    expect(entries(withEvent("12.B\n12.C, 13 done\n", pickA)).filter((entry) => entry.item === 12)).toEqual([pickA]);
  });

  test("leaves the draft as it is for an entry the grammar can't write", () => {
    expect(withEvent("x\n", { verb: "raise", by: "user", args: { summary: "Mine" } })).toBe("x\n");
    expect(withEvent("x\n", { ...inWords, args: { outcome: "answered", payload: { words: "  " } } })).toBe("x\n");
  });

  test("leaves a fenced code block as it is, and writes after it", () => {
    expect(withEvent("```\n12.B\n```\n", both)).toBe("```\n12.B\n```\n12.{A,C}\n");
  });

  test("gives a draft eventsOf reads the entry from", () => {
    expect(entries(withEvent("Before\n12.B, 13 done\n", { ...done, item: 12 }))).toContainEqual({ ...done, item: 12 });
  });
});

describe("an answer in words and a note on a task", () => {
  test("are each written as the person's words alone, and read back as one entry of them", () => {
    expect(withEvent("", inWords)).toBe("12: fine\n");
    expect(withEvent("", note)).toBe("12: rotated it\n");
    expect(entries(withEvent("", inWords))).toEqual([{ item: 12, by: "user", words: "fine" }]);
  });

  test("are written from an entry of the person's words", () => {
    expect(withEvent("", { item: 12, by: "user", words: "fine" })).toBe("12: fine\n");
  });

  test("are compared with the entry by the item's kind where the caller gives it", () => {
    expect(withEvent("", inWords, { kind: "question" })).toBe("12: fine\n");
    expect(withEvent("", note, { kind: "task" })).toBe("12: rotated it\n");
    expect(withEvent("x\n", inWords, { kind: "task" })).toBe("x\n");
    expect(withEvent("x\n", note, { kind: "question" })).toBe("x\n");
  });

  test("a note on a question is written where its words ask a question, which no line answers", () => {
    expect(withEvent("", { ...note, args: { words: "how would B work?" } }, { kind: "question" })).toBe(
      "12: how would B work?\n",
    );
  });
});

describe("what withEvent writes, normalised first", () => {
  test("letters once each, in order", () => {
    expect(withEvent("", { ...answer, args: { outcome: "answered", payload: { letters: ["C", "A", "C"] } } })).toBe("12.{A,C}\n");
  });

  test("words trimmed, each run of white space, a line break among them, one space", () => {
    expect(withEvent("", { ...note, args: { words: "  rotated\n  it\tyesterday " } })).toBe("12: rotated it yesterday\n");
    expect(withEvent("", { item: 12, by: "user", words: " fine\r\n" })).toBe("12: fine\n");
    expect(withEvent("", { ...done, args: { outcome: "done", words: "all\n\ngood" } })).toBe("13 done: all good\n");
  });

  test("is normalized's", () => {
    expect(normalized(MODEL, { ...answer, args: { outcome: "answered", payload: { letters: ["B", "A"], words: " a\nb " } } })).toEqual({
      ...answer,
      args: { outcome: "answered", payload: { letters: ["A", "B"], words: "a b" } },
    });
    expect(normalized(MODEL, { item: 1, by: "user", words: "a \n b" })).toEqual({ item: 1, by: "user", words: "a b" });
  });
});

describe("what withEvent keeps of the item's line", () => {
  test("the person's words, where one reference states them with the new letters or the control's word", () => {
    expect(withEvent("12: keep it small\n", answer)).toBe("12.B: keep it small\n");
    expect(withEvent("12 done\n", { item: 12, by: "user", words: "rotated it" })).toBe("12 done: rotated it\n");
    expect(withEvent("12: rotated it\n", { ...done, item: 12 })).toBe("12 done: rotated it\n");
    expect(withEvent("12.A: keep it small\n", answer)).toBe("12.B: keep it small\n");
    expect(withEvent("12.B: keep it\n", both)).toBe("12.{A,C}: keep it\n");
  });

  test("the new words in place of the old, and the line's letters or word with them", () => {
    expect(withEvent("12.B: keep it\n", { item: 12, by: "user", words: "drop it" })).toBe("12.B: drop it\n");
  });

  test("nothing, where no one reference states both", () => {
    expect(withEvent("12: still fails\n", { verb: "reopen", item: 12, by: "user" })).toBe("12 reopen\n");
  });

  test("nothing of words that would make the line ask a question", () => {
    expect(withEvent("12: why not?\n", answer)).toBe("12.B\n");
  });
});

describe("referenceOf", () => {
  test("writes the first way of stating the entry that reads back as it alone", () => {
    expect(referenceOf(MODEL, GRAMMAR, { verb: "resolve", item: 4, by: "user", args: { outcome: "dropped" } })).toBe("4 skip");
    expect(referenceOf(MODEL, GRAMMAR, { verb: "note", item: 4, by: "user", args: { words: "later" } })).toBe("4: later");
    expect(
      referenceOf(MODEL, GRAMMAR, { verb: "resolve", item: 4, by: "user", args: { outcome: "answered", payload: { letters: ["A", "C"] } } }, { context: "Which" }),
    ).toBe("4.{A,C} (Which)");
  });

  test("writes nothing for an entry that isn't the person's, names no item, or whose words would read as more", () => {
    expect(referenceOf(MODEL, GRAMMAR, { verb: "resolve", item: 4, by: "agent:main", args: { outcome: "done" } })).toBeUndefined();
    expect(referenceOf(MODEL, GRAMMAR, { verb: "raise", by: "user", args: { summary: "x" } })).toBeUndefined();
    expect(referenceOf(MODEL, GRAMMAR, { verb: "note", item: 4, by: "user", args: { words: "fine, 5 done" } })).toBeUndefined();
    expect(referenceOf(MODEL, GRAMMAR, { verb: "note", item: 4, by: "user", args: { words: "why?" } })).toBe("4: why?");
  });

  test("writes a task's note of words that are exactly a pick, and no answer in such words, which the fold reads as the letters", () => {
    expect(referenceOf(MODEL, GRAMMAR, { verb: "note", item: 4, by: "user", args: { words: "A, C" } })).toBe("4: A, C");
    expect(referenceOf(MODEL, GRAMMAR, { verb: "note", item: 4, by: "user", args: { words: "A" } }, { kind: "task" })).toBe("4: A");
    expect(
      referenceOf(MODEL, GRAMMAR, { verb: "resolve", item: 4, by: "user", args: { outcome: "answered", payload: { words: "B" } } }),
    ).toBeUndefined();
  });
});

describe("withoutItem", () => {
  test("takes the item's line out, and the line with it where nothing else is on it", () => {
    expect(withoutItem("Before\n12.B\nAfter\n", 12)).toBe("Before\nAfter\n");
    expect(withoutItem("12.B\n", 12)).toBe("");
  });

  test("takes the item's reference off a line it shares, with its separator, the rest kept", () => {
    expect(withoutItem("12.B, 13 done\n", 12)).toBe("13 done\n");
    expect(withoutItem("13 done, 12.B\n", 12)).toBe("13 done\n");
    expect(withoutItem("13 done; 12.B; 14 skip\n", 12)).toBe("13 done; 14 skip\n");
  });

  test("leaves a draft with no reference to the item, or one only in a fenced code block, as it is", () => {
    expect(withoutItem("I think 12.B is right\n", 12)).toBe("I think 12.B is right\n");
    expect(withoutItem("```\n12.B\n```\n", 12)).toBe("```\n12.B\n```\n");
  });
});
