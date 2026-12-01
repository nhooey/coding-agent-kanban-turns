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

import { acceptedCount, boardAccepted, boardItems, boardRefused, itemAt, refusedCount } from "../../../src/items/board.ts";
import type { Board } from "../../../src/items/board.ts";
import { pressed, withEvent, withoutAnswerWords, withoutEvent, withoutLetter, withoutWords } from "../../../src/items/draft-references.ts";
import type { Kept, Pressed, TakenBack, Writing } from "../../../src/items/draft-references.ts";
import { fold, project } from "../../../src/items/fold.ts";
import { answerReadingOf } from "../../../src/items/shapes.ts";
import { eventOfWords, movesState } from "../../../src/protocol/item-model.ts";
import { answerOfWords } from "../../../src/protocol/picks.ts";
import { GRAMMAR, endsReference, markerEnd, readLines, referenceText, referencesOfLine } from "../../../src/protocol/reference-grammar.ts";
import type { Line as GrammarLine, Reference } from "../../../src/protocol/reference-grammar.ts";
import { entriesOfLine, eventsOf, wordsOf } from "../../../src/protocol/references.ts";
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

/** The responses of the boards' questions: items 1 and 3 pick one of A and B, and item 5 any of A to C, as does item 7, which a board may raise to supersede 5. */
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
  kindOf(item) === "question" ? (item === 5 || item === 7 ? PICK_ANY : PICK_ONE) : undefined;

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

/** The events that raise items 1 to 6, questions and tasks by turns, and bring each to its state. */
const boardEvents = (raised: readonly Raised[]) => [
  ...raised.map((each, k) => (kindOf(k + 1) === "question" ? decision({ response: responseOf(k + 1) ?? null }) : task(each.owner))),
  ...raised.flatMap((each, k) => broughtTo(k + 1, each)),
];

/** The board of items 1 to 6, questions and tasks by turns, each brought to its state. */
const boardOf = (raised: readonly Raised[]): Board => fold(MODEL, boardEvents(raised));

/** A board whose items are each in any state the model has, a task owned by the agent or the user. */
const BOARD = fc
  .array(fc.record({ state: fc.constantFrom("open", "active", "closed"), owner: fc.constantFrom(AGENT, "user") }), {
    minLength: ITEM_COUNT,
    maxLength: ITEM_COUNT,
  })
  .map(boardOf);

/** A board whose items are all open, the tasks the user's. */
const OPEN_BOARD = boardOf(Array.from({ length: ITEM_COUNT }, () => ({ state: "open", owner: "user" })));

/** A board whose items are all closed. */
const CLOSED_BOARD = boardOf(Array.from({ length: ITEM_COUNT }, () => ({ state: "closed", owner: "user" })));

/** Any board, an open one as often as any other. */
const OPEN_OR_ANY = fc.oneof(fc.constant(OPEN_BOARD), BOARD);

/** The question a superseding board raises to supersede item 5, picking as 5 does from the same options. */
const HEAD = 7;

/** The events that raise a question superseding item 5, picking as 5 does from the same options. */
const SUPERSEDING = decision({ response: PICK_ANY, supersedes: [5] });

/** A board as `BOARD` gives it, item 5 open, then a question raised that supersedes 5, its options letter for letter 5's. */
const SUPERSEDED_BOARD = fc
  .array(fc.record({ state: fc.constantFrom("open", "active", "closed"), owner: fc.constantFrom(AGENT, "user") }), {
    minLength: ITEM_COUNT,
    maxLength: ITEM_COUNT,
  })
  .map((raised) => fold(MODEL, [...boardEvents(raised.map((each, k) => (k === 4 ? { ...each, state: "open" as const } : each))), SUPERSEDING]));

/** A board whose items are all open, the tasks the user's, and item 7 a question superseding 5. */
const OPEN_SUPERSEDED_BOARD = fold(MODEL, [...boardEvents(Array.from({ length: ITEM_COUNT }, () => ({ state: "open", owner: "user" }))), SUPERSEDING]);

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
 * note, and the entry is no note, nor the user's words on a task; it's a
 * note on a question whose words ask none, which the question reads as an
 * answer; or it's an answer in words alone that are exactly a pick, which
 * the fold reads as the letters of a question with options.
 */
