// The user's entries written into a draft as references, by the one
// grammar eventsOf reads them by, against the board the draft's entries
// will be stepped onto: `withEvent` writes an entry's reference,
// `withoutEvent` takes back the references that read as an entry,
// `withoutWords` takes an answer's words off them, `withoutLetter` and
// `withoutAnswerWords` take a letter or the words back from every answer
// the fold applies to an item, naming those they couldn't change as kept,
// `withoutItem` takes an item's references out, and
// `referenceOf` is the reference an entry is written as. No `$`, no I/O.
//
// The board says what of the item the fold reads by: its kind, which
// decides what the user's words are, and its response, which decides
// whether words that are exactly a pick are its letters. What withEvent
// writes is normalised first, letters once each in order and words on one
// line, their white space single, and reads back as the entry.
//
// A press changes only what it replaces: an entry that moves the item to
// a state replaces the item's references whose events also move it, from
// a state the press's event fires from, as the model's `from` gives them,
// so a reopen, which fires from closed, stays before an answer; the item's
// notes and every other item's references stay as typed. The item's
// references are those the fold applies to it, a superseded question's
// among them, and the new one is written on the item's own id. A reference
// is taken off its line only where every other reference, on that line
// and after it, then reads as it did; where it can't be, it stays, till
// another taken off the line frees it; a line left holding the list item's
// marker it opened on alone goes, as a blank one does. The new one takes
// the place of the last one a press replaces that can't be taken off, the
// others taken off, or, where every one can, of the last where it stands
// alone on its line, where none of the item's references after it moves
// its state, the line's indent, list item's marker and closing punctuation
// kept, with the words typed there, or the letters or control's word,
// where one reference states both and it does what the press does, but
// not words the fold reads as a pick; on a line it shares, only where
// every other reference then reads as it did; and only where the fold
// then accepts as many of the item's other entries as with the new one at
// the end. Else it goes on a line of its own at the draft's end, after
// them, or before a fenced code block left open there. The words and
// context typed on references the press took off go with the new one,
// where one reference states them. A note goes at the latest place the
// fold, stepping the draft's entries, accepts it: after the item's last
// reference that opens it, or before the first that closes it.
//
// The fold is the judge: a press is written only where, the draft's
// entries stepped onto the board, the fold accepts the entry written, as
// the item's last that moves its state, the item then in the state its
// event moves it to, or as a note. A press taken back takes out every
// reference that reads as the entry as the fold decides it on the item:
// an answer by its letters, a control by what it does, the user's words
// alone by them, and the words typed with each with it.

import type { EventOf, ItemShape, ItemWords, Json } from "../../types/index.d.ts";
import { ANSWER_WORDS, ARG_TYPE, WORDS_FORM, answerRuleOf, argOfType, eventOfWords, movesState } from "../protocol/item-model.ts";
import type { AnswerReading, SpecItem } from "../protocol/item-model.ts";
import { asPick, pickOf, pickText } from "../protocol/picks.ts";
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
} from "../protocol/reference-grammar.ts";
import type { Grammar, Line, Reference, Said } from "../protocol/reference-grammar.ts";
import { entriesOfLine, eventsIn, wordsOf } from "../protocol/references.ts";
import type { PersonEntry } from "../protocol/references.ts";
import { SPEC } from "../protocol/spec.ts";
import { isObject, sameJson } from "../json/fields.ts";
import { acceptedCount, boardAccepted, boardRefused, itemAt, refusedCount } from "./board.ts";
import type { Board } from "./board.ts";
import { project, step } from "./fold.ts";
import { answerReadingOf } from "./shapes.ts";

type Entry = PersonEntry<ItemShape>;

/** What writing an entry's reference takes beside it: the board the draft's entries are stepped onto, which holds the item, and the item's context, where given. */
export type Writing<M extends ItemShape = SpecItem> = Readonly<{ board: Board<M>; context?: string }>;

/**
 * Why a press writes nothing: `unstated`, no reference states the entry
 * on its item, or it isn't the user's or names no item on the board;
 * `unplaced`, the draft wouldn't read what's written where the writer put
 * it, which guards the writer: every place it puts a press is one the
 * draft reads, before a fenced code block left open at the draft's end
 * rather than in it, so no draft is known to reach it; `unaccepted`, the
 * fold, stepping the
 * draft's entries onto the board, accepts it at no place the writer may
 * write it, as an answer to a closed question, or past a reference the
 * press can't take off its line that closes the item first.
 */
export type Refusal = "unstated" | "unplaced" | "unaccepted";

/** What a press gives: the draft with the entry written in, or why it writes nothing. */
export type Pressed = Readonly<{ draft: string } | { refused: Refusal }>;

/** The item an entry is on, as the writer reads it: its kind, how the fold reads the user's words as its answer, and the board it's on. */
type On = Readonly<{ item: number; kind: string; reading: AnswerReading; board: Board<ItemShape> }>;

/** The item a board holds by its ordinal, as the writer reads it. */
const onOf = (board: Board<ItemShape>, item: number | undefined): On | undefined =>
  ((found) => (found === undefined ? undefined : { item: found.id, kind: found.kind, reading: answerReadingOf(found.response), board }))(
    itemAt(board, item),
  );

/** Whether an entry is the user's words about an item, rather than an event. */
const isWords = (entry: Entry): entry is Omit<ItemWords, "in"> => !("verb" in entry);

/** Words on one line: trimmed, each run of white space, a line break among them, one space. */
const flat = (words: string): string => words.replace(/\s+/gu, " ").trim();

/** A payload with its letters once each, in order, and its words flat. */
const tidyPayload = (payload: Readonly<Record<string, Json>>): Json => {
  const letters = payload["letters"];
  const words = payload["words"];

  return {
    ...payload,
    ...(Array.isArray(letters) ? { letters: [...asPick(letters.filter((letter) => typeof letter === "string"))] } : {}),
    ...(typeof words === "string" ? { words: flat(words) } : {}),
  };
};

/** An entry as withEvent writes it: its words flat, and its answer's letters once each, in order. */
export const normalized = (model: ItemShape, entry: Entry): Entry => {
  const rule = isWords(entry) ? undefined : model.events[entry.verb];
  const wordsArg = rule === undefined ? undefined : argOfType(rule, ARG_TYPE.words);
  const payloadArg = rule === undefined ? undefined : argOfType(rule, ARG_TYPE.payload);

  return isWords(entry)
    ? { ...entry, words: flat(entry.words) }
    : entry.args === undefined
      ? entry
      : {
          ...entry,
          args: Object.fromEntries(
            Object.entries(entry.args).map(([arg, value]) => [
              arg,
              arg === wordsArg && typeof value === "string"
                ? flat(value)
                : arg === payloadArg && isObject(value)
                  ? tidyPayload(value)
                  : value,
            ]),
          ),
        };
};

/** An entry as a reference states it: nothing of its turn or record. */
const stated = (entry: Entry | EventOf | undefined): unknown =>
  entry === undefined
    ? undefined
    : isWords(entry)
      ? { item: entry.item, by: entry.by, words: entry.words }
      : {
          verb: entry.verb,
          item: entry.item,
          by: entry.by,
          ...(entry.args === undefined || Object.keys(entry.args).length === 0 ? {} : { args: entry.args }),
        };

/** The event an entry is on its item: the user's words decided as the fold decides them, by the item's kind and response. */
const eventOn = (model: ItemShape, on: On, entry: Entry): Entry | EventOf | undefined =>
  isWords(entry) ? eventOfWords(model, on.kind, { ...entry, in: "" }, on.reading) : entry;

/** The event an entry is on its item, as a reference states it. */
const decided = (model: ItemShape, on: On, entry: Entry): unknown => stated(eventOn(model, on, entry));

/** The model's rule for the event an entry is on its item. */
const ruleOf = (model: ItemShape, on: On, entry: Entry) => {
  const event = eventOn(model, on, entry);

  return event === undefined || !("verb" in event) ? undefined : model.events[event.verb];
};

