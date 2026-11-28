// The user's entries written into a draft as references, by the one
// grammar eventsOf reads them by: where a reference goes, what is kept of
// one already there, what a press replaces and what it leaves, and what an
// entry is compared with once written.

import { describe, test } from "node:test";
import { expect } from "expect";

import { normalized, pressed, referenceOf, withEvent, withoutEvent, withoutItem } from "../../../src/items/draft-references.ts";
import { GRAMMAR } from "../../../src/protocol/reference-grammar.ts";
import { eventsOf } from "../../../src/protocol/references.ts";
import type { Candidate } from "../../../src/protocol/references.ts";
import { SPEC } from "../../../src/protocol/spec.ts";

const MODEL = SPEC.item;
const QUESTION = { kind: "question" } as const;
const TASK = { kind: "task" } as const;

/** The entries a text reads as, without their lines. */
const entries = (text: string): readonly Candidate["entry"][] => eventsOf(text).map((candidate) => candidate.entry);

const answer = { verb: "resolve", item: 12, by: "user", args: { outcome: "answered", payload: { letters: ["B"] } } } as const;
const both = { ...answer, args: { outcome: "answered", payload: { letters: ["A", "C"] } } } as const;
const pickA = { ...answer, args: { outcome: "answered", payload: { letters: ["A"] } } } as const;
const pickC = { ...answer, args: { outcome: "answered", payload: { letters: ["C"] } } } as const;
const done = { verb: "resolve", item: 13, by: "user", args: { outcome: "done" } } as const;
const done12 = { ...done, item: 12 } as const;
const dropped = { verb: "resolve", item: 12, by: "user", args: { outcome: "dropped" } } as const;
const inWords = { verb: "resolve", item: 12, by: "user", args: { outcome: "answered", payload: { words: "fine" } } } as const;
const note = { verb: "note", item: 12, by: "user", args: { words: "rotated it" } } as const;

describe("withEvent", () => {
  test("adds an entry's line at the draft's end, on a line of its own", () => {
    expect(withEvent("", answer, QUESTION)).toBe("12.B\n");
    expect(withEvent("Some thoughts", answer, QUESTION)).toBe("Some thoughts\n12.B\n");
    expect(withEvent("Some thoughts\n", answer, QUESTION)).toBe("Some thoughts\n12.B\n");
  });

  test("writes one letter bare and several between braces", () => {
    expect(withEvent("", both, QUESTION)).toBe("12.{A,C}\n");
  });

  test("writes the item's context after its reference, where it's given", () => {
    expect(withEvent("", answer, { ...QUESTION, context: "Which loader to keep → Keep the small loader" })).toBe(
      "12.B (Which loader to keep → Keep the small loader)\n",
    );
  });

  test("replaces the item's earlier line where it was, keeping what's around it", () => {
    expect(withEvent("Before\n12.B\nAfter\n", both, QUESTION)).toBe("Before\n12.{A,C}\nAfter\n");
  });

  test("moves the item's earlier reference off a line it shares, to a line of its own, the rest of the line kept", () => {
    expect(withEvent("12 skip, 13 done\n", done12, TASK)).toBe("13 done\n12 done\n");
    expect(withEvent("13 done, 12 skip\n", done12, TASK)).toBe("13 done\n12 done\n");
  });

  test("takes the item's other references that move its state out, so the draft reads as the new one alone for its state", () => {
    expect(withEvent("12.B\n12.C, 13 done\n", pickA, QUESTION)).toBe("13 done\n12.A\n");
    expect(withEvent("12.B, 14 skip\nmore\n12.C\n", pickA, QUESTION)).toBe("14 skip\nmore\n12.A\n");
    expect(entries(withEvent("12.B\n12.C, 13 done\n", pickA, QUESTION)).filter((entry) => entry.item === 12)).toEqual([pickA]);
  });

  test("leaves the item's note where it was typed, replacing only the reference that moves its state", () => {
    expect(withEvent("12: rotated the key\n12 done\n", dropped, TASK)).toBe("12: rotated the key\n12 skip\n");
  });

  test("leaves another item's reference on the line of the item's note as it is", () => {
    expect(withEvent("12: how would B work?, 13: later\n12.A\n", pickC, QUESTION)).toBe("12: how would B work?, 13: later\n12.C\n");
  });

  test("leaves the draft as it is for an entry the grammar can't write", () => {
    expect(withEvent("x\n", { verb: "raise", by: "user", args: { summary: "Mine" } }, TASK)).toBe("x\n");
    expect(withEvent("x\n", { ...inWords, args: { outcome: "answered", payload: { words: "  " } } }, QUESTION)).toBe("x\n");
  });

  test("leaves a fenced code block as it is, and writes after it", () => {
    expect(withEvent("```\n12.B\n```\n", both, QUESTION)).toBe("```\n12.B\n```\n12.{A,C}\n");
  });

  test("gives a draft eventsOf reads the entry from", () => {
    expect(entries(withEvent("Before\n12 skip, 13 done\n", done12, TASK))).toContainEqual(done12);
  });
});

