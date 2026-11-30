// The reference grammar's parser and printer, over the spec's pieces and a
// list of control words: each form, where a reference stands, what ends
// it, the context it may carry, what is prose, and the lines a fence makes
// prose.

import { describe, test } from "node:test";
import { expect } from "expect";

import {
  GRAMMAR,
  asksQuestion,
  endsReference,
  freeLines,
  markerEnd,
  readLines,
  referenceText,
  referencesOfLine,
  spansOf,
} from "../../../src/protocol/reference-grammar.ts";
import type { Reference } from "../../../src/protocol/reference-grammar.ts";

const WORDS = ["done", "skip", "start", "withdraw", "to agent", "reopen"] as const;

const read = (line: string): readonly Reference[] => referencesOfLine(GRAMMAR, WORDS, line);

/** What each reference on a line says, without where it stands. */
const said = (line: string): readonly Omit<Reference, "start" | "end">[] =>
  read(line).map(({ start: _start, end: _end, ...rest }) => rest);

describe("each form", () => {
  test("an ordinal and one letter", () => {
    expect(said("12.B")).toEqual([{ ordinal: 12, letters: ["B"] }]);
  });

  test("an ordinal and several letters between braces", () => {
    expect(said("12.{A,C}")).toEqual([{ ordinal: 12, letters: ["A", "C"] }]);
  });

  test("an ordinal and several letters listed outside braces, read as braced", () => {
    expect(said("12.A,C")).toEqual(said("12.{A,C}"));
    expect(said("12.A,C, 13 done")).toEqual([
      { ordinal: 12, letters: ["A", "C"] },
      { ordinal: 13, word: "done" },
    ]);
    expect(said("12.A, 13.B")).toEqual([
      { ordinal: 12, letters: ["A"] },
      { ordinal: 13, letters: ["B"] },
    ]);
    expect(said("12.A,C: words")).toEqual([{ ordinal: 12, letters: ["A", "C"], words: "words" }]);
    expect(said("12.C,A")).toEqual(said("12.{A,C}"));
  });

  test("letters and the person's words", () => {
    expect(said("12.B: keep the small one")).toEqual([{ ordinal: 12, letters: ["B"], words: "keep the small one" }]);
  });

  test("the person's words alone", () => {
    expect(said("12: I'd rather wait")).toEqual([{ ordinal: 12, words: "I'd rather wait" }]);
  });

  test("a control's word, one word or several, any case", () => {
    expect(said("12 done")).toEqual([{ ordinal: 12, word: "done" }]);
    expect(said("12 skip")).toEqual([{ ordinal: 12, word: "skip" }]);
    expect(said("12 to agent")).toEqual([{ ordinal: 12, word: "to agent" }]);
    expect(said("12 reopen")).toEqual([{ ordinal: 12, word: "reopen" }]);
    expect(said("12 Done")).toEqual([{ ordinal: 12, word: "done" }]);
  });

  test("a reference after a list item's marker at the line's start, past its indent, the marker skipped: a bullet, or digits and a dot or a bracket, white space after it", () => {
    expect(said("- 12.B")).toEqual([{ ordinal: 12, letters: ["B"] }]);
    expect(said("* 12 done")).toEqual([{ ordinal: 12, word: "done" }]);
    expect(said("1. 12: words")).toEqual([{ ordinal: 12, words: "words" }]);
    expect(said("+ 12 skip")).toEqual([{ ordinal: 12, word: "skip" }]);
    expect(said("1) 12.{A,C}, 13 done")).toEqual([
      { ordinal: 12, letters: ["A", "C"] },
      { ordinal: 13, word: "done" },
    ]);
    expect(said("  - 12.B")).toEqual([{ ordinal: 12, letters: ["B"] }]);
    expect(read("- 12.B")).toEqual([{ ordinal: 12, letters: ["B"], start: 2, end: 6 }]);
  });

  test("the marker's digits and a reference's ordinal apart: `1. 12.B` reads 12.B, `1.B` the letter B of item 1, and `1. B`, `12. done` and `3. 12 of the tests fail` are prose", () => {
    expect(said("1. 12.B")).toEqual([{ ordinal: 12, letters: ["B"] }]);
    expect(said("1.B")).toEqual([{ ordinal: 1, letters: ["B"] }]);
    expect([said("1. B"), said("12. done"), said("3. 12 of the tests fail")]).toEqual([[], [], []]);
  });

  test("a marker with no reference after it, a second marker, a block quote's mark, and a marker with no white space after it, as prose", () => {
    expect([said("- some words"), said("-"), said("- - 12.B"), said("> 12.B"), said("> - 12.B"), said("-12.B")]).toEqual([[], [], [], [], [], []]);
  });

  test("after a marker, prose that opens on a number, `- 12:30 works` and `1. 2 of 3 pass`, as prose, as without the marker", () => {
    expect([said("- 12:30 works"), said("1. 2 of 3 pass")]).toEqual([[], []]);
  });

  test("a tab after a marker, which opens no fence's block either, as prose", () => {
    expect([said("-\t12.B"), said("1.\t12 done")]).toEqual([[], []]);
  });

  test("a reference after a nested list item's marker, 4 or 8 spaces in, or after a tab-indented one, as one with no marker reads past the same white space", () => {
    expect([said("    - 12.B"), said("        1. 12 done"), said("\t- 12.B"), said("    12.B")]).toEqual([
      [{ ordinal: 12, letters: ["B"] }],
      [{ ordinal: 12, word: "done" }],
      [{ ordinal: 12, letters: ["B"] }],
      [{ ordinal: 12, letters: ["B"] }],
    ]);
  });

  test("a control's word and the person's words after it", () => {
    expect(said("12 done: rotated it yesterday")).toEqual([{ ordinal: 12, word: "done", words: "rotated it yesterday" }]);
  });
});

