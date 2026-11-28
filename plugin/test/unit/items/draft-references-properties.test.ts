// The draft writer's properties, over random boards, drafts and entries,
// letters and words as the user types them, untidy and holding the
// grammar's marks, with the fold as the judge: a press is refused, or the
// fold, stepping the draft's entries onto the board, accepts the press's
// entry as the item's last that moves its state, the item then in the
// state the press's event moves it to, or accepts its note; a press taken
// back leaves the board as if that entry were never queued. Beside it:
// what withEvent writes, eventsOf reads back exactly, and it writes
// nothing just where no reference states the entry or the fold refuses
// it; references share a line by each of the spec's separators; a draft
// made by any mix of presses and hand edits reads as exactly the entries
// of the references that still parse; and a press changes only the item's
// entries it replaces.

import { describe, test } from "node:test";
import { expect } from "expect";
import fc from "fast-check";

import type { Board } from "../../../src/items/board.ts";
import { pressed, withEvent, withoutEvent } from "../../../src/items/draft-references.ts";
import type { Writing } from "../../../src/items/draft-references.ts";
import { fold, project } from "../../../src/items/fold.ts";
import { answerReadingOf, isAnswer } from "../../../src/items/shapes.ts";
import { eventOfWords, movesState } from "../../../src/protocol/item-model.ts";
import { answerOfWords } from "../../../src/protocol/picks.ts";
import { GRAMMAR } from "../../../src/protocol/reference-grammar.ts";
import { eventsOf } from "../../../src/protocol/references.ts";
import type { Candidate } from "../../../src/protocol/references.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import type { EventOf, ItemShape, ItemWords, Response } from "../../../types/index.d.ts";
import { AGENT, TURNS, decision, event, task } from "../../fixtures/events.ts";

type Written = Candidate["entry"];

const MODEL = SPEC.item;

/** Odd items are questions and even ones tasks, as the boards raise them, so each kind's words are written both ways. */
const kindOf = (item: number | undefined): string => ((item ?? 0) % 2 === 1 ? "question" : "task");

/** The items a board raises, few, so a draft's references often meet the item a press is on. */
const ITEM_COUNT = 6;
const ITEMS = fc.integer({ min: 1, max: ITEM_COUNT });
const QUESTION_ITEMS = fc.constantFrom(1, 3, 5);

/** The responses of the boards' questions: items 1 and 3 pick one of A and B, and item 5 any of A to C. */
const PICK_ONE: Response = {
  picks: "one",
  options: [
    { letter: "A", name: "Keep the fast loader" },
    { letter: "B", name: "Keep the safe loader" },
  ],
};
const PICK_ANY: Response = {
  picks: "any",
  options: [
    { letter: "A", name: "Fast" },
    { letter: "B", name: "Safe" },
    { letter: "C", name: "Small" },
  ],
};
const responseOf = (item: number | undefined): Response | undefined =>
  kindOf(item) === "question" ? (item === 5 ? PICK_ANY : PICK_ONE) : undefined;

/** The state an item is brought to, and a task's owner. */
type Raised = Readonly<{ state: "open" | "active" | "closed"; owner: string }>;

/** The events that bring item `n`, raised open, to the state `raised` gives: a question is never active. */
const broughtTo = (n: number, raised: Raised) =>
  raised.state === "open" || (raised.state === "active" && kindOf(n) === "question")
    ? []
    : raised.state === "active"
      ? [event("start", raised.owner, { item: n })]
      : [
          kindOf(n) === "question"
            ? event("resolve", "user", { item: n, args: { outcome: "answered", payload: { letters: ["A"] } } })
            : event("resolve", "user", { item: n, args: { outcome: "done" } }),
        ];

/** The board of items 1 to 6, questions and tasks by turns, each brought to its state. */
const boardOf = (raised: readonly Raised[]): Board =>
  fold(MODEL, [
    ...raised.map((each, k) => (kindOf(k + 1) === "question" ? decision({ response: responseOf(k + 1) ?? null }) : task(each.owner))),
    ...raised.flatMap((each, k) => broughtTo(k + 1, each)),
  ]);