const unstatable = (entry: Written): boolean => {
  const words = ((said) => (said === undefined ? undefined : flat(said)))(wordsIn(entry));
  const note = "verb" in entry && entry.verb === "note";
  const noted = note || (!("verb" in entry) && kindOf(entry.item) === "task");
  const inWords = payloadOf(entry) !== undefined && payloadOf(entry)?.letters === undefined;
  const asks = words !== undefined && words.includes(GRAMMAR.question);
  const pick = words === undefined ? { words: "" } : answerOfWords(words);
  const picked = "letters" in pick && (responseOf(entry.item)?.options.length ?? 0) > 0;

  return words !== undefined && ((asks && !noted) || (note && kindOf(entry.item) === "question" && !asks) || (inWords && picked));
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

/** Whether an entry's event takes words, in an argument of its own or its payload's. */
const takesWords = (entry: Any): boolean =>
  Object.values((ruleOf(entry) as { args?: Readonly<Record<string, unknown>> } | undefined)?.args ?? {}).some((type) => type === "words" || type === "payload");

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
const newly = (board: Board, after: Board): readonly EventOf[] =>
  boardAccepted(after, acceptedCount(board)).map((accepted) => accepted.event);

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

  test("the user's words alone read back by the fold as the entry asked for, on each kind, pick-shaped words among them, a pick the question can't take written as nothing", () => {
    fc.assert(
      fc.property(fc.record({ item: ITEMS, words: fc.oneof(PICKED, PLAIN) }), ({ item, words }) => {
        const entry: Written = { item, by: "user", words };
        const written = withEvent("", entry, writingOn(OPEN_BOARD));

        expect(newly(OPEN_BOARD, projected(OPEN_BOARD, read(written))).map(decided)).toEqual(
          acceptedAlone(OPEN_BOARD, entry) ? [decided(tidy(entry))] : [],
        );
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

/**
 * An entry's reference as the writer writes it alone, with the item's
 * context where given, on a board of open items, or else of closed ones,
 * so a reopen is written too, or else of open ones and a superseding
 * question, so a press on that one is written; and what it reads as.
 */
const partOf = (entry: Written, context?: string): Part => {
  const text = [OPEN_BOARD, CLOSED_BOARD, OPEN_SUPERSEDED_BOARD]
    .map((board) => withEvent("", entry, writingOn(board, context)).trimEnd())
    .reduce((found, each) => (found === "" ? each : found), "");

  return { text, read: read(text) };
};

/** The parts of a line, those the writer writes none of left out. */
const partsOf = (entries: readonly Written[], context?: string): readonly Part[] =>
  entries.map((entry) => partOf(entry, context)).filter((part) => part.text !== "");

/** Prose after a line's references, which reads as no entry, so a reference before it may not be taken off its line. */
const TAIL = fc.constantFrom("b", "and more");

const LINE: fc.Arbitrary<Line> = fc.oneof(
  fc.record({ entries: fc.array(SHARED_ENTRY, { minLength: 1, maxLength: 3 }), separator: SEPARATOR, context: CONTEXT }).map(
    ({ entries, separator, context }) => ({ parts: partsOf(entries, context), separator }),
  ),
  fc.record({ entries: fc.array(SHARED_ENTRY, { minLength: 1, maxLength: 3 }), separator: SEPARATOR, tail: TAIL }).map(({ entries, separator, tail }) => ({
    pressed: [...partsOf(entries).map((part) => part.text), tail].join(separator),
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

/** A fence line, which opens a fenced code block or closes one, behind a list item's or a block quote's marks or not, or a line indented in a list item. */
const FENCE = fc.constantFrom("```", "~~~", "```ts", "- ```", "> ```", "1. ~~~", "  ```", "  x");

/** A draft with fence lines put in, so some of its references are in a code block, and one may be left open at its end. */
const PLAIN_FENCED = fc.tuple(DRAFT, fc.array(fc.tuple(fc.nat(), FENCE), { maxLength: 3 })).map(([draft, fences]) =>
  fences
    .reduce((rows, [at, fence]) => rows.toSpliced(at % (rows.length + 1), 0, fence), draft === "" ? [] : draft.replace(/\n$/u, "").split("\n"))
    .map((row) => `${row}\n`)
    .join(""),
);

/**
 * A draft that ends in a list item's block left open, then a line of
 * references that ends it, then one indented under the item: taking the
 * first of those out would put the second in the block, so the writer
 * can't, and takes the item's others off without it.
 */
const BLOCKED_DRAFT = fc.tuple(DRAFT, SHARED_ENTRY, SHARED_ENTRY).map(([draft, ending, indented]) =>
  [draft, "- ```\n  x\n", partOf(ending).text, "\n  ", partOf(indented).text, "\n"].join(""),
);

/** A list item's marker a person types before a line, a bullet or a number, indented or not. */
const MARKER = fc.constantFrom("- ", "* ", "+ ", "1. ", "2) ", "  - ");

/** A draft with list items' markers put before some of its lines, so a press meets references after them. */
const MARKED_DRAFT = fc.tuple(DRAFT, fc.array(fc.tuple(fc.nat(), MARKER), { minLength: 1, maxLength: 3 })).map(([draft, marks]) =>
  marks
    .reduce(
      (rows, [at, marker]) => (rows.length === 0 ? rows : rows.with(at % rows.length, `${marker}${rows[at % rows.length] ?? ""}`)),
      draft === "" ? [] : draft.replace(/\n$/u, "").split("\n"),
    )
    .map((row) => `${row}\n`)
    .join(""),
);

/** A fenced draft, plainly or with a line that can't be taken out after a list item's block, or a draft of lines behind list items' markers. */
const FENCED_DRAFT = fc.oneof({ weight: 3, arbitrary: PLAIN_FENCED }, BLOCKED_DRAFT, MARKED_DRAFT);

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
const NOTING = SHARED_ENTRY.filter((entry) => !moves(entry));

/**
 * A draft that ends in a list item's block left open, then a line of an
 * item's references that ends it and one of the same item's indented
 * under the list item, and a press of an entry that moves that item's
 * state: the press may replace both, and the first can't be taken out, as
 * taking it would put the second in the block.
 */
const BLOCKED_PRESS = fc
  .tuple(fc.oneof(DRAFT, fc.constant("")), MOVING, MOVING, MOVING)
  .map(([draft, ending, indented, press]): readonly [string, Written] => {
    const item = ending.item;
    const same = (entry: Written): Written => (item !== undefined && kindOf(entry.item) === kindOf(item) ? { ...entry, item } : entry);

    return [[draft, "- ```\n  x\n", partOf(ending).text, "\n  ", partOf(same(indented)).text, "\n"].join(""), same(press)];
  });

/**
 * A draft that ends in a reference of an item's that moves its state and
 * the item's reopen, in either order, and a press of an entry that moves
 * the same item's state: the press may replace the first, and a reopen
 * after it keeps it from taking the first one's place, while one before
 * it stays before the press.
 */
const REOPENED_PRESS = fc
  .tuple(fc.oneof(DRAFT, fc.constant("")), MOVING, MOVING, fc.boolean())
  .map(([draft, replaced, press, reopenFirst]): readonly [string, Written] => {
    const item = replaced.item;
    const same = item !== undefined && kindOf(press.item) === kindOf(item) ? { ...press, item } : press;
    const reopen = partOf({ verb: "reopen", item, by: "user" } as Written).text;
    const lines = reopenFirst ? [reopen, partOf(replaced).text] : [partOf(replaced).text, reopen];

    return [[draft, ...lines.map((line) => `${line}\n`)].join(""), same];
  });

/**
 * A draft that ends in two references of an item's that move its state,
 * the first with words, and a press of an entry with none that moves the
 * same item's state: the press may replace both, take the first off and
 * the second's place, and carry the first one's words.
 */
const WORDED_PRESS = fc
  .tuple(
    fc.oneof(DRAFT, fc.constant("")),
    MOVING.filter((entry) => wordsIn(entry) !== undefined),
    MOVING,
    MOVING.filter((entry) => wordsIn(entry) === undefined),
  )
  .map(([draft, worded, next, press]): readonly [string, Written] => {
    const item = worded.item;
    const same = (entry: Written): Written => (item !== undefined && kindOf(entry.item) === kindOf(item) ? { ...entry, item } : entry);

    return [[draft, partOf(worded).text, "\n", partOf(same(next)).text, "\n"].join(""), same(press)];
  });

/** A press of an entry that moves its item's state aimed at a fenced draft, at a line the writer can't take out, at a reference a reopen follows, or at two, the first with words. */
const MOVING_PRESS = fc.oneof({ weight: 3, arbitrary: aimed(FENCED_DRAFT, MOVING) }, BLOCKED_PRESS, REOPENED_PRESS, WORDED_PRESS);

/**
 * A press, the board it's made on, the draft, and the ordinals the fold
 * applies to the press's item: its own, and a question's it superseded
 * with the same options.
 */
type PressCase = Readonly<{ board: Board; draft: string; entry: Written; ordinals: readonly (number | undefined)[] }>;

/** A press on a board whose items are each in any state, its item its own ordinal alone. */
const onBoard = (presses: fc.Arbitrary<readonly [string, Written]>): fc.Arbitrary<PressCase> =>
  fc.tuple(BOARD, presses).map(([board, [draft, entry]]) => ({ board, draft, entry, ordinals: [entry.item] }));

/** A reference's words, a separator and prose: what a reference between them is typed in, so it can't be taken off its line, as the words before it would run on into the prose. */
const BETWEEN = fc
  .tuple(SHARED_ENTRY.filter((entry) => wordsIn(entry) !== undefined), SEPARATOR, TAIL)
  .filter(([worded]) => partOf(worded).text !== "")
  .map(([worded, separator, tail]) => (reference: string): string => [partOf(worded).text, reference, tail].join(separator));

/**
 * A draft that ends in a reference of an item's that moves its state and
 * has no words, typed between another reference's words and prose, once
 * or on two lines, after another of the item's that moves its state with
 * words or none; and a press of an entry that moves the same item's
 * state, with words or none: the press may take the place of the one
 * between words, carry the words of the one before, or meet two it can't
 * take off.
 */
const STUCK_PRESS = fc
  .tuple(
    fc.oneof(DRAFT, fc.constant("")),
    BETWEEN,
    MOVING.filter((entry) => wordsIn(entry) === undefined),
    fc.option(MOVING.filter((entry) => wordsIn(entry) !== undefined), { nil: undefined }),
    fc.boolean(),
    MOVING,
  )
  .filter(([, , replaced]) => partOf(replaced).text !== "")
  .map(([draft, between, replaced, before, twice, press]): readonly [string, Written] => {
    const item = replaced.item;
    const same = (entry: Written): Written => (item !== undefined && kindOf(entry.item) === kindOf(item) ? { ...entry, item } : entry);
    const line = between(partOf(replaced).text);
    const lines = [...(before === undefined ? [] : [partOf(same(before)).text]), line, ...(twice ? [line] : [])].filter((each) => each !== "");

    return [[draft, ...lines.map((each) => `${each}\n`)].join(""), same(press)];
  });

/** A press of an entry that moves a question's state. */
const MOVING_QUESTION = MOVING.filter((entry) => kindOf(entry.item) === "question");

/**
 * A draft that ends in a reference to item 5 that moves its state, alone
 * on its line or between another reference's words and prose, which the
 * fold applies to 7, superseding 5 with the same options, and a press on
 * 7 of an entry that moves its state: the press may replace it.
 */
const SUPERSEDED_PRESS: fc.Arbitrary<PressCase> = fc
  .tuple(SUPERSEDED_BOARD, fc.oneof(DRAFT, fc.constant("")), MOVING_QUESTION, MOVING_QUESTION, fc.option(BETWEEN, { nil: undefined }))
  .map(([board, draft, replaced, press, between]) => ({
    board,
    draft: [draft, ((reference) => (between === undefined ? reference : between(reference)))(partOf({ ...replaced, item: 5 }).text), "\n"].join(""),
    entry: { ...press, item: HEAD },
    ordinals: [5, HEAD],
  }));

/** Every press of an entry that moves its item's state the properties try: `MOVING_PRESS`'s, at a reference that can't be taken off its line, and on a superseding question. */
const PRESS_CASE: fc.Arbitrary<PressCase> = fc.oneof({ weight: 4, arbitrary: onBoard(MOVING_PRESS) }, onBoard(STUCK_PRESS), SUPERSEDED_PRESS);

/** The entries of a draft's item a press replaces: those on the ordinals the fold applies to it that move its state from a state the press's event fires from. */
const replacedIn = (draft: string, press: Written, ordinals: readonly (number | undefined)[] = [press.item]): readonly Written[] =>
  read(draft).filter((each) => ordinals.includes(each.item) && moves(each) && shareFrom(each, press));

/** A reference on a draft's line that reads as an entry, the line's row and body, and the entry. */
type Typed = Readonly<{ row: number; body: string; reference: Reference; entry: Written }>;

/** Each reference on a draft's lines that reads as an entry, in order. */
const typedIn = (draft: string): readonly Typed[] =>
  readLines(GRAMMAR, wordsOf(MODEL), draft).flatMap((line, row) =>
    ((entries) => line.references.flatMap((reference, k) => ((entry) => (entry === undefined ? [] : [{ row, body: line.body, reference, entry }]))(entries[k])))(
      entriesOfLine(MODEL, GRAMMAR, line),
    ),
  );

/**
 * Whether a typed reference's words on an item are a pick the fold reads
 * as letters: words alone, with neither letters nor a control's word, the
 * only words the fold reads as an answer, exactly a pick on a question
 * with options. A control's words, `5 withdraw: A`, are its own, never a pick.
 */
const isPickWords = (item: number | undefined, typed: Typed): boolean =>
  typed.reference.letters === undefined &&
  typed.reference.word === undefined &&
  kindOf(item) === "question" &&
  "letters" in answerReadingOf(responseOf(item))(typed.reference.words ?? "");

/** The words typed on references, but those the fold reads as a pick on an item. */
const ownWordsOf = (item: number | undefined, typed: readonly Typed[]): readonly string[] =>
  typed.flatMap((each) => (each.reference.words === undefined || isPickWords(item, each) ? [] : [each.reference.words]));

/** A draft with a line put in before row `at`, or at its end. */
const putIn = (draft: string, at: number, text: string): string =>
  ((rows) => [...rows.toSpliced(at, 0, text), ""].join("\n"))(draft === "" ? [] : draft.replace(/\n$/u, "").split("\n"));

/** The rows of a draft, each line a place a line may be put in before, and the draft's end. */
const placesIn = (draft: string): readonly number[] =>
  Array.from({ length: (draft === "" ? 0 : draft.replace(/\n$/u, "").split("\n").length) + 1 }, (_, n) => n);

/** Whether a draft with a line put in reads that line's entry, and every other as it did. */
const readsPut = (draft: string, put: string): boolean =>
  ((before, after) => after.length === before.length + 1 && after.some((_, n) => isDeepEqual(after.toSpliced(n, 1), before)))(read(draft), read(put));

/** A draft with a line put in at its end, or, where the draft doesn't read it there, at the latest place it does, every other line read as it was; at the end where none does. */
const putAtReadEnd = (draft: string, text: string): string =>
  ((places) =>
    ((at) => putIn(draft, at ?? places.length - 1, text))(places.toReversed().find((at) => readsPut(draft, putIn(draft, at, text)))))(placesIn(draft));

/** Whether a typed reference stands alone on its line: nothing before it but a list item's marker, and nothing after it but white space and the punctuation a command may end on. */
const isAloneOn = (typed: Typed): boolean =>
  typed.body.slice(markerEnd(GRAMMAR, typed.body), typed.reference.start).trim() === "" &&
  endsReference(GRAMMAR, typed.body, typed.reference.end, typed.body.length);

/**
 * What the fold makes of an item, stepping a draft's entries onto the
 * board, the press's own the one at `at`: whether it accepts that one as
 * the last event on the item that moves its state, not an equal one typed
 * before it; the item's state then; and how many entries it accepts on the
 * item that a press of `press` doesn't replace.
 */
type Settled = Readonly<{ own: boolean; state: string | undefined; others: number }>;

const settledOn = (board: Board, draft: string, press: Written, item: number | undefined, at: number): Settled => {
  const entries = read(draft);
  const after = projected(board, entries);
  const before = acceptedCount(projected(board, entries.slice(0, at)));
  const theirs = boardAccepted(after, acceptedCount(board)).filter((each) => each.item === item);

  return {
    own:
      acceptedCount(projected(board, entries.slice(0, at + 1))) > before &&
      boardAccepted(after).findLastIndex((each, n) => n >= acceptedCount(board) && each.item === item && moves(each.event)) === before,
    state: itemAt(after, item)?.state,
    others: theirs.filter((each) => !(moves(each.event) && shareFrom(each.event, press))).length,
  };
};

/** Whether the fold takes a press's reference, `text`, in a draft: its own entry as the item's last accepted event that moves its state, the item then in the state its event moves it to. */
const takes = (settled: Settled, text: string, entry: Written): boolean => text !== "" && settled.own && settled.state === ruleOf(entry)?.to;

/**
 * Where a press of an entry that moves its item's state may go, by the
 * test's own means: the draft with the references it replaces taken off
 * where they can be, as `strippedFor` takes them, those that stay, the
 * press's own reference written alone at the latest place the draft reads
 * it, and in place of the last that stays, with where the draft reads the
 * press's entry in each; and whether that one stays on a line it shares,
 * whether a reference of the item after it moves its state, whether the
 * press in its place reads as itself with every other reference as it
 * did, and whether the press, giving no words where its event takes some,
 * would carry words typed on the references it replaces.
 */
type Places = Readonly<{
  staying: readonly Typed[];
  atEnd: string;
  endAt: number;
  inPlace: string | undefined;
  placeAt: number;
  shared: boolean;
  later: boolean;
  fits: boolean;
  carried: boolean;
}>;

/** Whether a line's body, a reference off it, holds nothing but white space or the list item's marker it opened on as typed. */
const isBareOf = (typed: string, body: string): boolean =>
  body.trim() === "" || ((end) => end > 0 && body.trimEnd() === typed.slice(0, end).trimEnd())(markerEnd(GRAMMAR, typed));

/**
 * A line's body with a reference taken off it by the test's own splice,
 * the one way the node names: with the separator after it where there is
 * one, else the one before it, else alone.
 */
const bodyWithout = (body: string, reference: Reference): string => {
  const lead = body.slice(0, reference.start);
  const rest = body.slice(reference.end);
  const after = rest.trimStart();
  const before = lead.trimEnd();

  return (
    GRAMMAR.separators.includes(after.charAt(0))
      ? lead + after.slice(1).trimStart()
      : GRAMMAR.separators.includes(before.charAt(before.length - 1))
        ? before.slice(0, -1).trimEnd() + rest
        : lead + rest
  ).trimEnd();
};

/** What each reference on a line read alone reads as, by the parser; undefined for one that reads as none. */
const lineReadingOf = (body: string): readonly (Written | undefined)[] =>
  entriesOfLine(MODEL, GRAMMAR, { body, cr: "", references: referencesOfLine(GRAMMAR, wordsOf(MODEL), body) });

/** A line's take-off as it stands: its body, the draft-wide indices of the references taken, and those still to take, by their place among the line's references as they stand and their draft-wide index. */
type LineTake = Readonly<{ body: string; taken: readonly number[]; left: readonly Readonly<{ k: number; n: number }>[] }>;

/** One pass of a line's take-off, last first, each taken where every other reference on the line, read alone, then reads as it did. */
const linePass = (take: LineTake): LineTake =>
  take.left.toReversed().reduce<LineTake>(
    (sofar, each) => {
      const reference = referencesOfLine(GRAMMAR, wordsOf(MODEL), sofar.body)[each.k];
      const next = reference === undefined ? sofar.body : bodyWithout(sofar.body, reference);

      return reference !== undefined && isDeepEqual(lineReadingOf(next), lineReadingOf(sofar.body).toSpliced(each.k, 1))
        ? { body: next, taken: [...sofar.taken, each.n], left: sofar.left.map((later) => ({ ...later, k: later.k - 1 })) }
        : { ...sofar, left: [each, ...sofar.left] };
    },
    { ...take, left: [] },
  );

/** A line's take-off passed over again while a pass takes some and leaves some, as one taken may free another. */
const lineSettled = (take: LineTake): LineTake =>
  ((next) => (next.left.length === 0 || next.taken.length === take.taken.length ? next : lineSettled(next)))(linePass(take));

/** A reference a press replaces: as typed, and its index among the draft's. */
type Gone = Readonly<{ typed: Typed; n: number }>;

/**
 * One pass of taking references off a draft, as the node says: each
 * line's taken off as `lineSettled` takes them, a line left bare taken
 * out, or kept holding its marker where only that reads as it should,
 * and then the whole draft read; the draft and the indices taken where
 * every other reference reads as it did, else the row of the latest line
 * changed at or before the first that reads otherwise, to put back, or
 * undefined where none is.
 */
const passOver = (draft: string, gone: readonly Gone[]): Readonly<{ off: string; taken: ReadonlySet<number> } | { back: number | undefined }> => {
  const rows = draft.split("\n");
  const all = typedIn(draft);
  const local = rows.map((body, row) =>
    ((theirs) =>
      theirs.length === 0
        ? undefined
        : lineSettled({
            body,
            taken: [],
            left: theirs.map((each) => ({ k: referencesOfLine(GRAMMAR, wordsOf(MODEL), body).findIndex((one) => one.start === each.typed.reference.start), n: each.n })),
          }))(gone.filter((each) => each.typed.row === row)),
  );
  const taken = new Set(local.flatMap((take) => take?.taken ?? []));
  const changed = local.flatMap((take, row) => (take === undefined || take.taken.length === 0 ? [] : [row]));
  const assembled = (markers: boolean): string =>
    rows
      .flatMap((body, row) =>
        ((take) =>
          take === undefined || take.taken.length === 0 ? [body] : isBareOf(body, take.body) && !(markers && take.body.trim() !== "") ? [] : [take.body])(local[row]),
      )
      .join("\n");
  const left = all.filter((_, n) => !taken.has(n));
  const differsIn = (text: string): number | undefined =>
    ((got) => Array.from({ length: Math.max(got.length, left.length) }, (_, n) => n).find((n) => !isDeepEqual(got[n], left[n]?.entry)))(read(text));
  const out = assembled(false);
  const kept = assembled(true);
  const outDiffers = differsIn(out);
  const keptDiffers = outDiffers === undefined || kept === out ? outDiffers : differsIn(kept);
  const differs = outDiffers !== undefined && keptDiffers === undefined ? undefined : outDiffers;
  const upTo = differs === undefined ? undefined : (left[differs]?.row ?? rows.length);

  return differs === undefined
    ? { off: outDiffers === undefined ? out : kept, taken }
    : { back: changed.findLast((row) => upTo !== undefined && row <= upTo) };
};

/**
 * A draft with references taken off, as the node's rule takes those a
 * press replaces: line by line, then the draft read once, and where an
 * entry then reads otherwise, the latest line changed at or before it put
 * back, its references staying, and the rest taken off again; once that
 * settles, each line put back tried again alone.
 */
const takenOffAll = (draft: string, gone: readonly Gone[]): string => {
  const settle = (left: readonly Gone[], back: readonly number[]): Readonly<{ off: string; left: readonly Gone[]; back: readonly number[] }> =>
    ((pass) =>
      "off" in pass
        ? { off: pass.off, left, back }
        : pass.back === undefined
          ? { off: draft, left: [], back: [] }
          : settle(
              left.filter((each) => each.typed.row !== pass.back),
              [...back, pass.back],
            ))(passOver(draft, left));
  const settled = settle(gone, []);

  return settled.back.reduce<Readonly<{ off: string; left: readonly Gone[] }>>(
    (sofar, row) =>
      ((tried) => ((pass) => ("off" in pass ? { off: pass.off, left: tried } : sofar))(passOver(draft, tried)))([
        ...sofar.left,
        ...gone.filter((each) => each.typed.row === row),
      ]),
    settled,
  ).off;
};

/**
 * A draft with the references a press replaces taken off by where they
 * stand, as the node orders it: each line's last first, so where two
 * share a line and only one may go, the later goes, again while one taken
 * frees another; then a line put back whole where taking them off it
 * would change how another line reads, as `takenOffAll` takes them. The
 * test splices them off and reads the draft itself, never by the writer.
 */
const strippedFor = (pressCase: PressCase): string =>
  takenOffAll(
    pressCase.draft,
    typedIn(pressCase.draft)
      .map((typed, n) => ({ typed, n }))
      .filter(({ typed }) => pressCase.ordinals.includes(typed.entry.item) && moves(typed.entry) && shareFrom(typed.entry, pressCase.entry)),
  );

const placesFor = (pressCase: PressCase, text: string): Places => {
  const { draft, entry, ordinals } = pressCase;
  const stripped = strippedFor(pressCase);
  const typed = typedIn(stripped);
  const theirs = typed.filter((each) => ordinals.includes(each.entry.item));
  const at = theirs.findLastIndex((each) => moves(each.entry) && shareFrom(each.entry, entry));
  const stuck = theirs[at];
  const k = stuck === undefined ? -1 : typed.findIndex((each) => each.row === stuck.row && each.reference.start === stuck.reference.start);
  const rows = stripped.split("\n");
  const inPlace =
    stuck === undefined
      ? undefined
      : rows.with(stuck.row, ((row) => row.slice(0, stuck.reference.start) + text + row.slice(stuck.reference.end))(rows[stuck.row] ?? "")).join("\n");
  const atEnd = putAtReadEnd(stripped, text);

  return {
    staying: replacedTyped(stripped, entry, ordinals),
    atEnd,
    // The entry put in, the latest whose reading taken out leaves the stripped draft's.
    endAt: ((after) => after.findLastIndex((_, n) => isDeepEqual(after.toSpliced(n, 1), read(stripped))))(read(atEnd)),
    inPlace,
    placeAt: k,
    shared: stuck !== undefined && !isAloneOn(stuck),
    later: theirs.slice(at + 1).some((each) => moves(each.entry)),
    fits: inPlace !== undefined && k >= 0 && isDeepEqual(read(inPlace), read(stripped).with(k, read(text)[0] as Written)),
    carried:
      wordsIn(entry) === undefined &&
      takesWords(entry) &&
      ownWordsOf(entry.item, replacedTyped(draft, entry, ordinals)).length > 0,
  };
};

/**
 * Whether a press of an entry that moves its item's state may be refused:
 * the fold takes its reference neither at the draft's end, the references
 * it replaces taken back, nor in place of the last of them that stays, as
 * where another stays before it and closes the item first; or it may not
 * go there, as where a reference of the item after it moves its state,
 * where it reads otherwise there, as its words would run on into the
 * prose after a reference between words, where it would carry words there,
 * which would run on too, or where the fold there accepts fewer of the
 * item's other entries than at the end.
 */
const mayRefuse = (pressCase: PressCase, places: Places, text: string): boolean => {
  const { board, entry } = pressCase;
  const end = settledOn(board, places.atEnd, entry, entry.item, places.endAt);
  const there = places.inPlace === undefined ? undefined : settledOn(board, places.inPlace, entry, entry.item, places.placeAt);

  return (
    !takes(end, text, entry) &&
    (there === undefined || places.later || !places.fits || (places.shared && places.carried) || !takes(there, text, entry) || there.others < end.others)
  );
};

/** The references of a draft a press replaces, as typed: those on the ordinals the fold applies to its item that move its state from a state the press's event fires from. */
const replacedTyped = (draft: string, press: Written, ordinals: readonly (number | undefined)[]): readonly Typed[] =>
  typedIn(draft).filter((each) => ordinals.includes(each.entry.item) && moves(each.entry) && shareFrom(each.entry, press));

/** Whether the fold accepts a note put in a draft, the draft's other entries reading as they did: one more of the note's events accepted. */
const acceptsNoteIn = (board: Board, draft: string, put: string, note: Written): boolean => {
  const before = read(draft);
  const after = read(put);
  const count = (entries: readonly Written[]): number =>
    newly(board, projected(board, entries)).filter((each) => isDeepEqual(decided(each), decided(tidy(note)))).length;

  return (
    after.length === before.length + 1 &&
    after.some((each, n) => isSame(each, note) && isDeepEqual(after.toSpliced(n, 1), before)) &&
    count(after) === count(before) + 1
  );
};

/** Words that ask a question, which make the line a note. */
const ASKING = fc.constantFrom("why?", "how would B work?", "and C?");

/** A note on a question, written as a line that asks one, on the boards' questions or the question superseding 5. */
const ASKING_NOTE = fc
  .record({ item: fc.constantFrom(1, 3, 5, HEAD), words: ASKING })
  .map(({ item, words }): Written => ({ verb: "note", item, by: "user", args: { words } }));

/** A note's press, the board it's made on and the draft. */
type NoteCase = Readonly<{ board: Board; draft: string; entry: Written }>;

/**
 * A draft that ends in a reference to item 5 that moves its state, which
 * the fold applies to 7, superseding 5 with the same options, then lines
 * or none, and a note on 7 that asks a question: the note goes before 5's
 * line, where 5's answer closes 7.
 */
const HEAD_NOTE: fc.Arbitrary<NoteCase> = fc
  .tuple(SUPERSEDED_BOARD, fc.oneof(DRAFT, fc.constant("")), MOVING_QUESTION, fc.oneof(DRAFT, fc.constant("")), ASKING)
  .map(([board, before, replaced, after, words]) => ({
    board,
    draft: [before, partOf({ ...replaced, item: 5 }).text, "\n", after].join(""),
    entry: { verb: "note", item: HEAD, by: "user", args: { words } },
  }));

/**
 * A draft on a board with 7 superseding 5 that holds a line of 7's, then a
 * reopen of 5, then an answer to 5 on the reopen's line or a later one, with
 * lines or none around them, and a note on 5 that asks a question: the
 * fold applies the note to 7 before the reopen and to 5 after it, and takes
 * it before the answer's line, the latest place it does where the lines
 * around leave the board as it is.
 */
const REOPEN_NOTE: fc.Arbitrary<NoteCase> = fc
  .tuple(SUPERSEDED_BOARD, fc.oneof(DRAFT, fc.constant("")), ASKING, fc.oneof(DRAFT, fc.constant("")), fc.boolean(), fc.oneof(DRAFT, fc.constant("")), ASKING)
  .map(([board, before, theirs, between, sameLine, after, words]) => {
    const reopen = partOf({ verb: "reopen", item: 5, by: "user" }).text;
    const answer = partOf({ verb: "resolve", item: 5, by: "user", args: { outcome: "answered", payload: { letters: ["A"] } } }).text;

    return {
      board,
      draft: [before, partOf({ verb: "note", item: HEAD, by: "user", args: { words: theirs } }).text, "\n", sameLine ? `${reopen}, ${answer}\n` : `${reopen}\n${between}${answer}\n`, after].join(""),
      entry: { verb: "note", item: 5, by: "user", args: { words } },
    };
  });

/** Every note's press the properties try: shared words or words that ask a question, on a board of each state or one with 7 superseding 5, on 7 with an answer to 5 in the draft, and on 5 with a reopen of 5 in the draft. */
const NOTE_CASE: fc.Arbitrary<NoteCase> = fc.oneof(
  { weight: 3, arbitrary: fc.tuple(fc.oneof(BOARD, SUPERSEDED_BOARD), aimed(FENCED_DRAFT, fc.oneof(NOTING, ASKING_NOTE))).map(([board, [draft, entry]]) => ({ board, draft, entry })) },
  HEAD_NOTE,
  REOPEN_NOTE,
);

/** What a reference is taken back by, as the fold decides it: what it does, an answer's letters, and the words of one with no letters and no control's word, a note or an answer in words. */
const backKeyOf = (entry: Written): unknown => {
  const event = decided(tidy(entry));
  const payload = event.args?.["payload"] as Payload | undefined;
  const words = (event.args?.["words"] as string | undefined) ?? payload?.words;
  const inWords = event.verb === "note" || (event.verb === "resolve" && event.args?.["outcome"] === "answered");

  return { action: actionOf(entry), ...(payload?.letters !== undefined ? { letters: payload.letters } : inWords ? { words } : {}) };
};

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
              ? { action: last === undefined ? undefined : actionOf(last), state: itemAt(after, entry.item)?.state }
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
        const words = (each: Decided): string | undefined =>
          (each.args?.["words"] as string | undefined) ?? (each.args?.["payload"] as Payload | undefined)?.words;
        const knownLetters = (of: Decided): boolean =>
          (letters(press) === undefined ? [undefined, ...replaced.map(letters)] : [letters(press)]).some((one) => isDeepEqual(one, letters(of)));
        // Words the press gives, or none, or else words made of those typed on
        // the references it replaced alone, parted by separators or spaces.
        const knownWords = (of: Decided): boolean =>
          ((said) =>
            words(press) !== undefined
              ? said === words(press)
              : said === undefined ||
                replaced
                  .flatMap((each) => words(each) ?? [])
                  .toSorted((a, b) => b.length - a.length)
                  .reduce((left, typed) => left.split(typed).join(""), said)
                  .replace(/[\s,;/]/gu, "") === "")(words(of));

        expect(last === undefined ? true : knownLetters(decided(last)) && knownWords(decided(last))).toBe(true);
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

  test("of an entry that moves the item's state is refused only where the fold takes its reference neither on a line of its own at the end, or the latest place the draft reads it, the references it replaces taken back, nor in place of the last of them that stays, where it may go there", () => {
    fc.assert(
      fc.property(PRESS_CASE, (pressCase) => {
        const result = pressed(pressCase.draft, pressCase.entry, writingOn(pressCase.board));
        const text = partOf(pressCase.entry).text;

        expect(!("refused" in result) || mayRefuse(pressCase, placesFor(pressCase, text), text)).toBe(true);
      }),
      { numRuns: 600 },
    );
  });

  test("of an entry that moves the item's state reaches each place and each refusal the in-place rule turns on, a reference after a list item's marker among them", () => {
    const cases = fc.sample(fc.oneof(PRESS_CASE, onBoard(aimed(MARKED_DRAFT, MOVING))), SAMPLE).map((each) => ({
      ...each,
      result: pressed(each.draft, each.entry, writingOn(each.board)),
      places: placesFor(each, partOf(each.entry).text),
    }));
    const lastOf = (draft: string, item: number | undefined): Typed | undefined =>
      typedIn(draft)
        .filter((each) => each.entry.item === item && moves(each.entry))
        .at(-1);
    const sharedPress = (result: Pressed, entry: Written): boolean =>
      "draft" in result && ((last) => last !== undefined && !isAloneOn(last) && isDeepEqual(actionOf(last.entry), actionOf(tidy(entry))))(lastOf(result.draft, entry.item));
    const reached = {
      rewritten: cases.some(({ entry, result }) => sharedPress(result, entry)),
      wordsRunOn: cases.some(({ result, places }) => "refused" in result && places.staying.length === 1 && places.shared && !places.fits),
      carriedRunOn: cases.some(({ result, places }) => "refused" in result && places.staying.length === 1 && places.shared && places.fits && places.carried),
      twoStay: cases.some(({ result, places }) => "refused" in result && places.staying.length > 1),
      writtenAfter: cases.some(
        ({ entry, ordinals, result }) =>
          "draft" in result &&
          ((theirs) => theirs.length > 1 && theirs.at(-1) !== undefined && isAloneOn(theirs.at(-1) as Typed) && theirs.slice(0, -1).some((each) => !isAloneOn(each)))(
            replacedTyped(result.draft, entry, ordinals),
          ),
      ),
      superseding: cases.some(
        ({ draft, entry, ordinals, result }) =>
          "draft" in result &&
          entry.item === HEAD &&
          replacedIn(draft, entry, ordinals).some((each) => each.item !== HEAD) &&
          replacedIn(result.draft, entry, ordinals).every((each) => each.item === HEAD),
      ),
      supersededInPlace: cases.some(({ entry, result }) => entry.item === HEAD && sharedPress(result, entry)),
      // The press written in place of a reference after a list item's marker, the marker kept.
      markerKept: cases.some(
        ({ entry, result }) =>
          "draft" in result &&
          ((last) => last !== undefined && markerEnd(GRAMMAR, last.body) > 0 && isAloneOn(last) && isDeepEqual(actionOf(last.entry), actionOf(tidy(entry))))(
            lastOf(result.draft, entry.item),
          ),
      ),
    };

    expect(reached).toEqual({
      rewritten: true,
      wordsRunOn: true,
      carriedRunOn: true,
      twoStay: true,
      writtenAfter: true,
      superseding: true,
      supersededInPlace: true,
      markerKept: true,
    });
  });

  test("of a note goes at the latest place the fold accepts it and the draft reads it, the end or before a line, and is refused only where there is none", () => {
    fc.assert(
      fc.property(NOTE_CASE, ({ board, draft, entry }) => {
        const result = pressed(draft, entry, writingOn(board));
        const text = partOf(entry).text;
        const places = placesIn(draft);
        const latest = places.findLast((at) => text !== "" && acceptsNoteIn(board, draft, putIn(draft, at, text), entry));

        expect("draft" in result ? result.draft : undefined).toBe(latest === undefined ? undefined : putIn(draft, latest, text));
      }),
      { numRuns: 600 },
    );
  });

  test("of an entry that moves the item's state may be refused where the words it carries from a control's reference would run on into prose, a control's words being no pick", () => {
    // The agent's tasks open, and 7 superseding 5: `5 withdraw: A` comes off, `5.A` can't, as `2 done`'s words would run on into `b`, and the
    // press in its place carries the withdraw's words, `A`, which run on there; at the end 7 is closed by `5.A`.
    const board = fold(MODEL, [...boardEvents(Array.from({ length: ITEM_COUNT }, () => ({ state: "open", owner: AGENT }))), SUPERSEDING]);
    const pressCase: PressCase = { board, draft: "5 withdraw: A\n2 done: A, 5.A, b\n", entry: { verb: "withdraw", item: HEAD, by: "user" }, ordinals: [5, HEAD] };
    const text = partOf(pressCase.entry).text;

    expect([pressed(pressCase.draft, pressCase.entry, writingOn(board)), mayRefuse(pressCase, placesFor(pressCase, text), text)]).toEqual([
      { refused: "unaccepted" },
      true,
    ]);
  });

  test("of an entry that moves the item's state, where two it replaces share a line and one alone can go, takes the later off first: refused where the earlier closes the item, written at the end where the later would", () => {
    // 7 superseding 5: of `5.A` and `5 to agent`, one must stay, as with both off 1's words would run on into `b`. Taken off
    // last first, the later goes. Where `5.A` stays, `7: keep` can't take its place, its words running on into `b` too, and at
    // the end `5.A` closes 7 first, a second `5.A` below or not; where `5 to agent` stays, `7: keep` goes at the end.
    const cases = [
      { draft: "1: keep, 5.A, 5 to agent, b\n5: keep\n", result: { refused: "unaccepted" }, refusable: true },
      { draft: "1: keep, 5.A, 5 to agent, b\n5.A\n", result: { refused: "unaccepted" }, refusable: true },
      { draft: "1: keep, 5 to agent, 5.A, b\n5: keep\n", result: { draft: "1: keep, 5 to agent, b\n7: keep\n" }, refusable: false },
    ];
    const judged = cases.map(({ draft }) => {
      const pressCase: PressCase = { board: OPEN_SUPERSEDED_BOARD, draft, entry: { item: HEAD, by: "user", words: " keep " }, ordinals: [5, HEAD] };
      const text = partOf(pressCase.entry).text;

      return { draft, result: pressed(draft, pressCase.entry, writingOn(pressCase.board)), refusable: mayRefuse(pressCase, placesFor(pressCase, text), text) };
    });

    expect(judged).toEqual(cases);
  });

  test("of an entry that moves the item's state may be refused where a line of those it replaces is put back whole, as taking them all off would change how another line reads", () => {
    // `5.A, 5 to agent` ends the list item's block a fence opened; with both off, the line goes and the fence under it closes
    // that block, so `1 done` would read. The line is put back, both staying; `5.B` in place of `5 to agent` and at the end
    // alike come after `5.A`, which closes 5 first.
    const pressCase: PressCase = {
      board: OPEN_BOARD,
      draft: "- ```\n5.A, 5 to agent\n  ```\n1 done\n",
      entry: { verb: "resolve", item: 5, by: "user", args: { outcome: "answered", payload: { letters: ["B"] } } },
      ordinals: [5],
    };
    const text = partOf(pressCase.entry).text;

    expect([pressed(pressCase.draft, pressCase.entry, writingOn(pressCase.board)), mayRefuse(pressCase, placesFor(pressCase, text), text)]).toEqual([
      { refused: "unaccepted" },
      true,
    ]);
  });

  test("of an entry that moves the item's state, whose event takes words and that gives none, keeps the words typed on the references it replaces", () => {
    fc.assert(
      fc.property(BOARD, MOVING_PRESS.filter(([, entry]) => wordsIn(entry) === undefined && takesWords(entry)), (board, [draft, entry]) => {
        const result = pressed(draft, entry, writingOn(board));
        const typed = ownWordsOf(
          entry.item,
          typedIn(draft).filter((each) => each.entry.item === entry.item && moves(each.entry) && shareFrom(each.entry, entry)),
        );

        expect("draft" in result ? typed.filter((words) => !result.draft.includes(words)) : []).toEqual([]);
      }),
      { numRuns: 600 },
    );
  });

  test("of an entry that moves the item's state, with no context of its own, keeps a context typed on the references it replaces", () => {
    fc.assert(
      fc.property(BOARD, MOVING_PRESS, (board, [draft, entry]) => {
        const result = pressed(draft, entry, writingOn(board));
        const contexts = typedIn(draft)
          .filter((each) => each.entry.item === entry.item && moves(each.entry) && shareFrom(each.entry, entry))
          .flatMap((each) => each.reference.context ?? []);

        expect("draft" in result && contexts.length > 0 ? contexts.some((context) => result.draft.includes(`(${context})`)) : true).toBe(true);
      }),
      { numRuns: 600 },
    );
  });

  test("reaches a note on a question written as a line that asks one, one on a superseded question's head put before a line of the question's, one on the question after a reopen of it, one before a reopen past a line of the head's, and a press of an answer its open question can't take refused, the fold refusing it alone as option and as picks", () => {
    const notes = fc.sample(NOTE_CASE, SAMPLE).map(({ board, draft, entry }) => ({ board, draft, entry, result: pressed(draft, entry, writingOn(board)) }));
    // The place a written note went in its draft, before a row or at the end.
    const placeOf = (draft: string, entry: Written, result: Pressed): number | undefined =>
      "draft" in result ? placesIn(draft).findLast((at) => putIn(draft, at, partOf(entry).text) === result.draft) : undefined;
    const reopens = (draft: string, item: number): readonly number[] =>
      typedIn(draft).flatMap((each) => (each.entry.item === item && decided(tidy(each.entry)).verb === "reopen" ? [each.row] : []));
    // A note on 5 put before a row, not at the end, after a row that reopens 5, so the fold applies it to 5, not 7.
    const afterReopen = notes.some(({ draft, entry, result }) =>
      ((at) => entry.item === 5 && at !== undefined && at < placesIn(draft).length - 1 && reopens(draft, 5).some((row) => row < at))(placeOf(draft, entry, result)),
    );
    // A note on 5 put before a row that reopens 5, past a row of 7's that the fold, applying the note to 7 there too, also takes it before:
    // a writer that chose a line of the item the note lands on would put it before the row of 7's.
    const beforeReopen = notes.some(({ board, draft, entry, result }) =>
      ((at) =>
        entry.item === 5 &&
        at !== undefined &&
        reopens(draft, 5).includes(at) &&
        typedIn(draft).some((each) => each.row < at && each.entry.item === HEAD && acceptsNoteIn(board, draft, putIn(draft, each.row, partOf(entry).text), entry)))(
        placeOf(draft, entry, result),
      ),
    );
    const asks = (entry: Written): boolean => (wordsIn(entry) ?? "").includes(GRAMMAR.question);
    // The note's line in the draft written, then a line of 5's references, which the fold applies to 7.
    const headBefore = notes.some(
      ({ draft, entry, result }) =>
        "draft" in result &&
        entry.item === HEAD &&
        ((rows) => rows.some((row) => typedIn(result.draft).some((each) => each.row === row + 1 && each.entry.item === 5) && typedIn(result.draft).some((each) => each.row === row && each.entry.item === HEAD)))(
          placesIn(result.draft),
        ) &&
        typedIn(draft).some((each) => each.entry.item === 5),
    );
    const answers = fc.sample(fc.tuple(FENCED_DRAFT, QUESTION_ITEMS, LETTERS), SAMPLE).map(([draft, item, letters]) => {
      const entry: Written = { verb: "resolve", item, by: "user", args: { outcome: "answered", payload: { letters: [...new Set(letters)] } } };
      const alone = projected(OPEN_BOARD, [entry]);

      return {
        reason: boardRefused(alone, refusedCount(OPEN_BOARD)).at(-1)?.reason,
        result: pressed(draft, entry, writingOn(OPEN_BOARD)),
      };
    });
    const refusedFor = (reason: string): boolean => answers.some((each) => each.reason === reason && "refused" in each.result);

    expect({
      onQuestion: notes.some(({ entry, result }) => "draft" in result && kindOf(entry.item) === "question" && entry.item !== HEAD && asks(entry)),
      headBefore,
      afterReopen,
      beforeReopen,
      option: refusedFor("option"),
      picks: refusedFor("picks"),
      neverWritten: answers.filter((each) => each.reason !== undefined && "draft" in each.result),
    }).toEqual({ onQuestion: true, headBefore: true, afterReopen: true, beforeReopen: true, option: true, picks: true, neverWritten: [] });
  });

  test("reaches each of its refusals but unplaced, which no place it writes at reaches, and the cases the properties turn on", () => {
    const cases = fc
      .sample(fc.tuple(BOARD, fc.oneof({ weight: 3, arbitrary: aimed(FENCED_DRAFT) }, BLOCKED_PRESS, REOPENED_PRESS, WORDED_PRESS)), SAMPLE)
      .map(([board, [draft, entry]]) => ({
        board,
        draft,
        entry,
        result: pressed(draft, entry, writingOn(board)),
      }));
    const reasons = cases.map(({ result }) => ("draft" in result ? "written" : result.refused));
    const answers = (each: Written): boolean => ((event) => event.verb === "resolve" && event.args?.["outcome"] === "answered")(decided(tidy(each)));
    const isReopen = (each: Written): boolean => decided(tidy(each)).verb === "reopen";
    // A press of an answer on a draft where the item's reopen stands before
    // an answer to it, which the press replaces and the reopen stays before.
    const reopenBefore = cases.some(
      ({ draft, entry, result }) =>
        "draft" in result &&
        answers(entry) &&
        ((theirs) => theirs.some((each, n) => isReopen(each) && theirs.slice(n + 1).some(answers)))(read(draft).filter((each) => each.item === entry.item)),
    );
    // A press, not a reopen, written on an item the board holds closed.
    const writtenOnClosed = cases.some(
      ({ board, entry, result }) => "draft" in result && !isReopen(entry) && itemAt(board, entry.item)?.state === "closed",
    );
    // A reference a list item's or a block quote's fenced code block holds,
    // which the line would read as were it not in the block.
    const contained = cases.some(({ draft }) =>
      ((lines) =>
        lines.some(
          (line, row) =>
            line.references.length === 0 &&
            referencesOfLine(GRAMMAR, wordsOf(MODEL), line.body).length > 0 &&
            lines.slice(0, row).some((before) => /^(?:- |> |1\. )(?:```|~~~)/u.test(before.body)),
        ))(readLines(GRAMMAR, wordsOf(MODEL), draft)),
    );
    // Words typed on a reference the press replaces and took off, not the
    // last one, whose line it may take, carried onto the one it wrote.
    const carried = cases.some(
      ({ draft, entry, result }) =>
        "draft" in result &&
        moves(entry) &&
        wordsIn(entry) === undefined &&
        ((replaced) =>
          ownWordsOf(entry.item, replaced.slice(0, -1)).some((words) =>
            ((last) => last !== undefined && (wordsIn(last) ?? "").includes(words))(
              read(result.draft)
                .filter((each) => each.item === entry.item && moves(each))
                .at(-1),
            ),
          ))(typedIn(draft).filter((each) => each.entry.item === entry.item && moves(each.entry) && shareFrom(each.entry, entry))),
    );
    // A reference the press replaces, then the item's reopen after it.
    const replacedThenReopen = cases.some(
      ({ draft, entry, result }) =>
        "draft" in result &&
        moves(entry) &&
        ((theirs) => theirs.some((each, n) => moves(each) && shareFrom(each, entry) && theirs.slice(n + 1).some(isReopen)))(
          read(draft).filter((each) => each.item === entry.item),
        ),
    );
    const leftAlone = cases.some(
      ({ entry, result }) =>
        "draft" in result &&
        moves(entry) &&
        ((theirs) =>
          theirs
            .slice(0, -1)
            .some(
              (each) =>
                shareFrom(each.entry, entry) &&
                each.body.slice(0, each.reference.start).trim() === "" &&
                each.body.slice(each.reference.end).trim() === "",
            ))(typedIn(result.draft).filter((each) => each.entry.item === entry.item && moves(each.entry))),
    );

    expect([...new Set(reasons)].toSorted()).toEqual(["unaccepted", "unstated", "written"]);
    expect({ reopenBefore, writtenOnClosed, contained, carried, leftAlone, replacedThenReopen }).toEqual({
      reopenBefore: true,
      writtenOnClosed: true,
      contained: true,
      carried: true,
      leftAlone: true,
      replacedThenReopen: true,
    });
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

  /**
   * A board, a draft whose answer to a question has the words a withdraw
   * on the same question has, beside an answer with none, in any order,
   * and the withdraw with those words: `5.A`, `5.C: B`, `5 withdraw: B`.
   */
  const COPIED_WORDS = fc
    .tuple(BOARD, QUESTION_ITEMS, PLAIN)
    .chain(([board, item, words]) =>
      fc
        .tuple(
          fc.constantFrom(...(responseOf(item)?.options ?? []).map((option) => option.letter)),
          fc.constantFrom(...(responseOf(item)?.options ?? []).map((option) => option.letter)),
        )
        .chain(([bare, worded]) =>
          fc.shuffledSubarray([`${item}.${bare}`, `${item}.${worded}: ${words}`, `${item} withdraw: ${words}`], { minLength: 3 }).map(
            (lines): readonly [Board, string, Written] => [
              board,
              lines.map((line) => `${line}\n`).join(""),
              { verb: "withdraw", item, by: "user", args: { words } },
            ],
          ),
        ),
    );

  /** The cases the words' take-back is held to: any draft of references, and an answer's words copied onto a withdraw. */
  const WORDS_TAKEN = fc.oneof({ weight: 3, arbitrary: taken(REFERENCE_DRAFT) }, { weight: 1, arbitrary: COPIED_WORDS });

  test("the words' take-back cases reach a withdraw whose words an answer on the same item has", () => {
    const copied = fc.sample(WORDS_TAKEN, SAMPLE).some(
      ([, draft, entry]) =>
        "verb" in entry &&
        entry.verb === "withdraw" &&
        read(draft).some(
          (each) =>
            each.item === entry.item &&
            "verb" in each &&
            each.verb === "resolve" &&
            (each.args?.["payload"] as Payload | undefined)?.words === wordsIn(entry) &&
            (each.args?.["payload"] as Payload | undefined)?.letters !== undefined,
        ),
    );

    expect(copied).toBe(true);
  });

  /** Each reference of `draft` that reads as an entry `matches` takes, by the test's own reading of each line: its row, and its text there. */
  const readingAs = (draft: string, matches: (each: Written) => boolean): readonly Kept[] =>
    readLines(GRAMMAR, wordsOf(MODEL), draft).flatMap((line, row) =>
      entriesOfLine(MODEL, GRAMMAR, line).flatMap((each, n): readonly Kept[] => {
        const reference = line.references[n];

        return each !== undefined && reference !== undefined && matches(each) ? [{ row, text: line.body.slice(reference.start, reference.end) }] : [];
      }),
    );

  test("the take-back's cases reach a reference it can't take off, which it names kept", () => {
    const reached = fc.sample(taken(FENCED_DRAFT), SAMPLE).some(([board, draft, entry]) => withoutEvent(draft, entry, writingOn(board)).kept.length > 0);

    expect(reached).toBe(true);
  });

  test("takes out only references that read as the entry, so the board is as with those entries never queued, or leaves the draft as it is", () => {
    fc.assert(
      fc.property(taken(FENCED_DRAFT), ([board, draft, entry]) => {
        const matches = (each: Written): boolean => each.item === entry.item && isDeepEqual(backKeyOf(each), backKeyOf(entry));
        const before = read(draft);
        const { draft: result, kept } = withoutEvent(draft, entry, writingOn(board));
        const after = read(result);
        const gone = before.filter(matches).length - after.filter(matches).length;

        expect({
          others: isDeepEqual(
            after.filter((each) => !matches(each)),
            before.filter((each) => !matches(each)),
          ),
          gone: gone >= 0,
          unchanged: (result === draft) === (gone === 0),
          board:
            after.some(matches) ||
            isDeepEqual(boardItems(projected(board, after)), boardItems(projected(board, before.filter((each) => !matches(each))))),
          kept,
        }).toEqual({ others: true, gone: true, unchanged: true, board: true, kept: readingAs(result, matches) });
      }),
      { numRuns: 400 },
    );
  });

  test("takes back what withEvent wrote for the same entry, the words it kept or carried with it, so the fold accepts it no more", () => {
    fc.assert(
      fc.property(OPEN_OR_ANY, aimed(REFERENCE_DRAFT, MOVING), (board, [draft, entry]) => {
        const result = pressed(draft, entry, writingOn(board));
        const wrote =
          "draft" in result
            ? newly(board, projected(board, read(result.draft)))
                .filter((each) => each.item === entry.item && moves(each))
                .at(-1)
            : undefined;
        const taken = "draft" in result ? read(withoutEvent(result.draft, entry, writingOn(board)).draft) : [];

        expect({
          left: taken.filter((each) => each.item === entry.item && isDeepEqual(backKeyOf(each), backKeyOf(entry))),
          accepted: wrote === undefined ? false : newly(board, projected(board, taken)).some((each) => isDeepEqual(decided(each), decided(wrote))),
        }).toEqual({ left: [], accepted: false });
      }),
      { numRuns: 400 },
    );
  });

  test("of an answer's words leaves the letters the fold reads on the item as before, and the entry's words on none of its references", () => {
    fc.assert(
      fc.property(WORDS_TAKEN, ([board, draft, entry]) => {
        const lettersIn = (each: Written): unknown => (decided(tidy(each)).args?.["payload"] as Payload | undefined)?.letters;
        const words = wordsIn(decided(tidy(entry)) as Written);
        const letters = lettersIn(entry);
        // The fold's answer is held to lack the entry's words only where the
        // entry is an answer. Excluded: an entry that isn't, whose words an
        // answer on the item also has, as a withdraw `5 withdraw: B` beside
        // `5.A: B`. `withoutWords` takes the words off the withdraw alone,
        // and the fold's answer keeps `B`, typed on the answer, the answer's
        // own words and no reference doing what the entry does; pinned by
        // "takes a withdraw's words off the withdraw alone, …" in
        // `draft-references.test.ts`.
        const answers = ((event) => event.verb === "resolve" && event.args?.["outcome"] === "answered")(decided(tidy(entry)));
        const result = withoutWords(draft, entry, writingOn(board));
        const theirs = (entries: readonly Written[]): readonly Written[] => entries.filter((each) => each.item === entry.item);
        const lettersOf = (entries: readonly Written[]): readonly unknown[] => theirs(entries).flatMap((each) => lettersIn(each) ?? []);
        const answerOf = (entries: readonly Written[]): Payload | undefined =>
          itemAt(projected(board, entries), entry.item)?.resolution?.payload as Payload | undefined;
        const before = read(draft);
        const after = read(result);
        const lost = theirs(before).length - theirs(after).length;
        const is = answerOf(after);
        const was = answerOf(before);
        // Every entry on the item but those the take-back may touch, doing
        // what the entry does with its words or none, and its letters where
        // it gives some, stays as the fold decides it: the pinned case's
        // `5.A: B`, and `5.C: B` beside `5.A` and `5 withdraw: B`, among them.
        const touched = (each: Written): boolean =>
          isDeepEqual(actionOf(each), actionOf(entry)) &&
          ((said) => said === words || said === undefined)(wordsIn(decided(tidy(each)) as Written)) &&
          (letters === undefined || isDeepEqual(lettersIn(each), letters));
        const othersOf = (entries: readonly Written[]): readonly unknown[] =>
          theirs(entries)
            .filter((each) => !touched(each))
            .map((each) => decided(tidy(each)));

        expect({
          letters: isDeepEqual(lettersOf(after), lettersOf(before)),
          words:
            words === undefined ||
            !theirs(after).some(
              (each) =>
                isDeepEqual(actionOf(each), actionOf(entry)) &&
                wordsIn(decided(tidy(each)) as Written) === words &&
                (letters === undefined || isDeepEqual(lettersIn(each), letters)),
            ),
          answer:
            lost > 0 ||
            (typeof is === "object" && typeof was === "object"
              ? isDeepEqual(is.letters, was.letters) &&
                (words === undefined || !answers || is.words !== words || (letters !== undefined && !isDeepEqual(is.letters, letters)))
              : isDeepEqual(is, was)),
          others: isDeepEqual(othersOf(after), othersOf(before)),
        }).toEqual({ letters: true, words: true, answer: true, others: true });
      }),
      { numRuns: 400 },
    );
  });

  test("on a draft of references alone takes back every reference that reads as the entry", () => {
    fc.assert(
      fc.property(taken(REFERENCE_DRAFT), ([board, draft, entry]) => {
        const matches = (each: Written): boolean => each.item === entry.item && isDeepEqual(backKeyOf(each), backKeyOf(entry));
        const result = withoutEvent(draft, entry, writingOn(board));

        expect({ left: read(result.draft).filter(matches).length, unchanged: result.draft === draft, kept: result.kept }).toEqual({
          left: 0,
          unchanged: !read(draft).some(matches),
          kept: [],
        });
      }),
      { numRuns: 400 },
    );
  });
});

describe("a take-back reaching every answer of an item, judged by the fold", () => {
  /** The letters a question offers. */
  const lettersOf = (item: number): readonly string[] => (responseOf(item)?.options ?? []).map((option) => option.letter);

  /**
   * What a take-back is aimed at: the board, the item the pane draws and
   * passes, the ordinals the answers the fold applies to it are written
   * to, the letters they pick among, and which of the three it is: a
   * question, a task, whose kind takes no answer, or a question that
   * superseded another, whose answers the fold applies to it.
   */
  type Target = Readonly<{ board: Board; item: number; ordinals: readonly number[]; letters: readonly string[]; shape: string }>;

  const TARGET: fc.Arbitrary<Target> = fc.oneof(
    {
      weight: 4,
      arbitrary: fc.tuple(BOARD, QUESTION_ITEMS).map(([board, item]) => ({ board, item, ordinals: [item], letters: lettersOf(item), shape: "question" })),
    },
    {
      weight: 1,
      arbitrary: fc.tuple(BOARD, fc.constantFrom(2, 4, 6)).map(([board, item]) => ({ board, item, ordinals: [item], letters: lettersOf(5), shape: "task" })),
    },
    { weight: 2, arbitrary: SUPERSEDED_BOARD.map((board) => ({ board, item: HEAD, ordinals: [5, HEAD], letters: lettersOf(5), shape: "superseded" })) },
  );

  /** A piece of a draft, with the shapes it holds, for the reach test. */
  type Shaped = Readonly<{ text: string; shapes: readonly string[] }>;

  /** Plain words, or untidy: runs of spaces and tabs round and among them. */
  const SAID: fc.Arbitrary<Shaped> = fc.oneof(
    PLAIN.map((text) => ({ text, shapes: [] })),
    fc.tuple(PLAIN, PLAIN, fc.constantFrom("  ", "\t", " \t ")).map(([a, b, gap]) => ({ text: `${a}${gap}${b}${gap}`, shapes: ["untidy"] })),
  );

  /** A reference's context, or none. */
  const CONTEXTS = fc.option(fc.constantFrom("Which loader", "Rotate the key → today"), { nil: undefined });

  const contextText = (context: string | undefined): string => (context === undefined ? "" : ` (${context})`);
  const contextShapes = (context: string | undefined): readonly string[] => (context === undefined ? [] : ["context"]);

  /**
   * A reference to `ordinal`: a pick as the writer writes it, or spelled
   * otherwise, out of order or a letter twice, with a context or without,
   * with words or without; an answer in words alone, a letter or several
   * or words; and a note.
   */
  const referenceFor = (ordinal: number, letters: readonly string[]): fc.Arbitrary<Shaped> => {
    const pick = fc.subarray([...letters], { minLength: 1 });
    const spelled = fc
      .tuple(fc.array(fc.constantFrom(...letters), { minLength: 2, maxLength: 3 }), fc.boolean())
      .map(([picked, braced]) => (braced ? `{${picked.join(",")}}` : picked.join(",")));
    const inWords = fc.oneof(
      SAID,
      fc.constantFrom(...letters).map((text) => ({ text, shapes: ["wordsPick"] })),
      fc.subarray([...letters], { minLength: 2 }).map((picked) => ({ text: picked.join(", "), shapes: ["wordsPick", "wordsPicks"] })),
    );

    return fc.oneof(
      fc.tuple(pick, CONTEXTS).map(([picked, context]) => ({
        text: referenceText(GRAMMAR, { ordinal, letters: picked, ...(context === undefined ? {} : { context }) }),
        shapes: ["pick", ...contextShapes(context)],
      })),
      fc.tuple(pick, CONTEXTS, SAID).map(([picked, context, said]) => ({
        text: `${referenceText(GRAMMAR, { ordinal, letters: picked, ...(context === undefined ? {} : { context }) })}: ${said.text}`,
        shapes: ["pickWords", ...contextShapes(context), ...said.shapes],
      })),
      fc.tuple(spelled, CONTEXTS, fc.option(SAID, { nil: undefined })).map(([picks, context, said]) => ({
        text: `${ordinal}.${picks}${contextText(context)}${said === undefined ? "" : `: ${said.text}`}`,
        shapes: ["spelled", ...contextShapes(context), ...(said === undefined ? [] : ["pickWords", ...said.shapes])],
      })),
      inWords.map((said) => ({ text: `${ordinal}: ${said.text}`, shapes: ["inWords", ...said.shapes] })),
      fc.constant({ text: `${ordinal}: how would it work?`, shapes: ["note"] }),
    );
  };

  /** Another item's reference, as the writer writes it. */
  const OTHER: fc.Arbitrary<Shaped> = SHARED_ENTRY.map((entry) => ({ text: partOf(entry).text, shapes: ["other"] })).filter((each) => each.text !== "");

  /**
   * A line of a draft aimed at `target`: an indent or none, references to
   * its ordinals and other items' sharing the line by each separator, and
   * after them nothing, closing punctuation, or prose or a fence after a
   * separator; or a line of prose, or a fence; or the lines of a list
   * item's block left open that an answer's line ends.
   */
  const lineFor = (target: Target): fc.Arbitrary<Shaped> => {
    // The fold applies an answer to item 5 to its head only while 5 stays
    // superseded, so no other entry is written to 5 there, as a reopen
    // would make the answers after it 5's own.
    const other = target.shape === "superseded" ? OTHER.filter((each) => !read(each.text).some((entry) => target.ordinals.includes(entry.item ?? 0))) : OTHER;
    const part = fc.oneof(
      { weight: 4, arbitrary: fc.constantFrom(...target.ordinals).chain((ordinal) => referenceFor(ordinal, target.letters)) },
      { weight: 1, arbitrary: other },
    );
    const tail: fc.Arbitrary<Shaped> = fc.oneof(
      { weight: 3, arbitrary: fc.constant({ text: "", shapes: [] }) },
      { weight: 1, arbitrary: fc.constantFrom(".", ")").map((text) => ({ text, shapes: ["punctuation"] })) },
      { weight: 2, arbitrary: fc.tuple(SEPARATOR, PLAIN).map(([separator, words]) => ({ text: `${separator}${words}`, shapes: ["tail"] })) },
      { weight: 1, arbitrary: fc.tuple(SEPARATOR, fc.constantFrom("```", "~~~")).map(([separator, fence]) => ({ text: `${separator}${fence}`, shapes: ["fenceTail"] })) },
    );
    // A list item's fenced code block left open, ended by an answer's line,
    // so taking that line out would put the line after it in the block.
    const blocked = fc
      .constantFrom(...target.ordinals)
      .chain((ordinal) => referenceFor(ordinal, target.letters))
      .map((answer) => ({ text: `- \`\`\`\n  x\n${answer.text}\n  13 done`, shapes: ["blocked", ...answer.shapes] }));

    return fc.oneof(
      {
        weight: 6,
        arbitrary: fc
          .tuple(fc.constantFrom("", " ", "  "), fc.array(part, { minLength: 1, maxLength: 3 }), SEPARATOR, tail)
          .map(([indent, parts, separator, end]) => ({
            text: `${indent}${parts.map((each) => each.text).join(separator)}${end.text}`,
            shapes: [...(indent === "" ? [] : ["indent"]), ...parts.flatMap((each) => each.shapes), ...end.shapes],
          })),
      },
      { weight: 1, arbitrary: PROSE.map((text) => ({ text, shapes: ["prose"] })) },
      { weight: 1, arbitrary: fc.constantFrom("```", "~~~").map((text) => ({ text, shapes: ["fence"] })) },
      { weight: 1, arbitrary: blocked },
    );
  };

  /** A take-back's case: its target, a draft of lines aimed at it, one of the target's letters, and the shapes the draft holds. */
  type Case = Readonly<{ target: Target; draft: string; letter: string; shapes: readonly string[] }>;

  const ANSWERS: fc.Arbitrary<Case> = TARGET.chain((target) =>
    fc.tuple(fc.array(lineFor(target), { maxLength: 8 }), fc.constantFrom(...target.letters)).map(([lines, letter]) => ({
      target,
      letter,
      draft: lines.map((line) => `${line.text}\n`).join(""),
      shapes: [target.shape, ...lines.flatMap((line) => line.shapes)],
    })),
  );

  /** Every shape the cases are claimed to hold. */
  const SHAPES = [
    "question",
    "task",
    "superseded",
    "pick",
    "context",
    "spelled",
    "pickWords",
    "untidy",
    "inWords",
    "wordsPick",
    "wordsPicks",
    "note",
    "other",
    "indent",
    "punctuation",
    "tail",
    "prose",
    "fence",
    "fenceTail",
    "blocked",
  ] as const;

  /** The lines of a draft the grammar reads no reference on. */
  const proseOf = (draft: string): readonly string[] =>
    readLines(GRAMMAR, wordsOf(MODEL), draft)
      .filter((line) => line.references.length === 0)
      .map((line) => line.body);

  /** Whether `some` are the lines of `all` in order, others among them. */
  const isWithin = (some: readonly string[], all: readonly string[]): boolean =>
    some.reduce<number | undefined>((at, each) => (at === undefined ? undefined : ((found) => (found < 0 ? undefined : at + found + 1))(all.slice(at).indexOf(each))), 0) !==
    undefined;

  /** An entry's answer, as the fold decides it on its item, where it is one. */
  const answerOf = (entry: Written): Payload | undefined =>
    ((event) => (event.verb === "resolve" && event.args?.["outcome"] === "answered" ? ((event.args["payload"] as Payload | undefined) ?? {}) : undefined))(decided(tidy(entry)));

  /** Whether an entry is an answer to the target, written to one of its ordinals. */
  const isAnswerTo =
    (target: Target) =>
    (entry: Written): boolean =>
      target.ordinals.includes(entry.item ?? 0) && answerOf(entry) !== undefined;

  /** Whether the target's kind takes answers: a task's takes none. */
  const takesAnswers = (target: Target): boolean => target.shape !== "task";

  /** A draft's lines, by the grammar. */
  const linesIn = (draft: string): readonly GrammarLine[] => readLines(GRAMMAR, wordsOf(MODEL), draft);

  /**
   * What holds of a take-back whatever it takes: every other item's
   * entries and the target's other entries as they were, every line it
   * reads no reference on still there in order, applied twice as once,
   * and a draft aimed at a task as typed, none kept.
   */
  const keeps = (draft: string, result: TakenBack, target: Target, again: (draft: string) => string): Readonly<Record<string, boolean>> => ({
    others: isDeepEqual(
      read(result.draft).filter((each) => !isAnswerTo(target)(each)),
      read(draft).filter((each) => !isAnswerTo(target)(each)),
    ),
    prose: isWithin(proseOf(draft), linesIn(result.draft).map((line) => line.body)),
    once: again(result.draft) === result.draft,
    task: takesAnswers(target) || (result.draft === draft && result.kept.length === 0),
  });

  /**
   * Whether an answer a take-back kept can't come off in its line: the one
   * kept there, the line's last reference, with words on the reference
   * before it, and text after it those words would run on into, `13:
   * rotated it, 12.A, thanks`.
   */
  const stuckInLine = (draft: string, kept: Kept, all: readonly Kept[]): boolean => {
    const line = linesIn(draft)[kept.row];
    const references = line?.references ?? [];
    const last = references.at(-1);

    return (
      line !== undefined &&
      last !== undefined &&
      all.filter((each) => each.row === kept.row).length === 1 &&
      line.body.slice(last.start, last.end) === kept.text &&
      references.at(-2)?.words !== undefined &&
      line.body.slice(last.end).trim() !== ""
    );
  };

  /**
   * Whether an answer a take-back kept can't come off for what taking it
   * off would do to the other lines: every reference on its line kept, the
   * kept texts the line's references', and the line with them off, the
   * text after the last past its separator left, or the line taken out
   * where none is, changing another line's references, as a line that
   * ends a list item's block, `- ```, `  x`, `12.A`, `  13 done`, or one
   * that would open a fence, `12.A, ```, `12.B`.
   */
  const stuckOffLine = (draft: string, kept: Kept, all: readonly Kept[]): boolean => {
    const lines = linesIn(draft);
    const line = lines[kept.row];
    const references = line?.references ?? [];
    const texts = (each: readonly string[]): readonly string[] => each.toSorted();
    const after = (line?.body ?? "").slice(references.at(-1)?.end ?? 0).trimStart();
    const left = GRAMMAR.separators.includes(after.charAt(0)) ? after.slice(1).trimStart() : after;
    const rows = draft.split("\n");
    const changed = linesIn((left === "" ? rows.toSpliced(kept.row, 1) : rows.toSpliced(kept.row, 1, left)).join("\n"));
    const others = (each: readonly GrammarLine[], taken: boolean): readonly unknown[] =>
      (taken ? each.toSpliced(kept.row, 1) : each).map((one) => one.references);

    return (
      line !== undefined &&
      isDeepEqual(
        texts(all.filter((each) => each.row === kept.row).map((each) => each.text)),
        texts(references.map((reference) => line.body.slice(reference.start, reference.end))),
      ) &&
      !isDeepEqual(others(changed, left !== ""), others(lines, true))
    );
  };

  /**
   * Whether an answer a take-back kept is one the writer can't take off,
   * as the node says which, in its line or for its line's effect on the
   * others. The node's other case, a rewrite that would change how another
   * reference on its line reads, is excused by neither, as no draft is
   * known to reach it: a rewrite changes only a pick's letters, which hold
   * no separator or white space, or cuts the words, which run to where the
   * next reference opens or the line ends.
   */
  const isStuck = (draft: string, kept: Kept, all: readonly Kept[]): boolean =>
    stuckInLine(draft, kept, all) || stuckOffLine(draft, kept, all);

  /**
   * Whether a take-back's lines are the draft's, each the same outside the
   * references it rewrote: as many lines, each with as many references,
   * and the text round and among those whose text changed byte for byte.
   */
  const sameOutside = (draft: string, result: string): boolean => {
    const before = linesIn(draft);
    const after = linesIn(result);
    const textOf = (line: GrammarLine, reference: Reference | undefined): string | undefined =>
      reference === undefined ? undefined : line.body.slice(reference.start, reference.end);
    const masked = (line: GrammarLine, other: GrammarLine): string =>
      line.references
        .map((reference, k) => ({ reference, k }))
        .toReversed()
        .reduce(
          (body, { reference, k }) =>
            textOf(other, other.references[k]) === textOf(line, reference) ? body : `${body.slice(0, reference.start)}\u0000${body.slice(reference.end)}`,
          line.body,
        );

    return (
      before.length === after.length &&
      before.every((line, row) =>
        ((other) => other !== undefined && line.references.length === other.references.length && masked(line, other) === masked(other, line))(after[row]),
      )
    );
  };

  /** A letter's take-back as a take-back, a letter the grammar reads as none being never given here. */
  const letterTaken = (draft: string, target: Target, letter: string): TakenBack =>
    ((result) => ("draft" in result ? result : { draft: "refused", kept: [] }))(withoutLetter(draft, target.item, letter, writingOn(target.board)));

  /** Whether a payload picks a letter. */
  const picksIn = (letter: string, payload: Payload | undefined): boolean => payload?.letters?.includes(letter) === true;

  /** Whether no answer to the target picking `letter` is left with no other letter, so a take-back of it only rewrites. */
  const rewritesOnly = (draft: string, target: Target, letter: string): boolean =>
    read(draft)
      .filter(isAnswerTo(target))
      .every((each) => !picksIn(letter, answerOf(each)) || (answerOf(each)?.letters ?? []).some((other) => other !== letter));

  test("of a letter leaves no answer of the item picking it, nor the fold reading one, but those it names kept, each one whose take-off would change another reference; and the rest as it was", () => {
    fc.assert(
      fc.property(ANSWERS, ({ target, draft, letter }) => {
        const result = letterTaken(draft, target, letter);
        const picking = read(result.draft).filter((each) => isAnswerTo(target)(each) && picksIn(letter, answerOf(each)));
        const accepted = newly(target.board, projected(target.board, read(result.draft))).some(
          (event) => target.ordinals.includes(event.item ?? 0) && picksIn(letter, answerOf(event as Written)),
        );

        expect({
          ...keeps(draft, result, target, (again) => letterTaken(again, target, letter).draft),
          kept: result.kept.length === (takesAnswers(target) ? picking.length : 0),
          stuck: result.kept.every((each) => isStuck(result.draft, each, result.kept)),
          accepted: accepted && result.kept.length === 0,
        }).toEqual({ others: true, prose: true, once: true, task: true, kept: true, stuck: true, accepted: false });
      }),
      { numRuns: 600 },
    );
  });

  test("of a letter keeps every answer's other letters and words, in order, and takes out only those it leaves with none, where it keeps none", () => {
    fc.assert(
      fc.property(ANSWERS, ({ target, draft, letter }) => {
        const result = letterTaken(draft, target, letter);
        const less = (payload: Payload): Payload | undefined =>
          ((left) => (left.length === 0 ? undefined : { letters: left, ...(payload.words === undefined ? {} : { words: payload.words }) }))(
            (payload.letters ?? []).filter((each) => each !== letter),
          );
        const theirs = (entries: readonly Written[]): readonly Payload[] =>
          entries.filter(isAnswerTo(target)).flatMap((each) => ((payload) => (payload === undefined ? [] : [payload]))(answerOf(each)));
        const expected = theirs(read(draft)).flatMap((payload) => (picksIn(letter, payload) ? (less(payload) ?? []) : [payload]));

        expect(!takesAnswers(target) || result.kept.length > 0 || isDeepEqual(theirs(read(result.draft)), expected)).toBe(true);
      }),
      { numRuns: 600 },
    );
  });

  test("of the words leaves no answer of the item in words, nor the fold reading one, but those it names kept, each one whose take-off would change another reference; the letters kept, and the rest as it was", () => {
    fc.assert(
      fc.property(ANSWERS, ({ target, draft }) => {
        const result = withoutAnswerWords(draft, target.item, writingOn(target.board));
        const worded = read(result.draft).filter((each) => isAnswerTo(target)(each) && answerOf(each)?.words !== undefined);
        const accepted = newly(target.board, projected(target.board, read(result.draft))).some(
          (event) => target.ordinals.includes(event.item ?? 0) && answerOf(event as Written)?.words !== undefined,
        );
        const lettered = (entries: readonly Written[]): readonly unknown[] => entries.filter(isAnswerTo(target)).flatMap((each) => answerOf(each)?.letters ?? []);

        expect({
          ...keeps(draft, result, target, (again) => withoutAnswerWords(again, target.item, writingOn(target.board)).draft),
          kept: result.kept.length === (takesAnswers(target) ? worded.length : 0),
          stuck: result.kept.every((each) => isStuck(result.draft, each, result.kept)),
          accepted: accepted && result.kept.length === 0,
          letters: isDeepEqual(lettered(read(result.draft)), lettered(read(draft))),
        }).toEqual({ others: true, prose: true, once: true, task: true, kept: true, stuck: true, accepted: false, letters: true });
      }),
      { numRuns: 600 },
    );
  });

  test("rewriting answers in place leaves each line byte for byte as typed outside the references rewritten", () => {
    fc.assert(
      fc.property(ANSWERS, ({ target, draft, letter }) => {
        const noneInWordsAlone = read(draft)
          .filter(isAnswerTo(target))
          .every((each) => answerOf(each)?.words === undefined || answerOf(each)?.letters !== undefined);

        expect({
          letter: !rewritesOnly(draft, target, letter) || sameOutside(draft, letterTaken(draft, target, letter).draft),
          words: !noneInWordsAlone || sameOutside(draft, withoutAnswerWords(draft, target.item, writingOn(target.board)).draft),
        }).toEqual({ letter: true, words: true });
      }),
      { numRuns: 600 },
    );
  });

  test("reaches every shape the cases are claimed to hold, and each kind of answer, judged by the grammar and the fold", () => {
    const cases = fc.sample(ANSWERS, SAMPLE);
    const shapes = new Set(cases.flatMap((each) => each.shapes));
    const reached = (holds: (each: Case, entries: readonly Written[]) => boolean): boolean =>
      cases.some((each) => holds(each, read(each.draft).filter((entry) => each.target.ordinals.includes(entry.item ?? 0))));
    const answers = (entries: readonly Written[]): readonly Payload[] =>
      entries.flatMap((each) => ((payload) => (payload === undefined ? [] : [payload]))(answerOf(each)));

    expect({
      unreached: SHAPES.filter((shape) => !shapes.has(shape)),
      several: reached(({ target }, entries) => takesAnswers(target) && answers(entries).length >= 2),
      picksHeld: reached(({ letter }, entries) => answers(entries).some((payload) => (payload.letters?.length ?? 0) >= 2 && picksIn(letter, payload))),
      pickWithWords: reached((_, entries) => answers(entries).some((payload) => payload.letters !== undefined && payload.words !== undefined)),
      inWords: reached((_, entries) => answers(entries).some((payload) => payload.letters === undefined && payload.words !== undefined)),
      wordsPick: reached((_, entries) => entries.some((each) => !("verb" in each) && answerOf(each)?.letters !== undefined)),
      note: reached((_, entries) => entries.some((each) => decided(each).verb === "note")),
      prose: reached(({ draft }) => proseOf(draft).some((line) => line !== "")),
      fenced: reached(({ draft, target, letter }) =>
        ((rows) =>
          rows.some(
            (row, n) =>
              (row === "```" || row === "~~~") &&
              rows
                .slice(n + 1)
                .some(
                  (after, k) =>
                    read(after).some((each) => isAnswerTo(target)(each) && picksIn(letter, answerOf(each))) && linesIn(draft)[n + 1 + k]?.references.length === 0,
                ),
          ))(draft.split("\n")),
      ),
      redirected: reached(({ target, letter }, entries) => target.shape === "superseded" && entries.some((each) => each.item === 5 && picksIn(letter, answerOf(each)))),
      inPlace: reached(({ target, draft, letter }, entries) => takesAnswers(target) && rewritesOnly(draft, target, letter) && answers(entries).some((payload) => picksIn(letter, payload))),
      kept: reached(({ target, draft, letter }) => letterTaken(draft, target, letter).kept.length > 0),
      keptInLine: reached(({ target, draft, letter }) => ((result) => result.kept.some((each) => stuckInLine(result.draft, each, result.kept)))(letterTaken(draft, target, letter))),
      keptInBlock: reached(
        ({ target, draft, letter, shapes: held }) =>
          held.includes("blocked") && ((result) => result.kept.some((each) => stuckOffLine(result.draft, each, result.kept)))(letterTaken(draft, target, letter)),
      ),
      keptOpeningFence: reached(
        ({ target, draft, letter, shapes: held }) =>
          held.includes("fenceTail") &&
          ((result) =>
            result.kept.some(
              (each) =>
                stuckOffLine(result.draft, each, result.kept) &&
                ((body) => body.trimEnd().endsWith("```") || body.trimEnd().endsWith("~~~"))(linesIn(result.draft)[each.row]?.body ?? ""),
            ))(letterTaken(draft, target, letter)),
      ),
    }).toEqual({
      unreached: [],
      several: true,
      picksHeld: true,
      pickWithWords: true,
      inWords: true,
      wordsPick: true,
      note: true,
      prose: true,
      fenced: true,
      redirected: true,
      inPlace: true,
      kept: true,
      keptInLine: true,
      keptInBlock: true,
      keptOpeningFence: true,
    });
  });
});
