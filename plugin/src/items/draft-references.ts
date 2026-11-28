// The user's entries written into a draft as references, by the one
// grammar eventsOf reads them by, against the board the draft's entries
// will be stepped onto: `withEvent` writes an entry's reference,
// `withoutEvent` takes back the reference that reads as an entry,
// `withoutItem` takes an item's references out, and `referenceOf` is the
// reference an entry is written as. No `$`, no I/O.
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
// notes and every other item's references stay as typed. A reference is
// taken off its line only where every other reference, on that line and
// after it, then reads as it did; where it can't be, it stays. Where the
// last one a press replaces stands alone on its line, the new one takes
// its place, keeping the words typed there, or the letters or control's
// word, where one reference states both and it does what the press does,
// but not words the fold reads as a pick; words typed on a reference the
// press took off go with the new one where it states them. A note goes
// where the fold steps it while the item is open: after the item's last
// reference that opens it, before the first after that one that closes it.
//
// The fold is the judge: a press is written only where, the draft's
// entries stepped onto the board, the fold accepts the entry written, as
// the item's last that moves its state, the item then in the state its
// event moves it to, or as a note. A press taken back leaves the board as
// it would be with that entry never queued.

import type { EventOf, ItemShape, ItemWords, Json } from "../../types/index.d.ts";
import { ANSWER_WORDS, ARG_TYPE, WORDS_FORM, answerRuleOf, argOfType, eventOfWords, movesState } from "../protocol/item-model.ts";
import type { AnswerReading, SpecItem } from "../protocol/item-model.ts";
import { asPick } from "../protocol/picks.ts";
import { GRAMMAR, asksQuestion, endsReference, readLines, referenceText, referencesOfLine } from "../protocol/reference-grammar.ts";
import type { Grammar, Line, Reference, Said } from "../protocol/reference-grammar.ts";
import { entriesOfLine, eventsIn, wordsOf } from "../protocol/references.ts";
import type { PersonEntry } from "../protocol/references.ts";
import { SPEC } from "../protocol/spec.ts";
import { isObject, sameJson } from "../json/fields.ts";
import type { Board } from "./board.ts";
import { project } from "./fold.ts";
import { answerReadingOf } from "./shapes.ts";

type Entry = PersonEntry<ItemShape>;

/** What writing an entry's reference takes beside it: the board the draft's entries are stepped onto, which holds the item, and the item's context, where given. */
export type Writing<M extends ItemShape = SpecItem> = Readonly<{ board: Board<M>; context?: string }>;

/**
 * Why a press writes nothing: `unstated`, no reference states the entry
 * on its item, or it isn't the user's or names no item on the board;
 * `unplaced`, the draft wouldn't read what's written, as where it ends in a
 * fenced code block left open; `unaccepted`, the fold, stepping the
 * draft's entries onto the board, wouldn't accept it where it's written,
 * as an answer to a closed question, or a reference the press can't take
 * off its line that would close the item first.
 */
export type Refusal = "unstated" | "unplaced" | "unaccepted";

/** What a press gives: the draft with the entry written in, or why it writes nothing. */
export type Pressed = Readonly<{ draft: string } | { refused: Refusal }>;

/** The item an entry is on, as the writer reads it: its kind, how the fold reads the user's words as its answer, and the board it's on. */
type On = Readonly<{ item: number; kind: string; reading: AnswerReading; board: Board<ItemShape> }>;

