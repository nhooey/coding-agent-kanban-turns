// The draft writer's properties, over random drafts and entries, letters
// and words as a person types them, untidy and holding the grammar's
// marks: what withEvent writes, eventsOf reads back exactly, alone or
// sharing a line; a draft made by any mix of presses and hand edits,
// between lines and inside them, reads as exactly the entries of the
// references that still parse.

import { describe, test } from "node:test";
import { expect } from "expect";
import fc from "fast-check";

import { withEvent } from "../../../src/items/draft-references.ts";
import type { Writing } from "../../../src/items/draft-references.ts";
import { eventOfWords } from "../../../src/protocol/item-model.ts";
import { eventsOf } from "../../../src/protocol/references.ts";
import type { Candidate } from "../../../src/protocol/references.ts";
import { SPEC } from "../../../src/protocol/spec.ts";

type Written = Candidate["entry"];

/** Odd items are questions and even ones tasks, so each kind's words are written both ways. */
const kindOf = (item: number | undefined): string => ((item ?? 0) % 2 === 1 ? "question" : "task");

const ITEMS = fc.integer({ min: 1, max: 40 });
const QUESTION_ITEMS = ITEMS.map((n) => n * 2 - 1);
const TASK_ITEMS = ITEMS.map((n) => n * 2);

/** Plain words, which every form writes. */
const PLAIN = fc
  .array(fc.constantFrom("keep", "the", "small", "one", "loader", "rotated", "it", "later", "fine", "and", "now,"), {
    minLength: 1,
    maxLength: 6,
  })
  .map((words) => words.join(" ").replace(/,$/, ""));

/** Words as a person types them: white space round and among them, line breaks too, and the grammar's marks. */
const TYPED = fc
  .array(
    fc.oneof(
      PLAIN,
      fc.constantFrom("12:30", "3:import", "(see", "it)", "a/b", "3, 4", "{A,C}", "B", "done.", "why?", "x;", "1. A", "→"),
    ),
    { minLength: 1, maxLength: 4 },
  )
  .chain((parts) =>
    fc
      .array(fc.constantFrom(" ", "  ", "\n", "\t", "  "), { minLength: parts.length + 1, maxLength: parts.length + 1 })
      .map((gaps) => parts.reduce((text, part, k) => `${text}${part}${gaps[k + 1] ?? ""}`, gaps[0] ?? "")),
  );

const WORDS = fc.oneof(PLAIN, TYPED);

/** Letters as a person may pick them: out of order, some twice. */
const LETTERS = fc.array(fc.constantFrom("A", "B", "C", "D", "E"), { minLength: 1, maxLength: 5 });

/** Every entry the grammar writes for the spec, each on an item of a kind it reads that way. */
const entryOf = (words: fc.Arbitrary<string>): fc.Arbitrary<Written> =>
  fc.oneof(
    fc.record({ item: QUESTION_ITEMS, letters: LETTERS, words: fc.option(words, { nil: undefined }) }).map(
      ({ item, letters, words: said }): Written => ({
        verb: "resolve",
        item,
        by: "user",
        args: { outcome: "answered", payload: said === undefined ? { letters } : { letters, words: said } },
      }),
    ),
    fc.record({ item: QUESTION_ITEMS, words }).map(
      ({ item, words: said }): Written => ({ verb: "resolve", item, by: "user", args: { outcome: "answered", payload: { words: said } } }),
    ),
    fc.record({ item: TASK_ITEMS, words }).map(({ item, words: said }): Written => ({ verb: "note", item, by: "user", args: { words: said } })),
    fc.record({ item: ITEMS, words }).map(({ item, words: said }): Written => ({ item, by: "user", words: said })),
    fc.record({ item: ITEMS, outcome: fc.constantFrom("done", "dropped"), words: fc.option(words, { nil: undefined }) }).map(
      ({ item, outcome, words: said }): Written => ({
        verb: "resolve",
        item,
        by: "user",
        args: said === undefined ? { outcome } : { outcome, words: said },
      }),
    ),
    ITEMS.map((item): Written => ({ verb: "assign", item, by: "user", args: { owner: "agent" } })),
    fc.record({ item: ITEMS, verb: fc.constantFrom("reopen", "start") }).map(({ item, verb }): Written => ({ verb, item, by: "user" })),
    fc.record({ item: ITEMS, words: fc.option(words, { nil: undefined }) }).map(
      ({ item, words: said }): Written => ({ verb: "withdraw", item, by: "user", ...(said === undefined ? {} : { args: { words: said } }) }),
    ),
  );