/** Whether an entry moves its item to a state, as an answer or a control's outcome does, and a note doesn't. */
const moves = (model: ItemShape, on: On, entry: Entry): boolean => ((rule) => rule !== undefined && movesState(rule))(ruleOf(model, on, entry));

/** Whether a press replaces an entry on its item: both move its state, and their events fire from a state in common. */
const replaces = (model: ItemShape, on: On, press: Entry, entry: Entry): boolean => {
  const from = ruleOf(model, on, entry)?.from ?? [];

  return moves(model, on, press) && moves(model, on, entry) && (ruleOf(model, on, press)?.from ?? []).some((state) => from.includes(state));
};

/** What an entry does on its item, beside what it says: its event and arguments, but its payload and its words. */
const actionOf = (model: ItemShape, on: On, entry: Entry | undefined): unknown => {
  const event = entry === undefined ? undefined : eventOn(model, on, entry);
  const rule = event === undefined || !("verb" in event) ? undefined : model.events[event.verb];
  const said = [rule === undefined ? undefined : argOfType(rule, ARG_TYPE.payload), rule === undefined ? undefined : argOfType(rule, ARG_TYPE.words)];

  return event === undefined || !("verb" in event)
    ? undefined
    : { verb: event.verb, args: Object.fromEntries(Object.entries(event.args ?? {}).filter(([arg]) => !said.includes(arg))) };
};

/** The words an event gives in an argument, where they're text. */
const textIn = (value: Json | undefined): string | undefined => (typeof value === "string" ? value : undefined);

/** Whether what a reference reads back as is the entry written, both decided on the item. */
const matches = (model: ItemShape, on: On, written: Entry, read: Entry): boolean =>
  decided(model, on, read) !== undefined && sameJson(decided(model, on, read), decided(model, on, written));

/** Each way a reference may state an entry: an answer, a control's word, or the user's words alone. */
const shapesOf = (model: ItemShape, entry: Entry, item: number): readonly Said[] => {
  const answer = answerRuleOf(model);
  const payload = isWords(entry) || answer === undefined ? undefined : entry.args?.[answer.payloadArg];
  const letters = isObject(payload) ? payload["letters"] : undefined;
  const words = isObject(payload) ? payload["words"] : undefined;
  const answered =
    !isWords(entry) && answer !== undefined && entry.verb === answer.verb && entry.args?.[answer.outcomeArg] === answer.outcome && isObject(payload)
      ? [
          {
            ordinal: item,
            ...(Array.isArray(letters) && letters.length > 0 ? { letters: letters as readonly string[] } : {}),
            ...(typeof words === "string" ? { words } : {}),
          },
        ]
      : [];
  const controlled = isWords(entry)
    ? []
    : Object.values(model.controls).flatMap((control): readonly Said[] => {
        const rule = model.events[control.event];
        const said = textIn(rule === undefined ? undefined : entry.args?.[argOfType(rule, ARG_TYPE.words) ?? ""]);

        return rule === undefined || control.event !== entry.verb
          ? []
          : control.word !== undefined
            ? [{ ordinal: item, word: control.word, ...(said === undefined ? {} : { words: said }) }]
            : control.form === WORDS_FORM && said !== undefined
              ? [{ ordinal: item, words: said }]
              : [];
      });

  return isWords(entry) ? [{ ordinal: item, words: entry.words }] : [...answered, ...controlled];
};

/** What a reference says, without where it stands. */
const saidOf = ({ start: _start, end: _end, ...said }: Reference): Said => said;

/** A reference's text, where it reads back as itself alone and as one entry, on a line that asks no question; undefined where it doesn't. */
const alone = (model: ItemShape, grammar: Grammar, said: Said): string | undefined => {
  const text = referenceText(grammar, said);
  const read = referencesOfLine(grammar, wordsOf(model), text);
  const [only] = read;

  return read.length !== 1 || only === undefined || !sameJson(saidOf(only), said) || asksQuestion(grammar, text, read) || eventsIn(model, grammar, text).length !== 1
    ? undefined
    : text;
};

/**
 * The reference a model's grammar writes for an entry, its context after
 * it where given, and what it says as read back: the first way of stating
 * it that reads back as the entry alone, decided on its item; undefined
 * where no way does, as for an entry no reference states, or words that
 * would read as more or other entries.
 */
const writtenOf = (
  model: ItemShape,
  grammar: Grammar,
  entry: Entry,
  on: On,
  context: string | undefined,
): Readonly<{ text: string; said: Said }> | undefined =>
  entry.by !== model.person
    ? undefined
    : shapesOf(model, entry, on.item)
        .map((said) => referenceText(grammar, context === undefined || context.trim() === "" ? said : { ...said, context }))
        .flatMap((text) => {
          const read = eventsIn(model, grammar, text);
          const [only] = referencesOfLine(grammar, wordsOf(model), text);

          return read.length === 1 && read[0] !== undefined && only !== undefined && matches(model, on, entry, read[0].entry)
            ? [{ text, said: saidOf(only) }]
            : [];
        })[0];

/** The reference a model's grammar writes for an entry on its item on the board, normalised first, as withEvent writes it; undefined where it writes none. */
export const referenceOf = (model: ItemShape, grammar: Grammar, entry: Entry, writing: Writing<ItemShape>): string | undefined =>
  ((on) => (on === undefined ? undefined : writtenOf(model, grammar, normalized(model, entry), on, writing.context)?.text))(
    onOf(writing.board, entry.item),
  );

/** Whether what a reference says is the user's words alone that the fold reads as a pick on the item, which are letters. */
const isPicked = (model: ItemShape, on: On, said: Said): boolean =>
  said.letters === undefined &&
  said.word === undefined &&
  said.words !== undefined &&
  model.kinds[on.kind]?.words === ANSWER_WORDS &&
  "letters" in on.reading(said.words);

/** What a press carries of the references it takes off: the words typed on them, in order, but words the fold reads as a pick, and the last context among them. */
type Carried = Readonly<{ words: readonly string[]; context?: string }>;

/**
 * The ways one reference may hold several references' words, tried in
 * turn: each once, in order, parted by the grammar's first separator, then
 * by a space alone, then the last of them only, and last none, as for an
 * event that takes no words.
 */
const wordsOptions = (grammar: Grammar, words: readonly string[]): readonly (string | undefined)[] =>
  ((once) => [
    ...(once.length < 2 ? once : [once.join(`${grammar.separators[0] ?? ","} `), once.join(" "), once.at(-1)]),
    undefined,
  ])([...new Set(words)]);

/** The first of the ways of saying a reference that reads back as itself alone and as one entry; undefined where none does. */
const firstAlone = (model: ItemShape, grammar: Grammar, saids: readonly Said[]): string | undefined =>
  saids.reduce<string | undefined>((found, said) => found ?? alone(model, grammar, said), undefined);

/** A said with its words and context as given, each left out where undefined. */
const sayingWith = ({ words: _words, context: _context, ...head }: Said, words: string | undefined, context: string | undefined): Said => ({
  ...head,
  ...(context === undefined ? {} : { context }),
  ...(words === undefined ? {} : { words }),
});

/** The words a reference says, as a list: none where it says none or says words the fold reads as a pick. */
const ownWords = (model: ItemShape, on: On, said: Said): readonly string[] =>
  said.words === undefined || isPicked(model, on, said) ? [] : [said.words];

/**
 * The reference that keeps what the item's line says beside the new one,
 * where one reference states both: the new letters or control's word, or
 * none for new words alone, which keep none of the line's letters or
 * word, as an answer in words answers no pick; with the new words, or
 * else the words `carried` from references the press took off and the
 * line's, and the new context, or else the line's, or else the one
 * carried. The user's words alone that the fold reads as a pick on the
 * item are letters: the line's are not kept. Undefined where that is the
 * new reference itself, or no way of saying it reads back as itself alone
 * and as one entry, on a line that asks no question.
 */