describe("words that are exactly a pick", () => {
  test("are words, which the fold decides by the item's kind", () => {
    expect(said("12: B")).toEqual([{ ordinal: 12, words: "B" }]);
    expect(said("12: A, C")).toEqual([{ ordinal: 12, words: "A, C" }]);
    expect(said("12: {A,C}, 13 done")).toEqual([
      { ordinal: 12, words: "{A,C}" },
      { ordinal: 13, word: "done" },
    ]);
  });

  test("words that only open on a capital stay words", () => {
    expect(said("12: I think so")).toEqual([{ ordinal: 12, words: "I think so" }]);
    expect(said("12: A, Carol said")).toEqual([{ ordinal: 12, words: "A, Carol said" }]);
  });

  test("a pick in lower case after the note mark is words, which the fold reads as letters on a question with options; after a dot it is prose", () => {
    expect([said("12: b"), said("12.b"), said("12.{a,b}")]).toEqual([[{ ordinal: 12, words: "b" }], [], []]);
  });
});

describe("words after a pick or a control's word", () => {
  test("are words, whatever they hold, letters among them", () => {
    expect(said("12.B: A, C")).toEqual([{ ordinal: 12, letters: ["B"], words: "A, C" }]);
    expect(said("12 done: B, C")).toEqual([{ ordinal: 12, word: "done", words: "B, C" }]);
  });
});

describe("where a reference stands", () => {
  test("at the start of a line, white space before it aside", () => {
    expect(said("   7.A")).toEqual([{ ordinal: 7, letters: ["A"] }]);
  });

  test("after a separator that follows a reference and is followed by white space, so several share a line", () => {
    for (const line of ["12.B, 13 done", "12.B; 13 done", "12.B / 13 done"]) {
      expect([line, said(line)]).toEqual([
        line,
        [
          { ordinal: 12, letters: ["B"] },
          { ordinal: 13, word: "done" },
        ],
      ]);
    }
    expect(said("1.A; 2.{B,C} / 3 skip")).toEqual([
      { ordinal: 1, letters: ["A"] },
      { ordinal: 2, letters: ["B", "C"] },
      { ordinal: 3, word: "skip" },
    ]);
  });

  test("never after a separator in prose, or one that no white space follows", () => {
    expect(said("Thanks, 4 done")).toEqual([]);
    expect(said("Tests 3/5 done")).toEqual([]);
    expect(said("1/2 done")).toEqual([]);
    expect(said("12.B,13 done")).toEqual([]);
  });

  test("never inside other prose", () => {
    expect(said("I think 12.B is right")).toEqual([]);
    expect(said("1.B and 2.A")).toEqual([]);
  });

  test("where it opens and ends on its line, the white space round it aside", () => {
    expect(read("12.B ,  13 done  ").map(({ start, end }) => [start, end])).toEqual([
      [0, 4],
      [8, 15],
    ]);
  });
});

