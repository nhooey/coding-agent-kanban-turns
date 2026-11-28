// The person's entries written into a draft as references, by the one
// grammar eventsOf reads them by: `withEvent` writes an entry's reference,
// `withoutItem` takes an item's references out, and `referenceOf` is the
// reference an entry is written as. No `$`, no I/O.
//
// What withEvent writes is normalised first, letters once each in order
// and words on one line, their white space single; it reads back as the
// entry, compared by the item's kind where the caller gives it, and
// otherwise as entries, the person's words alone standing for an answer in
// words and a note alike, as the fold decides them by the kind. An entry
// no reference states leaves the draft as it is. A written entry leaves
// the draft naming its item once: the item's other references come out,
// and where its last stands alone on its line, the new one takes its
// place, keeping the words typed there, or the letters or control's word,
// where one reference states both.

import type { EventOf, ItemShape, ItemWords, Json } from "../../types/index.d.ts";
import { ARG_TYPE, WORDS_FORM, answerRuleOf, argOfType, eventOfWords } from "../protocol/item-model.ts";
import { answerOfWords, asPick } from "../protocol/picks.ts";
import { GRAMMAR, asksQuestion, endsReference, readLines, referenceText, referencesOfLine } from "../protocol/reference-grammar.ts";
import type { Grammar, Line, Reference, Said } from "../protocol/reference-grammar.ts";
import { eventsIn, wordsOf } from "../protocol/references.ts";
import type { PersonEntry } from "../protocol/references.ts";
import { SPEC } from "../protocol/spec.ts";
import { isObject, sameJson } from "../json/fields.ts";

type Entry = PersonEntry<ItemShape>;

/** What writing an entry's reference takes beside it: the item's context, and its kind, where the caller knows it. */
export type Writing = Readonly<{ context?: string; kind?: string }>;

/** Whether an entry is the person's words about an item, rather than an event. */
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

/** The event an entry is on an item of `kind`: the person's words decided as the fold decides them, by `answerOfWords`. */
const decided = (model: ItemShape, kind: string, entry: Entry): unknown =>
  stated(isWords(entry) ? eventOfWords(model, kind, { ...entry, in: "" }, answerOfWords) : entry);

/** The words an event gives in its argument `arg`, where they're text. */
const textIn = (value: Json | undefined): string | undefined => (typeof value === "string" ? value : undefined);

/** The person's words alone that some kind of the model decides as the event, where there are such words. */
const asWords = (model: ItemShape, entry: Entry): Omit<ItemWords, "in"> | undefined => {
  const rule = isWords(entry) ? undefined : model.events[entry.verb];
  const wordsArg = rule === undefined ? undefined : argOfType(rule, ARG_TYPE.words);
  const payloadArg = rule === undefined ? undefined : argOfType(rule, ARG_TYPE.payload);
  const payload = payloadArg === undefined || isWords(entry) ? undefined : entry.args?.[payloadArg];
  const words =
    isWords(entry) || entry.item === undefined
      ? undefined
      : (textIn(wordsArg === undefined ? undefined : entry.args?.[wordsArg]) ?? (isObject(payload) ? textIn(payload["words"]) : undefined));
  const said = words === undefined || entry.item === undefined ? undefined : { item: entry.item, by: entry.by, words };

  return said !== undefined && Object.keys(model.kinds).some((kind) => sameJson(decided(model, kind, said), stated(entry)))
    ? said
    : undefined;
};

/**
 * Whether what a reference reads back as is the entry written: by the
 * item's kind, where the caller gives it; else as read, or, where it reads
 * as the person's words alone, as the words the entry is on some kind.
 */
const matches = (model: ItemShape, kind: string | undefined, written: Entry, read: Entry): boolean =>
  kind !== undefined
    ? decided(model, kind, read) !== undefined && sameJson(decided(model, kind, read), decided(model, kind, written))
    : sameJson(stated(read), stated(written)) || (isWords(read) && sameJson(stated(read), stated(asWords(model, written) ?? written)));

/** Each way a reference may state an entry: an answer, a control's word, or the person's words alone. */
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
 * it that reads back as the entry alone; undefined where no way does, as
 * for an entry no reference states, or words that would read as more or
 * other entries.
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
export const referenceOf = (model: ItemShape, grammar: Grammar, entry: Entry, writing: Writing = {}): string | undefined =>
  writtenOf(model, grammar, normalized(model, entry), writing)?.text;

