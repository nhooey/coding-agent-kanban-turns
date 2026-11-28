// The draft writer's properties, over random drafts and entries, letters
// and words as a person types them, untidy and holding the grammar's
// marks: what withEvent writes, eventsOf reads back exactly, and it writes
// nothing just where a check of its own says no reference can state the
// entry; references share a line by each of the spec's separators; a
// draft made by any mix of presses and hand edits, between lines and
// inside them, reads as exactly the entries of the references that still
// parse, a press's merge with the item's line modelled here on its own.

import { describe, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { expect } from "expect";
import fc from "fast-check";

import { withEvent } from "../../../src/items/draft-references.ts";
import type { Writing } from "../../../src/items/draft-references.ts";
import { eventOfWords } from "../../../src/protocol/item-model.ts";
import { answerOfWords } from "../../../src/protocol/picks.ts";
import { GRAMMAR, asksQuestion, referenceText, referencesOfLine } from "../../../src/protocol/reference-grammar.ts";
import type { Said } from "../../../src/protocol/reference-grammar.ts";
import { CONTROL_WORDS, eventsOf } from "../../../src/protocol/references.ts";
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

/** The grammar's marks as a person types them in words that share a line: a note mark, separators, digits, letters and picks, but no question and no parenthesis. */
const SHARED_MARKS = ["12:30", "3:import", "a/b", "3, 4 of them", "{A,C}", "B", "A, C", "done.", "x;", "1. A", "→"] as const;

/** Words as a person types them, of `marks` and plain words: white space round and among them, line breaks too. */
const typed = (marks: readonly string[]): fc.Arbitrary<string> =>
  fc
    .array(fc.oneof(PLAIN, fc.constantFrom(...marks)), { minLength: 1, maxLength: 4 })
    .chain((parts) =>
      fc
        .array(fc.constantFrom(" ", "  ", "\n", "\t", "  "), { minLength: parts.length + 1, maxLength: parts.length + 1 })
        .map((gaps) => parts.reduce((text, part, k) => `${text}${part}${gaps[k + 1] ?? ""}`, gaps[0] ?? "")),
    );

/** Words that may share a line, untidy, and words alone on theirs, which may also ask a question or hold a parenthesis. */
const SHARED_WORDS = fc.oneof(PLAIN, typed(SHARED_MARKS));
const WORDS = fc.oneof(PLAIN, typed([...SHARED_MARKS, "(see", "it)", "why?"]));

/** Letters as a person may pick them: out of order, some twice. */
const LETTERS = fc.array(fc.constantFrom("A", "B", "C", "D", "E"), { minLength: 1, maxLength: 5 });

/** Every entry the grammar may write for the spec, each on an item of a kind it reads that way. */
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
const SHARED_ENTRY = entryOf(SHARED_WORDS);

const CONTEXT = fc.option(
  fc.constantFrom("Which loader → Keep the small one", "Rotate the key: today", "Ship it? (now)", "a, 5 done", "x (y"),
  { nil: undefined },
);

/** Each of the spec's separators, white space after it, and before it or not. */
const SEPARATOR = fc.constantFrom(...GRAMMAR.separators).chain((separator) => fc.constantFrom(`${separator} `, ` ${separator} `));

/** The writing an entry is written with: its context, and its item's own kind where it's known, so both ways of comparing are tried. */
const writingFor = (entry: Written, context: string | undefined, known: boolean): Writing => ({
  ...(context === undefined ? {} : { context }),
  ...(known ? { kind: kindOf(entry.item) } : {}),
});

/** The words as written: trimmed, each run of white space one space. */
const flat = (words: string): string => words.replace(/\s+/gu, " ").trim();

/** A payload as an entry gives it. */
type Payload = Readonly<{ letters?: readonly string[]; words?: string }>;

const payloadOf = (entry: Written): Payload | undefined => ("verb" in entry ? (entry.args?.["payload"] as Payload | undefined) : undefined);

/** The words an entry gives, of any of its forms. */
const wordsIn = (entry: Written): string | undefined =>
  "verb" in entry ? ((entry.args?.["words"] as string | undefined) ?? payloadOf(entry)?.words) : entry.words;

/** A pick as words write it: one capital letter, or several parted by commas, spaces round them allowed, between braces or not. */
const PICK_WORDS = /^(?:\{\s*[A-Z](?:\s*,\s*[A-Z])*\s*\}|[A-Z](?:\s*,\s*[A-Z])*)$/u;

/**
 * Whether no reference can state an entry, judged apart from the writer:
 * its words ask a question, which makes the line a note, and the entry is
 * no note, nor the person's words a task's kind is known to decide as one;
 * or it's an answer in words alone that are exactly a pick, which the fold
 * reads as the letters.
 */
const unstatable = (entry: Written, known: boolean): boolean => {
  const words = ((said) => (said === undefined ? undefined : flat(said)))(wordsIn(entry));
  const noted = "verb" in entry ? entry.verb === "note" : known && kindOf(entry.item) === "task";
  const inWords = payloadOf(entry) !== undefined && payloadOf(entry)?.letters === undefined;

  return words !== undefined && ((words.includes(GRAMMAR.question) && !noted) || (inWords && PICK_WORDS.test(words)));
};

/** A payload as the writer writes it: its letters once each in order, its words flat. */
const tidyPayload = (payload: Payload): Payload => ({
  ...payload,
  ...(payload.letters === undefined ? {} : { letters: [...new Set(payload.letters)].toSorted() }),
  ...(payload.words === undefined ? {} : { words: flat(payload.words) }),
});

/** An entry as the writer writes it: its letters once each in order, its words flat. */
const tidy = (entry: Written): Written => {
  const args = "verb" in entry ? (entry.args ?? {}) : {};
  const payload = payloadOf(entry);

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
  const event = "verb" in entry ? entry : eventOfWords(SPEC.item, kindOf(entry.item), { ...entry, in: "" }, answerOfWords);
  const { in: _in, ...rest } = { in: "", ...event };

  return rest;
};

/** The entries a text reads as, without their lines. */
const read = (text: string): readonly Written[] => eventsOf(text).map((candidate) => candidate.entry);

describe("the round trip", () => {
  test("withEvent writes nothing just where no reference can state the entry, and what it writes reads back exactly as the entry", () => {
    fc.assert(
      fc.property(ENTRY, CONTEXT, fc.boolean(), (entry, context, known) => {
        const written = withEvent("", entry, writingFor(entry, context, known));

        expect({ entry, refused: written === "" }).toEqual({ entry, refused: unstatable(entry, known) });
        expect(written === "" ? [] : read(written).map(decided)).toEqual(written === "" ? [] : [decided(tidy(entry))]);
      }),
      { numRuns: 500 },
    );
  });

  test("references written on one line, parted by any of the spec's separators, read as each reads alone", () => {
    fc.assert(
      fc.property(fc.array(SHARED_ENTRY, { minLength: 2, maxLength: 5 }), SEPARATOR, (each, separator) => {
        const parts = each.map((entry) => withEvent("", entry).trimEnd()).filter((part) => part !== "");

        expect(read(parts.join(separator))).toEqual(parts.flatMap(read));
      }),
      { numRuns: 400 },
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
    expect(written.filter((line) => line === "").length).toBeLessThan(written.length / 4);
  });
});

/** A part of a line: a reference's text, and what it reads as. */
type Part = Readonly<{ text: string; read: readonly Written[] }>;

/** A line of a draft as the property tracks it: the references on it, parted by a separator, or prose. */
type Line = Readonly<{ parts: readonly Part[]; separator: string } | { prose: string }>;

/** A line of the person's prose, which reads as no entry, a number opening some. */
const PROSE = fc.oneof(
  PLAIN.map((words) => `Note: ${words}`),
  fc.integer({ min: 1, max: 99 }).map((n) => `${n} of the tests fail`),
  fc.constantFrom("I think 12.B is right", "0f311c94.Decide.3.A,C", "I think 12.A,C fits", "12:30 works", "Tests 3/5 done", ""),
);

/** One change to a draft: a press, a hand edit to one of its lines, or one inside a line. */
type Edit = Readonly<
  | { press: Written }
  | { change: number; to: readonly Written[]; separator: string }
  | { delete: number }
  | { type: number; line: Line }
  | { break: number }
  | { within: number; part: number; to: Written }
  | { drop: number; part: number }
>;

/** An entry's reference as the writer writes it alone, and what it reads as. */
const partOf = (entry: Written): Part => {
  const text = withEvent("", entry).trimEnd();

  return { text, read: read(text) };
};

/** The parts of a line, those no reference can state left out. */
const partsOf = (entries: readonly Written[]): readonly Part[] => entries.filter((entry) => !unstatable(entry, false)).map(partOf);

const LINE: fc.Arbitrary<Line> = fc.oneof(
  fc.record({ entries: fc.array(SHARED_ENTRY, { minLength: 1, maxLength: 3 }), separator: SEPARATOR }).map(({ entries, separator }) => ({
    parts: partsOf(entries),
    separator,
  })),
  PROSE.map((prose) => ({ prose })),
);

const EDIT: fc.Arbitrary<Edit> = fc.oneof(
  { weight: 3, arbitrary: SHARED_ENTRY.map((press) => ({ press })) },
  fc.record({ change: fc.nat(), to: fc.array(SHARED_ENTRY, { minLength: 1, maxLength: 3 }), separator: SEPARATOR }),
  fc.record({ delete: fc.nat() }),
  fc.record({ type: fc.nat(), line: LINE }),
  fc.record({ break: fc.nat() }),
  fc.record({ within: fc.nat(), part: fc.nat(), to: SHARED_ENTRY }),
  fc.record({ drop: fc.nat(), part: fc.nat() }),
);

const textOf = (line: Line): string => ("prose" in line ? line.prose : line.parts.map((part) => part.text).join(line.separator));

type Tracked = Readonly<{ draft: string; lines: readonly Line[] }>;

const joined = (lines: readonly Line[]): string => lines.map((line) => `${textOf(line)}\n`).join("");

/** Whether a part's reference is to an item. */
const isOf =
  (item: number | undefined) =>
  (part: Part): boolean =>
    part.read.some((entry) => entry.item === item);

/** What the one reference a text holds says, read by the grammar alone. */
const saidOf = (text: string): Said | undefined =>
  ((only) => (only === undefined ? undefined : (({ start: _start, end: _end, ...said }) => said)(only)))(
    referencesOfLine(GRAMMAR, CONTROL_WORDS, text)[0],
  );

/**
 * The text a press leaves on the item's line where its reference stands
 * alone there, by the merge rule modelled on its own: the press's letters
 * or control's word, else the line's; the press's words, else the line's;
 * the press's context, else the line's. That, where it differs from the
 * press's reference and reads back as itself alone and as one entry, on a
 * line asking no question; else the press's reference.
 */
const mergedText = (line: string, press: string): string => {
  const old = saidOf(line);
  const next = saidOf(press);
  const head = next?.letters !== undefined || next?.word !== undefined ? next : old;
  const words = next?.words ?? old?.words;
  const context = next?.context ?? old?.context;
  const kept: Said | undefined =
    next === undefined
      ? undefined
      : {
          ordinal: next.ordinal,
          ...(head?.letters === undefined ? {} : { letters: head.letters }),
          ...(head?.word === undefined ? {} : { word: head.word }),
          ...(context === undefined ? {} : { context }),
          ...(words === undefined ? {} : { words }),
        };
  const text = kept === undefined ? press : referenceText(GRAMMAR, kept);
  const references = referencesOfLine(GRAMMAR, CONTROL_WORDS, text);

  return kept === undefined ||
    isDeepStrictEqual(kept, next) ||
    references.length !== 1 ||
    !isDeepStrictEqual(saidOf(text), kept) ||
    asksQuestion(GRAMMAR, text, references) ||
    read(text).length !== 1
    ? press
    : text;
};

/**
 * The lines once an entry is pressed: every reference to the item taken
 * out but its last, a line left with none taken out whole; that last one
 * merged with the new one where it stands alone on its line, and otherwise
 * taken off its line for a line of the new one's own, as is a new one the
 * draft names no item of. As they were where no reference can state the
 * entry.
 */
const pressedLines = (lines: readonly Line[], press: Written): readonly Line[] => {
  const of = isOf(press.item);
  const row = lines.findLastIndex((line) => "parts" in line && line.parts.some(of));
  const last = ((line) => (line === undefined || "prose" in line ? -1 : line.parts.findLastIndex(of)))(lines[row]);
  const pruned = lines.flatMap((line, n): readonly Line[] => {
    const kept = "prose" in line ? [] : line.parts.filter((part, k) => !of(part) || (n === row && k === last));

    return "prose" in line || kept.length === line.parts.length ? [line] : kept.length === 0 ? [] : [{ ...line, parts: kept }];
  });
  const at = pruned.findLastIndex((line) => "parts" in line && line.parts.some(of));
  const line = pruned[at];
  const own = partOf(press);

  return unstatable(press, false)
    ? lines
    : line === undefined || "prose" in line
      ? [...pruned, { parts: [own], separator: ", " }]
      : line.parts.length === 1
        ? ((text) => pruned.with(at, { ...line, parts: [{ text, read: read(text) }] }))(mergedText(textOf(line), own.text))
        : [...pruned.with(at, { ...line, parts: line.parts.filter((part) => !of(part)) }), { parts: [own], separator: ", " }];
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
    ? { draft: withEvent(tracked.draft, edit.press), lines: pressedLines(lines, edit.press) }
    : "type" in edit
      ? after(lines.toSpliced(lines.length === 0 ? 0 : edit.type % (lines.length + 1), 0, edit.line))
      : lines.length === 0
        ? tracked
        : "change" in edit
          ? after(lines.with(at(edit.change), { parts: partsOf(edit.to), separator: edit.separator }))
          : "delete" in edit
            ? after(lines.toSpliced(at(edit.delete), 1))
            : "break" in edit
              ? after(lines.with(at(edit.break), { prose: `x ${textOf(lines[at(edit.break)] ?? { prose: "" })}` }))
              : "within" in edit
                ? ((line) =>
                    line === undefined || line.parts.length === 0 || unstatable(edit.to, false)
                      ? tracked
                      : after(lines.with(at(edit.within), { ...line, parts: line.parts.with(edit.part % line.parts.length, partOf(edit.to)) })))(
                    shared(edit.within),
                  )
                : ((line) =>
                    line === undefined || line.parts.length < 2
                      ? tracked
                      : after(lines.with(at(edit.drop), { ...line, parts: line.parts.toSpliced(edit.part % line.parts.length, 1) })))(
                    shared(edit.drop),
                  );
};

describe("a draft made by presses and hand edits", () => {
  test("reads as exactly the entries of the references that still parse, whatever made each and wherever it stands", () => {
    fc.assert(
      fc.property(fc.array(EDIT, { maxLength: 25 }), (edits) => {
        const end = edits.reduce(edited, { draft: "", lines: [] });

        expect(read(end.draft)).toEqual(end.lines.flatMap((line) => ("prose" in line ? [] : line.parts.flatMap((part) => part.read))));
      }),
      { numRuns: 400 },
    );
  });

  test("a deleted line's item is in no entry, unless another line names it", () => {
    fc.assert(
      fc.property(
        fc.array(
          SHARED_ENTRY.filter((entry) => !unstatable(entry, false)),
          { minLength: 1, maxLength: 8 },
        ),
        fc.nat(),
        (presses, pick) => {
          const draft = presses.reduce((sofar, entry) => withEvent(sofar, entry), "");
          const rows = draft.replace(/\n$/, "").split("\n");
          const gone = read(rows[pick % rows.length] ?? "")[0];
          const left = rows.toSpliced(pick % rows.length, 1).join("\n");

          expect(gone).toBeDefined();
          expect(read(left).some((entry) => entry.item === gone?.item)).toBe(false);
        },
      ),
      { numRuns: 200 },
    );
  });
});