/** A board whose items are each in any state the model has, a task owned by the agent or the user. */
const BOARD = fc
  .array(fc.record({ state: fc.constantFrom("open", "active", "closed"), owner: fc.constantFrom(AGENT, "user") }), {
    minLength: ITEM_COUNT,
    maxLength: ITEM_COUNT,
  })
  .map(boardOf);

/** A board whose items are all open, the tasks the user's. */
const OPEN_BOARD = boardOf(Array.from({ length: ITEM_COUNT }, () => ({ state: "open", owner: "user" })));

/** Any board, an open one as often as any other. */
const OPEN_OR_ANY = fc.oneof(fc.constant(OPEN_BOARD), BOARD);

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

/** Words exactly a pick, as the user types them: ones the boards' questions take, and ones they don't. */
const PICKED = fc.constantFrom("A", "B", "A, C", "{C,A}", " B ", "C");

/** Words that may share a line, untidy, and words alone on theirs, which may also ask a question, hold a parenthesis or be exactly a pick. */
const SHARED_WORDS = fc.oneof(PLAIN, typed(SHARED_MARKS), PICKED);
const WORDS = fc.oneof(PLAIN, typed([...SHARED_MARKS, "(see", "it)", "why?", "how would B work?"]), PICKED);

/** Letters as the user may pick them: out of order, some twice. */
const LETTERS = fc.array(fc.constantFrom("A", "B", "C"), { minLength: 1, maxLength: 3 });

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

/** The writing a press is written with: the board, and the item's context where given. */
const writingOn = (board: Board, context?: string): Writing => ({ board, ...(context === undefined ? {} : { context }) });

/** The words as written: trimmed, each run of white space one space. */
const flat = (words: string): string => words.replace(/\s+/gu, " ").trim();

/** A payload as an entry gives it. */
type Payload = Readonly<{ letters?: readonly string[]; words?: string }>;

const payloadOf = (entry: Written): Payload | undefined => ("verb" in entry ? (entry.args?.["payload"] as Payload | undefined) : undefined);

/** The words an entry gives, of any of its forms. */
const wordsIn = (entry: Written): string | undefined =>
  "verb" in entry ? ((entry.args?.["words"] as string | undefined) ?? payloadOf(entry)?.words) : entry.words;

/**
 * Whether no reference can state an entry on an item of its kind, judged
 * apart from the writer: its words ask a question, which makes the line a
 * note, and the entry is no note, nor the user's words on a task; or it's
 * an answer in words alone that are exactly a pick the question takes,
 * which the fold reads as the letters.
 */
