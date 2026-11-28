// The user's entries written into a draft as references, by the one
// grammar eventsOf reads them by: `withEvent` writes an entry's reference,
// `withoutEvent` takes back the reference that reads as an entry,
// `withoutItem` takes an item's references out, and `referenceOf` is the
// reference an entry is written as. No `$`, no I/O.
//
// What withEvent writes is normalised first, letters once each in order
// and words on one line, their white space single, and reads back as the
// entry, compared by the item's kind, which the caller gives. A press
// changes only what it replaces: an entry that moves the item to a state,
// an answer or a control's outcome, replaces the item's references that do
// too, wherever they stand; the item's notes, its words the fold reads as a
// note, and every other item's references stay as typed. A reference is
// taken off its line only where every other reference, on that line and
// after it, then reads as it did; where it can't be, it stays, and the new
// one is written after it, so the fold steps the new one last. Where the
// last one it replaces stands alone on its line, the new one takes its
// place, keeping the words typed there, or the letters or control's word,
// where one reference states both and it does what the press does, its
// event and arguments but its payload and words the same, but not words
// the fold would read as a pick. A note goes on a line of its own before
// the item's first reference that moves its state, so the fold steps it
// while the item is open, or at the draft's end where none does.

import type { EventOf, ItemShape, ItemWords, Json } from "../../types/index.d.ts";
import { ANSWER_WORDS, ARG_TYPE, WORDS_FORM, answerRuleOf, argOfType, eventOfWords, movesState } from "../protocol/item-model.ts";
import { answerOfWords, asPick } from "../protocol/picks.ts";
import { GRAMMAR, asksQuestion, endsReference, readLines, referenceText, referencesOfLine } from "../protocol/reference-grammar.ts";
import type { Grammar, Line, Reference, Said } from "../protocol/reference-grammar.ts";
import { entriesOfLine, eventsIn, wordsOf } from "../protocol/references.ts";
import type { PersonEntry } from "../protocol/references.ts";
import { SPEC } from "../protocol/spec.ts";
import { isObject, sameJson } from "../json/fields.ts";

type Entry = PersonEntry<ItemShape>;

/** What writing an entry's reference takes beside it: the item's kind, which decides what its words are, and its context, where given. */
export type Writing = Readonly<{ kind: string; context?: string }>;

/**
 * Why a press writes nothing: `unstated`, no reference states the entry
 * on an item of its kind, or it isn't the user's or names no item;
 * `unplaced`, no place in the draft reads it where the fold would step it,
 * as where the draft ends in a fenced code block left open.
 */
export type Refusal = "unstated" | "unplaced";

/** What a press gives: the draft with the entry written in, or why it writes nothing. */
export type Pressed = Readonly<{ draft: string } | { refused: Refusal }>;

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

/** The event an entry is on an item of `kind`: the user's words decided as the fold decides them, by `answerOfWords`. */
const eventOn = (model: ItemShape, kind: string, entry: Entry): Entry | EventOf | undefined =>
  isWords(entry) ? eventOfWords(model, kind, { ...entry, in: "" }, answerOfWords) : entry;

/** The event an entry is on an item of `kind`, as a reference states it. */
const decided = (model: ItemShape, kind: string, entry: Entry): unknown => stated(eventOn(model, kind, entry));

/** Whether an entry on an item of `kind` moves the item to a state, as an answer or a control's outcome does, and a note doesn't. */
const replaces = (model: ItemShape, kind: string, entry: Entry): boolean => {
  const event = eventOn(model, kind, entry);
  const rule = event === undefined || !("verb" in event) ? undefined : model.events[event.verb];

  return rule !== undefined && movesState(rule);
};