describe("pressed", () => {
  test("gives the draft with the entry written in", () => {
    expect(pressed("", answer, QUESTION)).toEqual({ draft: "12.B\n" });
  });

  test("refuses an entry no reference states on an item of its kind, as unstated", () => {
    expect(pressed("x\n", note, QUESTION)).toEqual({ refused: "unstated" });
    expect(pressed("x\n", { ...done, by: "agent:main" }, TASK)).toEqual({ refused: "unstated" });
  });

  test("refuses where the draft wouldn't read what's written where the fold steps it, as unplaced", () => {
    expect(pressed("```\n", answer, QUESTION)).toEqual({ refused: "unplaced" });
  });
});

describe("an answer in words and a note on a task", () => {
  test("are each written as the user's words alone, and read back as one entry of them", () => {
    expect(withEvent("", inWords, QUESTION)).toBe("12: fine\n");
    expect(withEvent("", note, TASK)).toBe("12: rotated it\n");
    expect(entries(withEvent("", inWords, QUESTION))).toEqual([{ item: 12, by: "user", words: "fine" }]);
  });

  test("are written from an entry of the user's words", () => {
    expect(withEvent("", { item: 12, by: "user", words: "fine" }, QUESTION)).toBe("12: fine\n");
    expect(withEvent("", { item: 12, by: "user", words: "fine" }, TASK)).toBe("12: fine\n");
  });

  test("are compared with the entry by the item's kind", () => {
    expect(withEvent("x\n", inWords, TASK)).toBe("x\n");
    expect(withEvent("x\n", note, QUESTION)).toBe("x\n");
  });

  test("a note on a question is written where its words ask a question, which no line answers", () => {
    expect(withEvent("", { ...note, args: { words: "how would B work?" } }, QUESTION)).toBe("12: how would B work?\n");
  });

  test("a note goes before the item's reference that moves its state, and leaves the item's other notes as they are", () => {
    expect(withEvent("12 done\n", { item: 12, by: "user", words: "rotated it" }, TASK)).toBe("12: rotated it\n12 done\n");
    expect(withEvent("12: old\n", { ...note, args: { words: "new" } }, TASK)).toBe("12: old\n12: new\n");
  });
});

