// Words in a sentence, as the protocol's prose and the tool's schema write
// a list of names, glyphs or letters.

/** Words in a sentence: `a, b and c`, by `conjunction`. */
export const inWords = (
  words: readonly string[],
  conjunction = "and",
): string =>
  words.length > 1
    ? `${words.slice(0, -1).join(", ")} ${conjunction} ${words.at(-1) ?? ""}`
    : words.join("");

/** The letters a word opens on that take `an` before it, rather than `a`. */
const VOWELS = "aeiou";

/**
 * A phrase after the indefinite article its first word takes, by the
 * letter `word` opens on, the phrase's own first word where it's given
 * bare: `an edit`, `a raise`; none for no phrase, so it's still empty.
 */
export const withArticle = (phrase: string, word: string = phrase): string =>
  phrase === "" ? "" : `${VOWELS.includes(word.charAt(0).toLowerCase()) && word !== "" ? "an" : "a"} ${phrase}`;

/** A word with its first letter a capital, as a label opens: `Reassess`. */
export const capitalized = (word: string): string =>
  `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
