// The draft writer's properties, over random drafts and entries, letters
// and words as the user types them, untidy and holding the grammar's
// marks: what withEvent writes, eventsOf reads back exactly, and it writes
// nothing just where a check of its own says no reference can state the
// entry on an item of its kind; references share a line by each of the
// spec's separators; a draft made by any mix of presses and hand edits,
// between lines and inside them, reads as exactly the entries of the
// references that still parse; and a press, or a press taken back, changes
// only the item's entries it replaces, every other item's and the item's
// notes as they were.

import { describe, test } from "node:test";
import { expect } from "expect";
import fc from "fast-check";

import { pressed, withEvent, withoutEvent } from "../../../src/items/draft-references.ts";
import type { Writing } from "../../../src/items/draft-references.ts";
import { eventOfWords, movesState } from "../../../src/protocol/item-model.ts";
import { answerOfWords } from "../../../src/protocol/picks.ts";
import { GRAMMAR } from "../../../src/protocol/reference-grammar.ts";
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

/** The grammar's marks as the user types them in words that share a line: a note mark, separators, digits, letters and picks, but no question and no parenthesis. */
const SHARED_MARKS = ["12:30", "3:import", "a/b", "3, 4 of them", "{A,C}", "B", "A, C", "done.", "x;", "1. A", "→"] as const;

/** Words as the user types them, of `marks` and plain words: white space round and among them, line breaks too. */
const typed = (marks: readonly string[]): fc.Arbitrary<string> =>
  fc
    .array(fc.oneof(PLAIN, fc.constantFrom(...marks)), { minLength: 1, maxLength: 4 })
    .chain((parts) =>
      fc
        .array(fc.constantFrom(" ", "  ", "\n", "\t", "  "), { minLength: parts.length + 1, maxLength: parts.length + 1 })
        .map((gaps) => parts.reduce((text, part, k) => `${text}${part}${gaps[k + 1] ?? ""}`, gaps[0] ?? "")),
    );

/** Words exactly a pick, as the user types them. */
const PICKED = fc.constantFrom("A", "B", "A, C", "{C,A}", " B ");

/** Words that may share a line, untidy, and words alone on theirs, which may also ask a question, hold a parenthesis or be exactly a pick. */
const SHARED_WORDS = fc.oneof(PLAIN, typed(SHARED_MARKS), PICKED);
const WORDS = fc.oneof(PLAIN, typed([...SHARED_MARKS, "(see", "it)", "why?", "how would B work?"]), PICKED);

/** Letters as the user may pick them: out of order, some twice. */
const LETTERS = fc.array(fc.constantFrom("A", "B", "C", "D", "E"), { minLength: 1, maxLength: 5 });

/** Every entry the grammar may write for the spec, each on an item of either kind. */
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
    fc.record({ item: ITEMS, words }).map(({ item, words: said }): Written => ({ verb: "note", item, by: "user", args: { words: said } })),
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

