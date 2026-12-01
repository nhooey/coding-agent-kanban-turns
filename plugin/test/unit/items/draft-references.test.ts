// The user's entries written into a draft as references, by the one
// grammar eventsOf reads them by, against the board the draft's entries
// are stepped onto: where a reference goes, what is kept of one already
// there, what a press replaces and what it leaves, what the fold refuses,
// and what an entry is compared with once written.

import { describe, test } from "node:test";
import { expect } from "expect";

import type { Board } from "../../../src/items/board.ts";
import {
  normalized,
  pressed,
  referenceOf,
  withEvent,
  withoutAnswerWords,
  withoutEvent,
  withoutItem,
  withoutLetter,
  withoutWords,
} from "../../../src/items/draft-references.ts";
import type { Writing } from "../../../src/items/draft-references.ts";
import { fold } from "../../../src/items/fold.ts";
import { GRAMMAR } from "../../../src/protocol/reference-grammar.ts";
import { eventsOf } from "../../../src/protocol/references.ts";
import type { Candidate } from "../../../src/protocol/references.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import type { ItemShape, Response } from "../../../types/index.d.ts";
import { AGENT, decision, event, task } from "../../fixtures/events.ts";
import { LINEAR_GROWTH, growth } from "../../fixtures/growth.ts";

const MODEL = SPEC.item;

/** A question's options, A to C, picking `picks`. */
const options = (picks: "one" | "any"): Response => ({
  picks,
  options: [
    { letter: "A", name: "Keep the fast loader" },
    { letter: "B", name: "Keep the safe loader" },
    { letter: "C", name: "Keep both" },
  ],
});

/** How item 12 stands on a board: a question picking any of A to C, or the user's task, open or closed. */
type Twelve = Readonly<{ kind: "question" | "task"; closed?: boolean }>;

/** A board of items 1 to 14: the user's tasks, but item 12 as `twelve` says, 13 the user's task, and 14 a question picking one of A to C. */
const boardOf = ({ kind, closed = false }: Twelve): Board =>
  fold(MODEL, [
    ...Array.from({ length: 11 }, () => task("user")),
    kind === "question" ? decision({ response: options("any") }) : task("user"),
    task("user"),
    decision({ response: options("one") }),
    ...(closed
      ? [
          kind === "question"
            ? event("resolve", "user", { item: 12, args: { outcome: "answered", payload: { letters: ["A"] } } })
            : event("resolve", "user", { item: 12, args: { outcome: "done" } }),
        ]
      : []),
  ]);

/** The draft `withoutEvent` gives, without the references it names kept. */
const takenOut = (...args: Parameters<typeof withoutEvent>): string => withoutEvent(...args).draft;

const QUESTION: Writing = { board: boardOf({ kind: "question" }) };
const TASK: Writing = { board: boardOf({ kind: "task" }) };
const CLOSED_QUESTION: Writing = { board: boardOf({ kind: "question", closed: true }) };
const CLOSED_TASK: Writing = { board: boardOf({ kind: "task", closed: true }) };

/** Items 1 to 14 as `QUESTION` holds them, and 15 a question superseding 12, its options as `picks` and `letters` give them. */
const supersededBy = (picks: "one" | "any", letters: readonly string[] = ["A", "B", "C"]): Writing => ({
  board: fold(MODEL, [
    ...Array.from({ length: 11 }, () => task("user")),
    decision({ response: options("any") }),
    task("user"),
    decision({ response: options("one") }),
    decision({
      response: { picks, options: letters.map((letter) => ({ letter, name: options("any").options.find((each) => each.letter === letter)?.name ?? letter })) },
      supersedes: [12],
    }),
  ]),
});

/** The entries a text reads as, without their lines. */
const entries = (text: string): readonly Candidate["entry"][] => eventsOf(text).map((candidate) => candidate.entry);