const keptText = (model: ItemShape, grammar: Grammar, on: On, line: Said, next: Said, carried: Carried): string | undefined => {
  const head = next.letters !== undefined || next.word !== undefined || next.words !== undefined ? next : line;
  const context = next.context ?? line.context ?? carried.context;
  const base: Said = {
    ordinal: next.ordinal,
    ...(head.letters === undefined ? {} : { letters: head.letters }),
    ...(head.word === undefined ? {} : { word: head.word }),
  };

  return firstAlone(
    model,
    grammar,
    (next.words === undefined ? wordsOptions(grammar, [...carried.words, ...ownWords(model, on, line)]) : [next.words])
      .map((words) => sayingWith(base, words, context))
      .filter((said) => !sameJson(said, next)),
  );
};

/** A draft again from its lines. */
const draftOf = (lines: readonly Line[]): string => lines.map((line) => line.body + line.cr).join("\n");

/** Whether a reference stands alone on its line: nothing but white space and a list item's marker before it, and white space and the punctuation a command may end on after it. */
const isAlone = (grammar: Grammar, body: string, reference: Reference): boolean =>
  body.slice(markerEnd(grammar, body), reference.start).trim() === "" && endsReference(grammar, body, reference.end, body.length);

/**
 * Whether a line, its references taken off, holds nothing left of the
 * person's but the list item's marker that opened it as typed: white space
 * alone, or that marker alone; never a marker the line as typed didn't
 * open on, as `1.` left of `12.B, 1.`.
 */
const isBare = (grammar: Grammar, typed: string, body: string): boolean =>
  body.trim() === "" || ((end) => end > 0 && body.trimEnd() === typed.slice(0, end).trimEnd())(markerEnd(grammar, typed));

/**
 * A line with a reference taken off it, with the separator that parts it
 * from the rest: the one after it where there is one, else the one before;
 * the line's indent and list item's marker kept as typed where the
 * reference opened the line past them.
 */
const withoutReference = (grammar: Grammar, body: string, reference: Reference): string => {
  const after = body.slice(reference.end).trimStart();
  const lead = body.slice(0, reference.start);
  const before = lead.trimEnd();
  const opened = body.slice(markerEnd(grammar, body), reference.start).trim() === "";

  return (
    grammar.separators.includes(after.charAt(0))
      ? (opened ? lead : `${before} `) + after.slice(1).trimStart()
      : (grammar.separators.includes(before.charAt(before.length - 1)) ? before.slice(0, -1).trimEnd() : before) +
        body.slice(reference.end)
  ).trimEnd();
};

/** A draft with `text` added at its end, on a line of its own. */
const appended = (draft: string, text: string): string =>
  `${draft === "" || draft.endsWith("\n") ? draft : `${draft}\n`}${text}\n`;

/**
 * A draft with `text` on a line of its own at the latest place the draft
 * reads it, every other line read as it was: its end, or, where a fenced
 * code block is left open there, before the line that opened it, or the
 * latest line before it that stands in no block.
 */
const readEnd = (grammar: Grammar, draft: string, text: string): string => {
  const whole = appended(draft, text);
  const rows = draft === "" ? [] : draft.replace(/\n$/u, "").split("\n");
  const free = freeLines(grammar, whole);
  const at = free.slice(0, rows.length).lastIndexOf(true);

  return free[rows.length] === true || at < 0 ? whole : [...rows.toSpliced(at, 0, text), ""].join("\n");
};

/** A reference on a line of a draft that reads as an entry: the line's row, the reference, and the entry it reads as there. */
type Placed = Readonly<{ row: number; reference: Reference; entry: Entry }>;

/** A draft's lines, read by a model's grammar. */
const linesOf = (model: ItemShape, grammar: Grammar, draft: string): readonly Line[] => readLines(grammar, wordsOf(model), draft);

/** Each reference on a text's lines that reads as an entry, in order, with the entry it reads as on its line. */
const allPlaced = (model: ItemShape, grammar: Grammar, lines: readonly Line[]): readonly Placed[] =>
  lines.flatMap((line, row) => {
    const entries = entriesOfLine(model, grammar, line);

    return line.references.flatMap((reference, k) => {
      const entry = entries[k];

      return entry === undefined ? [] : [{ row, reference, entry }];
    });
  });

/** Each reference to an item on a draft that reads as an entry, in order. */
const placedOf = (model: ItemShape, grammar: Grammar, draft: string, item: number): readonly Placed[] =>
  allPlaced(model, grammar, linesOf(model, grammar, draft)).filter((placed) => placed.reference.ordinal === item);

/** The key a placed reference is known by in its draft: its row and where it starts. */
const keyOf = (row: number, reference: Reference): string => `${row}:${reference.start}`;

/** The entries a draft reads as, in order, as references state them. */
const readingOf = (model: ItemShape, grammar: Grammar, draft: string): readonly unknown[] =>
  eventsIn(model, grammar, draft).map((candidate) => stated(candidate.entry));

/** What each reference on one line, read alone, reads as, as references state them; undefined for one that reads as none. */
const lineReading = (model: ItemShape, grammar: Grammar, body: string): readonly unknown[] =>
  entriesOfLine(model, grammar, { body, cr: "", references: referencesOfLine(grammar, wordsOf(model), body) }).map(stated);

/** A reference a line's take-off is still to take: its place among the line's references as they stand, and where it started on the line as given. */
type Pending = Readonly<{ k: number; start: number }>;

/** A line's take-off as it stands: the body, where each reference taken started on the line as given, and those still to take. */
type LineOff = Readonly<{ body: string; taken: readonly number[]; left: readonly Pending[] }>;

/**
 * One pass of a line's take-off over the references left, last first,
 * each taken where every other reference on the line then reads as it
 * did, one that can't be staying left, its place moved down past each
 * taken before it.
 */
const lineOffPass = (model: ItemShape, grammar: Grammar, off: LineOff): LineOff =>
  off.left.toReversed().reduce<LineOff>(
    (sofar, each) => {
      const reference = referencesOfLine(grammar, wordsOf(model), sofar.body)[each.k];
      const next = reference === undefined ? sofar.body : withoutReference(grammar, sofar.body, reference);

      return reference === undefined || !sameJson(lineReading(model, grammar, next), lineReading(model, grammar, sofar.body).toSpliced(each.k, 1))
        ? { ...sofar, left: [each, ...sofar.left] }
        : { body: next, taken: [each.start, ...sofar.taken], left: sofar.left.map((later) => ({ ...later, k: later.k - 1 })) };
    },
    { ...off, left: [] },
  );

/** A line's take-off passed over again while a pass takes some and leaves some, as one taken may free another: `12: fine, 14.A, more` less both, 14's first refused, as 12's words would run on into `more`. */
const lineOffSettled = (model: ItemShape, grammar: Grammar, off: LineOff): LineOff =>
  ((next) => (next.left.length === 0 || next.taken.length === off.taken.length ? next : lineOffSettled(model, grammar, next)))(lineOffPass(model, grammar, off));

/**
 * A line with references taken off it, last first, each where every other
 * reference on the line then reads as it did, one that can't be staying
 * till another taken frees it, as `lineOffSettled` takes them; and where
 * each one taken started.
 */
const lineWithout = (
  model: ItemShape,
  grammar: Grammar,
  body: string,
  gone: readonly Reference[],
): Readonly<{ body: string; taken: readonly number[] }> =>
  ((all) =>
    ((settled) => ({ body: settled.body, taken: settled.taken }))(
      lineOffSettled(model, grammar, {
        body,
        taken: [],
        left: gone.flatMap((reference) => ((k) => (k < 0 ? [] : [{ k, start: reference.start }]))(all.findIndex((each) => each.start === reference.start))),
      }),
    ))(referencesOfLine(grammar, wordsOf(model), body));

/** A draft with references taken off, and those taken. */
type TakenOff = Readonly<{ draft: string; taken: readonly Placed[] }>;

/**
 * One pass of taking placed references off a draft: the draft and those
 * taken, where every other reference then reads as it did; else the row
 * of the line to put back, or undefined where none changed is to blame.
 */
type Pass = Readonly<{ off: TakenOff } | { back: number | undefined }>;

