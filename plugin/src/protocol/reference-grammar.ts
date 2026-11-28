// The reference grammar of the person's own text: an item's ordinal, then
// its letters, a control's word, a context in parentheses and the person's
// words, each by the spec's `reference` pieces and the words a list of
// controls types. It reads a text into its lines and the references each
// holds, and writes one back, and knows nothing of events: references.ts
// makes entries of them. No `$` and no I/O, so a parser library could take
// this module's place behind `readLines`, `referencesOfLine` and
// `referenceText`.
//
//   reference := ordinal ( after pick | word control )? context? ( note words )?
//
// A line is cut into segments at each separator that white space follows,
// a context's parentheses passed over whole, and each segment is read on
// its own, from its start: so a reference stands at the line's start or
// after such a separator. A reference with no pick, no control and no
// words is prose; one without words ends where its segment does, the
// white space and the punctuation a command may end on before it aside, or
// it's prose too. Words run on past the segments that read as no
// reference, to the separator before the next one that does, or to the
// line's end; a segment that reads as none after one that ends there ends
// the line's references. Each segment is read once, and each place in it
// a bounded number of times, so reading a line costs time linear in it.

import { pickEnd, pickInWords, pickOf, pickText } from "./picks.ts";
import type { LetterGrammar } from "./picks.ts";
import { SPEC } from "./spec.ts";
import { escaped } from "../text/patterns.ts";
import { bottomFirst, pushed } from "../text/stack.ts";
import type { Stack } from "../text/stack.ts";

/** The pieces of the spec's `reference` the grammar reads, and the punctuation a reference may end on. */
export type Grammar = Readonly<{
  ordinal: Readonly<{ digits: string }>;
  letters: LetterGrammar & Readonly<{ after: string }>;
  word: string;
  note: string;
  context: Readonly<{ open: string; close: string }>;
  question: string;
  separators: readonly string[];
  fences: readonly string[];
  trailing: string;
}>;

/** The spec's grammar: its `reference`, and the punctuation a command's word may end on, `commands.trailing-punctuation`. */
export const GRAMMAR: Grammar = { ...SPEC.reference, trailing: SPEC.commands["trailing-punctuation"] };

/**
 * One reference on a line: where it opens and ends, the white space round
 * it aside; the item's ordinal; and what it gives of its letters, a
 * control's word, as the control writes it, its context and the person's
 * words.
 */
export type Reference = Readonly<{
  start: number;
  end: number;
  ordinal: number;
  letters?: readonly string[];
  word?: string;
  context?: string;
  words?: string;
}>;

/** What a reference says, without where it stands: what referenceText writes. */
export type Said = Omit<Reference, "start" | "end">;

/** Where white space from `at` ends, in `text`. */
const pastSpace = (text: string, at: number): number => {
  const found = text.slice(at).search(/\S/u);

  return found < 0 ? text.length : at + found;
};

/** Whether only white space and the punctuation a command may end on stand in `line` from `at` to `end`. */
export const endsReference = (grammar: Grammar, line: string, at: number, end: number): boolean =>
  new RegExp(`^(?:\\s|${[...grammar.trailing].map(escaped).join("|")})*$`, "u").test(line.slice(at, end));

/** The ordinal written in `digits` at `at`, and where it ends; undefined where none opens there, one opens on zero, or it's too large to hold. */
const ordinalAt = (grammar: Grammar, text: string, at: number): Readonly<{ ordinal: number; end: number }> | undefined => {
  const { digits } = grammar.ordinal;
  const written = new RegExp(`^(?:${[...digits].map(escaped).join("|")})+`, "u").exec(text.slice(at))?.[0] ?? "";
  const ordinal = [...written].reduce((sofar, digit) => sofar * digits.length + digits.indexOf(digit), 0);

  return written === "" || written.startsWith(digits[0] ?? "") || !Number.isSafeInteger(ordinal)
    ? undefined
    : { ordinal, end: at + written.length };
};

/** Whether `at` ends a word: the text's end, or a character no word goes on with. */
const endsWord = (text: string, at: number): boolean => !/^[\p{L}\p{N}_]/u.test(text.slice(at, at + 1));

/** The control's word that opens at `at`, the longest of `words` there, in any case, ending a word; undefined for none. */
const wordAt = (words: readonly string[], text: string, at: number): string | undefined =>
  words
    .filter((word) => text.slice(at, at + word.length).toLowerCase() === word && endsWord(text, at + word.length))
    .toSorted((a, b) => b.length - a.length)[0];

/** The letters after the ordinal's `after` mark at `at`, with where they end; none where no mark is there, and undefined where it's followed by no pick. */
const lettersAt = (
  grammar: Grammar,
  text: string,
  at: number,
): Readonly<{ letters?: readonly string[]; end: number }> | undefined => {
  const { after } = grammar.letters;
  const end = text.startsWith(after, at) ? pickEnd(text, at + after.length, grammar.letters) : undefined;
  const letters = end === undefined ? undefined : pickOf(text.slice(at + after.length, end), grammar.letters);

  return !text.startsWith(after, at)
    ? { end: at }
    : end === undefined || letters === undefined
      ? undefined
      : { letters, end };
};