/** What an entry does on an item of `kind`, beside what it says: its event and arguments, but its payload and its words. */
const actionOf = (model: ItemShape, kind: string, entry: Entry | undefined): unknown => {
  const event = entry === undefined ? undefined : eventOn(model, kind, entry);
  const rule = event === undefined || !("verb" in event) ? undefined : model.events[event.verb];
  const said = [rule === undefined ? undefined : argOfType(rule, ARG_TYPE.payload), rule === undefined ? undefined : argOfType(rule, ARG_TYPE.words)];

  return event === undefined || !("verb" in event)
    ? undefined
    : { verb: event.verb, args: Object.fromEntries(Object.entries(event.args ?? {}).filter(([arg]) => !said.includes(arg))) };
};

/** The words an event gives in its argument `arg`, where they're text. */
const textIn = (value: Json | undefined): string | undefined => (typeof value === "string" ? value : undefined);

/** Whether what a reference reads back as is the entry written, both decided by the item's kind. */
const matches = (model: ItemShape, kind: string, written: Entry, read: Entry): boolean =>
  decided(model, kind, read) !== undefined && sameJson(decided(model, kind, read), decided(model, kind, written));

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

/**
 * The reference a model's grammar writes for an entry, its context after
 * it where given, and what it says as read back: the first way of stating
 * it that reads back as the entry alone, decided by the item's kind;
 * undefined where no way does, as for an entry no reference states, or
 * words that would read as more or other entries.
 */
const writtenOf = (
  model: ItemShape,
  grammar: Grammar,
  entry: Entry,
  { context, kind }: Writing,
): Readonly<{ text: string; said: Said }> | undefined => {
  const item = entry.item;

  return item === undefined || entry.by !== model.person
    ? undefined
    : shapesOf(model, entry, item)
        .map((said) => referenceText(grammar, context === undefined || context.trim() === "" ? said : { ...said, context }))
        .flatMap((text) => {
          const read = eventsIn(model, grammar, text);
          const [only] = referencesOfLine(grammar, wordsOf(model), text);

          return read.length === 1 && read[0] !== undefined && only !== undefined && matches(model, kind, entry, read[0].entry)
            ? [{ text, said: saidOf(only) }]
            : [];
        })[0];
};

/** The reference a model's grammar writes for an entry, normalised first, as withEvent writes it; undefined where it writes none. */
export const referenceOf = (model: ItemShape, grammar: Grammar, entry: Entry, writing: Writing): string | undefined =>
  writtenOf(model, grammar, normalized(model, entry), writing)?.text;

/**
 * The reference that keeps what the item's line says beside the new one,
 * where one reference states both: the new letters or control's word, or
 * else the line's, with the new words, or else the line's, and the new
 * context, or else the line's. The user's words alone that the fold reads
 * as a pick on the kind are letters: the line's are not kept, and the
 * new ones keep none of the line's letters or word. Undefined where that is the new
 * reference itself, or it doesn't read back as itself alone and as one
 * entry, on a line that asks no question.
 */
const keptText = (model: ItemShape, grammar: Grammar, kind: string, line: Reference, next: Said): string | undefined => {
  const picked = (said: Said): boolean =>
    said.letters === undefined &&
    said.word === undefined &&
    said.words !== undefined &&
    model.kinds[kind]?.words === ANSWER_WORDS &&
    "letters" in answerOfWords(said.words);
  const head = next.letters !== undefined || next.word !== undefined || picked(next) ? next : line;
  const words = next.words ?? (picked(line) ? undefined : line.words);
  const context = next.context ?? line.context;
  const kept: Said = {
    ordinal: next.ordinal,
    ...(head.letters === undefined ? {} : { letters: head.letters }),
    ...(head.word === undefined ? {} : { word: head.word }),
    ...(context === undefined ? {} : { context }),
    ...(words === undefined ? {} : { words }),
  };
  const text = referenceText(grammar, kept);
  const read = referencesOfLine(grammar, wordsOf(model), text);
  const [only] = read;

  return sameJson(kept, next) ||
    read.length !== 1 ||
    only === undefined ||
    !sameJson(saidOf(only), kept) ||
    asksQuestion(grammar, text, read) ||
    eventsIn(model, grammar, text).length !== 1
    ? undefined
    : text;
};