const answer = { verb: "resolve", item: 12, by: "user", args: { outcome: "answered", payload: { letters: ["B"] } } } as const;
const both = { ...answer, args: { outcome: "answered", payload: { letters: ["A", "C"] } } } as const;
const pickA = { ...answer, args: { outcome: "answered", payload: { letters: ["A"] } } } as const;
const pickC = { ...answer, args: { outcome: "answered", payload: { letters: ["C"] } } } as const;
const done = { verb: "resolve", item: 13, by: "user", args: { outcome: "done" } } as const;
const done12 = { ...done, item: 12 } as const;
const dropped = { verb: "resolve", item: 12, by: "user", args: { outcome: "dropped" } } as const;
const start12 = { verb: "start", item: 12, by: "user" } as const;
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

  test("rewrites a reference after a list item's marker where it stands, keeping the marker as it keeps an indent", () => {
    expect(withEvent("- 12 skip\n", done12, TASK)).toBe("- 12 done\n");
    expect(withEvent("Notes\n  1. 12.B\n", both, QUESTION)).toBe("Notes\n  1. 12.{A,C}\n");
  });

  test("moves the item's earlier reference off a line it shares, to a line of its own, the rest of the line kept", () => {
    expect(withEvent("12 skip, 13 done\n", done12, TASK)).toBe("13 done\n12 done\n");
    expect(withEvent("13 done, 12 skip\n", done12, TASK)).toBe("13 done\n12 done\n");
  });

  test("takes the item's other references that move its state from where the press's does out", () => {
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

  test("leaves a reopen, which fires from closed, before an answer, a start or a done, so the fold accepts each on the closed item", () => {
    expect(withEvent("12 reopen\n", answer, CLOSED_QUESTION)).toBe("12 reopen\n12.B\n");
    expect(withEvent("12 reopen\n12.B\n", pickC, CLOSED_QUESTION)).toBe("12 reopen\n12.C\n");
    expect(withEvent("12 reopen\n", start12, CLOSED_TASK)).toBe("12 reopen\n12 start\n");
    expect(withEvent("12 reopen\n", done12, CLOSED_TASK)).toBe("12 reopen\n12 done\n");
  });

  test("writes the new reference after the item's later references that move its state, rather than in place of an earlier one", () => {
    const reopen = { verb: "reopen", item: 12, by: "user" } as const;

    expect(pressed("12.B\n12 reopen\n", pickC, CLOSED_QUESTION)).toEqual({ draft: "12 reopen\n12.C\n" });
    expect(pressed("12 reopen\n12 done\n", reopen, CLOSED_TASK)).toEqual({ draft: "12 done\n12 reopen\n" });
    expect(pressed("12 done\n12 reopen\n", start12, CLOSED_TASK)).toEqual({ draft: "12 reopen\n12 start\n" });
  });

  test("keeps the indent and closing punctuation of a line whose reference it takes the place of", () => {
    expect(withEvent("  12 done.\n", dropped, TASK)).toBe("  12 skip.\n");
    expect(withEvent("Before\n 12.B!\n", pickA, QUESTION)).toBe("Before\n 12.A!\n");
  });

  test("writes an entry that moves the item's state before a fenced code block left open at the draft's end, as the draft reads it there", () => {
    expect(pressed("13 done\n```\n", answer, QUESTION)).toEqual({ draft: "13 done\n12.B\n```\n" });
    expect(pressed("13 done\n```\nnpm test", answer, QUESTION)).toEqual({ draft: "13 done\n12.B\n```\nnpm test\n" });
    expect(pressed("```\n", answer, QUESTION)).toEqual({ draft: "12.B\n```\n" });
  });

  test("takes a reference off a line after one it put back, where the line to blame was an earlier one, and writes the press in place of the one that stays", () => {
    expect(pressed("- ```\n  x\n14 done\n  13 done, 14.B\n", { ...pickA, item: 14 }, QUESTION)).toEqual({ draft: "- ```\n  x\n14.A\n  13 done\n" });
  });

  test("keeps the indent of a line it takes a reference off where that one opened it", () => {
    expect(withEvent("  12.B, 13 done\n", pickC, QUESTION)).toBe("  13 done\n12.C\n");
  });

  test("keeps a line's context in its place, and carries one from a reference it takes off", () => {
    expect(withEvent("12.B (Which loader)\n", pickA, QUESTION)).toBe("12.A (Which loader)\n");
    expect(withEvent("12.B (Which loader)\n13 done\n12.C\n", pickA, QUESTION)).toBe("13 done\n12.A (Which loader)\n");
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

  test("refuses an entry no reference states on its item, or one on no item of the board, as unstated", () => {
    expect(pressed("x\n", { ...done, by: "agent:main" }, TASK)).toEqual({ refused: "unstated" });
    expect(pressed("x\n", { ...done, item: 40 }, TASK)).toEqual({ refused: "unstated" });
  });

  test("refuses what the fold wouldn't accept where it's written, as unaccepted", () => {
    expect(pressed("", answer, CLOSED_QUESTION)).toEqual({ refused: "unaccepted" });
    expect(pressed("", start12, CLOSED_TASK)).toEqual({ refused: "unaccepted" });
  });

  test("rewrites a reference it replaces where it stands, where it can't take it off its line and every other reference then reads as it did", () => {
    expect(pressed("2: rotated it, 1 done, thanks\n", { ...dropped, item: 1 }, TASK)).toEqual({ draft: "2: rotated it, 1 skip, thanks\n" });
    expect(pressed("13: rotated it, 12.A, thanks\n", answer, QUESTION)).toEqual({ draft: "13: rotated it, 12.B, thanks\n" });
    expect(pressed("13: rotated it, 12.A (Which loader), thanks\n", answer, QUESTION)).toEqual({ draft: "13: rotated it, 12.B (Which loader), thanks\n" });
    expect(pressed("12.B, ```\n13 done\n12.C\n", pickA, QUESTION)).toEqual({ draft: "12.A, ```\n13 done\n" });
  });

  test("takes off every reference it replaces that it can, before or after the one it can't, and rewrites that one where it stands", () => {
    expect(pressed("12.C\n13: rotated it, 12.A, thanks\n", answer, QUESTION)).toEqual({ draft: "13: rotated it, 12.B, thanks\n" });
    expect(pressed("13: rotated it, 12.A, thanks\n12.B\n", pickC, QUESTION)).toEqual({ draft: "13: rotated it, 12.C, thanks\n" });
  });

  test("rewrites none in place where that has the fold refuse an entry of the item's after it that the press written at the end keeps", () => {
    expect(pressed("2: rotated it, 1 start, thanks\n1: half way\n", { ...dropped, item: 1 }, TASK)).toEqual({ draft: "2: rotated it, 1 start, thanks\n1: half way\n1 skip\n" });
    expect(pressed("1 start\n1: half way\n", { ...dropped, item: 1 }, TASK)).toEqual({ draft: "1: half way\n1 skip\n" });
  });

  test("takes a reference off its line rather than rewriting it there, where it can", () => {
    expect(pressed("13 done, 12 done\n", dropped, TASK)).toEqual({ draft: "13 done\n12 skip\n" });
  });

  test("refuses a press with words, its own or those typed on a reference it took off, that would run on into the prose after a reference it can't take off and that closes the item first", () => {
    expect(pressed("2: rotated it, 1 done, thanks\n", { ...dropped, item: 1, args: { outcome: "dropped", words: "not needed" } }, TASK)).toEqual({
      refused: "unaccepted",
    });
    expect(pressed("1 skip: first\n2: rotated it, 1 done, thanks\n", { ...done, item: 1 }, TASK)).toEqual({ refused: "unaccepted" });
  });

  test("refuses a press where more than one reference it replaces can't be taken off, and the one it doesn't take the place of closes the item first", () => {
    expect(pressed("13: rotated it, 12.A, thanks\n13: rotated it, 12.B, thanks\n", pickC, QUESTION)).toEqual({ refused: "unaccepted" });
    expect(pressed("13: rotated it, 12 withdraw, thanks\n13: rotated it, 12 withdraw, thanks\n", { verb: "assign", item: 12, by: "user", args: { owner: "agent" } }, QUESTION)).toEqual({
      refused: "unaccepted",
    });
  });

  test("refuses a press equal to the reference between words it replaces where the words typed on one it takes off would run on into the words after that one", () => {
    expect(pressed("12: rotated it, 13: why, thanks\n13: rotated it, 12 withdraw, thanks\n", { verb: "withdraw", item: 12, by: "user" }, QUESTION)).toEqual({
      refused: "unaccepted",
    });
  });

  test("writes a press after a reference it can't take off or rewrite where it stands, where the fold accepts it there", () => {
    expect(pressed("1 skip: first\n2: rotated it, 1 start, thanks\n", { ...done, item: 1 }, TASK)).toEqual({
      draft: "2: rotated it, 1 start, thanks\n1 done: first\n",
    });
  });

  // Each a reference between a worded reference and prose: rewritten in
  // its place, the press's words would run on into the prose, and the
  // reference left closes the item before the press at the draft's end.
  test("refuses the press of the property's cases whose words would run on into the prose after the reference they replace", () => {
    const pickOne = { picks: "one", options: [{ letter: "A", name: "Keep the fast loader" }, { letter: "B", name: "Keep the safe loader" }] } as const;
    const pickAny = { picks: "any", options: [...pickOne.options, { letter: "C", name: "Small" }] } as const;
    const board = fold(MODEL, [
      decision({ response: pickOne }),
      task(AGENT),
      decision({ response: pickOne }),
      task(AGENT),
      decision({ response: pickAny }),
      task(AGENT),
    ]);

    expect(pressed("1: keep, 2 done, b\n- ```\n  x\n1: keep\n  1 reopen\n", { verb: "resolve", item: 2, by: "user", args: { outcome: "done", words: " 12:30 " } }, { board })).toEqual({
      refused: "unaccepted",
    });
    expect(pressed("1: {C,A}, 5.A, b\n", { verb: "resolve", item: 5, by: "user", args: { outcome: "answered", payload: { words: "keep" } } }, { board })).toEqual({
      refused: "unaccepted",
    });
  });

  test("replaces the references the fold applies to a superseded question's head, writing the press on the head's id", () => {
    const head = supersededBy("any");

    expect(pressed("12.A\n", { ...answer, item: 15 }, head)).toEqual({ draft: "15.B\n" });
    expect(pressed("12.A\n", { verb: "withdraw", item: 15, by: "user" }, head)).toEqual({ draft: "15 withdraw\n" });
    expect(pressed("12.A\n", { verb: "assign", item: 15, by: "user", args: { owner: "agent" } }, head)).toEqual({ draft: "15 to agent\n" });
    expect(pressed("Before\n12.A: fine, 13 done\n", { ...answer, item: 15 }, head)).toEqual({ draft: "Before\n13 done\n15.B: fine\n" });
    expect(pressed("13: rotated it, 12.A, thanks\n", { ...answer, item: 15 }, head)).toEqual({ draft: "13: rotated it, 15.B, thanks\n" });
  });

  test("writes the user's note on a superseded question's head before the answer the fold applies to the head, as a line that asks a question", () => {
    const why = { verb: "note", item: 15, by: "user", args: { words: "why?" } } as const;

    expect(pressed("12.A\n", why, supersededBy("any"))).toEqual({ draft: "15: why?\n12.A\n" });
    expect(pressed("15.A\n", why, supersededBy("any"))).toEqual({ draft: "15: why?\n15.A\n" });
  });

  test("writes the user's note on a superseded question, which the fold applies to its head, before the answer the fold applies to the head", () => {
    expect(pressed("12.A\n", { verb: "note", item: 12, by: "user", args: { words: "why?" } }, supersededBy("any"))).toEqual({ draft: "12: why?\n12.A\n" });
  });

  test("writes the user's note on a superseded question that a reopen in the draft opens again before the question's own answer after the reopen, which the fold applies to the question", () => {
    expect(pressed("12 reopen\n- ```\n  x\n12.A\n  \n", { verb: "note", item: 12, by: "user", args: { words: "why?" } }, supersededBy("any"))).toEqual({
      draft: "12 reopen\n- ```\n  x\n12: why?\n12.A\n  \n",
    });
  });

  test("writes the user's note on a superseded question before a line that reopens it, where the note lands on the head and the end doesn't take it", () => {
    expect(pressed("12 reopen, 12.A\n", { verb: "note", item: 12, by: "user", args: { words: "why?" } }, supersededBy("any"))).toEqual({ draft: "12: why?\n12 reopen, 12.A\n" });
  });

  test("writes the user's note before the latest line the fold takes it before, whatever item that line's references are on", () => {
    expect(pressed("15: why not?\n12 reopen, 12.A\n", { verb: "note", item: 12, by: "user", args: { words: "why?" } }, supersededBy("any"))).toEqual({
      draft: "15: why not?\n12: why?\n12 reopen, 12.A\n",
    });
  });

  test("writes the user's note before a line of a draft with no newline at its end, which stays with none", () => {
    expect(pressed("12 reopen, 12.A", { verb: "note", item: 12, by: "user", args: { words: "why?" } }, supersededBy("any"))).toEqual({ draft: "12: why?\n12 reopen, 12.A" });
  });

  test("writes the user's note before a fenced code block left open at the end of a draft with no newline at its end, ending the draft in one", () => {
    expect(pressed("Before\n```\nx", { verb: "note", item: 13, by: "user", args: { words: "why?" } }, QUESTION)).toEqual({ draft: "Before\n13: why?\n```\nx\n" });
  });

  test("refuses an answer its question can't take, a letter it doesn't offer or more than it picks, as unaccepted", () => {
    expect(pressed("", { ...answer, args: { outcome: "answered", payload: { letters: ["D"] } } }, QUESTION)).toEqual({ refused: "unaccepted" });
    expect(pressed("", { ...answer, item: 14, args: { outcome: "answered", payload: { letters: ["A", "C"] } } }, QUESTION)).toEqual({ refused: "unaccepted" });
  });

  test("leaves an answer to a superseded question the fold doesn't apply to the head, and writes the head's press after it", () => {
    expect(pressed("12.{A,C}\n", { ...answer, item: 15 }, supersededBy("one"))).toEqual({ draft: "12.{A,C}\n15.B\n" });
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

  test("are compared with the entry as the fold decides it on the item", () => {
    expect(withEvent("x\n", inWords, TASK)).toBe("x\n");
    expect(withEvent("x\n", note, QUESTION)).toBe("x\n");
  });

  test("an answer in words exactly a pick is written as nothing, as the fold reads them as letters, whether or not the question takes them", () => {
    const words = (said: string) => ({ verb: "resolve", item: 14, by: "user", args: { outcome: "answered", payload: { words: said } } }) as const;

    expect(withEvent("", words("A, C"), QUESTION)).toBe("");
    expect(withEvent("", words("B"), QUESTION)).toBe("");
  });

  test("a note goes before the item's reference that closes it, and leaves the item's other notes as they are", () => {
    expect(withEvent("12 done\n", { item: 12, by: "user", words: "rotated it" }, TASK)).toBe("12: rotated it\n12 done\n");
    expect(withEvent("12: old\n", { ...note, args: { words: "new" } }, TASK)).toBe("12: old\n12: new\n");
  });

  test("a note goes at the latest place the fold accepts it, before a done a start can't follow", () => {
    expect(pressed("12 done\n12 start\n", note, TASK)).toEqual({ draft: "12: rotated it\n12 done\n12 start\n" });
  });

  test("a note goes before the last line it's read at where the draft's end is in a code block left open", () => {
    expect(pressed("```\n", note, TASK)).toEqual({ draft: "12: rotated it\n```\n" });
    expect(pressed("13 done\n```\n", note, TASK)).toEqual({ draft: "13 done\n12: rotated it\n```\n" });
    expect(pressed("12 done\n```\n", note, TASK)).toEqual({ draft: "12: rotated it\n12 done\n```\n" });
  });

  test("a note goes after the item's last reference that opens it, where the fold steps it on the open item", () => {
    expect(withEvent("12 reopen\n", note, CLOSED_TASK)).toBe("12 reopen\n12: rotated it\n");
    expect(withEvent("12 done\n12 reopen\n", note, TASK)).toBe("12 done\n12 reopen\n12: rotated it\n");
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

  test("the new words in place of the old, and none of the line's letters, as an answer in words answers no pick", () => {
    expect(withEvent("12.B: keep it\n", { item: 12, by: "user", words: "drop it" }, QUESTION)).toBe("12: drop it\n");
    expect(withEvent("12.B\n", inWords, QUESTION)).toBe("12: fine\n");
    expect(takenOut(withEvent("12.B\n", inWords, QUESTION), inWords, QUESTION)).toBe("");
  });

  test("none of words the fold reads as letters the question can't take, which the new letters replace", () => {
    expect(withEvent("14: A, C\n", { ...answer, item: 14 }, QUESTION)).toBe("14.B\n");
  });

  test("the words on a reference the press took off, where the new one states them", () => {
    expect(withEvent("12 done: rotated the key\n12 skip\n", done12, TASK)).toBe("12 done: rotated the key\n");
  });

  test("the words on every reference the press took off, and the line's, each once, in order", () => {
    expect(withEvent("12 done: rotated the key\n12 skip: not needed\n12 done\n", done12, TASK)).toBe("12 done: rotated the key, not needed\n");
    expect(withEvent("12 skip: first\n12 done: second\n", done12, TASK)).toBe("12 done: first, second\n");
  });

  test("the words on a reference taken off where another line can't be, as one that ends a list item's block", () => {
    expect(withEvent("12 done: first\n- ```\n  x\n12 start\n  13 done\n12 reopen\n", dropped, TASK)).toBe(
      "- ```\n  x\n12 start\n  13 done\n12 reopen\n12 skip: first\n",
    );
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
  });

  test("nothing of a line that asks a question, whose words are a note", () => {
    expect(withEvent("12: why not?\n", answer, QUESTION)).toBe("12: why not?\n12.B\n");
  });
});

describe("referenceOf", () => {
  const anyModel = (writing: Writing): Writing<ItemShape> => writing as unknown as Writing<ItemShape>;

  test("writes the first way of stating the entry that reads back as it alone", () => {
    expect(referenceOf(MODEL, GRAMMAR, dropped, anyModel(TASK))).toBe("12 skip");
    expect(referenceOf(MODEL, GRAMMAR, { verb: "note", item: 4, by: "user", args: { words: "later" } }, anyModel(TASK))).toBe("4: later");
    expect(referenceOf(MODEL, GRAMMAR, both, anyModel({ ...QUESTION, context: "Which" }))).toBe("12.{A,C} (Which)");
  });

  test("writes nothing for an entry that isn't the user's, names no item, or whose words would read as more", () => {
    expect(referenceOf(MODEL, GRAMMAR, { verb: "resolve", item: 4, by: "agent:main", args: { outcome: "done" } }, anyModel(TASK))).toBeUndefined();
    expect(referenceOf(MODEL, GRAMMAR, { verb: "raise", by: "user", args: { summary: "x" } }, anyModel(TASK))).toBeUndefined();
    expect(referenceOf(MODEL, GRAMMAR, { verb: "note", item: 4, by: "user", args: { words: "fine, 5 done" } }, anyModel(TASK))).toBeUndefined();
    expect(referenceOf(MODEL, GRAMMAR, { verb: "note", item: 4, by: "user", args: { words: "why?" } }, anyModel(TASK))).toBe("4: why?");
  });

  test("writes a task's note of words that are exactly a pick, and neither a question's note nor an answer in words the fold reads as letters", () => {
    expect(referenceOf(MODEL, GRAMMAR, { verb: "note", item: 4, by: "user", args: { words: "A, C" } }, anyModel(TASK))).toBe("4: A, C");
    expect(referenceOf(MODEL, GRAMMAR, { verb: "note", item: 12, by: "user", args: { words: "A, C" } }, anyModel(QUESTION))).toBeUndefined();
    expect(referenceOf(MODEL, GRAMMAR, { ...inWords, args: { outcome: "answered", payload: { words: "B" } } }, anyModel(QUESTION))).toBeUndefined();
  });
});

describe("withoutEvent", () => {
  test("takes a pick back from a line of its own, the line with it", () => {
    expect(takenOut("Before\n12.B\nAfter\n", answer, QUESTION)).toBe("Before\nAfter\n");
    expect(takenOut("12.{A,C}\n", { ...answer, args: { outcome: "answered", payload: { letters: ["C", "A"] } } }, QUESTION)).toBe("");
  });

  test("takes a pick back from a line it shares, with its separator, the rest kept", () => {
    expect(takenOut("12.B, 13 done\n", answer, QUESTION)).toBe("13 done\n");
    expect(takenOut("13 done; 12.B; 14 skip\n", answer, QUESTION)).toBe("13 done; 14 skip\n");
  });

  test("keeps a list item's marker on a line a reference comes off, and takes out a line left holding its marker alone", () => {
    expect(takenOut("- 12.B, 13 done\n", answer, QUESTION)).toBe("- 13 done\n");
    expect(takenOut("- 13 done, 12.B\n", answer, QUESTION)).toBe("- 13 done\n");
    expect(takenOut("Before\n- 12.B\n1. 13 done\n", answer, QUESTION)).toBe("Before\n1. 13 done\n");
  });

  test("keeps a list item's marker byte for byte, the white space after it as typed", () => {
    expect(takenOut("-   12.B, 13 done\n", answer, QUESTION)).toBe("-   13 done\n");
    expect(takenOut("  1)  12.B; 13 done\n", answer, QUESTION)).toBe("  1)  13 done\n");
  });

  test("keeps a marker the line didn't open on as typed, as the person's words", () => {
    expect(takenOut("12.B, 1.\n", answer, QUESTION)).toBe("1.\n");
  });

  test("keeps a line left holding its marker where taking it out would change how another line reads, as where it ends a list item's block left open", () => {
    expect(takenOut("- ```\n  x\n- 12.B\n\n  13 done\n", answer, QUESTION)).toBe("- ```\n  x\n-\n\n  13 done\n");
  });

  test("takes a queued control back and leaves the item's note", () => {
    expect(takenOut("12: rotated it\n12 done\n", done12, TASK)).toBe("12: rotated it\n");
  });

  test("takes the words typed after an answer's letters with the answer", () => {
    expect(
      takenOut("12.B: because it's small\n", { ...answer, args: { outcome: "answered", payload: { letters: ["B"], words: "because it's small" } } }, QUESTION),
    ).toBe("");
  });

  test("takes back an entry typed as words, compared as the fold decides both", () => {
    expect(takenOut("14: B\n", { ...answer, item: 14 }, QUESTION)).toBe("");
    expect(takenOut("12: rotated it\n", note, TASK)).toBe("");
    expect(takenOut("12: fine\n", inWords, QUESTION)).toBe("");
  });

  test("takes back what withEvent wrote for the same entry, the words it kept or carried with it", () => {
    expect(takenOut(withEvent("12: fine\n", answer, QUESTION), answer, QUESTION)).toBe("");
    expect(takenOut(withEvent("12 done: rotated the key\n12 skip\n", done12, TASK), done12, TASK)).toBe("");
  });

  test("takes back every reference that reads as the entry, the one the fold accepted among them", () => {
    expect(takenOut("14.B\n14.B\n", { ...answer, item: 14 }, QUESTION)).toBe("");
    expect(takenOut("14.B, 13 done\nmore\n14: B\n", { ...answer, item: 14 }, QUESTION)).toBe("13 done\nmore\n");
  });

  test("names a reference it can't take off its line kept, by its row and its text in the draft it gives", () => {
    expect(withoutEvent("12 done: because\n2: rotated it, 12 done, thanks\n", done12, TASK)).toEqual({
      draft: "2: rotated it, 12 done, thanks\n",
      kept: [{ row: 0, text: "12 done" }],
    });
    expect(withoutEvent("Before\n13: rotated it, 12.B, thanks\n", answer, QUESTION)).toEqual({
      draft: "Before\n13: rotated it, 12.B, thanks\n",
      kept: [{ row: 1, text: "12.B" }],
    });
  });

  test("reaches only the entry's own item, by its ordinal: an answer the fold applies to a superseded question's head is neither taken out nor named kept", () => {
    const head = supersededBy("any");
    const onHead = { ...answer, item: 15, args: { outcome: "answered", payload: { letters: ["A"] } } } as const;

    expect(withoutEvent("12.A\n", onHead, head)).toEqual({ draft: "12.A\n", kept: [] });
    expect(withoutLetter("12.A\n", 15, "A", head)).toEqual({ draft: "", kept: [] });
  });

  test("reaches the entry's own ordinal though the fold applies its answer to the superseded question's head, which the letter's take-back on that ordinal doesn't reach", () => {
    const head = supersededBy("any");
    const onSuperseded = { ...answer, item: 12, args: { outcome: "answered", payload: { letters: ["A"] } } } as const;

    expect(withoutEvent("12.A\n", onSuperseded, head)).toEqual({ draft: "", kept: [] });
    expect(withoutLetter("12.A\n", 12, "A", head)).toEqual({ draft: "12.A\n", kept: [] });
  });

  test("names none kept where every reference that reads as the entry comes off, or none reads as it", () => {
    expect(withoutEvent("12.B, 13 done\n12.B\n", answer, QUESTION)).toEqual({ draft: "13 done\n", kept: [] });
    expect(withoutEvent("12.B\n", pickC, QUESTION)).toEqual({ draft: "12.B\n", kept: [] });
    expect(withoutEvent("12 done\n", { ...done12, item: 99 }, TASK)).toEqual({ draft: "12 done\n", kept: [] });
  });

  test("leaves a draft with no reference that reads as the entry as it is", () => {
    expect(takenOut("12.B\n", pickC, QUESTION)).toBe("12.B\n");
    expect(takenOut("```\n12.B\n```\n", answer, QUESTION)).toBe("```\n12.B\n```\n");
    expect(takenOut("I think 12.B is right\n", answer, QUESTION)).toBe("I think 12.B is right\n");
  });
});

describe("the writer's cost in the item's references", () => {
  // A draft of k references to item 12, half of them answers the press
  // replaces, each beside another item's note, half the item's questions,
  // which stay: a writer that takes the answers off one at a time, reading
  // the draft again after each, grows with the square of k.
  const drafts = (k: number): string =>
    Array.from({ length: k }, (_, n) => (n % 2 === 0 ? `12.B, 13: note ${n}` : `12: why ${n}?`)).join("\n") + "\n";

  test("withEvent's is linear", () => {
    const grew = growth((draft: string) => withEvent(draft, pickA, QUESTION), drafts, 50, { repeats: 10, rounds: 5 });

    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });

  test("withoutEvent's is linear", () => {
    const grew = growth((draft: string) => takenOut(draft, answer, QUESTION), drafts, 50, { repeats: 40, rounds: 5 });

    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });

  // A note on item 13, which the fold accepts at the end and before every
  // line: the press's cost grows linearly with the draft's lines, from 50
  // to 200.
  const note13 = { verb: "note", item: 13, by: "user", args: { words: "why?" } } as const;

  test("a note's press is linear where the fold accepts the note before every line", () => {
    expect(pressed(drafts(2), note13, QUESTION)).toEqual({ draft: `${drafts(2)}13: why?\n` });

    const grew = growth((draft: string) => pressed(draft, note13, QUESTION), drafts, 50, { repeats: 10, rounds: 5 });

    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });

  // The same draft with a line of the item's after a list item's block
  // left open, which ends the block: taking that line out would put the
  // line after it in the block, so it stays, and the rest are taken off.
  // A writer that then takes the others off one at a time grows with the
  // square of k.
  const blocked = (k: number): string => `${drafts(k)}- \`\`\`\n  x\n12.B\n  13 done\n`;

  test("withEvent's is linear where a line can't be taken out, and it takes the others off", () => {
    expect(withEvent(blocked(2), pickA, QUESTION)).toBe("13: note 0\n12: why 1?\n- ```\n  x\n12.A\n  13 done\n");

    const grew = growth((draft: string) => withEvent(draft, pickA, QUESTION), blocked, 50, { repeats: 10, rounds: 5 });

    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });

  test("withoutEvent's is linear where a line can't be taken out", () => {
    expect(takenOut(blocked(2), answer, QUESTION)).toBe("13: note 0\n12: why 1?\n- ```\n  x\n12.B\n  13 done\n");

    const grew = growth((draft: string) => takenOut(draft, answer, QUESTION), blocked, 50, { repeats: 40, rounds: 5 });

    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });
});

describe("withoutWords", () => {
  const fine = { item: 14, by: "user", words: "fine" } as const;
  const pickedFine = { verb: "resolve", item: 14, by: "user", args: { outcome: "answered", payload: { letters: ["B"], words: "fine" } } } as const;

  test("takes an answer's words off its letters, by the words alone or by the answer with its letters", () => {
    expect(withoutWords("14.B: fine\n", fine, QUESTION)).toBe("14.B\n");
    expect(withoutWords("14.B: fine\n", pickedFine, QUESTION)).toBe("14.B\n");
  });

  test("takes out an answer in words alone, as withoutEvent takes it", () => {
    expect(withoutWords("14: fine\n", fine, QUESTION)).toBe("");
  });

  test("keeps a shared line's other references, the context, and the indent and punctuation around it", () => {
    expect(withoutWords("13 done, 14.B (Which loader): fine\n", fine, QUESTION)).toBe("13 done, 14.B (Which loader)\n");
    expect(withoutWords("  14.B: fine; 13 done\n", fine, QUESTION)).toBe("  14.B; 13 done\n");
  });

  test("takes a withdraw's words off the withdraw alone, leaving an answer's same words beside it as typed", () => {
    // The board and draft the property's seed 1857358971 found: items 1 and
    // 3 questions picking one of A and B, 5 one picking any of A to C, the
    // tasks the agent's, all open.
    const board = fold(MODEL, [
      decision({ response: { picks: "one", options: [{ letter: "A", name: "Keep the fast loader" }, { letter: "B", name: "Keep the safe loader" }] } }),
      task(AGENT),
      decision({ response: { picks: "one", options: [{ letter: "A", name: "Keep the fast loader" }, { letter: "B", name: "Keep the safe loader" }] } }),
      task(AGENT),
      decision({ response: { picks: "any", options: [{ letter: "A", name: "Fast" }, { letter: "B", name: "Safe" }, { letter: "C", name: "Small" }] } }),
      task(AGENT),
    ]);
    const withdrawn = { verb: "withdraw", item: 5, by: "user", args: { words: "B" } } as const;

    expect(withoutWords("5.A: B\n5 withdraw: B\n1: A\n4: A\n1.A\n", withdrawn, { board })).toBe("5.A: B\n5 withdraw\n1: A\n4: A\n1.A\n");
  });

  test("leaves the draft as it is where no reference reads as the entry", () => {
    expect(withoutWords("14.B: other\n", fine, QUESTION)).toBe("14.B: other\n");
    expect(withoutWords("14.C: fine\n", pickedFine, QUESTION)).toBe("14.C: fine\n");
    expect(withoutWords("14.B\n", fine, QUESTION)).toBe("14.B\n");
    expect(withoutWords("```\n14.B: fine\n", fine, QUESTION)).toBe("```\n14.B: fine\n");
  });
});

/** A take-back that changed every answer it reached: the draft it gives, none kept. */
const clean = (draft: string) => ({ draft, kept: [] });

describe("withoutLetter", () => {
  test("takes the letter off every answer of the item, keeping each one's other letters", () => {
    expect(withoutLetter("12.A\n12.{A,C}\n", 12, "A", QUESTION)).toEqual(clean("12.C\n"));
    expect(withoutLetter("12.{A,B,C}\n", 12, "A", QUESTION)).toEqual(clean("12.{B,C}\n"));
    expect(withoutLetter("12: A, C\n", 12, "A", QUESTION)).toEqual(clean("12.C\n"));
  });

  test("writes only the pick anew, the rest of the reference as typed", () => {
    expect(withoutLetter("12.A,C\n", 12, "A", QUESTION)).toEqual(clean("12.C\n"));
    expect(withoutLetter("12.{A,C}:  fine   now\n", 12, "A", QUESTION)).toEqual(clean("12.C:  fine   now\n"));
    expect(withoutLetter("12.{A,C}(Which loader)\n", 12, "A", QUESTION)).toEqual(clean("12.C(Which loader)\n"));
    expect(withoutLetter("12.{C,A}, 12.{A,A,C}\n", 12, "A", QUESTION)).toEqual(clean("12.C, 12.C\n"));
  });

  test("reaches an answer the fold refuses, as it may be the one the fold reads once the first is gone", () => {
    expect(withoutLetter("14.A\n14.B\n14.{A,C}\n", 14, "A", QUESTION)).toEqual(clean("14.B\n14.C\n"));
    expect(withoutLetter("14.A\n14.{A,C}\n", 14, "A", QUESTION)).toEqual(clean("14.C\n"));
  });

  test("keeps the words of an answer left with other letters", () => {
    expect(withoutLetter("12.{A,C}: fine\n", 12, "A", QUESTION)).toEqual(clean("12.C: fine\n"));
  });

  test("takes out an answer left with no letter, words and all", () => {
    expect(withoutLetter("12.A: fine\n", 12, "A", QUESTION)).toEqual(clean(""));
    expect(withoutLetter("14.A: fine\n14.A\n", 14, "A", QUESTION)).toEqual(clean(""));
    expect(withoutLetter("Before\n14.A, 13 done\n", 14, "A", QUESTION)).toEqual(clean("Before\n13 done\n"));
  });

  test("rewrites only the reference's own text, keeping the rest of its line as typed", () => {
    expect(withoutLetter("  12.{A,C} (Which loader).\n", 12, "A", QUESTION)).toEqual(clean("  12.C (Which loader).\n"));
    expect(withoutLetter("12.{A,C}, B and more\n", 12, "A", QUESTION)).toEqual(clean("12.C, B and more\n"));
    expect(withoutLetter("13 done; 12.{A,B,C}: keep / 14.A\n", 12, "A", QUESTION)).toEqual(clean("13 done; 12.{B,C}: keep / 14.A\n"));
  });

  test("leaves notes, other items' references, prose and fenced code blocks as typed", () => {
    const kept = "12: how would A work?\n13 done\nA note on 12.A\n```\n12.A\n```\n";

    expect(withoutLetter(kept, 12, "A", QUESTION)).toEqual(clean(kept));
    expect(withoutLetter("12.{A,C}\n```\n12.A\n", 12, "A", QUESTION)).toEqual(clean("12.C\n```\n12.A\n"));
    expect(withoutLetter("12.B\n", 12, "A", QUESTION)).toEqual(clean("12.B\n"));
    expect(withoutLetter("12: fine\n", 12, "A", QUESTION)).toEqual(clean("12: fine\n"));
  });

  test("leaves every reference on an item whose kind takes no answer as typed", () => {
    expect(withoutLetter("12 done\n", 12, "A", TASK)).toEqual(clean("12 done\n"));
    expect(withoutLetter("12.A\n", 12, "A", TASK)).toEqual(clean("12.A\n"));
    expect(withoutLetter("12.{A,C}\n", 12, "A", TASK)).toEqual(clean("12.{A,C}\n"));
  });

  test("takes off an answer once another taken off its line frees it", () => {
    expect(withoutLetter("14: A, 14.A, more\n", 14, "A", QUESTION)).toEqual(clean("more\n"));
  });

  test("names an answer it can't take off as kept, as one whose words would run on into the prose after it", () => {
    expect(withoutLetter("13: rotated it, 12.A, thanks\n", 12, "A", QUESTION)).toEqual({
      draft: "13: rotated it, 12.A, thanks\n",
      kept: [{ row: 0, text: "12.A" }],
    });
  });

  test("names an answer whose line can't be taken out as kept, as one that ends a list item's block", () => {
    expect(withoutLetter("- ```\n  x\n14.A\n  13 done\n", 14, "A", QUESTION)).toEqual({
      draft: "- ```\n  x\n14.A\n  13 done\n",
      kept: [{ row: 2, text: "14.A" }],
    });
  });

  test("reaches the answers the fold applies to a superseded question's head, from the head", () => {
    expect(withoutLetter("12.A\n", 15, "A", supersededBy("any"))).toEqual(clean(""));
    expect(withoutLetter("12.{A,C}\n15.A, 12.B\n", 15, "A", supersededBy("any"))).toEqual(clean("12.C\n12.B\n"));
  });

  test("reaches an answer to a superseded question the fold refuses on the head, as a letter the head doesn't offer, from the head", () => {
    expect(withoutLetter("12.{A,D}\n", 15, "A", supersededBy("any"))).toEqual(clean("12.D\n"));
    expect(withoutAnswerWords("12.D: fine\n", 15, supersededBy("any"))).toEqual(clean("12.D\n"));
  });

  test("names an answer as kept whose line, the answer off, would open a fence round the lines after it", () => {
    expect(withoutLetter("12.A, ```\n12.B\n", 12, "A", QUESTION)).toEqual({
      draft: "12.A, ```\n12.B\n",
      kept: [{ row: 0, text: "12.A" }],
    });
  });

  test("reaches an answer to a superseded question whose options differ from its head's only from the question it names", () => {
    expect(withoutLetter("12.A\n", 15, "A", supersededBy("any", ["A", "B"]))).toEqual(clean("12.A\n"));
    expect(withoutLetter("12.A\n", 12, "A", supersededBy("any", ["A", "B"]))).toEqual(clean(""));
  });

  test("reaches an answer to a superseded question whose head picks otherwise only from the question it names", () => {
    expect(withoutLetter("12.{A,C}\n15.A\n", 15, "A", supersededBy("one"))).toEqual(clean("12.{A,C}\n"));
    expect(withoutLetter("12.{A,C}\n15.A\n", 12, "A", supersededBy("one"))).toEqual(clean("12.C\n15.A\n"));
  });

  test("refuses a letter the grammar reads as none", () => {
    expect(withoutLetter("12.A\n", 12, "a", QUESTION)).toEqual({ refused: "letter" });
    expect(withoutLetter("12.A\n", 12, "AB", QUESTION)).toEqual({ refused: "letter" });
  });
});

describe("withoutAnswerWords", () => {
  test("takes the words off every answer of the item", () => {
    expect(withoutAnswerWords("12: fine\n12: other\n", 12, QUESTION)).toEqual(clean(""));
    expect(withoutAnswerWords("14: fine\n14.B: other\n", 14, QUESTION)).toEqual(clean("14.B\n"));
  });

  test("keeps an answer's letters where it picks some, its pick and context as typed", () => {
    expect(withoutAnswerWords("12.B: fine\n", 12, QUESTION)).toEqual(clean("12.B\n"));
    expect(withoutAnswerWords("12.{A,C}: fine, 13 done\n", 12, QUESTION)).toEqual(clean("12.{A,C}, 13 done\n"));
    expect(withoutAnswerWords("12.A,C: fine\n", 12, QUESTION)).toEqual(clean("12.A,C\n"));
    expect(withoutAnswerWords("12.{A,C}(Which loader):  fine\n", 12, QUESTION)).toEqual(clean("12.{A,C}(Which loader)\n"));
  });

  test("leaves words the fold reads as a pick, notes and other items' references as typed", () => {
    expect(withoutAnswerWords("12: A, C\n", 12, QUESTION)).toEqual(clean("12: A, C\n"));
    expect(withoutAnswerWords("12: how would B work?\n13: rotated it\n", 12, QUESTION)).toEqual(clean("12: how would B work?\n13: rotated it\n"));
  });

  test("leaves every reference on an item whose kind takes no answer as typed", () => {
    expect(withoutAnswerWords("12: rotated it\n", 12, TASK)).toEqual(clean("12: rotated it\n"));
    expect(withoutAnswerWords("12.B: fine\n", 12, TASK)).toEqual(clean("12.B: fine\n"));
  });

  test("leaves a fenced code block left open at the draft's end as typed", () => {
    expect(withoutAnswerWords("12.B: fine\n```\n12: other\n", 12, QUESTION)).toEqual(clean("12.B\n```\n12: other\n"));
  });

  test("names an answer whose line can't be taken out as kept, as one that ends a list item's block", () => {
    expect(withoutAnswerWords("- ```\n  x\n12: fine\n  13 done\n", 12, QUESTION)).toEqual({
      draft: "- ```\n  x\n12: fine\n  13 done\n",
      kept: [{ row: 2, text: "12: fine" }],
    });
  });

  test("reaches the answers the fold applies to a superseded question's head, from the head", () => {
    expect(withoutAnswerWords("12.B: fine\n", 15, supersededBy("any"))).toEqual(clean("12.B\n"));
  });
});

describe("the take-backs' growth with the draft", () => {
  // A draft of k lines, each with an answer of the item's to rewrite or
  // take out beside another item's note, and one line of k answers to
  // rewrite: a writer that reads the line again for each answer on it
  // grows with the square of k.
  const lines = (k: number): string =>
    Array.from({ length: k }, (_, n) => (n % 2 === 0 ? `12.{A,C}: why ${n}, 13: note ${n}` : `12.A: fine ${n}`)).join("\n") + "\n";
  const line = (k: number): string => Array.from({ length: k }, () => "12.{A,C}").join(", ") + "\n";

  test("withoutLetter's is linear in the lines and in the answers on a line", () => {
    expect(withoutLetter(lines(2), 12, "A", QUESTION)).toEqual(clean("12.C: why 0, 13: note 0\n"));
    expect(withoutLetter(line(2), 12, "A", QUESTION)).toEqual(clean("12.C, 12.C\n"));

    const grewLines = growth((draft: string) => withoutLetter(draft, 12, "A", QUESTION), lines, 50, { repeats: 10, rounds: 5 });
    const grewLine = growth((draft: string) => withoutLetter(draft, 12, "A", QUESTION), line, 50, { repeats: 10, rounds: 5 });

    expect(grewLines).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grewLines).toBeLessThan(LINEAR_GROWTH.most);
    expect(grewLine).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grewLine).toBeLessThan(LINEAR_GROWTH.most);
  });

  test("withoutAnswerWords's is linear in the lines", () => {
    expect(withoutAnswerWords(lines(2), 12, QUESTION)).toEqual(clean("12.{A,C}, 13: note 0\n12.A\n"));

    const grew = growth((draft: string) => withoutAnswerWords(draft, 12, QUESTION), lines, 50, { repeats: 10, rounds: 5 });

    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });

  // The same draft of 50 lines, on boards whose log holds 1,000 entries
  // after items 1 to 14, then 4,000. Taking a letter back, or pressing
  // one, steps the draft's entries onto the board one by one and reads
  // what each step accepted or refused. The cost this catches is one per
  // step that grows with the log: the board's items and accepted events
  // copied into a new array at each step, an item found by a scan of
  // them, or the accepted events read from the first rather than from
  // the step's own place. Any of these gives a ratio over 2 beside the
  // draft's own reading, which the bound of 2 refuses; a step on the
  // persistent board, logarithmic in it, stays near 1.
  test("withoutLetter's and withEvent's are not linear in the board's log", () => {
    const logged = (padding: number): Writing => ({
      board: fold(MODEL, [
        ...Array.from({ length: 11 }, () => task("user")),
        decision({ response: options("any") }),
        task("user"),
        decision({ response: options("one") }),
        ...Array.from({ length: padding }, (_, n) =>
          n % 2 === 0 ? task("user") : event("note", "user", { item: 13, args: { words: `note ${n}` } }),
        ),
      ]),
    });
    const draft = lines(50);
    const grewLetter = growth((writing: Writing) => withoutLetter(draft, 12, "A", writing), logged, 1000, { repeats: 4, rounds: 5 });
    const grewPress = growth((writing: Writing) => withEvent(draft, pickA, writing), logged, 1000, { repeats: 4, rounds: 5 });

    expect([grewLetter, grewPress].filter((grew) => grew >= LINEAR_GROWTH.least)).toEqual([]);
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

  test("leaves a reference whose taking off would change how another reads", () => {
    expect(withoutItem("12: how would B work?, 13: later\n", 12)).toBe("12: how would B work?, 13: later\n");
  });

  test("leaves a draft with no reference to the item, or one only in a fenced code block, as it is", () => {
    expect(withoutItem("I think 12.B is right\n", 12)).toBe("I think 12.B is right\n");
    expect(withoutItem("```\n12.B\n```\n", 12)).toBe("```\n12.B\n```\n");
  });
});