const ENTRY = entryOf(WORDS);
const PLAIN_ENTRY = entryOf(PLAIN);

const CONTEXT = fc.option(
  fc.constantFrom("Which loader → Keep the small one", "Rotate the key: today", "Ship it? (now)", "a, 5 done", "x (y"),
  { nil: undefined },
);

/** What writing an entry takes: its context, and its item's kind or none, so both ways of comparing are tried. */
const WRITING: fc.Arbitrary<Writing> = fc.record({ context: CONTEXT, kind: fc.constantFrom<"known" | undefined>("known", undefined) }).map(
  ({ context, kind }) => ({ ...(context === undefined ? {} : { context }), ...(kind === undefined ? {} : { kind: "known" }) }),
);

/** The writing with the item's own kind where it's known. */
const writingFor = (entry: Written, writing: Writing): Writing =>
  writing.kind === undefined ? writing : { ...writing, kind: kindOf(entry.item) };

/** The words as written: trimmed, each run of white space one space. */
const flat = (words: string): string => words.replace(/\s+/gu, " ").trim();

/** A payload as the writer writes it: its letters once each in order, its words flat. */
const tidyPayload = (payload: Readonly<{ letters?: readonly string[]; words?: string }>) => ({
  ...payload,
  ...(payload.letters === undefined ? {} : { letters: [...new Set(payload.letters)].toSorted() }),
  ...(payload.words === undefined ? {} : { words: flat(payload.words) }),
});

/** An entry as the writer writes it: its letters once each in order, its words flat. */
const tidy = (entry: Written): Written => {
  const args = "verb" in entry ? (entry.args ?? {}) : {};
  const payload = args["payload"] as Readonly<{ letters?: readonly string[]; words?: string }> | undefined;

  return !("verb" in entry)
    ? { ...entry, words: flat(entry.words) }
    : entry.args === undefined
      ? entry
      : {
          ...entry,
          args: {
            ...args,
            ...(typeof args["words"] === "string" ? { words: flat(args["words"]) } : {}),
            ...(payload === undefined ? {} : { payload: tidyPayload(payload) }),
          },
        };
};

/** An entry as its item's kind decides it: the person's words as the event they are. */
const decided = (entry: Written): unknown => {
  const event = "verb" in entry ? entry : eventOfWords(SPEC.item, kindOf(entry.item), { ...entry, in: "" });
  const { in: _in, ...rest } = { in: "", ...event };

  return rest;
};

/** The entries a text reads as, without their lines. */
const read = (text: string): readonly Written[] => eventsOf(text).map((candidate) => candidate.entry);

