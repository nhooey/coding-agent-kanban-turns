// Whether a report names a Waiting item, by the names an adapter read the
// report to go by: the kanban skill's `report_names_item`, in TypeScript.
// And a pseudo-XML reader, `elements`, which the Claude Code adapter reads
// its reports' names with. No `$`, no I/O.

import { escaped } from "../text/patterns.ts";
import { SUBJECT_WORD, inClass } from "../protocol/rules.ts";
import { SPEC } from "../protocol/spec.ts";

/** One element of a pseudo-XML text: its tag and attributes, lowercased names, and its own text, no child's. */
export type Element = Readonly<{
  tag: string;
  attrs: Readonly<Record<string, string>>;
  text: string;
}>;

// A start tag with its attributes, or an end tag. Text, unlike XML, may hold
// a bare `&` or `<`, so anything else is read as text.
const TAG =
  /<\/([a-zA-Z][^\s/>]*)\s*>|<([a-zA-Z][^\s/>]*)((?:\s+[^\s/>=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/g;
const ATTR =
  /([^\s/>=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const ENTITY = /&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|(amp|lt|gt|quot|apos));/g;
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

const REPLACEMENT_CHARACTER = "\u{FFFD}";
const LAST_CODE_POINT = 0x10ffff;
const FIRST_SURROGATE = 0xd800;
const LAST_SURROGATE = 0xdfff;

/**
 * The text a numeric character reference's digits name: the character
 * where they name a Unicode scalar value, and U+FFFD, the replacement
 * character, as HTML gives, where they name none: zero, a surrogate, or
 * past U+10FFFF, however many digits. `digits` is one or more digits of
 * `radix` and nothing else, as `ENTITY` captures them. Never throws.
 */
export const numericReference = (digits: string, radix: 10 | 16): string => {
  const point = parseInt(digits, radix);

  return point > 0 &&
    point <= LAST_CODE_POINT &&
    !(point >= FIRST_SURROGATE && point <= LAST_SURROGATE)
    ? String.fromCodePoint(point)
    : REPLACEMENT_CHARACTER;
};

/** The text with its character references made characters. */
const unescaped = (text: string): string =>
  text.replace(ENTITY, (_, dec?: string, hex?: string, name?: string) =>
    dec !== undefined
      ? numericReference(dec, 10)
      : hex !== undefined
        ? numericReference(hex, 16)
        : (NAMED_ENTITIES[name ?? ""] ?? ""),
  );

const attrsOf = (text: string): Readonly<Record<string, string>> =>
  Object.fromEntries(
    [...text.matchAll(ATTR)].map((m) => [
      (m[1] ?? "").toLowerCase(),
      unescaped(m[2] ?? m[3] ?? m[4] ?? ""),
    ]),
  );

/**
 * What a one-pass parse keeps: each new entry put on top, in constant time,
 * so a text with many tags parses in time linear in them.
 */
type Stack<T> = Readonly<{ top: T; below: Stack<T> }> | undefined;

/** Each node of a stack, the top first. */
function* nodes<T>(stack: Stack<T>): Generator<NonNullable<Stack<T>>> {
  for (let node = stack; node !== undefined; node = node.below) {
    yield node;
  }
}

/** A stack's entries, the bottom first: the order they were put on. */
const bottomFirst = <T>(stack: Stack<T>): readonly T[] =>
  [...nodes(stack)].map((node) => node.top).toReversed();

/** An element of a pseudo-XML text with its depth: how many elements were open round it, 0 at the top. */
export type Nested = Element & Readonly<{ depth: number }>;

/** An element opened: its place among the elements, its tag, and its depth. */
type Opened = Readonly<{ at: number; tag: string; depth: number }>;

type Parse = Readonly<{
  /** Every element opened, each with its tag, attributes and depth, the latest on top. */
  found: Stack<Readonly<{ tag: string; attrs: Element["attrs"]; depth: number }>>;
  count: number;
  /** The elements still open, the innermost on top. */
  open: Stack<Opened>;
  /** Each piece of text, with the element whose own text it is, the latest on top. */
  parts: Stack<Readonly<{ at: number; data: string }>>;
}>;

/** The parse with `data` added to the innermost open element's own text. */
const withData = (state: Parse, data: string): Parse =>
  data === "" || state.open === undefined
    ? state
    : {
        ...state,
        parts: { top: { at: state.open.top.at, data }, below: state.parts },
      };

/** The first node from the top whose entry `isIt`, read no further down than it. */
const nodeWhere = <T>(
  stack: Stack<T>,
  isIt: (entry: T) => boolean,
): NonNullable<Stack<T>> | undefined => {
  for (const node of nodes(stack)) {
    if (isIt(node.top)) {
      return node;
    }
  }

  return undefined;
};

/** The open elements once the innermost open one tagged `tag` closes, with every one inside it; as they are when none is open. */
const closing = (open: Stack<Opened>, tag: string): Stack<Opened> => {
  const match = nodeWhere(open, (opened) => opened.tag === tag);

  return match === undefined ? open : match.below;
};

const withTag = (state: Parse, m: RegExpMatchArray): Parse => {
  const closed = m[1]?.toLowerCase();
  const tag = (m[2] ?? "").toLowerCase();
  const depth = state.open === undefined ? 0 : state.open.top.depth + 1;

  return closed !== undefined
    ? { ...state, open: closing(state.open, closed) }
    : {
        found: { top: { tag, attrs: attrsOf(m[3] ?? ""), depth }, below: state.found },
        count: state.count + 1,
        open:
          m[4] === "/"
            ? state.open
            : { top: { at: state.count, tag, depth }, below: state.open },
        parts: state.parts,
      };
};

/** Each element's own text, by its place: its pieces joined, in order. */
const ownTexts = (
  parts: readonly Readonly<{ at: number; data: string }>[],
): ReadonlyMap<number, string> => {
  const byElement = parts.toSorted((a, b) => a.at - b.at);
  const starts = byElement.flatMap((part, n) =>
    byElement[n - 1]?.at === part.at ? [] : [n],
  );

  return new Map(
    starts.map((start, run) => {
      const pieces = byElement.slice(start, starts[run + 1]);

      return [pieces[0]?.at ?? -1, pieces.map((piece) => piece.data).join("")];
    }),
  );
};

/** Each element of a pseudo-XML text, in order, each with its own text, trimmed. */
export const elements = (text: string): readonly Element[] =>
  nestedElements(text).map(({ tag, attrs, text: own }) => ({ tag, attrs, text: own }));

/**
 * Each element of a pseudo-XML text, in order, each with its own text,
 * trimmed, and its depth, so a reader can tell an element's own children
 * from what they hold: an element left open holds what follows it, and an
 * end tag closes the innermost open element of its tag, with every one
 * inside it.
 */
export const nestedElements = (text: string): readonly Nested[] => {
  const tags = [...text.matchAll(TAG)];
  const ends = tags.map((m) => (m.index ?? 0) + m[0].length);
  const parsed = tags.reduce(
    (state, m, n) =>
      withTag(
        withData(state, unescaped(text.slice(ends[n - 1] ?? 0, m.index ?? 0))),
        m,
      ),
    { found: undefined, count: 0, open: undefined, parts: undefined } as Parse,
  );
  const done = withData(parsed, unescaped(text.slice(ends.at(-1) ?? 0)));
  const texts = ownTexts(bottomFirst(done.parts));

  return bottomFirst(done.found).map(({ tag, attrs, depth }, at) => ({
    tag,
    attrs,
    text: (texts.get(at) ?? "").trim(),
    depth,
  }));
};

const BRANCH_SHAPE = SPEC.subject.branch;

// What a whole word may hold: a letter, a digit, `_`, or the separator a
// branch name joins its words with, `[\p{L}\p{N}_\-]`.
const WORD_CHAR = String.raw`[\p{L}\p{N}_${inClass(BRANCH_SHAPE.separator)}]`;

/** Whether `text` holds `name` as a whole word, ignoring case; a word may hold the separator a branch name joins its words with, a hyphen. */
export const namesWord = (name: string, text: string): boolean =>
  name.trim() !== "" &&
  new RegExp(
    String.raw`(?<!${WORD_CHAR})${escaped(name)}(?!${WORD_CHAR})`,
    "iu",
  ).test(text);

const SPAN = /`([^`]+)`/g;
// A branch name, as the spec shapes it: `[0-9a-z]+(?:-[0-9a-z]+){1,}`.
const BRANCH = new RegExp(
  String.raw`^${SUBJECT_WORD}(?:${escaped(BRANCH_SHAPE.separator)}${SUBJECT_WORD}){${BRANCH_SHAPE["fewest-words"] - 1},}$`,
);

/** The text's code spans shaped like a branch name, the spec's words joined by its separator, `core-shared-helpers`, in order. */
export const branchSpans = (text: string): readonly string[] =>
  [...text.matchAll(SPAN)]
    .map((m) => m[1] ?? "")
    .filter((span) => BRANCH.test(span));

/**
 * Whether a report names a Waiting item: the item's summary holds one of the
 * report's names, or the report holds a code span of the summary shaped like
 * a branch name.
 */
export const reportNamesItem = (
  summary: string,
  names: readonly string[],
  report: string,
): boolean =>
  names.some((name) => namesWord(name, summary)) ||
  branchSpans(summary).some((branch) => namesWord(branch, report));