describe("what ends a reference", () => {
  test("the person's words run to the line's end, or to a separator a reference follows", () => {
    expect(said("12: keep it, it's fine")).toEqual([{ ordinal: 12, words: "keep it, it's fine" }]);
    expect(said("12: keep it, 13 done")).toEqual([
      { ordinal: 12, words: "keep it" },
      { ordinal: 13, word: "done" },
    ]);
    expect(said("12: 3, 4 of them fail")).toEqual([{ ordinal: 12, words: "3, 4 of them fail" }]);
  });

  test("anything but a separator, or the punctuation a command may end on, after letters or a word makes it prose", () => {
    expect(said("12.Bx")).toEqual([]);
    expect(said("12 done well")).toEqual([]);
    expect(said("12.B then")).toEqual([]);
  });

  test("no words after the note mark makes it prose", () => {
    expect(said("12:")).toEqual([]);
    expect(said("12:   ")).toEqual([]);
  });

  test("white space after the note mark and at the words' end is any Unicode white space", () => {
    expect(said("12:\u00a0keep it\u2003")).toEqual([{ ordinal: 12, words: "keep it" }]);
    expect(said("12.B:\u2009keep it")).toEqual([{ ordinal: 12, letters: ["B"], words: "keep it" }]);
  });
});

describe("the note mark", () => {
  test("is followed by white space or the line's end, so a time, a line number or a log's stamp is prose", () => {
    for (const line of ["12:30 works for me", "3:import foo", "10:15:02 started", "12.B:keep it", "12 done:rotated"]) {
      expect([line, said(line)]).toEqual([line, []]);
    }
  });
});

describe("the punctuation a command may end on, at a reference's end", () => {
  test("leaves the reference as it reads without it", () => {
    expect(said("12 done.")).toEqual([{ ordinal: 12, word: "done" }]);
    expect(said("3.B.")).toEqual([{ ordinal: 3, letters: ["B"] }]);
    expect(said("3.{A,C}!")).toEqual([{ ordinal: 3, letters: ["A", "C"] }]);
    expect(said("12 done:")).toEqual([{ ordinal: 12, word: "done" }]);
    expect(said("12 done.  ")).toEqual([{ ordinal: 12, word: "done" }]);
  });

  test("is endsReference's: only white space and that punctuation stand between a place and the end", () => {
    expect(endsReference(GRAMMAR, "12 done. ", 7, 9)).toBe(true);
    expect(endsReference(GRAMMAR, "12 done!?", 7, 9)).toBe(false);
    expect(endsReference(GRAMMAR, "12 done x", 7, 9)).toBe(false);
    expect(endsReference(GRAMMAR, "12 done", 7, 7)).toBe(true);
  });
});

describe("context in parentheses", () => {
  test("is skipped after letters or a word, whatever else it holds", () => {
    expect(said("12.B (Which loader to keep → Keep the small loader)")).toEqual([
      { ordinal: 12, letters: ["B"], context: "Which loader to keep → Keep the small loader" },
    ]);
    expect(said("12 done (Rotate the key: today)")).toEqual([
      { ordinal: 12, word: "done", context: "Rotate the key: today" },
    ]);
  });

  test("may hold a separator or a reference's shape, which part nothing", () => {
    expect(said("12.B (Keep the small loader, 13 done), 14 skip")).toEqual([
      { ordinal: 12, letters: ["B"], context: "Keep the small loader, 13 done" },
      { ordinal: 14, word: "skip" },
    ]);
  });

  test("comes before the person's words", () => {
    expect(said("12.B (Which loader → Keep the small loader): and drop the other")).toEqual([
      {
        ordinal: 12,
        letters: ["B"],
        context: "Which loader → Keep the small loader",
        words: "and drop the other",
      },
    ]);
  });

  test("left open, or holding a parenthesis of its own, makes the reference prose", () => {
    expect(said("12.B (Which loader")).toEqual([]);
    expect(said("12.B (Which loader, 13 done")).toEqual([]);
    expect(said("12.B (Keep (the small) loader)")).toEqual([]);
  });
});