describe("what withEvent writes, normalised first", () => {
  test("letters once each, in order", () => {
    expect(withEvent("", { ...answer, args: { outcome: "answered", payload: { letters: ["C", "A", "C"] } } }, QUESTION)).toBe("12.{A,C}\n");
  });

  test("words trimmed, each run of white space, a line break among them, one space", () => {
    expect(withEvent("", { ...note, args: { words: "  rotated\n  it\tyesterday " } }, TASK)).toBe("12: rotated it yesterday\n");
    expect(withEvent("", { item: 12, by: "user", words: " fine\r\n" }, QUESTION)).toBe("12: fine\n");
    expect(withEvent("", { ...done, args: { outcome: "done", words: "all\n\ngood" } }, TASK)).toBe("13 done: all good\n");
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
  test("the user's words, where one reference states them with the new letters", () => {
    expect(withEvent("12: keep it small\n", answer, QUESTION)).toBe("12.B: keep it small\n");
    expect(withEvent("12.A: keep it small\n", answer, QUESTION)).toBe("12.B: keep it small\n");
    expect(withEvent("12.B: keep it\n", both, QUESTION)).toBe("12.{A,C}: keep it\n");
  });

  test("the new words in place of the old, and the line's letters with them", () => {
    expect(withEvent("12.B: keep it\n", { item: 12, by: "user", words: "drop it" }, QUESTION)).toBe("12.B: drop it\n");
  });

  test("nothing of a control's word that would make the line do other than the press", () => {
    expect(withEvent("12 done\n", inWords, QUESTION)).toBe("12: fine\n");
  });

  test("nothing of words the fold reads as a pick, which the new letters replace", () => {
    expect(withEvent("12: A\n", answer, QUESTION)).toBe("12.B\n");
    expect(withEvent("12: A, C\n", answer, QUESTION)).toBe("12.B\n");
  });

  test("nothing of the line's letters beside new words the fold reads as a pick", () => {
    expect(withEvent("12.A\n", { item: 12, by: "user", words: "B" }, QUESTION)).toBe("12: B\n");
  });

  test("nothing of a note, which stays on its line, the new reference after it", () => {
    expect(withEvent("12: rotated it\n", done12, TASK)).toBe("12: rotated it\n12 done\n");
    expect(withEvent("12: still fails\n", { verb: "reopen", item: 12, by: "user" }, TASK)).toBe("12: still fails\n12 reopen\n");
  });

  test("nothing of a line that asks a question, whose words are a note", () => {
    expect(withEvent("12: why not?\n", answer, QUESTION)).toBe("12: why not?\n12.B\n");
  });
});

describe("referenceOf", () => {
  test("writes the first way of stating the entry that reads back as it alone", () => {
    expect(referenceOf(MODEL, GRAMMAR, dropped, TASK)).toBe("12 skip");
    expect(referenceOf(MODEL, GRAMMAR, { verb: "note", item: 4, by: "user", args: { words: "later" } }, TASK)).toBe("4: later");
    expect(
      referenceOf(MODEL, GRAMMAR, { verb: "resolve", item: 4, by: "user", args: { outcome: "answered", payload: { letters: ["A", "C"] } } }, {
        ...QUESTION,
        context: "Which",
      }),
    ).toBe("4.{A,C} (Which)");
  });

  test("writes nothing for an entry that isn't the user's, names no item, or whose words would read as more", () => {
    expect(referenceOf(MODEL, GRAMMAR, { verb: "resolve", item: 4, by: "agent:main", args: { outcome: "done" } }, TASK)).toBeUndefined();
    expect(referenceOf(MODEL, GRAMMAR, { verb: "raise", by: "user", args: { summary: "x" } }, TASK)).toBeUndefined();
    expect(referenceOf(MODEL, GRAMMAR, { verb: "note", item: 4, by: "user", args: { words: "fine, 5 done" } }, TASK)).toBeUndefined();
    expect(referenceOf(MODEL, GRAMMAR, { verb: "note", item: 4, by: "user", args: { words: "why?" } }, TASK)).toBe("4: why?");
  });

  test("writes a task's note of words that are exactly a pick, and neither a question's note nor an answer in such words, which the fold reads as the letters", () => {
    expect(referenceOf(MODEL, GRAMMAR, { verb: "note", item: 4, by: "user", args: { words: "A, C" } }, TASK)).toBe("4: A, C");
    expect(referenceOf(MODEL, GRAMMAR, { verb: "note", item: 4, by: "user", args: { words: "A" } }, TASK)).toBe("4: A");
    expect(referenceOf(MODEL, GRAMMAR, { verb: "note", item: 4, by: "user", args: { words: "A, C" } }, QUESTION)).toBeUndefined();
    expect(
      referenceOf(MODEL, GRAMMAR, { verb: "resolve", item: 4, by: "user", args: { outcome: "answered", payload: { words: "B" } } }, QUESTION),
    ).toBeUndefined();
  });
});

describe("withoutEvent", () => {
  test("takes a pick back from a line of its own, the line with it", () => {
    expect(withoutEvent("Before\n12.B\nAfter\n", answer)).toBe("Before\nAfter\n");
    expect(withoutEvent("12.{A,C}\n", { ...answer, args: { outcome: "answered", payload: { letters: ["C", "A"] } } })).toBe("");
  });

  test("takes a pick back from a line it shares, with its separator, the rest kept", () => {
    expect(withoutEvent("12.B, 13 done\n", answer)).toBe("13 done\n");
    expect(withoutEvent("13 done; 12.B; 14 skip\n", answer)).toBe("13 done; 14 skip\n");
  });

  test("takes a queued control back and leaves the item's note", () => {
    expect(withoutEvent("12: rotated it\n12 done\n", done12)).toBe("12: rotated it\n");
  });

  test("takes the words typed after an answer's letters with the answer", () => {
    expect(withoutEvent("12.B: because it's small\n", { ...answer, args: { outcome: "answered", payload: { letters: ["B"], words: "because it's small" } } })).toBe("");
  });

  test("leaves a draft with no reference that reads as the entry as it is", () => {
    expect(withoutEvent("12.B\n", pickC)).toBe("12.B\n");
    expect(withoutEvent("```\n12.B\n```\n", answer)).toBe("```\n12.B\n```\n");
    expect(withoutEvent("I think 12.B is right\n", answer)).toBe("I think 12.B is right\n");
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