/**
 * A draft with placed references taken off their lines, each with its
 * separator, and a line taken out where nothing is left on it but the
 * list item's marker it opened on as typed, and those taken: each line's
 * as `lineWithout` takes them, so one that can't be leaves the rest taken,
 * and then the whole draft read. Where taking out the lines left holding
 * their markers would change how a reference on another line reads, those
 * markers stay on their lines, where the draft then reads as it did: every
 * such line of a pass kept or none, which is safe, as they are kept only
 * where the whole draft then reads as it did, and else the lines to blame
 * are put back as below. Where the draft still reads otherwise, as taking a
 * line out may where it ended a list item's or a block quote's block, the
 * last line changed at or before the first reference that reads otherwise
 * is put back, and the rest read again; once that settles, each line put
 * back is tried again alone, as the line to blame may be an earlier one.
 * Each pass reads the draft once, or twice where it reads otherwise with
 * the marker lines taken out and keeping them changes the draft; and there
 * are two passes more for each line put back, not for each reference.
 */
const takenOff = (model: ItemShape, grammar: Grammar, draft: string, gone: readonly Placed[]): TakenOff => {
  const settle = (left: readonly Placed[], back: readonly number[]): Readonly<{ off: TakenOff; left: readonly Placed[]; back: readonly number[] }> =>
    ((pass) =>
      "off" in pass
        ? { off: pass.off, left, back }
        : pass.back === undefined
          ? { off: { draft, taken: [] }, left: [], back: [] }
          : settle(
              left.filter((placed) => placed.row !== pass.back),
              [...back, pass.back],
            ))(passOf(model, grammar, draft, left));
  const settled = settle(gone, []);

  return settled.back.reduce<Readonly<{ off: TakenOff; left: readonly Placed[] }>>(
    (sofar, row) =>
      ((tried) => ((pass) => ("off" in pass ? { off: pass.off, left: tried } : sofar))(passOf(model, grammar, draft, tried)))([
        ...sofar.left,
        ...gone.filter((placed) => placed.row === row),
      ]),
    settled,
  ).off;
};

/** One pass of `takenOff` over a draft, as `Pass` says. */
const passOf = (model: ItemShape, grammar: Grammar, draft: string, gone: readonly Placed[]): Pass => {
  const keys = new Set(gone.map((placed) => keyOf(placed.row, placed.reference)));
  const lines = linesOf(model, grammar, draft);
  const local = lines.map((line, row) => {
    const theirs = line.references.filter((reference) => keys.has(keyOf(row, reference)));

    return theirs.length === 0 ? undefined : lineWithout(model, grammar, line.body, theirs);
  });
  const taken = new Set(local.flatMap((line, row) => line?.taken.map((start) => `${row}:${start}`) ?? []));
  // The draft with each line left bare taken out, or, with `markers`, each
  // line left holding its marker kept.
  const assembled = (markers: boolean): string =>
    draftOf(
      lines.flatMap((line, row) => {
        const off = local[row];

        return off === undefined || off.taken.length === 0
          ? [line]
          : isBare(grammar, line.body, off.body) && !(markers && off.body.trim() !== "")
            ? []
            : [{ ...line, body: off.body }];
      }),
    );
  const left = allPlaced(model, grammar, lines).filter((placed) => !taken.has(keyOf(placed.row, placed.reference)));
  const differsIn = (draft: string): number | undefined =>
    ((read) => Array.from({ length: Math.max(read.length, left.length) }, (_, n) => n).find((n) => !sameJson(read[n], stated(left[n]?.entry))))(
      readingOf(model, grammar, draft),
    );
  const out = assembled(false);
  const kept = assembled(true);
  // Taking a line out that held its marker alone may change how another
  // line reads, as where it ended a list item's block; the markers then
  // stay, where the draft with them reads as it did.
  const outDiffers = differsIn(out);
  const keptDiffers = outDiffers === undefined || kept === out ? outDiffers : differsIn(kept);
  const after = outDiffers !== undefined && keptDiffers === undefined ? kept : out;
  const differs = after === out ? outDiffers : keptDiffers;
  const changed = local.flatMap((line, row) => (line === undefined || line.taken.length === 0 ? [] : [row]));
  const upTo = differs === undefined ? undefined : (left[differs]?.row ?? lines.length);
  const culprit = upTo === undefined ? undefined : changed.findLast((row) => row <= upTo);

  return differs === undefined ? { off: { draft: after, taken: gone.filter((placed) => taken.has(keyOf(placed.row, placed.reference))) } } : { back: culprit };
};

/** A draft with the references `select` picks taken off, as `takenOff` takes them, and those taken. */
const takenEach = (model: ItemShape, grammar: Grammar, draft: string, select: (draft: string) => readonly Placed[]): TakenOff =>
  takenOff(model, grammar, draft, select(draft));

/** What the references a press took off carry: the words typed on them, but words the fold reads as a pick, and the last context among them. */
const carriedOf = (model: ItemShape, on: On, taken: readonly Placed[]): Carried =>
  ((saids) => ({
    words: saids.flatMap((said) => ownWords(model, on, said)),
    ...((context) => (context === undefined ? {} : { context }))(saids.findLast((said) => said.context !== undefined)?.context),
  }))(taken.map((placed) => saidOf(placed.reference)));

/** A written reference with the words and context carried beside its own, where it gives none of them and one reference states them, doing what it does; undefined where no way of saying it reads back as itself alone. */
const withCarried = (model: ItemShape, grammar: Grammar, written: Readonly<{ text: string; said: Said }>, carried: Carried): string | undefined =>
  firstAlone(
    model,
    grammar,
    (written.said.words === undefined ? wordsOptions(grammar, carried.words) : [written.said.words]).map((words) =>
      sayingWith(written.said, words, written.said.context ?? carried.context),
    ),
  );

/** What the entry a reference's text reads as does on its item, its payload and words aside. */
const actionIn = (model: ItemShape, grammar: Grammar, on: On, text: string): unknown =>
  actionOf(model, on, eventsIn(model, grammar, text)[0]?.entry as Entry | undefined);

/** A line's body with a reference's text in place of one standing alone on it, its indent and closing punctuation kept where the line then reads as the text alone; else the text alone. */
const inPlaceBody = (model: ItemShape, grammar: Grammar, body: string, reference: Reference, text: string): string =>
  ((kept) => (sameJson(lineReading(model, grammar, kept), lineReading(model, grammar, text)) ? kept : text))(
    body.slice(0, reference.start) + text + body.slice(reference.end),
  );

/**
 * A draft with a reference's text rewritten where it stands on a line it
 * shares, where every reference on the line and on every other line then
 * reads as it did but the one rewritten, which reads as the text alone;
 * undefined where one would read otherwise, as where the text's words
 * would run on into prose after it.
 */
const sharedInPlace = (model: ItemShape, grammar: Grammar, lines: readonly Line[], at: Placed, text: string): string | undefined => {
  const row = lines[at.row];
  const before = draftOf(lines);
  const k = allPlaced(model, grammar, lines).findIndex((placed) => keyOf(placed.row, placed.reference) === keyOf(at.row, at.reference));
  const after = row === undefined ? undefined : draftOf(lines.with(at.row, { ...row, body: row.body.slice(0, at.reference.start) + text + row.body.slice(at.reference.end) }));

  return after !== undefined && k >= 0 && sameJson(readingOf(model, grammar, after), readingOf(model, grammar, before).with(k, lineReading(model, grammar, text)[0]))
    ? after
    : undefined;
};

/** Where a press goes: the draft with it written in, and the reference it wrote. */
type Placement = Readonly<{ draft: string; text: string }>;

/**
 * The places a press of an entry that moves the item's state may go, the
 * first the one to try first: where some of the item's references it
 * replaces can't be taken off, every other one taken off, in place of the
 * last that stays, alone on its line or, rewritten where it stands,
 * leaving every other reference reading as it did; where every one can,
 * in place of the last, the others taken off, where it stands alone on
 * its line; each where no reference of the item after it moves its
 * state; and on a line of its own at the draft's end, every one it
 * replaces that can be taken off taken off. The item's
 * references are those the fold applies to it, as `appliedTo` finds them,
 * a superseded question's among them. Each keeps what it can of what was
 * typed on those taken off, and in place what the line said, as `keptText`
 * keeps it.
 */