describe("prose", () => {
  test("a number that no letters, word or words follow", () => {
    expect(said("12 of the tests fail")).toEqual([]);
    expect(said("12")).toEqual([]);
    expect(said("1. Fix the loader")).toEqual([]);
    expect(said("3.5 million")).toEqual([]);
  });

  test("an ordinal that opens on zero, as no item's id does", () => {
    expect(said("012.B")).toEqual([]);
    expect(said("0.B")).toEqual([]);
  });

  test("a comma, then prose, after one letter: the letter, then prose", () => {
    expect(said("12.A, and then the tests")).toEqual([{ ordinal: 12, letters: ["A"] }]);
    expect(said("12.A, C")).toEqual([{ ordinal: 12, letters: ["A"] }]);
    expect(said("12.A,Carol said so")).toEqual([]);
  });

  test("what follows a reference that a separator parts from prose stays prose", () => {
    expect(said("12.B, and then, 13 done")).toEqual([{ ordinal: 12, letters: ["B"] }]);
  });

  test("a turn's reference, `<turn>.<List>.<n>`, names no item of the log", () => {
    expect(said("0f311c94.Decide.3.{A,C}")).toEqual([]);
    expect(said("0f311c94.Decide.3.A,C")).toEqual([]);
    expect(said("9efb08a1.Decide.3.B")).toEqual([]);
    expect(said("Decide.3.B")).toEqual([]);
  });

  test("the line naming the plugin a draft opens with", () => {
    expect(said("coding-agent-kanban-turns:")).toEqual([]);
  });
});

describe("readLines", () => {
  test("reads each line's references, a carriage return ending a line left out", () => {
    expect(readLines(GRAMMAR, WORDS, "12 done\r\nnothing\n13 skip").map((line) => [line.body, line.cr, line.references.length])).toEqual([
      ["12 done", "\r", 1],
      ["nothing", "", 0],
      ["13 skip", "", 1],
    ]);
  });

  test("reads every line of a fenced code block as prose, its fences among them, by either fence and its indent aside", () => {
    const text = ["12 done", "```", "13 done", "```", "14 done", "  ~~~ts", "15 done", "~~~", "16 done"].join("\n");

    expect(readLines(GRAMMAR, WORDS, text).map((line) => line.references.map((ref) => ref.ordinal))).toEqual([
      [12],
      [],
      [],
      [],
      [14],
      [],
      [],
      [],
      [16],
    ]);
  });

  test("reads every line after a fence that never closes as prose", () => {
    expect(readLines(GRAMMAR, WORDS, "12 done\n```\n13 done\n14 done").map((line) => line.references.length)).toEqual([1, 0, 0, 0]);
  });

  /** The ordinals each line of a text gives. */
  const ordinals = (lines: readonly string[]): readonly (readonly number[])[] =>
    readLines(GRAMMAR, WORDS, lines.join("\n")).map((line) => line.references.map((ref) => ref.ordinal));

  test("closes a fence only on a run of its own character at least as long as the one that opened it, white space after it alone", () => {
    expect(ordinals(["````", "1 done", "```", "2 done", "````", "3 done"])).toEqual([[], [], [], [], [], [3]]);
    expect(ordinals(["```", "1 done", "~~~", "2 done", "`````", "3 done"])).toEqual([[], [], [], [], [], [3]]);
    expect(ordinals(["~~~", "1 done", "~~~ more", "2 done", "~~~  ", "3 done"])).toEqual([[], [], [], [], [], [3]]);
  });

  test("reads a list item's marker line inside a fenced code block as code, the reference after the marker among it", () => {
    expect(ordinals(["```", "- 1.B", "1. 2 done", "```", "- 3.B"])).toEqual([[], [], [], [], [3]]);
    expect(ordinals(["- ```", "  - 1.B", "  ```", "- 2 done"])).toEqual([[], [], [], [2]]);
  });

  test("opens no fence after a marker with a tab after it, as it reads no reference there", () => {
    expect(ordinals(["-\t```", "1 done"])).toEqual([[], [1]]);
  });

  test("opens no fence after a marker 4 spaces in, though a nested list item's reference reads there", () => {
    expect(ordinals(["    - ```", "1 done", "    - 2 done"])).toEqual([[], [1], [2]]);
  });

  test("opens no fence on a line of inline code, whose backtick run's info string holds a backtick", () => {
    expect(ordinals(["```code``` more", "1 done"])).toEqual([[], [1]]);
    expect(ordinals(["~~~ a~b", "1 done", "~~~", "2 done"])).toEqual([[], [], [], [2]]);
  });

  test("opens and closes a fence indented by 3 spaces at most", () => {
    expect(ordinals(["   ```", "1 done", "   ```", "2 done"])).toEqual([[], [], [], [2]]);
    expect(ordinals(["    ```", "1 done"])).toEqual([[], [1]]);
    expect(ordinals(["```", "1 done", "    ```", "2 done", "```", "3 done"])).toEqual([[], [], [], [], [], [3]]);
  });

  test("reads a fenced code block in a list item or a block quote as prose, and the lines after it as references", () => {
    expect(ordinals(["- ```", "  12 done", "  ```", "13 done"])).toEqual([[], [], [], [13]]);
    expect(ordinals(["1. ```", "   12 done", "   ```", "13 done"])).toEqual([[], [], [], [13]]);
    expect(ordinals(["2) ~~~", "   12 done", "   ~~~", "13 done"])).toEqual([[], [], [], [13]]);
    expect(ordinals(["> ```", "> 12 done", "> ```", "13 done"])).toEqual([[], [], [], [13]]);
    expect(ordinals(["> - ```", ">   12 done", ">   ```", "13 done"])).toEqual([[], [], [], [13]]);
  });

  test("ends a block in a block quote or a list item that never closes where its container ends, and reads that line as any other", () => {
    expect(ordinals(["> ```", "> npm test", "", "12.B"])).toEqual([[], [], [], [12]]);
    expect(ordinals(["- ```", "  npm test", "", "12 done"])).toEqual([[], [], [], [12]]);
    expect(ordinals(["> ```", "> x", "13 done"])).toEqual([[], [], [13]]);
    expect(ordinals(["> ```", "> x", "- 12 done", "13 done"])).toEqual([[], [], [12], [13]]);
  });

  test("closes no block in a list item on a fence in the next item, which opens one of its own", () => {
    expect(ordinals(["- ```", "  a", "- ```", "  12 done", "  ```", "13 done"])).toEqual([[], [], [], [], [], [13]]);
  });

  test("opens a block on a fence after one in a block quote that never closed", () => {
    expect(ordinals(["> ```", "> x", "```", "12 done", "```", "13 done"])).toEqual([[], [], [], [], [], [13]]);
  });

  test("holds a block in a list item through a line indented to its content, and one in a block quote through a quoted line", () => {
    expect(ordinals(["- ```", "", "    12 done", "  ```", "13 done"])).toEqual([[], [], [], [], [13]]);
    expect(ordinals(["> ```", ">", "> - 12 done", "> ```", "13 done"])).toEqual([[], [], [], [], [13]]);
  });

  test("closes a contained block only past its own container's marks, so a fence in a nested list item or quote is code", () => {
    expect(ordinals(["- ```", "  - ```", "  x", "  ```", "13 done"])).toEqual([[], [], [], [], [13]]);
    expect(ordinals(["> ```", "> > ```", "> x", "> ```", "13 done"])).toEqual([[], [], [], [], [13]]);
  });

  test("ends a list item's block at a line indented less than the item's content, its marker's width past the marker", () => {
    expect(ordinals(["- ```", " 12 done"])).toEqual([[], [12]]);
    expect(ordinals(["1. ```", "  12 done", "13 done"])).toEqual([[], [12], [13]]);
    expect(ordinals(["1. ```", "   12 done", "   ```", "13 done"])).toEqual([[], [], [], [13]]);
  });

  test("reads a tab in a line's indent to the next multiple of 4 columns, so a tab-indented line stays in a list item's block and a tab-indented fence closes it", () => {
    expect(ordinals(["- ```", "\t12 done", "\t```", "  13 done"])).toEqual([[], [], [], [13]]);
    expect(ordinals(["1. ```", " \t12 done", "13 done"])).toEqual([[], [], [13]]);
    expect(ordinals(["\t```", "12 done"])).toEqual([[], [12]]);
  });

  test("reads a list item's reference outside a block, and a list marker without a fence as opening none", () => {
    expect(ordinals(["- 12 done", "13 done"])).toEqual([[12], [13]]);
    expect(ordinals(["- ```x```", "13 done"])).toEqual([[], [13]]);
  });
});

