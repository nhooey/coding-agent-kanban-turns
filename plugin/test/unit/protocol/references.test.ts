// The person's references read as candidate entries of the log, each `by`
// the person, with the line it came from: an event, or the person's words
// about an item, which the fold decides by the item's kind. Whether an
// entry is legal is the fold's: these hold only what each line reads as.

import { describe, test } from "node:test";
import { expect } from "expect";

import { eventsOf } from "../../../src/protocol/references.ts";
import type { Candidate } from "../../../src/protocol/references.ts";

/** The entries a text reads as, without their lines. */
const entries = (text: string): readonly Candidate["entry"][] => eventsOf(text).map((candidate) => candidate.entry);

describe("eventsOf, each form", () => {
  test("12.B answers the item with the letter", () => {
    expect(entries("12.B")).toEqual([
      { verb: "resolve", item: 12, by: "user", args: { outcome: "answered", payload: { letters: ["B"] } } },
    ]);
  });

  test("12.{A,C} answers it with the letters", () => {
    expect(entries("12.{A,C}")).toEqual([
      { verb: "resolve", item: 12, by: "user", args: { outcome: "answered", payload: { letters: ["A", "C"] } } },
    ]);
  });

  test("12.B: words answers it with the letter, the words its answer's note", () => {
    expect(entries("12.B: and drop the other")).toEqual([
      {
        verb: "resolve",
        item: 12,
        by: "user",
        args: { outcome: "answered", payload: { letters: ["B"], words: "and drop the other" } },
      },
    ]);
  });

  test("12: words is one entry of the person's words, undecided until the fold reads the item's kind", () => {
    expect(entries("12: I'd rather wait")).toEqual([{ item: 12, by: "user", words: "I'd rather wait" }]);
  });

  test("12: words that are exactly a pick are the person's words too, which the fold decides by the item's kind", () => {
    expect(entries("12: B")).toEqual([{ item: 12, by: "user", words: "B" }]);
    expect(entries("12: A, C")).toEqual([{ item: 12, by: "user", words: "A, C" }]);
  });

  test("12 done and 12 skip resolve the item with their controls' outcomes", () => {
    expect(entries("12 done")).toEqual([{ verb: "resolve", item: 12, by: "user", args: { outcome: "done" } }]);
    expect(entries("12 skip")).toEqual([{ verb: "resolve", item: 12, by: "user", args: { outcome: "dropped" } }]);
  });

  test("a control's word with words after it gives them to its event's words, whatever they hold", () => {
    expect(entries("12 done: rotated it")).toEqual([
      { verb: "resolve", item: 12, by: "user", args: { outcome: "done", words: "rotated it" } },
    ]);
    expect(entries("12 done: B, C")).toEqual([
      { verb: "resolve", item: 12, by: "user", args: { outcome: "done", words: "B, C" } },
    ]);
  });

  test("a pick with words after it gives them to the answer, whatever they hold", () => {
    expect(entries("12.B: A, C")).toEqual([
      { verb: "resolve", item: 12, by: "user", args: { outcome: "answered", payload: { letters: ["B"], words: "A, C" } } },
    ]);
  });

  test("a control's word whose event takes no words, with words after it, is prose", () => {
    expect(entries("12 reopen: it still fails")).toEqual([]);
  });

  test("12 to agent assigns the item to the agent", () => {
    expect(entries("12 to agent")).toEqual([{ verb: "assign", item: 12, by: "user", args: { owner: "agent" } }]);
  });

  test("12 reopen, 12 start and 12 withdraw fire their events", () => {
    expect(entries("12 reopen\n13 start\n14 withdraw")).toEqual([
      { verb: "reopen", item: 12, by: "user" },
      { verb: "start", item: 13, by: "user" },
      { verb: "withdraw", item: 14, by: "user" },
    ]);
  });
});

describe("eventsOf, a text", () => {
  test("gives each entry with the line it came from", () => {
    expect(eventsOf("Thanks.\n12.B, 13 done\n\n14 skip").map((candidate) => [candidate.entry.item, candidate.line])).toEqual([
      [12, 1],
      [13, 1],
      [14, 3],
    ]);
  });

  test("reads two references on a line", () => {
    expect(entries("12.B, 13 done")).toEqual([
      { verb: "resolve", item: 12, by: "user", args: { outcome: "answered", payload: { letters: ["B"] } } },
      { verb: "resolve", item: 13, by: "user", args: { outcome: "done" } },
    ]);
  });

  test("skips a context holding a colon or an arrow", () => {
    expect(entries("12.B (Which loader: fast or small → Keep the small loader)")).toEqual([
      { verb: "resolve", item: 12, by: "user", args: { outcome: "answered", payload: { letters: ["B"] } } },
    ]);
  });

  test("reads a line that asks a question as a note of its words, answering nothing", () => {
    expect(entries("12: how would B work?")).toEqual([
      { verb: "note", item: 12, by: "user", args: { words: "how would B work?" } },
    ]);
    expect(entries("12.B, 13: why not A?")).toEqual([
      { verb: "note", item: 13, by: "user", args: { words: "why not A?" } },
    ]);
  });

  test("reads a reference after a list item's marker as the reference alone, a line that asks a question among them", () => {
    expect([...entries("- 12.B"), ...entries("* 13 done"), ...entries("1. 14: how would B work?")]).toEqual([
      { verb: "resolve", item: 12, by: "user", args: { outcome: "answered", payload: { letters: ["B"] } } },
      { verb: "resolve", item: 13, by: "user", args: { outcome: "done" } },
      { verb: "note", item: 14, by: "user", args: { words: "how would B work?" } },
    ]);
  });

  test("reads prose that opens on a number as no entry, unless a control's word follows the number", () => {
    expect(entries("12 of the tests fail")).toEqual([]);
    expect(entries("12 done")).not.toEqual([]);
  });

  test("reads a time, a line number, a log's stamp or a count as no entry", () => {
    for (const text of ["12:30 works for me", "3:import foo", "10:15:02 started", "Tests 3/5 done", "1/2 done"]) {
      expect([text, entries(text)]).toEqual([text, []]);
    }
  });

  test("reads nothing inside a fenced code block", () => {
    expect(entries("```\n12 done\n12:30 works\n```\n13 done")).toEqual(entries("13 done"));
  });

  test("reads letters listed outside braces as the same letters braced", () => {
    expect(entries("12.A,C")).toEqual(entries("12.{A,C}"));
    expect(entries("12.A,C: keep both")).toEqual(entries("12.{A,C}: keep both"));
  });

  test("reads a turn's reference as naming no item of the log", () => {
    expect(entries("0f311c94.Decide.3.A,C")).toEqual([]);
  });

  test("reads one letter left in braces as the letter bare, and letters out of order as the same pick", () => {
    expect(entries("12.{B}")).toEqual(entries("12.B"));
    expect(entries("12.{C,A}")).toEqual(entries("12.{A,C}"));
  });

  test("reads a reference ending on the punctuation a command may end on as without it", () => {
    expect(entries("12 done.")).toEqual(entries("12 done"));
    expect(entries("3.B.")).toEqual(entries("3.B"));
  });

  test("reads the commands as no reference: they stay the commands' own", () => {
    expect(entries("reassess")).toEqual([]);
    expect(entries("12.B\nreassess")).toEqual(entries("12.B"));
    expect(entries("open")).toEqual([]);
  });

  test("reads a line ending in a carriage return as without it", () => {
    expect(entries("12 done\r\n13 skip\r")).toEqual(entries("12 done\n13 skip"));
  });
});