const movingPlacements = (
  model: ItemShape,
  grammar: Grammar,
  on: On,
  draft: string,
  press: Entry,
  written: Readonly<{ text: string; said: Said }>,
): readonly Placement[] => {
  const replacedIn = (each: string): readonly Placed[] =>
    appliedPlaced(model, grammar, on.board, each, on.item).filter((placed) => replaces(model, on, press, placed.entry));
  const last = replacedIn(draft).at(-1);
  const line = last === undefined ? undefined : linesOf(model, grammar, draft)[last.row];
  const stripped = takenEach(model, grammar, draft, replacedIn);
  const staying = replacedIn(stripped.draft).length > 0;
  const alone = last !== undefined && line !== undefined && isAlone(grammar, line.body, last.reference);
  const ownWith = (carried: Carried): string => withCarried(model, grammar, written, carried) ?? written.text;
  const atEnd = ((own): Placement => ({ draft: readEnd(grammar, stripped.draft, own), text: own }))(ownWith(carriedOf(model, on, stripped.taken)));
  const inItsPlace = (): Placement | undefined => {
    const kept = staying ? stripped : takenEach(model, grammar, draft, (each) => replacedIn(each).slice(0, -1));
    const at = replacedIn(kept.draft).at(-1);
    const after = ((theirs) => theirs.slice(theirs.findIndex((placed) => at !== undefined && keyOf(placed.row, placed.reference) === keyOf(at.row, at.reference)) + 1))(
      appliedPlaced(model, grammar, on.board, kept.draft, on.item),
    );
    const lines = linesOf(model, grammar, kept.draft);
    const row = at === undefined ? undefined : lines[at.row];
    const carried = carriedOf(model, on, kept.taken);
    const said = at === undefined ? undefined : saidOf(at.reference);
    const merged = said === undefined ? undefined : keptText(model, grammar, on, said, written.said, carried);
    const own =
      said === undefined
        ? written.text
        : ownWith({ words: [...carried.words, ...ownWords(model, on, said)], ...((context) => (context === undefined ? {} : { context }))(carried.context ?? said.context) });
    const text = merged !== undefined && sameJson(actionIn(model, grammar, on, merged), actionIn(model, grammar, on, written.text)) ? merged : own;
    const lone = at !== undefined && row !== undefined && isAlone(grammar, row.body, at.reference);
    const shared = at === undefined || lone ? undefined : sharedInPlace(model, grammar, lines, at, text);

    return at === undefined || row === undefined || after.some((placed) => moves(model, on, placed.entry))
      ? undefined
      : lone
        ? { draft: draftOf(lines.with(at.row, { ...row, body: inPlaceBody(model, grammar, row.body, at.reference, text) })), text }
        : shared === undefined
          ? undefined
          : { draft: shared, text };
  };

  const others = (placement: Placement): number => othersAccepted(model, grammar, on, press, placement.draft);

  return [
    ...(staying || alone ? [inItsPlace()].flatMap((placement) => (placement === undefined || others(placement) < others(atEnd) ? [] : [placement])) : []),
    atEnd,
  ];
};

/**
 * How many of the item's entries the press doesn't replace, a note or a
 * reopen among them, the fold accepts on the item, stepping a draft's
 * entries onto the board: a place for the press that has the fold accept
 * fewer than another, as an in-place rewrite before a note on a task the
 * press closes, costs the item what was typed after it.
 */
const othersAccepted = (model: ItemShape, grammar: Grammar, on: On, press: Entry, draft: string): number =>
  boardAccepted(projectedOf(model, grammar, on.board, draft), acceptedCount(on.board))
    .filter((accepted) => accepted.item === on.item && !replaces(model, on, press, accepted.event as unknown as Entry)).length;

/** An entry as the fold steps it. */
const queuedOf = (entry: Entry): EventOf<ItemShape> | ItemWords => ({ ...entry, in: "" }) as EventOf<ItemShape> | ItemWords;

/**
 * The place a note's press goes: on a line of its own at the latest place
 * the fold accepts it, stepping the draft's entries onto the board, the
 * draft's end, where the draft reads a line there, or a line holding a
 * reference the fold applies to the item it applies the note to put
 * before that line, before it: the item the note names, or the head of a
 * superseded question it names, as the board stands at that line, so a
 * note on a superseded question goes by the head's references before a
 * reopen of the question typed in the draft, and by the question's own
 * after it. Where neither the end nor such a line takes it, the latest
 * line the fold accepts it before, as before a reopen of a superseded
 * question on a line with no reference of its head's; the draft's end
 * where none does. And whether the item, at any of those places, is in a
 * state the fold accepts the note in.
 */
const notePlaced = (
  model: ItemShape,
  grammar: Grammar,
  on: On,
  draft: string,
  written: Readonly<{ text: string; said: Said }>,
): Readonly<{ placement: Placement; inState: boolean }> => {
  const note = eventsIn(model, grammar, written.text)[0]?.entry as Entry | undefined;
  const want = note === undefined ? undefined : decided(model, on, note);
  const lines = linesOf(model, grammar, draft);
  const placed = allPlaced(model, grammar, lines);
  // The items the fold applies each row's references to.
  const rowItems = ((targets) => (row: number): readonly number[] => placed.flatMap((each, n) => (each.row === row ? [targets[n] ?? on.item] : [])))(
    appliedTo(model, on.board, placed),
  );
  // Where the note, stepped onto a board, lands: the item the fold applies it to, and whether it accepts it as the note.
  const landing = (board: Board<ItemShape>): Readonly<{ item: number; accepted: boolean }> =>
    note === undefined
      ? { item: on.item, accepted: false }
      : ((after) => ({
          item: targetOf(board, after, on.item),
          accepted: acceptedCount(after) > acceptedCount(board) && sameJson(stated(boardAccepted(after, acceptedCount(board)).at(-1)?.event), want),
        }))(step(model, board, queuedOf(note)));
  // At each row's first reference, the row where the note lands on an item one of the row's references does, and the row where the fold accepts it at all.
  const scan = placed.reduce<Readonly<{ board: Board<ItemShape>; best: number | undefined; any: number | undefined; row: number }>>(
    (sofar, each) =>
      ((there) => ({
        board: step(model, sofar.board, queuedOf(each.entry)),
        best: there?.accepted === true && rowItems(each.row).includes(there.item) ? each.row : sofar.best,
        any: there?.accepted === true ? each.row : sofar.any,
        row: each.row,
      }))(each.row === sofar.row ? undefined : landing(sofar.board)),
    { board: on.board, best: undefined, any: undefined, row: -1 },
  );
  const atEnd = readEnd(grammar, draft, written.text);
  const endAccepts = landing(scan.board).accepted;
  const at = endAccepts ? (eventsIn(model, grammar, atEnd).length > placed.length ? undefined : scan.best) : (scan.best ?? scan.any);

  return {
    placement: { text: written.text, draft: at === undefined ? atEnd : putBefore(lines, at, written.text) },
    inState: endAccepts || scan.any !== undefined,
  };
};

/** A draft's lines with a line put in before row `at`. */
const putBefore = (lines: readonly Line[], at: number, text: string): string =>
  draftOf(lines.toSpliced(at, 0, { body: text, cr: lines[at]?.cr ?? "", references: [] }));

/**
 * What a note's press gives: its draft at the place `notePlaced` gives,
 * where the fold accepts it there; else, where the item is in a state the
 * fold accepts it in but the draft doesn't read the line there, as at the
 * end of a fenced code block left open, at the latest other place before a
 * row of the draft that it does, the draft read once for each place
 * tried; else why not, for the first place.
 */