/** The control's word after `at`, the word mark before it, with where it ends; none where no control's word stands there. */
const controlAt = (
  grammar: Grammar,
  words: readonly string[],
  text: string,
  at: number,
): Readonly<{ word?: string; end: number }> => {
  const from = text.startsWith(grammar.word, at) ? pastSpace(text, at) : at;
  const word = from === at ? undefined : wordAt(words, text, from);

  return word === undefined ? { end: at } : { word, end: from + word.length };
};

/**
 * The context after `at`, the white space before it aside, with where it
 * ends; none where no context opens there. Undefined where one opens and
 * doesn't close, or holds an opening of its own, so it's prose.
 */
const contextAt = (grammar: Grammar, text: string, at: number): Readonly<{ context?: string; end: number }> | undefined => {
  const { open, close } = grammar.context;
  const from = pastSpace(text, at);
  const closes = text.indexOf(close, from + open.length);
  const inside = closes < 0 ? "" : text.slice(from + open.length, closes);

  return !text.startsWith(open, from)
    ? { end: at }
    : closes < 0 || inside.includes(open)
      ? undefined
      : { context: inside, end: closes + close.length };
};

/** The note mark at `at`, where white space or the text's end follows it: where the person's words may open after it, the white space aside. */
const noteAt = (grammar: Grammar, text: string, at: number): number | undefined => {
  const after = at + grammar.note.length;

  return text.startsWith(grammar.note, at) && /^(?:\s|$)/u.test(text.slice(after, after + 1)) ? pastSpace(text, after) : undefined;
};

/** A segment read: what its reference says, where it opens, and where it ends, or where its words open, which run on until something ends them. */
type Read = Readonly<{ said: Said; start: number } & ({ end: number } | { words: number })>;

/**
 * The reference a segment's text opens with, its letters or its control's
 * word, its context and the note mark, read in that order; undefined where
 * what opens it is prose.
 */
const readSegment = (grammar: Grammar, words: readonly string[], text: string): Read | undefined => {
  const start = pastSpace(text, 0);
  const ordinal = ordinalAt(grammar, text, start);
  const picked = ordinal === undefined ? undefined : lettersAt(grammar, text, ordinal.end);
  const control =
    picked === undefined ? undefined : picked.letters === undefined ? controlAt(grammar, words, text, picked.end) : { end: picked.end };
  const context = control === undefined ? undefined : contextAt(grammar, text, control.end);
  const said: Said | undefined =
    ordinal === undefined || picked === undefined || control === undefined || context === undefined
      ? undefined
      : {
          ordinal: ordinal.ordinal,
          ...(picked.letters === undefined ? {} : { letters: picked.letters }),
          ...(control.word === undefined ? {} : { word: control.word }),
          ...(context.context === undefined ? {} : { context: context.context }),
        };
  const noted = context === undefined ? undefined : noteAt(grammar, text, context.end);

  return said === undefined || context === undefined
    ? undefined
    : noted !== undefined && noted < text.length
      ? { said, start, words: noted }
      : (said.letters !== undefined || said.word !== undefined) && endsReference(grammar, text, context.end, text.length)
        ? { said, start, end: context.end }
        : undefined;
};

/** A line's segment: where it opens, and where the separator that ends it stands, or the line's end. */
type Segment = Readonly<{ start: number; end: number }>;

/** The pattern of what cuts a line: a context, passed over whole, or a separator white space follows. */
const cutPattern = (grammar: Grammar): RegExp => {
  const { open, close } = grammar.context;

  return new RegExp(
    `${escaped(open)}(?:(?!${escaped(open)}|${escaped(close)})[^])*${escaped(close)}|(?:${grammar.separators.map(escaped).join("|")})(?=\\s)`,
    "gu",
  );
};

/** A line's segments, cut at each separator white space follows, outside a context. */
const segmentsOf = (grammar: Grammar, line: string): readonly Segment[] => {
  const cuts = [...line.matchAll(cutPattern(grammar))].filter((match) => !match[0].startsWith(grammar.context.open));
  const ends = [...cuts.map((cut) => cut.index), line.length];

  return [0, ...cuts.map((cut) => cut.index + cut[0].length)].map((start, k) => ({ start, end: ends[k] ?? line.length }));
};

/** Whether a segment read ends its reference where its segment does, rather than running on in words. */
const endsThere = (read: Read | undefined): boolean => read !== undefined && "end" in read;

/**
 * Every reference a line holds, in order: each segment read on its own,
 * up to the first that reads as none where the one before it ended its
 * reference; words run to the separator before the next reference, or the
 * line's end. Words that are exactly a pick are the pick, `12: A, C`.
 */