const unstatable = (entry: Written): boolean => {
  const words = ((said) => (said === undefined ? undefined : flat(said)))(wordsIn(entry));
  const note = "verb" in entry && entry.verb === "note";
  const noted = note || (!("verb" in entry) && kindOf(entry.item) === "task");
  const inWords = payloadOf(entry) !== undefined && payloadOf(entry)?.letters === undefined;
  const asks = words !== undefined && words.includes(GRAMMAR.question);
  const pick = words === undefined ? { words: "" } : answerOfWords(words);
  const picked = "letters" in pick && isAnswer(pick, responseOf(entry.item));

  return words !== undefined && ((asks && !noted) || (inWords && picked));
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

/** An entry the fold may be given or give back: the user's, queued or not, or an event it accepted. */
type Any = Written | EventOf | ItemWords;

/** An event as the fold decides it: its verb, item, actor and arguments. */
type Decided = Readonly<{ verb?: string; item?: number; by?: string; args?: Readonly<Record<string, unknown>> }>;

/** An entry as the fold decides it on the boards' items: the user's words as the event they are, by the question's response. */
const decided = (entry: Any): Decided => {
  const event = "verb" in entry ? entry : eventOfWords(MODEL, kindOf(entry.item), { ...entry, in: "" }, answerReadingOf(responseOf(entry.item)));
  const { verb, item, by, args } = event ?? {};

  return { verb, item, by, ...(args === undefined ? {} : { args }) };
};

/** The model's rule for an entry's decided event. */
const ruleOf = (entry: Any) => ((verb) => (verb === undefined ? undefined : (MODEL as ItemShape).events[verb]))(decided(entry).verb);

/** Whether an entry moves its item to a state, by the model's rule alone. */
const moves = (entry: Any): boolean => ((rule) => rule !== undefined && movesState(rule))(ruleOf(entry));

/** The states an entry's event fires from. */
const fromOf = (entry: Any): readonly string[] => ruleOf(entry)?.from ?? [];

/** Whether two entries' events fire from a state in common, as one a press replaces does. */
const shareFrom = (a: Any, b: Any): boolean => fromOf(a).some((state) => fromOf(b).includes(state));

/** The entries a text reads as, without their lines. */
const read = (text: string): readonly Written[] => eventsOf(text).map((candidate) => candidate.entry);

/** An entry as the fold steps it, in a turn. */
const queuedOf = (entry: Written): EventOf<ItemShape> | ItemWords => ({ ...entry, in: TURNS[1] }) as EventOf<ItemShape> | ItemWords;

/** The board once a draft's entries are stepped onto it, by the model read as any model's, as the user's entries are typed. */
const projected = (board: Board, entries: readonly Written[]): Board =>
  project<ItemShape>(MODEL, board as unknown as Board<ItemShape>, entries.map(queuedOf)) as unknown as Board;

/** The events the fold accepted on `after` beyond `board`'s. */
const newly = (board: Board, after: Board): readonly EventOf[] => after.accepted.slice(board.accepted.length).map((accepted) => accepted.event);

/** Whether the fold accepts an entry stepped alone onto a board. */
const acceptedAlone = (board: Board, entry: Written): boolean => newly(board, projected(board, [tidy(entry)])).length === 1;

const isDeepEqual = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Whether two entries are the same as the fold decides them, tidied as the writer writes them. */
const isSame = (a: Written, b: Written): boolean => isDeepEqual(decided(tidy(a)), decided(tidy(b)));

/** What an entry does, beside what it says: its decided event and arguments but its payload and words. */
const actionOf = (entry: Any): unknown => {
  const { verb, item, args } = decided(entry);
  const { payload: _payload, words: _words, ...rest } = args ?? {};

  return { verb, item, args: rest };
};

/** A deterministic sample of an arbitrary, the same on every run. */
const SAMPLE = { numRuns: 600, seed: 20261128 } as const;

describe("the round trip", () => {
  test("withEvent writes nothing just where no reference states the entry or the fold refuses it alone, and what it writes reads back exactly as the entry", () => {
    fc.assert(
      fc.property(BOARD, ENTRY, CONTEXT, (board, entry, context) => {
        const written = withEvent("", entry, writingOn(board, context));

        expect({ entry, refused: written === "" }).toEqual({ entry, refused: unstatable(entry) || !acceptedAlone(board, entry) });
        expect(written === "" ? [] : read(written).map(decided)).toEqual(written === "" ? [] : [decided(tidy(entry))]);
      }),
      { numRuns: 500 },
    );
  });

  test("the user's words alone read back by the fold as the entry asked for, on each kind, pick-shaped words among them", () => {
    fc.assert(
      fc.property(fc.record({ item: ITEMS, words: fc.oneof(PICKED, PLAIN) }), ({ item, words }) => {
        const entry: Written = { item, by: "user", words };
        const written = withEvent("", entry, writingOn(OPEN_BOARD));

        expect(newly(OPEN_BOARD, projected(OPEN_BOARD, read(written))).map(decided)).toEqual([decided(tidy(entry))]);
      }),
      { numRuns: 200 },
    );
  });

  test("references written on one line, parted by any of the spec's separators, read as each reads alone", () => {
    fc.assert(
      fc.property(fc.array(SHARED_ENTRY, { minLength: 2, maxLength: 5 }), SEPARATOR, (each, separator) => {
        const parts = each.map((entry) => withEvent("", entry, writingOn(OPEN_BOARD)).trimEnd()).filter((part) => part !== "");

        expect(read(parts.join(separator))).toEqual(parts.flatMap(read));
      }),
      { numRuns: 400 },
    );
  });

  test("the entries reach every form, so the round trip is tried on each", () => {
    const written = fc.sample(ENTRY, SAMPLE).map((entry) => withEvent("", entry, writingOn(OPEN_BOARD)));

    expect(written.some((line) => /^\d+\.[A-C]\n$/.test(line))).toBe(true);
    expect(written.some((line) => /^\d+\.\{[A-C](,[A-C])+\}\n$/.test(line))).toBe(true);
    expect(written.some((line) => /^\d+\.[A-C{].*: /.test(line))).toBe(true);
    expect(written.some((line) => /^\d+: /.test(line))).toBe(true);
    expect(written.some((line) => /^\d+: .*[:(/;,?]/.test(line))).toBe(true);
    expect(written.some((line) => /^\d+: \{?[A-C](, ?[A-C])*\}?\n$/.test(line))).toBe(true);
    expect(written.some((line) => /^\d+ (done|skip)\n$/.test(line))).toBe(true);
    expect(written.some((line) => /^\d+ done: /.test(line))).toBe(true);
    expect(written.some((line) => /^\d+ to agent\n$/.test(line))).toBe(true);
    expect(written.some((line) => /^\d+ withdraw/.test(line))).toBe(true);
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
  fc.constantFrom("I think 2.B is right", "0f311c94.Decide.3.A,C", "I think 1.A,C fits", "12:30 works", "Tests 3/5 done", ""),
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

/** An entry's reference as the writer writes it alone on an open board, and what it reads as. */
const partOf = (entry: Written): Part => {
  const text = withEvent("", entry, writingOn(OPEN_BOARD)).trimEnd();

  return { text, read: read(text) };
};

/** The parts of a line, those the writer writes none of on an open board left out. */
const partsOf = (entries: readonly Written[]): readonly Part[] => entries.map(partOf).filter((part) => part.text !== "");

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

/** A draft, the lines it's tracked as, and for each press made on it, whether it changed only what it replaces. */
type Tracked = Readonly<{ draft: string; lines: readonly Line[]; presses: readonly boolean[] }>;

const joined = (lines: readonly Line[]): string => lines.map((line) => `${textOf(line)}\n`).join("");

/** A draft's lines, each tracked as a line a press left. */
const pressedOf = (draft: string): readonly Line[] => (draft === "" ? [] : draft.replace(/\n$/u, "").split("\n").map((pressed) => ({ pressed })));

/** The entries of every item but one, in order. */
const othersOf = (entries: readonly Written[], item: number | undefined): readonly Written[] => entries.filter((entry) => entry.item !== item);

/** An item's entries a press of `press` doesn't replace, in order: all but those that move its state from a state the press's event fires from. */
const keptOf = (entries: readonly Written[], press: Written): readonly Written[] =>
  entries.filter((entry) => entry.item === press.item && !(moves(press) && moves(entry) && shareFrom(entry, press)));

/** Whether a press made `after` of `before` changing only what it replaces: every other item's entries, and the item's it doesn't replace, as they were, or for a note one more. */
const onlyReplaced = (before: readonly Written[], after: readonly Written[], press: Written): boolean =>
  isDeepEqual(othersOf(after, press.item), othersOf(before, press.item)) &&
  (moves(press)
    ? isDeepEqual(keptOf(after, press).map(decided), keptOf(before, press).map(decided))
    : keptOf(after, press).length - keptOf(before, press).length === (isDeepEqual(after, before) ? 0 : 1));

/** The draft and the lines it's tracked as, once an edit is made to both, and a press checked for what it did. */
const edited = (tracked: Tracked, edit: Edit): Tracked => {
  const { lines } = tracked;
  const at = (n: number): number => (lines.length === 0 ? 0 : n % lines.length);
  const after = (each: readonly Line[]): Tracked => ({ draft: joined(each), lines: each, presses: tracked.presses });
  const shared = (n: number) => {
    const line = lines[at(n)];

    return line === undefined || !("parts" in line) ? undefined : line;
  };

  return "press" in edit
    ? ((draft) => ({
        draft,
        lines: pressedOf(draft),
        presses: [...tracked.presses, onlyReplaced(read(tracked.draft), read(draft), edit.press)],
      }))(withEvent(tracked.draft, edit.press, writingOn(OPEN_BOARD)))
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
                    line === undefined || line.parts.length === 0 || partOf(edit.to).text === ""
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

const EMPTY: Tracked = { draft: "", lines: [], presses: [] };

/** A draft made by presses and hand edits. */
const DRAFT = fc.array(EDIT, { maxLength: 25 }).map((edits) => edits.reduce(edited, EMPTY).draft);

/** A fence line, which opens a fenced code block or closes one. */
const FENCE = fc.constantFrom("```", "~~~", "```ts");

/** A draft with fence lines put in, so some of its references are in a code block, and one may be left open at its end. */
const FENCED_DRAFT = fc.tuple(DRAFT, fc.array(fc.tuple(fc.nat(), FENCE), { maxLength: 2 })).map(([draft, fences]) =>
  fences
    .reduce((rows, [at, fence]) => rows.toSpliced(at % (rows.length + 1), 0, fence), draft === "" ? [] : draft.replace(/\n$/u, "").split("\n"))
    .map((row) => `${row}\n`)
    .join(""),
);

/** A draft of references alone, each on its line or sharing one, which any reference may be taken off. */
const REFERENCE_DRAFT = fc
  .array(fc.record({ entries: fc.array(SHARED_ENTRY, { minLength: 1, maxLength: 3 }), separator: SEPARATOR }), { maxLength: 8 })
  .map((rows) => joined(rows.map(({ entries, separator }) => ({ parts: partsOf(entries), separator }))));

/** A draft and an entry on an item of its kind the draft names where there's one, so a press meets the item's references. */
const aimed = (drafts: fc.Arbitrary<string>, entries: fc.Arbitrary<Written> = SHARED_ENTRY) =>
  fc.tuple(drafts, entries, fc.nat()).map(([draft, entry, n]): readonly [string, Written] => {
    const named = [...new Set(read(draft).flatMap((each) => (each.item !== undefined && kindOf(each.item) === kindOf(entry.item) ? [each.item] : [])))];
    const item = named[n % Math.max(named.length, 1)];

    return [draft, item === undefined ? entry : { ...entry, item }];
  });

const MOVING = SHARED_ENTRY.filter((entry) => moves(entry));

describe("a draft made by presses and hand edits", () => {
  test("reads as exactly the entries of the references that still parse, and each press changed only what it replaces", () => {
    fc.assert(
      fc.property(fc.array(EDIT, { maxLength: 25 }), (edits) => {
        const end = edits.reduce(edited, EMPTY);

        expect(read(end.draft)).toEqual(end.lines.flatMap(readOf));
        expect(end.presses.filter((only) => !only)).toEqual([]);
      }),
      { numRuns: 400 },
    );
  });
});

describe("a press, judged by the fold", () => {
  test("is refused, or the fold accepts its entry as the item's last that moves its state, the item then in the state its event moves it to, or accepts its note", () => {
    fc.assert(
      fc.property(BOARD, aimed(FENCED_DRAFT), (board, [draft, entry]) => {
        const result = pressed(draft, entry, writingOn(board));
        const after = "draft" in result ? projected(board, read(result.draft)) : undefined;
        const before = projected(board, read(draft));
        const last = after === undefined ? undefined : newly(board, after).filter((each) => each.item === entry.item && moves(each)).at(-1);
        const notes = (each: Board): number => newly(board, each).filter((one) => isDeepEqual(decided(one), decided(tidy(entry)))).length;

        expect(
          after === undefined
            ? "refused"
            : moves(entry)
              ? { action: last === undefined ? undefined : actionOf(last), state: after.items.find((item) => item.id === entry.item)?.state }
              : notes(after) - notes(before),
        ).toEqual(after === undefined ? "refused" : moves(entry) ? { action: actionOf(tidy(entry)), state: ruleOf(entry)?.to } : 1);
      }),
      { numRuns: 600 },
    );
  });

  test("of an entry that moves the item's state gives it words or letters only the press or the references it replaced gave", () => {
    fc.assert(
      fc.property(BOARD, aimed(DRAFT, MOVING), (board, [draft, entry]) => {
        const result = pressed(draft, entry, writingOn(board));
        const after = "draft" in result ? projected(board, read(result.draft)) : undefined;
        const last = after === undefined ? undefined : newly(board, after).filter((each) => each.item === entry.item && moves(each)).at(-1);
        const press = decided(tidy(entry));
        const replaced = read(draft)
          .filter((each) => each.item === entry.item && moves(each) && shareFrom(each, entry))
          .map(decided);
        const letters = (each: Decided): unknown => (each.args?.["payload"] as Payload | undefined)?.letters;
        const words = (each: Decided): unknown => each.args?.["words"] ?? (each.args?.["payload"] as Payload | undefined)?.words;
        const known = (get: (each: Decided) => unknown, of: Decided): boolean =>
          (get(press) === undefined ? [undefined, ...replaced.map(get)] : [get(press)]).some((one) => isDeepEqual(one, get(of)));

        expect(last === undefined ? true : known(letters, decided(last)) && known(words, decided(last))).toBe(true);
      }),
      { numRuns: 400 },
    );
  });

  test("on a draft of references alone leaves one of the item's references it replaces, its own, the rest taken out", () => {
    fc.assert(
      fc.property(OPEN_OR_ANY, aimed(REFERENCE_DRAFT, MOVING), (board, [draft, entry]) => {
        const result = pressed(draft, entry, writingOn(board));

        expect(
          "draft" in result ? read(result.draft).filter((each) => each.item === entry.item && moves(each) && shareFrom(each, entry)).length : 1,
        ).toBe(1);
      }),
      { numRuns: 400 },
    );
  });

  test("changes only what it replaces: every other item's entries, and the item's it doesn't replace, as they were", () => {
    fc.assert(
      fc.property(BOARD, aimed(FENCED_DRAFT), (board, [draft, entry]) => {
        const result = pressed(draft, entry, writingOn(board));

        expect("draft" in result ? onlyReplaced(read(draft), read(result.draft), entry) : true).toBe(true);
      }),
      { numRuns: 400 },
    );
  });

  test("reaches each of its refusals, unplaced among them on fenced drafts", () => {
    const reasons = fc
      .sample(fc.tuple(BOARD, aimed(FENCED_DRAFT)), SAMPLE)
      .map(([board, [draft, entry]]) => ((result) => ("draft" in result ? "written" : result.refused))(pressed(draft, entry, writingOn(board))));

    expect([...new Set(reasons)].toSorted()).toEqual(["unaccepted", "unplaced", "unstated", "written"]);
  });
});

describe("a press taken back, judged by the fold", () => {
  /** A board, a draft and an entry to take back: one the draft reads as, as it reads it or as the fold decides it, or one it may not. */
  const taken = (drafts: fc.Arbitrary<string>) =>
    fc.tuple(BOARD, drafts).chain(([board, draft]) =>
      ((entries) =>
        fc.tuple(
          fc.constant(board),
          fc.constant(draft),
          entries.length === 0
            ? SHARED_ENTRY
            : fc.oneof(fc.constantFrom(...entries), fc.constantFrom(...entries).map((each) => decided(each) as Written), SHARED_ENTRY),
        ))(read(draft)),
    );

  test("leaves the board as it would be with that one entry never queued, or the draft as it is", () => {
    fc.assert(
      fc.property(taken(FENCED_DRAFT), ([board, draft, entry]) => {
        const before = read(draft);
        const result = withoutEvent(draft, entry, writingOn(board));
        const at = before.findLastIndex((each) => isSame(each, entry));

        expect(result === draft || (at >= 0 && isDeepEqual(projected(board, read(result)).items, projected(board, before.toSpliced(at, 1)).items))).toBe(
          true,
        );
      }),
      { numRuns: 400 },
    );
  });

  test("on a draft of references alone takes back every entry it reads as", () => {
    fc.assert(
      fc.property(taken(REFERENCE_DRAFT), ([board, draft, entry]) => {
        const at = read(draft).findLastIndex((each) => isSame(each, entry));

        expect(withoutEvent(draft, entry, writingOn(board)) === draft).toBe(at < 0);
      }),
      { numRuns: 400 },
    );
  });
});
