// What the spec's option kinds give in more than one place: the glyphs an
// option is drawn with, the letters an option takes, and those in words.
// Pure, and handed the kinds rather than importing the spec, so the build
// step and the core read them alike.

import { escaped } from "../text/patterns.ts";
import { inWords } from "../text/words.ts";

/** One option kind, as the spec's schema shapes it. */
export type Kind = Readonly<{
  picks: string;
  glyph: string;
}>;

/** The option kinds, by name, in the spec's order. */
export type Kinds = Readonly<Record<string, Kind>>;

/** How many letters an example's options name: `A`, `B`, `C`. */
const EXAMPLE_LETTERS = 3;

/** Every glyph an option of `kinds` is drawn with, once each. */
export const optionGlyphs = (kinds: Kinds): readonly string[] => [
  ...new Set(Object.values(kinds).map((kind) => kind.glyph)),
];

/** The first `count` letters of the reference grammar's, from `first`: `A`, `B`, `C`. */
export const firstLetters = (
  first: string,
  count: number = EXAMPLE_LETTERS,
): readonly string[] =>
  Array.from({ length: count }, (_, n) =>
    String.fromCharCode(first.charCodeAt(0) + n),
  );

/**
 * The range an option's letter is in, as the reference grammar's
 * `letters` give it: its first and its last. The one definition of the
 * range the fold, the tool's schema, the reference grammar's patterns,
 * the build step and the golden cases' check read.
 */
export type Letters = Readonly<{ first: string; last: string }>;

/** Whether a value is one letter of `letters`, one character, its first, its last or one between. */
export const isLetterIn = (letters: Letters, value: unknown): value is string =>
  typeof value === "string" && [...value].length === 1 && value >= letters.first && value <= letters.last;

/** A pattern for one letter of `letters`, as a regular expression's class: `[A-Z]`. */
export const letterClass = (letters: Letters): string => `[${escaped(letters.first)}-${escaped(letters.last)}]`;

/** The first of `values` that isn't one letter of `letters`, which no answer could name; none where each is. */
export const strayLetterIn = (letters: Letters, values: readonly string[]): string | undefined =>
  values.find((value) => !isLetterIn(letters, value));

/** The letters of `letters` in words: `A to Z`. */
export const letterRangeInWords = (letters: Letters): string => `${letters.first} to ${letters.last}`;

/** The first few letters an option takes, from `first`, in words, each one `mark`ed: `A, B, C`. */
export const lettersInWords = (
  first: string,
  mark: (letter: string) => string = (letter) => letter,
): string => firstLetters(first).map(mark).join(", ");

/** The kinds' glyphs in words, once each: `🔘 or 🔲`. */
export const glyphsInWords = (kinds: Kinds): string =>
  inWords(optionGlyphs(kinds), "or");