const notePressed = (model: ItemShape, grammar: Grammar, on: On, draft: string, written: Readonly<{ text: string; said: Said }>): Pressed => {
  const { placement, inState } = notePlaced(model, grammar, on, draft, written);
  const first = judged(model, grammar, on, draft, placement);
  const lines = linesOf(model, grammar, draft);
  const rows = draft === "" ? 0 : lines.length - (draft.endsWith("\n") ? 1 : 0);
  const verdictAt = (at: number): Pressed | undefined =>
    ((each) => (each === placement.draft ? undefined : judged(model, grammar, on, draft, { draft: each, text: written.text })))(
      putBefore(lines, at, written.text),
    );
  const found = (): number | undefined =>
    Array.from({ length: rows }, (_, n) => rows - 1 - n).find((at) => ((verdict) => verdict !== undefined && "draft" in verdict)(verdictAt(at)));

  return "draft" in first || !inState ? first : ((at) => (at === undefined ? first : (verdictAt(at) ?? first)))(found());
};

/** The board once a draft's entries are stepped onto it. */
const projectedOf = (model: ItemShape, grammar: Grammar, board: Board<ItemShape>, draft: string): Board<ItemShape> =>
  project(
    model,
    board,
    eventsIn(model, grammar, draft).map((candidate) => queuedOf(candidate.entry as Entry)),
  );

/** The events the fold accepted stepping a draft's entries onto the board, as references state them. */
const acceptedOf = (board: Board<ItemShape>, after: Board<ItemShape>): readonly EventOf<ItemShape>[] =>
  boardAccepted(after, acceptedCount(board)).map((accepted) => accepted.event);

/**
 * Whether the fold, stepping the draft's entries onto the board, accepts
 * the entry written: for one that moves the item's state, as the item's
 * last accepted that does, the item then in the state its event moves it
 * to; for a note, once more than it did before the press.
 */
const isAccepted = (model: ItemShape, grammar: Grammar, on: On, before: string, after: string, wrote: Entry): boolean => {
  const want = decided(model, on, wrote);
  const is = projectedOf(model, grammar, on.board, after);
  const count = (board: Board<ItemShape>): number => acceptedOf(on.board, board).filter((event) => sameJson(stated(event), want)).length;
  const last = acceptedOf(on.board, is)
    .filter((event) => event.item === on.item && ((rule) => rule !== undefined && movesState(rule))(model.events[event.verb]))
    .at(-1);

  return moves(model, on, wrote)
    ? sameJson(stated(last), want) && itemAt(is, on.item)?.state === ruleOf(model, on, wrote)?.to
    : count(is) > count(projectedOf(model, grammar, on.board, before));
};

/** What a press gives at one place: its draft, where the draft reads what's written and the fold accepts it there; else why not. */
const judged = (model: ItemShape, grammar: Grammar, on: On, before: string, placement: Placement): Pressed => {
  const wrote = eventsIn(model, grammar, placement.text)[0]?.entry as Entry | undefined;

  return wrote === undefined
    ? { refused: "unstated" }
    : !readingOf(model, grammar, placement.draft).some((each) => sameJson(each, stated(wrote)))
      ? { refused: "unplaced" }
      : isAccepted(model, grammar, on, before, placement.draft, wrote)
        ? { draft: placement.draft }
        : { refused: "unaccepted" };
};

/**
 * A draft with an entry's reference written in by a model's grammar,
 * against the board, normalised first, as the module's header says, at
 * the first of its places the fold accepts it; or why it writes none, as
 * `Refusal` says, for the last place tried.
 */
export const pressedIn = (model: ItemShape, grammar: Grammar, draft: string, entry: Entry, writing: Writing<ItemShape>): Pressed => {
  const normal = normalized(model, entry);
  const on = onOf(writing.board, normal.item);
  const written = on === undefined ? undefined : writtenOf(model, grammar, normal, on, writing.context);
  const verdicts =
    on === undefined || written === undefined
      ? []
      : moves(model, on, normal)
        ? movingPlacements(model, grammar, on, draft, normal, written).map((placement) => judged(model, grammar, on, draft, placement))
        : [notePressed(model, grammar, on, draft, written)];

  return verdicts.find((verdict) => "draft" in verdict) ?? verdicts.at(-1) ?? { refused: "unstated" };
};

/** A draft with an entry's reference written in by a model's grammar, as `pressedIn` writes it; the draft as it is where it writes none. */
export const withEventIn = (model: ItemShape, grammar: Grammar, draft: string, entry: Entry, writing: Writing<ItemShape>): string =>
  ((result) => ("draft" in result ? result.draft : draft))(pressedIn(model, grammar, draft, entry, writing));

/** A writing on the spec's model as the writer reads any model's. */
const anyWriting = (writing: Writing): Writing<ItemShape> => writing as unknown as Writing<ItemShape>;

/** What a press gives on a draft by the spec's grammar, as `pressedIn` gives it. */
export const pressed = (draft: string, entry: Entry, writing: Writing): Pressed => pressedIn(SPEC.item, GRAMMAR, draft, entry, anyWriting(writing));

/** A draft with an entry's reference written in by the spec's grammar, as `withEventIn` writes it. */
export const withEvent = (draft: string, entry: Entry, writing: Writing): string => withEventIn(SPEC.item, GRAMMAR, draft, entry, anyWriting(writing));

/**
 * What a reference is taken back by, as the fold decides the entry on its
 * item: what it does, and an answer's letters, or, for an answer with no
 * letters or the event of a control written as words alone, a note, its
 * words; a control's words and an answer's words beside its letters are
 * typed with it, and go with it.
 */
const takenBackBy = (model: ItemShape, on: On, entry: Entry): unknown =>
  ((parts) =>
    parts === undefined
      ? undefined
      : { action: parts.action, ...(parts.letters !== undefined ? { letters: parts.letters } : parts.inWords ? { words: parts.words } : {}) })(
    partsOf(model, on, entry),
  );

/**
 * An entry as the fold decides it on its item, in parts: what it does,
 * an answer's letters, its words, and whether it is an answer or the
 * event of a control written as words alone, a note; undefined where the
 * fold reads it as no event.
 */
const partsOf = (
  model: ItemShape,
  on: On,
  entry: Entry,
): Parts | undefined => {
  const event = eventOn(model, on, normalized(model, entry));
  const rule = event === undefined || !("verb" in event) ? undefined : model.events[event.verb];
  const answer = answerRuleOf(model);
  const payload = event === undefined || !("verb" in event) || answer === undefined ? undefined : event.args?.[answer.payloadArg];
  const letters = isObject(payload) && Array.isArray(payload["letters"]) && payload["letters"].length > 0 ? payload["letters"] : undefined;
  const words =
    event === undefined || !("verb" in event)
      ? undefined
      : (textIn(rule === undefined ? undefined : event.args?.[argOfType(rule, ARG_TYPE.words) ?? ""]) ?? (isObject(payload) ? textIn(payload["words"]) : undefined));
  const answers = event !== undefined && "verb" in event && answer !== undefined && event.verb === answer.verb && event.args?.[answer.outcomeArg] === answer.outcome;
  const inWords =
    answers ||
    (event !== undefined && "verb" in event && Object.values(model.controls).some((control) => control.event === event.verb && control.form === WORDS_FORM));

  return event === undefined ? undefined : { action: actionOf(model, on, entry), letters, words, inWords, answers };
};

/** An entry as `partsOf` gives it: what it does, an answer's letters, its words, whether it is an answer or a note, and whether it is an answer. */
type Parts = Readonly<{ action: unknown; letters: readonly unknown[] | undefined; words: string | undefined; inWords: boolean; answers: boolean }>;

/** What a take-back does to one of an item's answers: writes the reference's own text as `text`, or takes it out; undefined to leave it as typed. */
type Change = Readonly<{ text: string } | { gone: true }> | undefined;

/** An answer as a take-back sees it: its line's body, its reference, and what the fold decides it is. */
type Answer = Readonly<{ body: string; reference: Reference; parts: Parts }>;

/** An answer a take-back reached but left as it was: its row in the draft the take-back gives, and its reference's text there. */
export type Kept = Readonly<{ row: number; text: string }>;

/**
 * What a take-back from an item's answers gives: the draft, and each
 * answer it reached but couldn't change, as `answersTakenBack` says which;
 * none where it changed every one.
 */