/** A draft again from its lines. */
const draftOf = (lines: readonly Line[]): string => lines.map((line) => line.body + line.cr).join("\n");

/** Whether a reference stands alone on its line: nothing but white space before it, and white space and the punctuation a command may end on after it. */
const isAlone = (grammar: Grammar, body: string, reference: Reference): boolean =>
  body.slice(0, reference.start).trim() === "" && endsReference(grammar, body, reference.end, body.length);

/**
 * A line with a reference taken off it, with the separator that parts it
 * from the rest: the one after it where there is one, else the one before.
 */
const withoutReference = (grammar: Grammar, body: string, reference: Reference): string => {
  const after = body.slice(reference.end).trimStart();
  const before = body.slice(0, reference.start).trimEnd();

  return (
    grammar.separators.includes(after.charAt(0))
      ? before + (before === "" ? "" : " ") + after.slice(1).trimStart()
      : (grammar.separators.includes(before.charAt(before.length - 1)) ? before.slice(0, -1).trimEnd() : before) +
        body.slice(reference.end)
  ).trimEnd();
};

/** A draft with `text` added at its end, on a line of its own. */
const appended = (draft: string, text: string): string =>
  `${draft === "" || draft.endsWith("\n") ? draft : `${draft}\n`}${text}\n`;

/** A reference to an item on a line of a draft: the line's row, the reference, and the entry it reads as there. */
type Placed = Readonly<{ row: number; reference: Reference; entry: Entry }>;

/** Each reference to an item on a text's lines that reads as an entry, in order, with the entry it reads as on its line. */
const placedOf = (model: ItemShape, grammar: Grammar, lines: readonly Line[], item: number): readonly Placed[] =>
  lines.flatMap((line, row) => {
    const entries = entriesOfLine(model, grammar, line);

    return line.references.flatMap((reference, k) => {
      const entry = entries[k];

      return reference.ordinal === item && entry !== undefined ? [{ row, reference, entry }] : [];
    });
  });

/** A draft's lines, read by a model's grammar. */
const linesOf = (model: ItemShape, grammar: Grammar, draft: string): readonly Line[] => readLines(grammar, wordsOf(model), draft);

/** The entries a draft reads as, in order, as references state them. */
const readingOf = (model: ItemShape, grammar: Grammar, draft: string): readonly unknown[] =>
  eventsIn(model, grammar, draft).map((candidate) => stated(candidate.entry));

/** Whether `after` reads as `before` with one entry, `gone`, taken out, every other as it was and where it was. */
const lessOne = (before: readonly unknown[], after: readonly unknown[], gone: unknown): boolean => {
  const at = before.findIndex((each, n) => n >= after.length || !sameJson(each, after[n]));

  return after.length === before.length - 1 && at >= 0 && sameJson(before[at], gone) && sameJson(before.slice(at + 1), after.slice(at));
};

/**
 * A draft with a placed reference taken off its line, with its
 * separator, and the line taken out where nothing is left on it; undefined
 * where that would change how any other reference reads, on its line or
 * after it.
 */
const takenOff = (model: ItemShape, grammar: Grammar, draft: string, placed: Placed): string | undefined => {
  const lines = linesOf(model, grammar, draft);
  const line = lines[placed.row];
  const body = line === undefined ? "" : withoutReference(grammar, line.body, placed.reference);
  const after = line === undefined ? draft : draftOf(body.trim() === "" ? lines.toSpliced(placed.row, 1) : lines.with(placed.row, { ...line, body }));

  return lessOne(readingOf(model, grammar, draft), readingOf(model, grammar, after), stated(placed.entry)) ? after : undefined;
};

/** The references to an item a draft holds that move its state, read on their lines and decided by its kind. */
const movingOf = (model: ItemShape, grammar: Grammar, kind: string, draft: string, item: number): readonly Placed[] =>
  placedOf(model, grammar, linesOf(model, grammar, draft), item).filter((placed) => replaces(model, kind, placed.entry));