describe("spansOf", () => {
  /** The pick's and the head's text of each reference on a line. */
  const spans = (line: string): readonly unknown[] =>
    read(line).map((reference) =>
      ((found) =>
        found === undefined
          ? undefined
          : {
              pick: found.pick === undefined ? undefined : line.slice(found.pick.start, found.pick.end),
              head: line.slice(reference.start, found.head),
            })(spansOf(GRAMMAR, WORDS, line, reference)),
    );

  test("gives a pick's letters as typed, and the head up to its context's end, before the note mark and the words", () => {
    expect(spans("12.{C,A} (Which loader):  fine")).toEqual([{ pick: "{C,A}", head: "12.{C,A} (Which loader)" }]);
    expect(spans("  12.A,C: fine, 13 done")).toEqual([
      { pick: "A,C", head: "12.A,C" },
      { pick: undefined, head: "13 done" },
    ]);
    expect(spans("12(Why): later")).toEqual([{ pick: undefined, head: "12(Why)" }]);
    expect(spans("12: A, C")).toEqual([{ pick: undefined, head: "12" }]);
  });

  test("gives none where no reference opens at the reference's start", () => {
    const [reference] = read("12.B");

    expect(reference === undefined ? "none read" : spansOf(GRAMMAR, WORDS, "prose", reference)).toBeUndefined();
  });
});