/** The writing an entry is written with: its item's kind, and its context where given. */
const writingFor = (entry: Written, context?: string): Writing => ({
  kind: kindOf(entry.item),
  ...(context === undefined ? {} : { context }),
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
 * Whether no reference can state an entry on an item of its kind, judged
 * apart from the writer: its words ask a question, which makes the line a
 * note, and the entry is no note, nor the user's words on a task; a note
 * on a question whose words ask none, which the fold would read as an
 * answer; or an answer in words alone that are exactly a pick, which the
 * fold reads as the letters.
 */
const unstatable = (entry: Written): boolean => {
  const words = ((said) => (said === undefined ? undefined : flat(said)))(wordsIn(entry));
  const question = kindOf(entry.item) === "question";
  const note = "verb" in entry && entry.verb === "note";
  const noted = note || (!("verb" in entry) && !question);
  const inWords = payloadOf(entry) !== undefined && payloadOf(entry)?.letters === undefined;
  const asks = words !== undefined && words.includes(GRAMMAR.question);

  return words !== undefined && ((asks && !noted) || (note && question && !asks) || (inWords && PICK_WORDS.test(words)));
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

/** An entry as its item's kind decides it: the user's words as the event they are. */
const decided = (entry: Written): Readonly<{ verb?: string; args?: Readonly<Record<string, unknown>> }> => {
  const event = "verb" in entry ? entry : eventOfWords(SPEC.item, kindOf(entry.item), { ...entry, in: "" }, answerOfWords);
  const { in: _in, ...rest } = { in: "", ...event };

  return rest;
};

/** Whether an entry moves its item to a state, as its kind decides it, by the model's rule alone. */
const moves = (entry: Written): boolean =>
  ((verb) => verb !== undefined && SPEC.item.events[verb as keyof typeof SPEC.item.events] !== undefined && movesState(SPEC.item.events[verb as keyof typeof SPEC.item.events]))(
    decided(entry).verb,
  );

/** The entries a text reads as, without their lines. */
const read = (text: string): readonly Written[] => eventsOf(text).map((candidate) => candidate.entry);

/** A deterministic sample of an arbitrary, the same on every run. */
const SAMPLE = { numRuns: 600, seed: 20261128 } as const;

describe("the round trip", () => {
  test("withEvent writes nothing just where no reference can state the entry, and what it writes reads back exactly as the entry", () => {
    fc.assert(
      fc.property(ENTRY, CONTEXT, (entry, context) => {
        const written = withEvent("", entry, writingFor(entry, context));

        expect({ entry, refused: written === "" }).toEqual({ entry, refused: unstatable(entry) });
        expect(written === "" ? [] : read(written).map(decided)).toEqual(written === "" ? [] : [decided(tidy(entry))]);
      }),
      { numRuns: 500 },
    );
  });

  test("the user's words alone read back by the fold as the entry asked for, on each kind, pick-shaped words among them", () => {
    fc.assert(
      fc.property(fc.record({ item: ITEMS, words: fc.oneof(PICKED, PLAIN) }), ({ item, words }) => {
        const entry: Written = { item, by: "user", words };
        const written = withEvent("", entry, writingFor(entry));

        expect(read(written).map(decided)).toEqual([decided(tidy(entry))]);
      }),
      { numRuns: 200 },
    );
  });

  test("references written on one line, parted by any of the spec's separators, read as each reads alone", () => {
    fc.assert(
      fc.property(fc.array(SHARED_ENTRY, { minLength: 2, maxLength: 5 }), SEPARATOR, (each, separator) => {
        const parts = each.map((entry) => withEvent("", entry, writingFor(entry)).trimEnd()).filter((part) => part !== "");

        expect(read(parts.join(separator))).toEqual(parts.flatMap(read));
      }),
      { numRuns: 400 },
    );
  });

  test("the entries reach every form, so the round trip is tried on each", () => {
    const written = fc.sample(ENTRY, SAMPLE).map((entry) => withEvent("", entry, writingFor(entry)));

    expect(written.some((line) => /^\d+\.[A-E]\n$/.test(line))).toBe(true);
    expect(written.some((line) => /^\d+\.\{[A-E](,[A-E])+\}\n$/.test(line))).toBe(true);
    expect(written.some((line) => /^\d+\.[A-E{].*: /.test(line))).toBe(true);
    expect(written.some((line) => /^\d+: /.test(line))).toBe(true);
    expect(written.some((line) => /^\d+: .*[:(/;,?]/.test(line))).toBe(true);
    expect(written.some((line) => /^\d+: \{?[A-E](, ?[A-E])*\}?\n$/.test(line))).toBe(true);
    expect(written.some((line) => /^\d+ (done|skip)\n$/.test(line))).toBe(true);
    expect(written.some((line) => /^\d+ done: /.test(line))).toBe(true);
    expect(written.some((line) => /^\d+ to agent\n$/.test(line))).toBe(true);
    expect(written.some((line) => /^\d+ reopen\n$/.test(line))).toBe(true);
    expect(written.filter((line) => line === "").length).toBeLessThan(written.length / 4);
  });
});

/** A part of a line: a reference's text, and what it reads as. */
type Part = Readonly<{ text: string; read: readonly Written[] }>;

/**
 * A line of a draft as the property tracks it: the references on it,
 * parted by a separator; prose; or a line a press left, which reads as it
 * reads alone.
 */
type Line = Readonly<{ parts: readonly Part[]; separator: string } | { prose: string } | { pressed: string }>;

/** A line of the user's prose, which reads as no entry, a number opening some. */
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
  const text = withEvent("", entry, writingFor(entry)).trimEnd();

  return { text, read: read(text) };
};

/** The parts of a line, those no reference can state left out. */
const partsOf = (entries: readonly Written[]): readonly Part[] => entries.filter((entry) => !unstatable(entry)).map(partOf);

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

const textOf = (line: Line): string =>
  "prose" in line ? line.prose : "pressed" in line ? line.pressed : line.parts.map((part) => part.text).join(line.separator);

/** What a tracked line reads as: its parts' entries, none for prose, and a pressed line's own. */
const readOf = (line: Line): readonly Written[] =>
  "prose" in line ? [] : "pressed" in line ? read(line.pressed) : line.parts.flatMap((part) => part.read);

type Tracked = Readonly<{ draft: string; lines: readonly Line[] }>;

const joined = (lines: readonly Line[]): string => lines.map((line) => `${textOf(line)}\n`).join("");

/** A draft's lines, each tracked as a line a press left. */
const pressedOf = (draft: string): readonly Line[] => (draft === "" ? [] : draft.replace(/\n$/u, "").split("\n").map((pressed) => ({ pressed })));

/** The draft and the lines it's tracked as, once an edit is made to both. */
const edited = (tracked: Tracked, edit: Edit): Tracked => {
  const { lines } = tracked;
  const at = (n: number): number => (lines.length === 0 ? 0 : n % lines.length);
  const after = (each: readonly Line[]): Tracked => ({ draft: joined(each), lines: each });
  const shared = (n: number) => {
    const line = lines[at(n)];

    return line === undefined || !("parts" in line) ? undefined : line;
  };

  return "press" in edit
    ? ((draft) => ({ draft, lines: pressedOf(draft) }))(withEvent(tracked.draft, edit.press, writingFor(edit.press)))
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
                    line === undefined || line.parts.length === 0 || unstatable(edit.to)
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

/** A draft made by presses and hand edits. */
const DRAFT = fc.array(EDIT, { maxLength: 25 }).map((edits) => edits.reduce(edited, { draft: "", lines: [] }).draft);

/** A draft, and an entry on an item of its kind the draft names where there's one, so a press meets the item's references. */
const PRESS = fc.tuple(DRAFT, SHARED_ENTRY, fc.nat()).map(([draft, entry, n]): readonly [string, Written] => {
  const named = [...new Set(read(draft).flatMap((each) => (each.item !== undefined && kindOf(each.item) === kindOf(entry.item) ? [each.item] : [])))];
  const item = named[n % Math.max(named.length, 1)];

  return [draft, item === undefined ? entry : { ...entry, item }];
});

/** The entries of every item but one, in order. */
const othersOf = (entries: readonly Written[], item: number | undefined): readonly Written[] => entries.filter((entry) => entry.item !== item);

/** An item's entries that move no state, its notes, in order. */
const notesOf = (entries: readonly Written[], item: number | undefined): readonly Written[] =>
  entries.filter((entry) => entry.item === item && !moves(entry));

/** An item's last entry that moves its state. */
const lastMoving = (entries: readonly Written[], item: number | undefined): Written | undefined =>
  entries.filter((entry) => entry.item === item && moves(entry)).at(-1);

/** `after` as `before` with one entry put in, anywhere: the one put in, or undefined where it isn't. */
const putIn = (before: readonly Written[], after: readonly Written[]): Written | undefined => {
  const at = after.findIndex((each, n) => n >= before.length || !isDeepEqual(each, before[n]));

  return after.length === before.length + 1 && at >= 0 && isDeepEqual(after.toSpliced(at, 1), before) ? after[at] : undefined;
};

const isDeepEqual = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** What an entry does, beside what it says: its decided event and arguments but its payload and words. */
const actionOf = (entry: Written): unknown => {
  const { verb, args } = decided(entry);
  const { payload: _payload, words: _words, ...rest } = args ?? {};

  return { verb, args: rest };
};

describe("a draft made by presses and hand edits", () => {
  test("reads as exactly the entries of the references that still parse, whatever made each and wherever it stands", () => {
    fc.assert(
      fc.property(fc.array(EDIT, { maxLength: 25 }), (edits) => {
        const end = edits.reduce(edited, { draft: "", lines: [] });

        expect(read(end.draft)).toEqual(end.lines.flatMap(readOf));
      }),
      { numRuns: 400 },
    );
  });

  test("a deleted line's item is in no entry, unless another line names it", () => {
    fc.assert(
      fc.property(
        fc.array(
          SHARED_ENTRY.filter((entry) => !unstatable(entry) && moves(entry)),
          { minLength: 1, maxLength: 8 },
        ),
        fc.nat(),
        (presses, pick) => {
          const draft = presses.reduce((sofar, entry) => withEvent(sofar, entry, writingFor(entry)), "");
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

describe("a press", () => {
  test("refuses just what no reference states, and leaves every other item's entries and the item's notes as they were", () => {
    fc.assert(
      fc.property(PRESS, ([draft, entry]) => {
        const result = pressed(draft, entry, writingFor(entry));
        const before = read(draft);
        const after = "draft" in result ? read(result.draft) : before;

        expect({ draft, entry, result: "draft" in result ? "written" : result.refused }).toEqual({
          draft,
          entry,
          result: unstatable(entry) ? "unstated" : "written",
        });
        expect(othersOf(after, entry.item)).toEqual(othersOf(before, entry.item));
        expect(moves(entry) || !("draft" in result) ? notesOf(after, entry.item) : notesOf(after, entry.item).length).toEqual(
          moves(entry) || !("draft" in result) ? notesOf(before, entry.item) : notesOf(before, entry.item).length + 1,
        );
      }),
      { numRuns: 400 },
    );
  });

  test("of an entry that moves the item's state leaves it the item's last that does, doing what the press does, with words or letters only the item's line gave", () => {
    fc.assert(
      fc.property(
        PRESS.filter(([, entry]) => moves(entry) && !unstatable(entry)),
        ([draft, entry]) => {
          const last = lastMoving(read(withEvent(draft, entry, writingFor(entry))), entry.item);
          const press = decided(tidy(entry));
          const lines = read(draft)
            .filter((each) => each.item === entry.item)
            .map(decided);
          const letters = (each: ReturnType<typeof decided>): unknown => (each.args?.["payload"] as Payload | undefined)?.letters;
          const words = (each: ReturnType<typeof decided>): unknown => each.args?.["words"] ?? (each.args?.["payload"] as Payload | undefined)?.words;
          const known = (get: (each: ReturnType<typeof decided>) => unknown, of: ReturnType<typeof decided>): boolean =>
            (get(press) === undefined ? [undefined, ...lines.map(get)] : [get(press)]).some((one) => isDeepEqual(one, get(of)));

          expect(
            last === undefined
              ? undefined
              : { action: actionOf(last), letters: known(letters, decided(last)), words: known(words, decided(last)) },
          ).toEqual({ action: actionOf(tidy(entry)), letters: true, words: true });
        },
      ),
      { numRuns: 400 },
    );
  });

  test("of a note puts that note alone in, every entry else where it was", () => {
    fc.assert(
      fc.property(
        PRESS.filter(([, entry]) => !moves(entry) && !unstatable(entry)),
        ([draft, entry]) => {
          const added = putIn(read(draft), read(withEvent(draft, entry, writingFor(entry))));

          expect(added === undefined ? undefined : decided(added)).toEqual(decided(tidy(entry)));
        },
      ),
      { numRuns: 400 },
    );
  });
});

describe("a press taken back", () => {
  /** A draft and an entry to take back: one the draft reads as, or one it may not. */
  const TAKEN = DRAFT.chain((draft) =>
    ((entries) =>
      fc.tuple(fc.constant(draft), entries.length === 0 ? SHARED_ENTRY : fc.oneof(fc.constantFrom(...entries), SHARED_ENTRY)))(read(draft)),
  );

  test("takes out the last reference that reads as the entry, every other item's entries and the item's others as they were, and leaves a draft that reads none as it is", () => {
    fc.assert(
      fc.property(TAKEN, ([draft, entry]) => {
        const before = read(draft);
        const after = read(withoutEvent(draft, entry));
        const at = before.findLastIndex((each) => isDeepEqual(tidy(each), tidy(entry)));

        expect(othersOf(after, entry.item)).toEqual(othersOf(before, entry.item));
        expect(at < 0 ? withoutEvent(draft, entry) : after).toEqual(at < 0 ? draft : before.toSpliced(at, 1));
      }),
      { numRuns: 400 },
    );
  });
});