/**
 * A draft with every reference to an item that moves its state taken off
 * but its last, last first, each where `takenOff` may take it; one it may
 * not stays.
 */
const pruned = (model: ItemShape, grammar: Grammar, kind: string, draft: string, item: number): string => {
  const count = movingOf(model, grammar, kind, draft, item).length;

  return Array.from({ length: Math.max(count - 1, 0) }, (_, n) => count - 2 - n).reduce((sofar, k) => {
    const placed = movingOf(model, grammar, kind, sofar, item)[k];

    return placed === undefined ? sofar : (takenOff(model, grammar, sofar, placed) ?? sofar);
  }, draft);
};

/**
 * The draft a written reference goes into, before it's checked: for an
 * entry that moves the item's state, in place of the item's last
 * reference that does, its others taken off, where that one stands alone
 * on its line, keeping what it says that the new one can state beside its
 * own; else at the draft's end, that one taken off its line where it may
 * be. For a note, on a line of its own before the line of the item's first
 * reference that moves its state, or at the draft's end where none does.
 */
const placed = (
  model: ItemShape,
  grammar: Grammar,
  kind: string,
  draft: string,
  item: number,
  moving: boolean,
  written: Readonly<{ text: string; said: Said }>,
): Readonly<{ draft: string; text: string }> => {
  const kept = moving ? pruned(model, grammar, kind, draft, item) : draft;
  const lines = linesOf(model, grammar, kept);
  const theirs = movingOf(model, grammar, kind, kept, item);
  const last = theirs.at(-1);
  const first = theirs[0];
  const line = last === undefined ? undefined : lines[last.row];
  const merged = last === undefined ? undefined : keptText(model, grammar, kind, last.reference, written.said);
  const action = (text: string): unknown => actionOf(model, kind, eventsIn(model, grammar, text)[0]?.entry as Entry | undefined);
  const text = merged !== undefined && sameJson(action(merged), action(written.text)) ? merged : written.text;

  return !moving
    ? {
        text: written.text,
        draft:
          first === undefined
            ? appended(kept, written.text)
            : draftOf(lines.toSpliced(first.row, 0, { body: written.text, cr: lines[first.row]?.cr ?? "", references: [] })),
      }
    : last === undefined || line === undefined
      ? { text: written.text, draft: appended(kept, written.text) }
      : isAlone(grammar, line.body, last.reference)
        ? { text, draft: draftOf(lines.with(last.row, { ...line, body: text })) }
        : { text: written.text, draft: appended(takenOff(model, grammar, kept, last) ?? kept, written.text) };
};

/** The entries a draft reads as for an item, in order. */
const entriesFor = (model: ItemShape, grammar: Grammar, draft: string, item: number): readonly Entry[] =>
  eventsIn(model, grammar, draft)
    .map((candidate) => candidate.entry as Entry)
    .filter((each) => each.item === item);

/**
 * Whether a draft reads an entry where the fold steps it: for one that
 * moves the item's state, as the item's last entry that does; for a note,
 * as the one entry the draft reads beyond the draft before it, every
 * other where it was.
 */
const isPlaced = (model: ItemShape, grammar: Grammar, kind: string, before: string, after: string, entry: Entry): boolean => {
  const was = readingOf(model, grammar, before);
  const is = readingOf(model, grammar, after);
  const added = is.find((each, n) => n >= was.length || !sameJson(each, was[n]));
  const last = entryOfMoving(model, grammar, kind, after, entry);

  return replaces(model, kind, entry)
    ? last !== undefined && matches(model, kind, entry, last)
    : added !== undefined && lessOne(is, was, added) && sameJson(added, stated(entry));
};

/** The item's last entry in a draft that moves its state, decided by its kind. */
const entryOfMoving = (model: ItemShape, grammar: Grammar, kind: string, draft: string, entry: Entry): Entry | undefined =>
  entry.item === undefined ? undefined : entriesFor(model, grammar, draft, entry.item).filter((each) => replaces(model, kind, each)).at(-1);

