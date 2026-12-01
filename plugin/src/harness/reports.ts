// Whether a report names a Waiting item, by the names an adapter read the
// report to go by: the kanban skill's `report_names_item`, in TypeScript.
// And a pseudo-XML reader, `elements`, which the Claude Code adapter reads
// its reports' names with, over the tags the bundled HTML tokenizer,
// htmlparser2's, reads. Its settings, each for a reason:
//
// - HTML mode, not XML: only an ASCII letter starts a tag, so `a < b` and
//   `x <= 3` stay text, where XML mode would open a tag at `<=`.
// - No raw-text elements: `isInForeignContext` answers yes, so the tags
//   inside `<script>`, `<style>`, `<title>`, `<plaintext>` and the like are
//   read as any other's, and a report naming one doesn't swallow the rest.
// - No character reference decoded by the tokenizer: the text and the
//   attributes' values are decoded by `entities`' `decodeXML`, the five XML
//   names and numeric references, each ended by `;`, so `&copy` or `&para=`
//   in a URL stays as written, where HTML's decoding makes it a symbol.
// - `/>` ends an empty tag, `<a/>`, which holds nothing.
//
// The tree is built here, not by htmlparser2's parser, which finds an end
// tag's element by a search of every open one. No `$`, no I/O.

import { Tokenizer, decodeXML } from "../../vendor/htmlparser2/htmlparser2.js";
import { Map as PersistentMap } from "../../vendor/immutable/immutable.js";
import { escaped } from "../text/patterns.ts";
import { SUBJECT_WORD, inClass } from "../protocol/rules.ts";
import { SPEC } from "../protocol/spec.ts";

/** One element of a pseudo-XML text: its tag and attributes, lowercased names, and its own text, no child's. */
export type Element = Readonly<{
  tag: string;
  attrs: Readonly<Record<string, string>>;
  text: string;
}>;

/**
 * A tag of a pseudo-XML text: a start tag, with its attributes, lowercased
 * names and decoded values, and whether it is written as an empty tag,
 * `<a/>`; or an end tag. Each with its name, lowercased, and where it starts
 * and ends in the text, the end one past its `>`.
 */
export type Tag = Readonly<{ name: string; start: number; end: number }> &
  (Readonly<{ kind: "start"; attrs: Element["attrs"]; empty: boolean }> | Readonly<{ kind: "end" }>);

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

/** The stack with `top` put on it. */
const pushed = <T>(stack: Stack<T>, top: T): Stack<T> => ({ top, below: stack });

/**
 * What the tokenizer reads of a tag, in its order: a start tag's name, each
 * attribute's name, the runs of its value and its end, and the start tag's
 * end, at one past its `>`; or an end tag's name. Each piece by where it
 * starts and ends in the text.
 */
type TagEvent =
  | Readonly<{ on: "open" | "name" | "data" | "close"; start: number; end: number }>
  | Readonly<{ on: "attribute" }>
  | Readonly<{ on: "start"; end: number; empty: boolean }>;

/**
 * Each piece of a tag the tokenizer reads in `text`, in order, under the
 * settings the header gives. The tokenizer calls back for each piece, and
 * the one array the calls add to is made and left here.
 */
const tagEvents = (text: string): readonly TagEvent[] => {
  const events: TagEvent[] = [];
  const add = (event: TagEvent): void => {
    events.push(event);
  };
  const none = (): void => undefined;
  const tokenizer = new Tokenizer(
    { xmlMode: false, decodeEntities: false, recognizeSelfClosing: true },
    {
      onopentagname: (start, end) => add({ on: "open", start, end }),
      onattribname: (start, end) => add({ on: "name", start, end }),
      onattribdata: (start, end) => add({ on: "data", start, end }),
      onattribend: () => add({ on: "attribute" }),
      onopentagend: (at) => add({ on: "start", end: at + 1, empty: false }),
      onselfclosingtag: (at) => add({ on: "start", end: at + 1, empty: true }),
      onclosetag: (start, end) => add({ on: "close", start, end }),
      onattribentity: none,
      oncdata: none,
      oncomment: none,
      ondeclaration: none,
      onend: none,
      onprocessinginstruction: none,
      ontext: none,
      ontextentity: none,
      isInForeignContext: () => true,
    },
  );
  tokenizer.write(text);
  tokenizer.end();

  return events;
};

/** The tags read so far, and the start tag and the attribute being read, each with what it holds so far, the latest on top. */
type Reading = Readonly<{
  tags: Stack<Tag>;
  start?: Readonly<{ name: string; at: number; attrs: Stack<readonly [string, string]> }>;
  attribute?: Readonly<{ name: string; data: Stack<string> }>;
}>;

/** Where an end tag whose name ends at `end` ends: one past the next `>`, which the tokenizer skips to; the text's end where none is. */
const endTagEnd = (text: string, end: number): number => {
  const at = text.indexOf(">", end);

  return at < 0 ? text.length : at + 1;
};