/** The item a board holds by its ordinal, as the writer reads it. */
const onOf = (board: Board<ItemShape>, item: number | undefined): On | undefined =>
  ((found) => (found === undefined ? undefined : { item: found.id, kind: found.kind, reading: answerReadingOf(found.response), board }))(
    board.items.find((each) => each.id === item),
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

/**
 * The reference that keeps what the item's line says beside the new one,
 * where one reference states both: the new letters or control's word, or
 * else the line's, with the new words, or else the line's, or else
 * `carried`, words typed on a reference the press took off, and the new
 * context, or else the line's. The user's words alone that the fold reads
 * as a pick on the item are letters: the line's are not kept, and new
 * ones keep none of the line's letters or word. Undefined where that is
 * the new reference itself, or it doesn't read back as itself alone and
 * as one entry, on a line that asks no question.
 */
const keptText = (model: ItemShape, grammar: Grammar, on: On, line: Said, next: Said, carried: string | undefined): string | undefined => {
  const head = next.letters !== undefined || next.word !== undefined || isPicked(model, on, next) ? next : line;
  const words = next.words ?? (isPicked(model, on, line) ? undefined : line.words) ?? carried;
  const context = next.context ?? line.context;
  const kept: Said = {
    ordinal: next.ordinal,
    ...(head.letters === undefined ? {} : { letters: head.letters }),
    ...(head.word === undefined ? {} : { word: head.word }),
    ...(context === undefined ? {} : { context }),
    ...(words === undefined ? {} : { words }),
  };

  return sameJson(kept, next) ? undefined : alone(model, grammar, kept);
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

/**
 * A draft with placed references taken off their lines in one pass, each
 * with its separator, and a line taken out where nothing is left on it;
 * undefined where that would change how any other reference reads, on
 * their lines or after them.
 */
const takenOff = (model: ItemShape, grammar: Grammar, draft: string, gone: readonly Placed[]): string | undefined => {
  const keys = new Set(gone.map((placed) => keyOf(placed.row, placed.reference)));
  const lines = linesOf(model, grammar, draft);
  const after = draftOf(
    lines.flatMap((line, row) => {
      const theirs = line.references.filter((reference) => keys.has(keyOf(row, reference)));
      const body = theirs.toReversed().reduce((sofar, reference) => withoutReference(grammar, sofar, reference), line.body);

      return theirs.length === 0 ? [line] : body.trim() === "" ? [] : [{ ...line, body }];
    }),
  );
  const left = allPlaced(model, grammar, lines)
    .filter((placed) => !keys.has(keyOf(placed.row, placed.reference)))
    .map((placed) => stated(placed.entry));

  return sameJson(readingOf(model, grammar, after), left) ? after : undefined;
};

/**
 * A draft with the references `select` picks taken off: in one pass where
 * `takenOff` may, else each, last first, where it may take it, one it may
 * not staying; and whether the one pass took them all.
 */
const takenEach = (
  model: ItemShape,
  grammar: Grammar,
  draft: string,
  select: (draft: string) => readonly Placed[],
): Readonly<{ draft: string; whole: boolean }> => {
  const gone = select(draft);
  const once = takenOff(model, grammar, draft, gone);

  return once !== undefined
    ? { draft: once, whole: true }
    : {
        draft: Array.from({ length: gone.length }, (_, n) => gone.length - 1 - n).reduce((sofar, k) => {
          const placed = select(sofar)[k];

          return placed === undefined ? sofar : (takenOff(model, grammar, sofar, [placed]) ?? sofar);
        }, draft),
        whole: false,
      };
};

/** The last words typed on references the press takes off, but words the fold reads as a pick. */
const carriedOf = (model: ItemShape, on: On, gone: readonly Placed[]): string | undefined =>
  gone
    .map((placed) => saidOf(placed.reference))
    .filter((said) => said.words !== undefined && !isPicked(model, on, said))
    .at(-1)?.words;

/** A written reference with carried words beside its own, where it gives none and one reference states both, doing what it does. */
const withCarried = (
  model: ItemShape,
  grammar: Grammar,
  on: On,
  written: Readonly<{ text: string; said: Said }>,
  carried: string | undefined,
): string | undefined =>
  carried === undefined || written.said.words !== undefined ? undefined : alone(model, grammar, { ...written.said, words: carried });

/** What the entry a reference's text reads as does on its item, its payload and words aside. */
const actionIn = (model: ItemShape, grammar: Grammar, on: On, text: string): unknown =>
  actionOf(model, on, eventsIn(model, grammar, text)[0]?.entry as Entry | undefined);

/**
 * The draft a press of an entry that moves the item's state goes into,
 * and the reference it writes: the item's references the press replaces
 * taken off, but the last where it stands alone on its line, which the new
 * one takes the place of, keeping what it says that the new one can state
 * beside its own and words a reference taken off gave; else at the
 * draft's end, with those words.
 */
const movingPlaced = (
  model: ItemShape,
  grammar: Grammar,
  on: On,
  draft: string,
  press: Entry,
  written: Readonly<{ text: string; said: Said }>,
): Readonly<{ draft: string; text: string }> => {
  const replacedIn = (each: string): readonly Placed[] =>
    placedOf(model, grammar, each, on.item).filter((placed) => replaces(model, on, press, placed.entry));
  const last = replacedIn(draft).at(-1);
  const line = last === undefined ? undefined : linesOf(model, grammar, draft)[last.row];
  const inPlace = last !== undefined && line !== undefined && isAlone(grammar, line.body, last.reference);
  const select = (each: string): readonly Placed[] => (inPlace ? replacedIn(each).slice(0, -1) : replacedIn(each));
  const kept = takenEach(model, grammar, draft, select);
  const carried = kept.whole ? carriedOf(model, on, select(draft)) : undefined;
  const own = withCarried(model, grammar, on, written, carried) ?? written.text;
  const at = inPlace ? replacedIn(kept.draft).at(-1) : undefined;
  const lines = linesOf(model, grammar, kept.draft);
  const merged = at === undefined ? undefined : keptText(model, grammar, on, saidOf(at.reference), written.said, carried);
  const text = merged !== undefined && sameJson(actionIn(model, grammar, on, merged), actionIn(model, grammar, on, written.text)) ? merged : own;
  const row = at === undefined ? undefined : lines[at.row];

  return at === undefined || row === undefined
    ? { draft: appended(kept.draft, own), text: own }
    : { draft: draftOf(lines.with(at.row, { ...row, body: text })), text };
};

/**
 * The draft a note's press goes into: on a line of its own after the
 * item's last reference that opens it, to a state the note fires from,
 * before the first after that one that moves it to another, or at the
 * draft's end where none does.
 */
const notePlaced = (
  model: ItemShape,
  grammar: Grammar,
  on: On,
  draft: string,
  press: Entry,
  written: Readonly<{ text: string; said: Said }>,
): Readonly<{ draft: string; text: string }> => {
  const from = ruleOf(model, on, press)?.from ?? [];
  const theirs = placedOf(model, grammar, draft, on.item);
  const opens = (placed: Placed): boolean => ((to) => to !== undefined && from.includes(to))(ruleOf(model, on, placed.entry)?.to);
  const opened = theirs.findLastIndex(opens);
  const closer = theirs.find((placed, n) => n > opened && moves(model, on, placed.entry) && !opens(placed));
  const lines = linesOf(model, grammar, draft);

  return {
    text: written.text,
    draft:
      closer === undefined
        ? appended(draft, written.text)
        : draftOf(lines.toSpliced(closer.row, 0, { body: written.text, cr: lines[closer.row]?.cr ?? "", references: [] })),
  };
};

/** The board once a draft's entries are stepped onto it. */
const projectedOf = (model: ItemShape, grammar: Grammar, board: Board<ItemShape>, draft: string): Board<ItemShape> =>
  project(
    model,
    board,
    eventsIn(model, grammar, draft).map((candidate) => ({ ...candidate.entry, in: "" }) as EventOf<ItemShape> | ItemWords),
  );

/** The events the fold accepted stepping a draft's entries onto the board, as references state them. */
const acceptedOf = (board: Board<ItemShape>, after: Board<ItemShape>): readonly EventOf<ItemShape>[] =>
  after.accepted.slice(board.accepted.length).map((accepted) => accepted.event);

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
    ? sameJson(stated(last), want) && is.items.find((item) => item.id === on.item)?.state === ruleOf(model, on, wrote)?.to
    : count(is) > count(projectedOf(model, grammar, on.board, before));
};

/**
 * A draft with an entry's reference written in by a model's grammar,
 * against the board, normalised first, as the module's header says; or
 * why it writes none, as `Refusal` says.
 */
export const pressedIn = (model: ItemShape, grammar: Grammar, draft: string, entry: Entry, writing: Writing<ItemShape>): Pressed => {
  const normal = normalized(model, entry);
  const on = onOf(writing.board, normal.item);
  const written = on === undefined ? undefined : writtenOf(model, grammar, normal, on, writing.context);
  const after =
    on === undefined || written === undefined
      ? undefined
      : (moves(model, on, normal) ? movingPlaced : notePlaced)(model, grammar, on, draft, normal, written);
  const wrote = after === undefined ? undefined : (eventsIn(model, grammar, after.text)[0]?.entry as Entry | undefined);

  return on === undefined || after === undefined || wrote === undefined
    ? { refused: "unstated" }
    : !readingOf(model, grammar, after.draft).some((each) => sameJson(each, stated(wrote)))
      ? { refused: "unplaced" }
      : isAccepted(model, grammar, on, draft, after.draft, wrote)
        ? { draft: after.draft }
        : { refused: "unaccepted" };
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
 * A draft with the reference that reads as an entry taken out by a model's
 * grammar, the last where several do, each compared with the entry as the
 * fold decides both on the item, normalised: that reference alone, words
 * typed after an answer's letters with it, and its separator; the line
 * taken out where nothing is left on it. As it is where no reference reads
 * as the entry, or taking it off would change how another reads, on its
 * line or after it.
 */
export const withoutEventIn = (model: ItemShape, grammar: Grammar, draft: string, entry: Entry, writing: Writing<ItemShape>): string => {
  const on = onOf(writing.board, entry.item);
  const wanted = on === undefined ? undefined : decided(model, on, normalized(model, entry));
  const found =
    on === undefined || wanted === undefined
      ? undefined
      : placedOf(model, grammar, draft, on.item).findLast((each) => sameJson(decided(model, on, normalized(model, each.entry)), wanted));

  return found === undefined ? draft : (takenOff(model, grammar, draft, [found]) ?? draft);
};

/** A draft with the reference that reads as an entry taken out by the spec's grammar, as `withoutEventIn` takes it. */
export const withoutEvent = (draft: string, entry: Entry, writing: Writing): string =>
  withoutEventIn(SPEC.item, GRAMMAR, draft, entry, anyWriting(writing));

/**
 * A draft with every reference to an item taken out by a model's grammar,
 * each with the separator that parts it from the rest of its line, and a
 * line left with nothing on it taken out whole, where every other
 * reference then reads as it did; one that can't be taken off so stays.
 * Prose that names the item, and a fenced code block, are left as they are.
 */
export const withoutItemIn = (model: ItemShape, grammar: Grammar, draft: string, item: number): string =>
  takenEach(model, grammar, draft, (each) => placedOf(model, grammar, each, item)).draft;

/** A draft with every reference to an item taken out by the spec's grammar, as `withoutItemIn` takes them. */
export const withoutItem = (draft: string, item: number): string => withoutItemIn(SPEC.item, GRAMMAR, draft, item);
