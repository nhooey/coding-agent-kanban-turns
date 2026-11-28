// The letters a reference picks, by the spec's `reference.letters`: one
// written bare, `B`, and 2 or more between braces, parted by the separator
// with no space, `{A,C}`, the only form a writer writes. Every writer and
// reader of a pick, the ordinal grammar's and a reply's references' alike,
// reads and writes it here, so each rule lives in one place:
//
// - after a dot, a pick is `pickPattern`'s match, which `pickEnd` and
//   PICK_PATTERN are: letters between braces, or a letter and each further
//   letter after it, which follows the separator with no space and ends a
//   word. `12.A,C` lists C; `12.A, 13 done`, `12.A, C` and `12.A,Carol`
//   pick A, as the separator also parts two references on a line;
// - letters listed outside braces, `A,C`, read as the same letters braced;
//   one letter in braces, `{B}`, reads as the letter bare; letters out of
//   order, or twice, `{C,A}`, read as the same pick: `pickOf`, by `asPick`;
// - words that are exactly a pick are the pick, spaces round the separator
//   and the braces allowed, `A, C`, `{A, C}`: `pickInWords`, the reading
//   after a colon or a space, which PICK_TOKEN takes for it to judge.

import { SPEC } from "./spec.ts";
import { escaped } from "../text/patterns.ts";

/** The letters' pieces of the grammar: their range, and the braces round several and what parts them. */
export type LetterGrammar = Readonly<{
  first: string;
  last: string;
  braces: Readonly<{ open: string; close: string }>;
  separator: string;
}>;

const LETTERS: LetterGrammar = SPEC.reference.letters;

/** A pattern for one letter of the range. */
const letterClass = (letters: LetterGrammar): string => `[${escaped(letters.first)}-${escaped(letters.last)}]`;

/** The letters a pick writes: one bare, or several between braces parted by the separator, in the order given; nothing for none. */
export const pickText = (picked: readonly string[], letters: LetterGrammar = LETTERS): string =>
  picked.length === 1
    ? (picked[0] ?? "")
    : picked.length === 0
      ? ""
      : `${letters.braces.open}${picked.join(letters.separator)}${letters.braces.close}`;

/** Letters, each once, in the range's order: one pick, however it was typed. */
export const asPick = (picked: readonly string[]): readonly string[] => [...new Set(picked)].toSorted();

/**
 * The pattern of a pick after a dot: letters between braces, parted by the
 * separator with no space; or a letter, then each further letter, which
 * follows the separator with no space and ends a word.
 */
export const pickPattern = (letters: LetterGrammar = LETTERS): string => {
  const letter = letterClass(letters);
  const separator = escaped(letters.separator);

  return `${escaped(letters.braces.open)}${letter}(?:${separator}${letter})*${escaped(letters.braces.close)}|${letter}(?:${separator}${letter}(?!\\w))*`;
};

/** The pattern of a pick after a colon or a space, for `pickInWords` to judge: as after a dot, spaces round the separator and inside the braces allowed. */
const loosePattern = (letters: LetterGrammar): string => {
  const letter = letterClass(letters);
  const separator = String.raw`\s*${escaped(letters.separator)}\s*`;

  return String.raw`${escaped(letters.braces.open)}\s*${letter}(?:${separator}${letter})*\s*${escaped(letters.braces.close)}|${letter}(?:${separator}${letter})*`;
};

/** The letters of a pick's text, in the order written. */
const lettersIn = (text: string, letters: LetterGrammar): readonly string[] =>
  text.match(new RegExp(letterClass(letters), "g")) ?? [];

/** The letters `text` picks where the whole of it matches `pattern`, as one pick. */
const picked = (text: string, pattern: string, letters: LetterGrammar): readonly string[] | undefined =>
  new RegExp(`^(?:${pattern})$`, "u").test(text) ? asPick(lettersIn(text, letters)) : undefined;

/**
 * The letters `text` picks, where it is exactly a pick with no space in
 * it: one letter bare, or one or more parted by the separator, between
 * braces or not, read as one pick. Undefined for any other text.
 */
export const pickOf = (text: string, letters: LetterGrammar = LETTERS): readonly string[] | undefined =>
  picked(text, `${pickPattern(letters)}|${letterClass(letters)}(?:${escaped(letters.separator)}${letterClass(letters)})*`, letters);

/**
 * The letters words pick, where they are exactly a pick, the white space
 * round them aside: one letter, or several parted by the separator, spaces
 * round it allowed, between braces or not. Undefined for any other words,
 * so `I think so` and `A, Carol` stay words.
 */
export const pickInWords = (words: string, letters: LetterGrammar = LETTERS): readonly string[] | undefined =>
  picked(words.trim(), loosePattern(letters), letters);

/**
 * Where the pick after a dot that opens at `at` in `line` ends, as
 * `pickPattern` matches it; undefined where none opens there.
 */
export const pickEnd = (line: string, at: number, letters: LetterGrammar = LETTERS): number | undefined => {
  const match = new RegExp(`^(?:${pickPattern(letters)})`).exec(line.slice(at));

  return match === null ? undefined : at + match[0].length;
};

/** The pattern of a reply's reference's letters after a dot, for `pickOf` to judge: `pickPattern`'s, so `Decide.3.A,C` picks both and `Decide.3.A, C` picks A. */
export const PICK_PATTERN = pickPattern(LETTERS);

/** The pattern of a reply's reference's letters after a colon or a space, for `pickInWords` to judge: letters listed with spaces round the separator among them. */
export const PICK_TOKEN = loosePattern(LETTERS);