export type TakenBack = Readonly<{ draft: string; kept: readonly Kept[] }>;

/**
 * The item the fold applies each of a draft's references to, stepping the
 * draft's entries onto the board in turn: the one it acted on where it
 * accepted the entry, a superseded question's head where it applied it
 * there; the head it redirected it to, where it refused it there for any
 * reason, its state, a letter it doesn't offer or more than it picks among
 * them; else the one it names, as where it refused it as `superseded`, the
 * head picking otherwise, which it applies to neither.
 */
const appliedTo = (model: ItemShape, board: Board<ItemShape>, placed: readonly Placed[]): readonly number[] =>
  placed.reduce<Readonly<{ board: Board<ItemShape>; targets: readonly number[] }>>(
    (sofar, each) =>
      ((after) => ({
        board: after,
        targets: [...sofar.targets, targetOf(sofar.board, after, each.reference.ordinal)],
      }))(step(model, sofar.board, queuedOf(each.entry))),
    { board, targets: [] },
  ).targets;

/** The item the fold applied one entry on `ordinal` to, as `appliedTo` finds it, from the board before the entry was stepped and after. */
const targetOf = (before: Board<ItemShape>, after: Board<ItemShape>, ordinal: number): number =>
  ((refused) =>
    acceptedCount(after) > acceptedCount(before)
      ? (boardAccepted(after, acceptedCount(before)).at(-1)?.item ?? ordinal)
      : refused?.head !== undefined && refused.reason !== "superseded"
        ? refused.head
        : ordinal)(boardRefused(after, refusedCount(before)).at(-1));

/** Each reference on a draft that the fold applies to an item, as `appliedTo` finds it, in order: its own, and a superseded question's it applies to it. */
const appliedPlaced = (model: ItemShape, grammar: Grammar, board: Board<ItemShape>, draft: string, item: number): readonly Placed[] =>
  ((placed) => ((targets) => placed.filter((_, n) => targets[n] === item))(appliedTo(model, board, placed)))(allPlaced(model, grammar, linesOf(model, grammar, draft)));

/**
 * The answers to an item on a draft's lines, each with the take-back's
 * change to it: each reference the fold applies to the item, as
 * `appliedTo` finds it, its own and those to a question it superseded,
 * whose own item's kind takes answers, as `isPicked` tells, and that the
 * fold decides on that kind as the model's answer event, whether or not
 * it accepts it there; never a note, a control, or a reference on an item
 * of a kind that takes no answer.
 */
const answersIn = (
  model: ItemShape,
  grammar: Grammar,
  board: Board<ItemShape>,
  lines: readonly Line[],
  item: number,
  change: (answer: Answer) => Change,
): readonly Readonly<{ placed: Placed; change: Change }>[] =>
  ((placed) =>
    ((targets) =>
      placed.flatMap((each, n) => {
        const on = targets[n] === item ? onOf(board, each.reference.ordinal) : undefined;
        const parts = on === undefined || model.kinds[on.kind]?.words !== ANSWER_WORDS ? undefined : partsOf(model, on, each.entry);

        return parts?.answers === true ? [{ placed: each, change: change({ body: lines[each.row]?.body ?? "", reference: each.reference, parts }) }] : [];
      }))(appliedTo(model, board, placed)))(allPlaced(model, grammar, lines));

/**
 * A line with references' own text rewritten, `texts` giving each by its
 * key: all at once where every reference on the line then reads as it did
 * but those rewritten, each of which reads as its text alone; else each in
 * turn where that holds, one that wouldn't staying as typed. Only the
 * references' own text changes, so how the line opens, and so every other
 * line, reads as it did. Where all of them fit, it reads two lines once
 * each, the line as typed and the line with every rewrite spliced in, and
 * each rewrite's text alone.
 */
const rewrittenLine = (model: ItemShape, grammar: Grammar, line: Line, row: number, texts: ReadonlyMap<string, string>): string => {
  const edits = line.references.flatMap((reference, k) => ((text) => (text === undefined ? [] : [{ reference, k, text }]))(texts.get(keyOf(row, reference))));
  const before = lineReading(model, grammar, line.body);
  const spliced = (chosen: typeof edits): string =>
    chosen.toReversed().reduce((body, each) => body.slice(0, each.reference.start) + each.text + body.slice(each.reference.end), line.body);
  const fits = (chosen: typeof edits): boolean =>
    sameJson(
      lineReading(model, grammar, spliced(chosen)),
      chosen.reduce((reading, each) => reading.with(each.k, lineReading(model, grammar, each.text)[0]), before),
    );

  return spliced(fits(edits) ? edits : edits.reduce<typeof edits>((chosen, each) => (fits([...chosen, each]) ? [...chosen, each] : chosen), []));
};

/**
 * A draft with a take-back applied to every answer of an item, as `change`
 * gives it for each of those `answersIn` finds, by a model's grammar. Each
 * one `change` rewrites is rewritten in place, as `rewrittenLine` writes
 * it, and then each one it takes out is taken off as `takenEach` takes it;
 * its other references, notes, other items' references and every line the
 * grammar reads no reference on stay as typed. The answers it reached but
 * couldn't change are named kept: one whose rewrite would change how
 * another reference on its line reads, and one that can't be taken off,
 * as where words before it would run on into prose after it, `13: rotated
 * it, 12.A, thanks`, where taking its line out would move another into a
 * list item's or a block quote's block or out of one, or where its line,
 * the answer off, would open a fence round the lines after it,
 * `` 12.A, ``` `` less A.
 */
const answersTakenBack = (
  model: ItemShape,
  grammar: Grammar,
  draft: string,
  item: number,
  writing: Writing<ItemShape>,
  change: (answer: Answer) => Change,
): TakenBack => {
  const lines = linesOf(model, grammar, draft);
  const answers = answersIn(model, grammar, writing.board, lines, item, change);
  const texts = new Map(answers.flatMap(({ placed, change: one }) => (one !== undefined && "text" in one ? [[keyOf(placed.row, placed.reference), one.text] as const] : [])));
  const isGone = (one: Change): boolean => one !== undefined && "gone" in one;
  const rewritten = texts.size === 0 ? draft : draftOf(lines.map((line, row) => ({ ...line, body: rewrittenLine(model, grammar, line, row, texts) })));
  const result = !answers.some(({ change: one }) => isGone(one))
    ? rewritten
    : takenEach(model, grammar, rewritten, (each) =>
        answersIn(model, grammar, writing.board, linesOf(model, grammar, each), item, change)
          .filter(({ change: one }) => isGone(one))
          .map(({ placed }) => placed),
      ).draft;
  const left = linesOf(model, grammar, result);

  return {
    draft: result,
    kept: answersIn(model, grammar, writing.board, left, item, change)
      .filter(({ change: one }) => one !== undefined)
      .map(({ placed }) => ({ row: placed.row, text: (left[placed.row]?.body ?? "").slice(placed.reference.start, placed.reference.end) })),
  };
};

/**
 * Taking a letter back from an answer: the answer without it, its words
 * kept, where it picks other letters, `12.{A,C}: fine` less A being
 * `12.C: fine`, only its pick written anew, as the writer writes one, one
 * letter bare and several between braces in order, the rest of the
 * reference as typed, or, for words the fold reads as a pick, `12: A, C`,
 * the whole reference written with its letters, `12.C`; taken out, words
 * and all, where it picks no other, `12.A: fine` less A being gone; left
 * as typed where it doesn't pick it.
 */
const letterTakenBack =
  (grammar: Grammar, words: readonly string[], letter: string) =>
  ({ body, reference, parts }: Answer): Change =>
    ((letters) =>
      !letters.includes(letter)
        ? undefined
        : ((left) =>
            left.length === 0
              ? { gone: true }
              : ((pick) =>
                  pick === undefined
                    ? { text: referenceText(grammar, { ordinal: reference.ordinal, letters: left, ...(reference.context === undefined ? {} : { context: reference.context }) }) }
                    : { text: body.slice(reference.start, pick.start) + pickText(left, grammar.letters) + body.slice(pick.end, reference.end) })(
                  spansOf(grammar, words, body, reference)?.pick,
                ))(letters.filter((each) => each !== letter)))((parts.letters ?? []).map(String));