/**
 * The reference that keeps what the item's line says beside the new one,
 * where one reference states both: the new letters or control's word, or
 * else the line's, with the new words, or else the line's, and the new
 * context, or else the line's. Undefined where that is the new reference
 * itself, or it doesn't read back as itself alone and as one entry, on a
 * line that asks no question.
 */
const keptText = (model: ItemShape, grammar: Grammar, line: Reference, next: Said): string | undefined => {
  const head = next.letters !== undefined || next.word !== undefined ? next : line;
  const words = next.words ?? line.words;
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

/**
 * A text's lines with every reference to an item taken out but `kept`:
 * each with the separator that parts it from the rest of its line, and a
 * line left with nothing on it taken out whole.
 */
const withoutReferences = (grammar: Grammar, lines: readonly Line[], item: number, kept?: Reference): readonly Line[] =>
  lines.flatMap((line) => {
    const theirs = line.references.filter((reference) => reference.ordinal === item && reference !== kept);
    const body = theirs.toReversed().reduce((sofar, reference) => withoutReference(grammar, sofar, reference), line.body);

    return theirs.length === 0 ? [line] : body.trim() === "" ? [] : [{ ...line, body }];
  });

/** The item's last reference in a text's lines, with the line it stands on; undefined where none names the item. */
const lastOf = (lines: readonly Line[], item: number | undefined): Readonly<{ row: number; line: Line; last: Reference }> | undefined => {
  const row = lines.findLastIndex((line) => line.references.some((reference) => reference.ordinal === item));
  const line = lines[row];
  const last = line?.references.findLast((reference) => reference.ordinal === item);

  return line === undefined || last === undefined ? undefined : { row, line, last };
};

/**
 * A draft with an entry's reference written in by a model's grammar,
 * normalised first: every other reference to the item taken out, as
 * `withoutItemIn` takes them, but its last, which the new one takes the
 * place of where it stands alone on its line, keeping what it says that
 * the new one can state beside its own; else the new one at the draft's
 * end on a line of its own, the item's last reference taken off the line
 * it shares. So the draft names the item once. The draft as it is where
 * the grammar writes no reference for the entry. A fenced code block's
 * lines are left as they are.
 */
export const withEventIn = (model: ItemShape, grammar: Grammar, draft: string, entry: Entry, writing: Writing = {}): string => {
  const written = writtenOf(model, grammar, normalized(model, entry), writing);
  const read = readLines(grammar, wordsOf(model), draft);
  const lines =
    entry.item === undefined
      ? read
      : readLines(grammar, wordsOf(model), draftOf(withoutReferences(grammar, read, entry.item, lastOf(read, entry.item)?.last)));
  const found = lastOf(lines, entry.item);

  return written === undefined
    ? draft
    : found === undefined
      ? appended(draftOf(lines), written.text)
      : isAlone(grammar, found.line.body, found.last)
        ? draftOf(lines.with(found.row, { ...found.line, body: keptText(model, grammar, found.last, written.said) ?? written.text }))
        : appended(draftOf(lines.with(found.row, { ...found.line, body: withoutReference(grammar, found.line.body, found.last) })), written.text);
};

/** A draft with an entry's reference written in by the spec's grammar, as `withEventIn` writes it. */
export const withEvent = (draft: string, entry: Entry, writing?: Writing): string =>
  withEventIn(SPEC.item, GRAMMAR, draft, entry, writing);

/**
 * A draft with every reference to an item taken out by a model's grammar:
 * each with the separator that parts it from the rest of its line, and a
 * line left with nothing on it taken out whole. Prose that names the item,
 * and a fenced code block, are left as they are.
 */
export const withoutItemIn = (model: ItemShape, grammar: Grammar, draft: string, item: number): string =>
  draftOf(withoutReferences(grammar, readLines(grammar, wordsOf(model), draft), item));

/** A draft with every reference to an item taken out by the spec's grammar. */
export const withoutItem = (draft: string, item: number): string => withoutItemIn(SPEC.item, GRAMMAR, draft, item);