export const referencesOfLine = (grammar: Grammar, words: readonly string[], line: string): readonly Reference[] => {
  const segments = segmentsOf(grammar, line);
  const reads = segments.map((segment) => readSegment(grammar, words, line.slice(segment.start, segment.end)));
  const broken = reads.findIndex((read, k) => read === undefined && (k === 0 || endsThere(reads[k - 1])));
  const found = reads
    .slice(0, broken < 0 ? reads.length : broken)
    .flatMap((read, k) => (read === undefined ? [] : [{ read, segment: segments[k] ?? { start: 0, end: 0 }, k }]));

  return found.map(({ read, segment }, n): Reference => {
    const next = found[n + 1];
    const opens = segment.start + read.start;
    const until = next === undefined ? line.length : (segments[next.k - 1]?.end ?? line.length);
    const said = "words" in read ? line.slice(segment.start + read.words, until).replace(/\s+$/u, "") : "";
    const pick = "words" in read && read.said.letters === undefined && read.said.word === undefined ? pickInWords(said, grammar.letters) : undefined;

    return "end" in read
      ? { ...read.said, start: opens, end: segment.start + read.end }
      : pick !== undefined
        ? { ...read.said, letters: pick, start: opens, end: segment.start + read.words + said.length }
        : { ...read.said, words: said, start: opens, end: segment.start + read.words + said.length };
  });
};

/** A text's line: its text without a carriage return ending it, that return, and the references on it. */
export type Line = Readonly<{ body: string; cr: string; references: readonly Reference[] }>;

/** The fence a line opens or closes a fenced code block on, its indent aside; undefined for none. */
const fenceOf = (grammar: Grammar, body: string): string | undefined =>
  grammar.fences.find((fence) => body.trimStart().startsWith(fence));

/** Whether a line closes the block `fence` opened: the fence's character, three or more, alone on it. */
const closes = (fence: string, body: string): boolean =>
  body.trim().startsWith(fence) && [...body.trim()].every((char) => char === fence[0]);

/** Which lines of a text a fenced code block holds, its fences among them, each line's in order; a block never closed runs to the text's end. */
const fencedLines = (grammar: Grammar, bodies: readonly string[]): readonly boolean[] =>
  bottomFirst(
    bodies.reduce<Readonly<{ open: string | undefined; fenced: Stack<boolean> }>>(
      (sofar, body) =>
        sofar.open === undefined
          ? { open: fenceOf(grammar, body), fenced: pushed(sofar.fenced, fenceOf(grammar, body) !== undefined) }
          : { open: closes(sofar.open, body) ? undefined : sofar.open, fenced: pushed(sofar.fenced, true) },
      { open: undefined, fenced: undefined },
    ).fenced,
  );

/** A text's lines, each with the references `words` read on it, none on a line a fenced code block holds; a text ending its last line ends on an empty one. */
export const readLines = (grammar: Grammar, words: readonly string[], text: string): readonly Line[] => {
  const bodies = text.split("\n").map((line) => line.replace(/\r$/, ""));
  const fenced = fencedLines(grammar, bodies);
  const rows = text.split("\n");

  return bodies.map((body, n) => ({
    body,
    cr: (rows[n] ?? "").slice(body.length),
    references: fenced[n] === true ? [] : referencesOfLine(grammar, words, body),
  }));
};

/**
 * Whether a line asks a question: its prose, outside every reference, or
 * a reference's words, holds the question mark. A reference's context is
 * passed over, as a summary it quotes may end on one.
 */
export const asksQuestion = (grammar: Grammar, line: string, references: readonly Reference[]): boolean =>
  [
    ...references.map((reference, n) => line.slice(n === 0 ? 0 : (references[n - 1]?.end ?? 0), reference.start)),
    line.slice(references.at(-1)?.end ?? 0),
    ...references.map((reference) => reference.words ?? ""),
  ].some((text) => text.includes(grammar.question));

/** An ordinal written in `digits`, most significant first: its numeral in their base, each numeral's digit theirs. */
const ordinalText = (digits: string, ordinal: number): string =>
  [...ordinal.toString(digits.length)].map((numeral) => digits[Number.parseInt(numeral, digits.length)] ?? "").join("");

/** A context as a reference writes it: on one line, its white space single, and its own parentheses left out, so it reads back whole. */
const contextText = (grammar: Grammar, context: string): string =>
  [...context]
    .filter((char) => char !== grammar.context.open && char !== grammar.context.close)
    .join("")
    .replace(/\s+/gu, " ")
    .trim();

/** A reference as the grammar writes it: the ordinal, its letters or its control's word, its context, then the note mark and the person's words. */
export const referenceText = (grammar: Grammar, said: Said): string =>
  [
    ordinalText(grammar.ordinal.digits, said.ordinal),
    said.letters === undefined ? "" : `${grammar.letters.after}${pickText(said.letters, grammar.letters)}`,
    said.word === undefined ? "" : `${grammar.word}${said.word}`,
    said.context === undefined ? "" : `${grammar.word}${grammar.context.open}${contextText(grammar, said.context)}${grammar.context.close}`,
    said.words === undefined ? "" : `${grammar.note}${grammar.word}${said.words}`,
  ].join("");