/** The reading with the tag event `event` of `text` read. */
const withEvent = (text: string, reading: Reading, event: TagEvent): Reading => {
  const { start, attribute } = reading;

  return event.on === "open"
    ? { tags: reading.tags, start: { name: text.slice(event.start, event.end).toLowerCase(), at: event.start - 1, attrs: undefined } }
    : event.on === "name"
      ? { ...reading, attribute: { name: text.slice(event.start, event.end).toLowerCase(), data: undefined } }
      : event.on === "data"
        ? { ...reading, ...(attribute === undefined ? {} : { attribute: { ...attribute, data: pushed(attribute.data, text.slice(event.start, event.end)) } }) }
        : event.on === "attribute"
          ? {
              tags: reading.tags,
              ...(start === undefined
                ? {}
                : {
                    start:
                      attribute === undefined
                        ? start
                        : { ...start, attrs: pushed(start.attrs, [attribute.name, decodeXML(bottomFirst(attribute.data).join(""))] as const) },
                  }),
            }
          : event.on === "start"
            ? {
                tags:
                  start === undefined
                    ? reading.tags
                    : pushed(reading.tags, {
                        kind: "start",
                        name: start.name,
                        attrs: Object.fromEntries(bottomFirst(start.attrs)),
                        empty: event.empty,
                        start: start.at,
                        end: event.end,
                      }),
              }
            : {
                tags: pushed(reading.tags, {
                  kind: "end",
                  name: text.slice(event.start, event.end).toLowerCase(),
                  start: event.start - 2,
                  end: endTagEnd(text, event.end),
                }),
              };
};

/**
 * Each tag of a pseudo-XML text, in order, as the bundled HTML tokenizer
 * reads it, `tagEvents` says how. A start tag that no `>` ends, at the
 * text's end, is none, and none is read inside a comment, a CDATA section,
 * a declaration or a processing instruction, which HTML reads as a comment
 * to its first `>`: `<?pi <a> ?>` holds no tag.
 */
export const tagsOf = (text: string): readonly Tag[] =>
  bottomFirst(tagEvents(text).reduce<Reading>((reading, event) => withEvent(text, reading, event), { tags: undefined }).tags);

/** An element of a pseudo-XML text with its depth: how many elements were open round it, 0 at the top. */
export type Nested = Element & Readonly<{ depth: number }>;

/** An element opened: its place among the elements, its tag's id, and its depth. */
type Opened = Readonly<{ at: number; id: number; depth: number }>;

type Parse = Readonly<{
  /** Every element opened, each with its tag, attributes and depth, the latest on top. */
  found: Stack<Readonly<{ tag: string; attrs: Element["attrs"]; depth: number }>>;
  count: number;
  /** The elements still open, the innermost on top. */
  open: Stack<Opened>;
  /**
   * The depths of the open elements of each tag, the innermost on top, by
   * the tag's id, as `namesNumbered` gives it, so an end tag finds its
   * element without a search.
   */
  depths: PersistentMap<number, Stack<number>>;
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

/** The parse with its innermost open element closed. */
const withInnermostClosed = (state: Parse): Parse => {
  const innermost = state.open?.top;
  const below = innermost === undefined ? undefined : state.depths.get(innermost.id)?.below;

  return innermost === undefined
    ? state
    : {
        ...state,
        open: state.open?.below,
        depths: below === undefined ? state.depths.remove(innermost.id) : state.depths.set(innermost.id, below),
      };
};

/** The parse once the innermost open element of the tag whose id is `id` closes, with every one inside it, each closing once; as it is when none is open. */
const closing = (state: Parse, id: number): Parse => {
  const depth = state.depths.get(id)?.top;

  return depth === undefined || state.open === undefined
    ? state
    : Array.from({ length: state.open.top.depth - depth + 1 }).reduce<Parse>(withInnermostClosed, state);
};

/** The parse with a start tag's element opened, its tag's id `id`, and left open unless it is an empty tag. */
const opening = (state: Parse, tag: Tag & Readonly<{ kind: "start" }>, id: number): Parse => {
  const depth = state.open === undefined ? 0 : state.open.top.depth + 1;

  return {
    found: pushed(state.found, { tag: tag.name, attrs: tag.attrs, depth }),
    count: state.count + 1,
    open: tag.empty ? state.open : pushed(state.open, { at: state.count, id, depth }),
    depths: tag.empty ? state.depths : state.depths.set(id, pushed(state.depths.get(id), depth)),
    parts: state.parts,
  };
};

const withTag = (state: Parse, tag: Tag, id: number): Parse =>
  tag.kind === "start" ? opening(state, tag, id) : closing(state, id);

/**
 * Each name's id: one number for equal names and distinct ones for
 * distinct names, counted from 0 in the order the names first come. The
 * ids are found by a native map, made once and only read after, so the
 * persistent map is keyed by small integers, each its own hash, and never
 * by a name, whose base-31 hash a report could make collide with others'.
 */
export const namesNumbered = (names: readonly string[]): readonly number[] => {
  const ids: ReadonlyMap<string, number> = new Map([...new Set(names)].map((name, id) => [name, id]));

  return names.map((name) => ids.get(name) ?? -1);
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
 * inside it. The elements are the tags `tagsOf` reads; all between two
 * tags is text, a comment's or a CDATA section's included, with its XML
 * character references decoded.
 */
export const nestedElements = (text: string): readonly Nested[] => {
  const tags = tagsOf(text);
  const ids = namesNumbered(tags.map((tag) => tag.name));
  const parsed = tags.reduce<Parse>(
    (state, tag, n) =>
      withTag(withData(state, decodeXML(text.slice(tags[n - 1]?.end ?? 0, tag.start))), tag, ids[n] ?? -1),
    { found: undefined, count: 0, open: undefined, depths: PersistentMap(), parts: undefined },
  );
  const done = withData(parsed, decodeXML(text.slice(tags.at(-1)?.end ?? 0)));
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
