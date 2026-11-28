// The reference grammar's cost: reading a text costs time linear in it,
// in its lines, in one line's length, and in a text of fenced code blocks.
// What the draft's writer writes, eventsOf reads back: that is
// draft-references-properties.test.ts's.

import { describe, test } from "node:test";
import { expect } from "expect";

import { eventsOf } from "../../../src/protocol/references.ts";
import { LINEAR_GROWTH, growth } from "../../fixtures/growth.ts";

describe("reading a text", () => {
  // Lines of every form, prose among them, so a reader that scans back
  // over its lines, or over a line's separators, grows faster than them.
  const lines = (n: number): string =>
    Array.from({ length: n }, (_, k) =>
      [
        `${k + 1}.B (Which loader: fast → small), ${k + 2} done`,
        `${k + 1}: keep it, it's fine, ${k + 3} to agent`,
        `${k + 1} of the tests fail, so ${k} (open`,
        `${k + 1}.{A,C}; ${k + 2}: why?`,
      ][k % 4],
    ).join("\n");
  // One long line of references and separators, with a context left open
  // after each, so a reader that searches for each one's close grows with
  // the square of the line.
  const line = (n: number): string =>
    Array.from({ length: n }, (_, k) => `${k + 1}: words, ${k + 2} (open, ${k + 3}.A,C`).join(", ");
  // Fences opened and closed, one left open, so a reader that searches
  // for each fence's close from its open grows with the square of them.
  const fenced = (n: number): string =>
    Array.from({ length: n }, (_, k) => (k % 3 === 0 ? "```" : k % 3 === 1 ? `${k} done` : "~~~")).join("\n");

  test("costs time linear in its lines", () => {
    const grew = growth((text: string) => eventsOf(text), lines, 4000, { repeats: 4 });

    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });

  test("costs time linear in one line's length", () => {
    const grew = growth((text: string) => eventsOf(text), line, 4000, { repeats: 4 });

    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });

  // Words holding runs of white space that don't end them, so a reader
  // that trims them by a pattern tried at each place in a run grows with
  // the square of it. A linear reader passes a run in one native scan, far
  // quicker than it reads a reference, so its time hardly grows with runs
  // a quadratic reader finishes: the test holds the growth under the
  // linear bound alone, at runs where a reader trimming by `/\s+$/` grew
  // by 14, one trimming half of each text by 13.7, finishing in 25 s, and
  // this one's by 1.0.
  const spaced = (n: number): string => `1: a${" ".repeat(n)}b, 2: c${"\t".repeat(n)}d`;

  test("costs time no more than linear in the white space inside a reference's words", () => {
    expect(growth((text: string) => eventsOf(text), spaced, 400, { repeats: 3000, rounds: 5 })).toBeLessThan(LINEAR_GROWTH.most);
  });

  test("costs time linear in a text of fences", () => {
    const grew = growth((text: string) => eventsOf(text), fenced, 20000, { repeats: 4 });

    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });
});