describe("the round trip", () => {
  test("what withEvent writes on an empty draft reads back exactly as the entry, decided by the item's kind", () => {
    fc.assert(
      fc.property(ENTRY, WRITING, (entry, writing) => {
        const written = withEvent("", entry, writingFor(entry, writing));

        expect(written === "" ? [] : read(written).map(decided)).toEqual(written === "" ? [] : [decided(tidy(entry))]);
      }),
      { numRuns: 400 },
    );
  });

  test("withEvent never leaves out an entry of plain words, letters or controls", () => {
    fc.assert(
      fc.property(PLAIN_ENTRY, (entry) => {
        expect(withEvent("", entry, { kind: kindOf(entry.item) })).not.toBe("");
      }),
      { numRuns: 300 },
    );
  });

  test("references written on one line, parted by separators, read as each reads alone", () => {
    fc.assert(
      fc.property(fc.array(PLAIN_ENTRY, { minLength: 2, maxLength: 5 }), fc.constantFrom(", ", "; ", " / "), (each, separator) => {
        const parts = each.map((entry) => withEvent("", entry).trimEnd());

        expect(read(parts.join(separator))).toEqual(parts.flatMap(read));
      }),
      { numRuns: 300 },
    );
  });

  test("the entries reach every form, so the round trip is tried on each", () => {
    const written = fc.sample(ENTRY, 600).map((entry) => withEvent("", entry, { kind: kindOf(entry.item) }));

    expect(written.some((line) => /^\d+\.[A-E]\n$/.test(line))).toBe(true);
    expect(written.some((line) => /^\d+\.\{[A-E](,[A-E])+\}\n$/.test(line))).toBe(true);
    expect(written.some((line) => /^\d+\.[A-E{].*: /.test(line))).toBe(true);
    expect(written.some((line) => /^\d+: /.test(line))).toBe(true);
    expect(written.some((line) => /^\d+: .*[:(/;,?]/.test(line))).toBe(true);
    expect(written.some((line) => /^\d+ (done|skip)\n$/.test(line))).toBe(true);
    expect(written.some((line) => /^\d+ done: /.test(line))).toBe(true);
    expect(written.some((line) => /^\d+ to agent\n$/.test(line))).toBe(true);
    expect(written.some((line) => /^\d+ reopen\n$/.test(line))).toBe(true);
  });
});

/** A line of a draft as the property tracks it: the references on it, each with what it reads as, or prose. */
type Line = Readonly<{ parts: readonly Readonly<{ text: string; read: readonly Written[] }>[] } | { prose: string }>;

/** A line of the person's prose, which reads as no entry, a number opening some. */
const PROSE = fc.oneof(
  PLAIN.map((words) => `Note: ${words}`),
  fc.integer({ min: 1, max: 99 }).map((n) => `${n} of the tests fail`),
  fc.constantFrom("I think 12.B is right", "0f311c94.Decide.3.A,C", "I think 12.A,C fits", "12:30 works", "Tests 3/5 done", ""),
);

/** One change to a draft: a press, a hand edit to one of its lines, or one inside a line. */
type Edit = Readonly<
  | { press: Written }
  | { change: number; to: readonly Written[] }
  | { delete: number }
  | { type: number; line: Line }
  | { break: number }
  | { within: number; part: number; to: Written }
  | { drop: number; part: number }
>;

/** A part of a line: an entry's reference as the writer writes it, and what it reads as. */
const partOf = (entry: Written) => {
  const text = withEvent("", entry).trimEnd();

  return { text, read: read(text) };
};

/** The parts of a line, those the writer writes no reference for left out. */
const partsOf = (entries: readonly Written[]) => entries.map(partOf).filter((part) => part.text !== "");

const LINE: fc.Arbitrary<Line> = fc.oneof(
  fc.array(PLAIN_ENTRY, { minLength: 1, maxLength: 3 }).map((entries) => ({ parts: partsOf(entries) })),
  PROSE.map((prose) => ({ prose })),
);

const EDIT: fc.Arbitrary<Edit> = fc.oneof(
  { weight: 3, arbitrary: PLAIN_ENTRY.map((press) => ({ press })) },
  fc.record({ change: fc.nat(), to: fc.array(PLAIN_ENTRY, { minLength: 1, maxLength: 3 }) }),
  fc.record({ delete: fc.nat() }),
  fc.record({ type: fc.nat(), line: LINE }),
  fc.record({ break: fc.nat() }),
  fc.record({ within: fc.nat(), part: fc.nat(), to: PLAIN_ENTRY }),
  fc.record({ drop: fc.nat(), part: fc.nat() }),
);

const textOf = (line: Line): string => ("prose" in line ? line.prose : line.parts.map((part) => part.text).join(", "));

type Tracked = Readonly<{ draft: string; lines: readonly Line[] }>;

const joined = (lines: readonly Line[]): string => lines.map((line) => `${textOf(line)}\n`).join("");

/** Whether a tracked part's reference is to an item. */
const isOf = (item: number | undefined) => (part: Readonly<{ read: readonly Written[] }>) =>
  part.read.some((entry) => entry.item === item);

/** The draft and its lines once an entry is pressed: the item's last reference rewritten where it stands alone, else moved to a line of its own. */
const pressed = ({ draft, lines }: Tracked, press: Written): Tracked => {
  const row = lines.findLastIndex((line) => "parts" in line && line.parts.some(isOf(press.item)));
  const line = lines[row];
  const after = withEvent(draft, press);

  return line === undefined || "prose" in line
    ? { draft: after, lines: [...lines, { parts: partsOf([press]) }] }
    : line.parts.length === 1
      ? ((text) => ({ draft: after, lines: lines.with(row, { parts: [{ text, read: read(text) }] }) }))(
          withEvent(textOf(line), press).trimEnd(),
        )
      : {
          draft: after,
          lines: [
            ...lines.with(row, { parts: line.parts.toSpliced(line.parts.findLastIndex(isOf(press.item)), 1) }),
            { parts: partsOf([press]) },
          ],
        };
};

/** The draft and the lines it's tracked as, once an edit is made to both. */
const edited = (tracked: Tracked, edit: Edit): Tracked => {
  const { lines } = tracked;
  const at = (n: number): number => (lines.length === 0 ? 0 : n % lines.length);
  const after = (each: readonly Line[]): Tracked => ({ draft: joined(each), lines: each });
  const shared = (n: number) => {
    const line = lines[at(n)];

    return line === undefined || "prose" in line ? undefined : line;
  };

  return "press" in edit
    ? pressed(tracked, edit.press)
    : "type" in edit
      ? after(lines.toSpliced(lines.length === 0 ? 0 : edit.type % (lines.length + 1), 0, edit.line))
      : lines.length === 0
        ? tracked
        : "change" in edit
          ? after(lines.with(at(edit.change), { parts: partsOf(edit.to) }))
          : "delete" in edit
            ? after(lines.toSpliced(at(edit.delete), 1))
            : "break" in edit
              ? after(lines.with(at(edit.break), { prose: `x ${textOf(lines[at(edit.break)] ?? { prose: "" })}` }))
              : "within" in edit
                ? ((line) =>
                    line === undefined || line.parts.length === 0
                      ? tracked
                      : after(lines.with(at(edit.within), { parts: line.parts.with(edit.part % line.parts.length, partOf(edit.to)).filter((part) => part.text !== "") })))(shared(edit.within))
                : ((line) =>
                    line === undefined || line.parts.length < 2
                      ? tracked
                      : after(lines.with(at(edit.drop), { parts: line.parts.toSpliced(edit.part % line.parts.length, 1) })))(shared(edit.drop));
};

describe("a draft made by presses and hand edits", () => {
  test("reads as exactly the entries of the references that still parse, whatever made each and wherever it stands", () => {
    fc.assert(
      fc.property(fc.array(EDIT, { maxLength: 25 }), (edits) => {
        const end = edits.reduce(edited, { draft: "", lines: [] });

        expect(read(end.draft)).toEqual(end.lines.flatMap((line) => ("prose" in line ? [] : line.parts.flatMap((part) => part.read))));
      }),
      { numRuns: 300 },
    );
  });

  test("a deleted line's item is in no entry, unless another line names it", () => {
    fc.assert(
      fc.property(fc.array(PLAIN_ENTRY, { minLength: 1, maxLength: 8 }), fc.nat(), (presses, pick) => {
        const draft = presses.reduce((sofar, entry) => withEvent(sofar, entry), "");
        const rows = draft.replace(/\n$/, "").split("\n");
        const gone = read(rows[pick % rows.length] ?? "")[0];
        const left = rows.toSpliced(pick % rows.length, 1).join("\n");

        expect(gone).toBeDefined();
        expect(read(left).some((entry) => entry.item === gone?.item)).toBe(false);
      }),
      { numRuns: 200 },
    );
  });
});