/**
 * Taking the words back from an answer: the answer cut at the end of its
 * pick and context where it picks letters, `12.B: fine` being `12.B`, the
 * rest as typed; taken out where it is words alone, `12: fine` being
 * gone; left as typed where it has no words, words the fold reads as a
 * pick among them.
 */
const wordsTakenBack =
  (grammar: Grammar, words: readonly string[]) =>
  ({ body, reference, parts }: Answer): Change =>
    parts.words === undefined
      ? undefined
      : parts.letters === undefined
        ? { gone: true }
        : ((spans) => (spans === undefined ? undefined : { text: body.slice(reference.start, spans.head) }))(spansOf(grammar, words, body, reference));

/** What a letter's take-back gives: the take-back, or `letter` where the letter is none the grammar reads as one, as `a` or `AB`. */
export type LetterTakenBack = TakenBack | Readonly<{ refused: "letter" }>;

/**
 * A draft with a letter taken back from every answer of an item, by a
 * model's grammar, as `answersTakenBack` reaches them and
 * `letterTakenBack` takes it: `12.A` then `12.{A,C}` less A being `12.C`.
 * No answer of the item picks it after, but those named kept. A refused
 * answer is rewritten too, so the fold may accept it once the one it
 * accepted is gone: `14.A` then `14.{A,C}` less A gives `14.C`, which it
 * then reads as picked.
 */
export const withoutLetterIn = (
  model: ItemShape,
  grammar: Grammar,
  draft: string,
  item: number,
  letter: string,
  writing: Writing<ItemShape>,
): LetterTakenBack =>
  sameJson(pickOf(letter, grammar.letters), [letter])
    ? answersTakenBack(model, grammar, draft, item, writing, letterTakenBack(grammar, wordsOf(model), letter))
    : { refused: "letter" };

/** A draft with a letter taken back from every answer of an item, by the spec's grammar, as `withoutLetterIn` takes it. */
export const withoutLetter = (draft: string, item: number, letter: string, writing: Writing): LetterTakenBack =>
  withoutLetterIn(SPEC.item, GRAMMAR, draft, item, letter, anyWriting(writing));

/**
 * A draft with the words taken back from every answer of an item, by a
 * model's grammar, as `answersTakenBack` reaches them and `wordsTakenBack`
 * takes them: `12: fine` then `12: other` being gone, `12.B: fine` being
 * `12.B`. No answer of the item has words after, but those named kept.
 */
export const withoutAnswerWordsIn = (model: ItemShape, grammar: Grammar, draft: string, item: number, writing: Writing<ItemShape>): TakenBack =>
  answersTakenBack(model, grammar, draft, item, writing, wordsTakenBack(grammar, wordsOf(model)));

/** A draft with the words taken back from every answer of an item, by the spec's grammar, as `withoutAnswerWordsIn` takes them. */
export const withoutAnswerWords = (draft: string, item: number, writing: Writing): TakenBack =>
  withoutAnswerWordsIn(SPEC.item, GRAMMAR, draft, item, anyWriting(writing));

/**
 * A draft with every reference that reads as an entry taken out by a
 * model's grammar, as `takenBackBy` compares them, normalised: each
 * reference, the words typed with it, and its separator, as `takenEach`
 * takes them; the line taken out where nothing is left on it, or nothing
 * but the list item's marker it opened on as typed. As it is where no
 * reference reads as the entry, and one that can't be taken off, as where
 * that would change how another reads, stays.
 */
export const withoutEventIn = (model: ItemShape, grammar: Grammar, draft: string, entry: Entry, writing: Writing<ItemShape>): string => {
  const on = onOf(writing.board, entry.item);
  const wanted = on === undefined ? undefined : takenBackBy(model, on, entry);
  const matching = (each: string): readonly Placed[] =>
    on === undefined ? [] : placedOf(model, grammar, each, on.item).filter((placed) => sameJson(takenBackBy(model, on, placed.entry), wanted));

  return wanted === undefined || matching(draft).length === 0 ? draft : takenEach(model, grammar, draft, matching).draft;
};

/** A draft with every reference that reads as an entry taken out by the spec's grammar, as `withoutEventIn` takes them. */
export const withoutEvent = (draft: string, entry: Entry, writing: Writing): string =>
  withoutEventIn(SPEC.item, GRAMMAR, draft, entry, anyWriting(writing));

/**
 * A draft with the words taken off every reference that reads as an entry
 * with words, by a model's grammar: each reference on the entry's item that
 * does what the entry does, as the fold decides both, with the entry's
 * words, and its letters where the entry gives some. One with letters or a
 * control's word keeps them, its context, and the indent and punctuation
 * around it, `2.B: fine` becoming `2.B`, where every other reference then
 * reads as it did, else none is changed; one with neither, the user's
 * words alone, `2: fine`, is taken out as `withoutEventIn` takes it. As it
 * is where no reference reads as the entry, or the entry has no words.
 */
export const withoutWordsIn = (model: ItemShape, grammar: Grammar, draft: string, entry: Entry, writing: Writing<ItemShape>): string => {
  const on = onOf(writing.board, entry.item);
  const wanted = on === undefined ? undefined : partsOf(model, on, entry);
  const matching = (each: string): readonly Placed[] =>
    on === undefined || wanted?.words === undefined
      ? []
      : placedOf(model, grammar, each, on.item).filter((placed) =>
          ((parts) =>
            parts !== undefined &&
            sameJson(parts.action, wanted.action) &&
            parts.words === wanted.words &&
            (wanted.letters === undefined || sameJson(parts.letters, wanted.letters)))(partsOf(model, on, placed.entry)),
        );
  const stating = (placed: Placed): boolean => placed.reference.letters !== undefined || placed.reference.word !== undefined;
  const lines = linesOf(model, grammar, draft);
  const kept = new Set(
    matching(draft)
      .filter(stating)
      .map((placed) => keyOf(placed.row, placed.reference)),
  );
  const bare = (reference: Reference): string => referenceText(grammar, sayingWith(saidOf(reference), undefined, reference.context));
  const rewritten = draftOf(
    lines.map((line, row) => ({
      ...line,
      body: line.references
        .filter((reference) => kept.has(keyOf(row, reference)))
        .toReversed()
        .reduce((body, reference) => body.slice(0, reference.start) + bare(reference) + body.slice(reference.end), line.body),
    })),
  );
  const expected = allPlaced(model, grammar, lines).map((placed) =>
    kept.has(keyOf(placed.row, placed.reference)) ? lineReading(model, grammar, bare(placed.reference))[0] : stated(placed.entry),
  );
  const after = kept.size > 0 && sameJson(readingOf(model, grammar, rewritten), expected) ? rewritten : draft;

  return matching(draft).length === 0 ? draft : takenEach(model, grammar, after, (each) => matching(each).filter((placed) => !stating(placed))).draft;
};

/** A draft with the words taken off every reference that reads as an entry, by the spec's grammar, as `withoutWordsIn` takes them. */
export const withoutWords = (draft: string, entry: Entry, writing: Writing): string =>
  withoutWordsIn(SPEC.item, GRAMMAR, draft, entry, anyWriting(writing));

/**
 * A draft with every reference to an item taken out by a model's grammar,
 * each with the separator that parts it from the rest of its line, and a
 * line left with nothing on it, or nothing but the list item's marker it
 * opened on as typed, taken out whole, as `takenEach` takes them; one that
 * can't be taken off stays. Prose that names the item, and
 * a fenced code block, are left as they are.
 */
export const withoutItemIn = (model: ItemShape, grammar: Grammar, draft: string, item: number): string =>
  takenEach(model, grammar, draft, (each) => placedOf(model, grammar, each, item)).draft;

/** A draft with every reference to an item taken out by the spec's grammar, as `withoutItemIn` takes them. */
export const withoutItem = (draft: string, item: number): string => withoutItemIn(SPEC.item, GRAMMAR, draft, item);