describe("freeLines", () => {
  test("holds of a line no block an earlier line opened holds, a fence that opens one among them, and not of its lines or its closing fence", () => {
    expect(freeLines(GRAMMAR, "13 done\n```\nx\n```\n12 done\n")).toEqual([true, true, false, false, true, true]);
  });

  test("holds of the line that ends a list item's block, and of a fence after a block left open", () => {
    expect(freeLines(GRAMMAR, "- ```\n  x\n12 done\n```\nx")).toEqual([true, false, true, true, false]);
  });
});

describe("asksQuestion", () => {
  test("holds of a line holding the question mark outside a reference's context", () => {
    expect(asksQuestion(GRAMMAR, "12: how would B work?", read("12: how would B work?"))).toBe(true);
    expect(asksQuestion(GRAMMAR, "12.B, why not?", read("12.B, why not?"))).toBe(true);
  });

  test("doesn't hold of a question in a reference's context, as a summary may end on one", () => {
    const line = "12.B (Ship the release tonight? → Yes)";

    expect(asksQuestion(GRAMMAR, line, read(line))).toBe(false);
  });
});

describe("referenceText", () => {
  test("writes each form as the parser reads it", () => {
    expect(referenceText(GRAMMAR, { ordinal: 12, letters: ["B"] })).toBe("12.B");
    expect(referenceText(GRAMMAR, { ordinal: 12, letters: ["A", "C"] })).toBe("12.{A,C}");
    expect(referenceText(GRAMMAR, { ordinal: 12, letters: ["B"], words: "keep it" })).toBe("12.B: keep it");
    expect(referenceText(GRAMMAR, { ordinal: 12, words: "keep it" })).toBe("12: keep it");
    expect(referenceText(GRAMMAR, { ordinal: 12, word: "to agent" })).toBe("12 to agent");
    expect(referenceText(GRAMMAR, { ordinal: 12, word: "done", words: "rotated" })).toBe("12 done: rotated");
    expect(referenceText(GRAMMAR, { ordinal: 12, letters: ["B"], context: "Which → Small" })).toBe("12.B (Which → Small)");
    expect(referenceText(GRAMMAR, { ordinal: 12, context: "Which", words: "later" })).toBe("12 (Which): later");
  });

  test("writes a context's parentheses and line breaks out of it, its white space single, so it reads back whole", () => {
    expect(referenceText(GRAMMAR, { ordinal: 3, letters: ["A"], context: "a) b (c\nd" })).toBe("3.A (a b c d)");
    expect(said(referenceText(GRAMMAR, { ordinal: 3, letters: ["A"], context: "(a) b" }))).toEqual([
      { ordinal: 3, letters: ["A"], context: "a b" },
    ]);
  });
});

describe("markerEnd", () => {
  test("gives where a line's list item's marker and the white space after it end, past the indent; 0 where the line opens on none", () => {
    expect([
      markerEnd(GRAMMAR, "- 12.B"),
      markerEnd(GRAMMAR, "  1. 12.B"),
      markerEnd(GRAMMAR, "1)   x"),
      markerEnd(GRAMMAR, "-"),
      markerEnd(GRAMMAR, "12.B"),
      markerEnd(GRAMMAR, "1.B"),
      markerEnd(GRAMMAR, "> - 12.B"),
    ]).toEqual([2, 5, 5, 1, 0, 0, 0]);
  });

  test("takes spaces alone after a marker, as a fence's container does, so a tab after it opens none", () => {
    expect([markerEnd(GRAMMAR, "-\t12.B"), markerEnd(GRAMMAR, "1.\t12.B")]).toEqual([0, 0]);
  });

  test("takes a marker past whatever white space a reference with no marker opens past: a nested list item's, and a tab before it", () => {
    expect([
      markerEnd(GRAMMAR, "   - 12.B"),
      markerEnd(GRAMMAR, "    - 12.B"),
      markerEnd(GRAMMAR, "        1. 12.B"),
      markerEnd(GRAMMAR, "\t- 12.B"),
    ]).toEqual([5, 6, 11, 3]);
  });
});