/**
 * A draft with an entry's reference written in by a model's grammar,
 * normalised first, as the module's header says; or why it writes none:
 * `unstated` where no reference states the entry on an item of the kind,
 * and `unplaced` where the draft doesn't read what was written where the
 * fold would step it, as at the end of a fenced code block left open.
 */
export const pressedIn = (model: ItemShape, grammar: Grammar, draft: string, entry: Entry, writing: Writing): Pressed => {
  const normal = normalized(model, entry);
  const written = writtenOf(model, grammar, normal, writing);
  const item = normal.item;
  const after =
    written === undefined || item === undefined
      ? undefined
      : placed(model, grammar, writing.kind, draft, item, replaces(model, writing.kind, normal), written);
  const wrote = after === undefined ? undefined : (eventsIn(model, grammar, after.text)[0]?.entry as Entry | undefined);

  return after === undefined || wrote === undefined
    ? { refused: "unstated" }
    : isPlaced(model, grammar, writing.kind, draft, after.draft, wrote)
      ? { draft: after.draft }
      : { refused: "unplaced" };
};

/** A draft with an entry's reference written in by a model's grammar, as `pressedIn` writes it; the draft as it is where it writes none. */
export const withEventIn = (model: ItemShape, grammar: Grammar, draft: string, entry: Entry, writing: Writing): string =>
  ((result) => ("draft" in result ? result.draft : draft))(pressedIn(model, grammar, draft, entry, writing));

/** What a press gives on a draft by the spec's grammar, as `pressedIn` gives it. */
export const pressed = (draft: string, entry: Entry, writing: Writing): Pressed => pressedIn(SPEC.item, GRAMMAR, draft, entry, writing);

/** A draft with an entry's reference written in by the spec's grammar, as `withEventIn` writes it. */
export const withEvent = (draft: string, entry: Entry, writing: Writing): string => withEventIn(SPEC.item, GRAMMAR, draft, entry, writing);

/**
 * A draft with the reference that reads as an entry taken out by a model's
 * grammar, the last where several do, the entry and each reference's
 * compared normalised: that reference alone, words typed after an
 * answer's letters with it, as it reads them, and its separator; the line
 * taken out where nothing is left on it. As it is where no reference
 * reads as the entry, or taking it off would change how another reads, on
 * its line or after it.
 */
export const withoutEventIn = (model: ItemShape, grammar: Grammar, draft: string, entry: Entry): string => {
  const wanted = stated(normalized(model, entry));
  const found =
    entry.item === undefined
      ? undefined
      : placedOf(model, grammar, linesOf(model, grammar, draft), entry.item).findLast((each) =>
          sameJson(stated(normalized(model, each.entry)), wanted),
        );

  return found === undefined ? draft : (takenOff(model, grammar, draft, found) ?? draft);
};

/** A draft with the reference that reads as an entry taken out by the spec's grammar, as `withoutEventIn` takes it. */
export const withoutEvent = (draft: string, entry: Entry): string => withoutEventIn(SPEC.item, GRAMMAR, draft, entry);

/**
 * A draft with every reference to an item taken out by a model's grammar:
 * each with the separator that parts it from the rest of its line, and a
 * line left with nothing on it taken out whole. Prose that names the item,
 * and a fenced code block, are left as they are.
 */
export const withoutItemIn = (model: ItemShape, grammar: Grammar, draft: string, item: number): string =>
  draftOf(
    readLines(grammar, wordsOf(model), draft).flatMap((line) => {
      const theirs = line.references.filter((reference) => reference.ordinal === item);
      const body = theirs.toReversed().reduce((sofar, reference) => withoutReference(grammar, sofar, reference), line.body);

      return theirs.length === 0 ? [line] : body.trim() === "" ? [] : [{ ...line, body }];
    }),
  );

/** A draft with every reference to an item taken out by the spec's grammar. */
export const withoutItem = (draft: string, item: number): string => withoutItemIn(SPEC.item, GRAMMAR, draft, item);
