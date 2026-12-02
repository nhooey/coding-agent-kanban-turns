// A list as a reply writes it under its header: where it stands, and each
// numbered item's number, summary and the options written under it; how
// such a list differs from the items it ought to hold, by their numbers
// and letters alone, for the lint; the keys a written summary and option
// name are compared to a raised item's by, which the lint, the reply's
// drawing and the roll-up share; and whether a list writes an item, by
// those keys, which the lint and the drawing share. Every list by one
// rule: a list without options writes no letters. No `$`, no I/O.

import { isLineOf } from "../protocol/rules.ts";
import { SPEC } from "../protocol/spec.ts";
import { parseReply } from "./reply.ts";
import type { Block, BodyLine } from "./reply.ts";

/** An option as a list writes it: its letter, its bold name, and its line among the reply's, from 0. */
export type WrittenOption = Readonly<{ letter: string; name: string; line: number }>;

/** A numbered item as a list writes it: its number, its own line among the reply's, from 0, the bold summary it opens on, if any, and the options written under it. */
export type WrittenItem = Readonly<{
  number: number;
  line: number;
  summary: string | undefined;
  options: readonly WrittenOption[];
}>;

/**
 * A list as a reply writes it: its header's line among the reply's, from
 * 0; its numbered items, in the text's order; and the topic it's under, by
 * how many topic headers come before it, 0 in a reply grouped by none.
 */
export type WrittenList = Readonly<{
  header: number;
  items: readonly WrittenItem[];
  topic: number;
}>;

/** What a list ought to hold of one item: its number and its options' letters, none for an item without options. */
export type Expected = Readonly<{ number: number; letters: readonly string[] }>;

/**
 * One way a list differs from what it ought to hold: an item it writes
 * that it oughtn't, as a number it writes a second time; an item it ought
 * to write and doesn't; and likewise an option's letter under an item it
 * ought to write. Each with the line among the reply's, from 0, it's found
 * at: the item's or the option's own, or, for an item missing, the
 * header's.
 */
export type Difference = Readonly<
  | { kind: "extra-item" | "missing-item"; number: number; line: number }
  | { kind: "extra-letter" | "missing-letter"; number: number; letter: string; line: number }
>;

/** An item's summary without a trailing colon, trimmed: what a summary line and a raised item's summary have in common. */
export const summaryText = (text: string): string =>
  text.trim().replace(/:$/, "").trim();

/** A summary as a reply's line and a raised item are compared by, whatever list: plain, its bold and code marks taken out, and without a trailing colon. */
export const summaryKey = (summary: string): string =>
  summaryText(summary).replaceAll("**", "").replaceAll("`", "").trim();

/** An option's name as a reply's line and a raised item's option are compared by: plain, its bold and code marks taken out, trimmed. */
export const nameKey = (name: string): string => name.replaceAll("**", "").replaceAll("`", "").trim();

/** An option as a list writes it or an item carries it, by the letter and the name it's compared by. */
type NamedOption = Readonly<{ letter: string; name: string }>;

/**
 * Whether a list writes `item` where it wrote `written`, the one rule the
 * lint and the reply's drawing find an item written by, whatever list, turn
 * or number: its summary, as `summaryKey` compares them, and each of its
 * options, by letter and by name as `nameKey` compares them, written under
 * it; an item without options has every one written.
 */
export const isWrittenAs = (
  item: Readonly<{ summary: string; options: readonly NamedOption[] }>,
  written: Readonly<{ summary: string | undefined; options: readonly NamedOption[] }>,
): boolean =>
  written.summary !== undefined &&
  summaryKey(written.summary) === summaryKey(item.summary) &&
  item.options.every((option) =>
    written.options.some((each) => each.letter === option.letter && nameKey(each.name) === nameKey(option.name)),
  );

/** The character a list's header is underlined with. */
const HEADER_RULE = SPEC.characters["header-underline"];

/** Whether a line opens at its very start, as prose after a list does, where the list's own lines are indented. */
const isAtStart = (line: string): boolean => /^\S/.test(line);

/**
 * One block's part of the list above it: the options the lines it keeps in
 * the list write outside code, the item where it opens one of the list's
 * numbered items, and whether the list ends with it.
 */
type Part = Readonly<{
  options: readonly WrittenOption[];
  item: WrittenItem | undefined;
  ends: boolean;
}>;

/** No part of the list: the block ends it. */
const ENDED: Part = { options: [], item: undefined, ends: true };

/** The options the lines under an item write, outside code, each at its line: the item's own line at `at`, each under it on the next. */
const optionsUnder = (body: readonly BodyLine[], at: number): readonly WrittenOption[] =>
  body.flatMap((under, n) =>
    under.isCode || under.option === undefined
      ? []
      : [{ letter: under.option.letter, name: under.option.name, line: at + 1 + n }],
  );

/**
 * An item's part of the list: a numbered item is one of the list's items,
 * keeping its lines up to one outside code at the line's start, other than
 * a header's underline, which is prose its lines run into and ends the
 * list; a bullet ends the list.
 */
const itemPart = (block: Extract<Block, { kind: "item" }>): Part => {
  const { number } = block.head;
  const prose = block.body.findIndex(
    (under) => !under.isCode && isAtStart(under.line) && !isLineOf(HEADER_RULE, under.line),
  );
  const own = prose < 0 ? block.body : block.body.slice(0, prose);

  return number === undefined
    ? ENDED
    : {
        options: [],
        item: {
          number,
          line: block.at,
          summary: block.head.summary,
          options: optionsUnder(own, block.at),
        },
        ends: prose >= 0,
      };
};

/** Whether a block other than an item goes on with the list: a header's underline, or an indented underline, separator, line of prose or code block. */
const goesOn = (block: Block): boolean =>
  (block.kind === "underline" && block.char === HEADER_RULE) ||
  ((block.kind === "underline" ||
    block.kind === "separator" ||
    block.kind === "text" ||
    block.kind === "code") &&
    !isAtStart(block.lines[0] ?? ""));

/** A block's part of the list above it. */
const partOf = (block: Block): Part =>
  block.kind === "item"
    ? itemPart(block)
    : goesOn(block)
      ? {
          options:
            block.kind === "text" && block.option !== undefined
              ? [{ letter: block.option.letter, name: block.option.name, line: block.at }]
              : [],
          item: undefined,
          ends: false,
        }
      : ENDED;

/** The parts of the list the blocks after its header hold, up to the one that ends it. */
const listParts = (blocks: readonly Block[]): readonly Part[] => {
  const parts = blocks.map(partOf);
  const end = parts.findIndex((part) => part.ends);

  return end < 0 ? parts : parts.slice(0, end + 1);
};

/** The list's items, each with the options written in its lines and in those of the parts after it up to the next item. */
const itemsOfParts = (parts: readonly Part[]): readonly WrittenItem[] =>
  parts.reduce<readonly WrittenItem[]>((listed, part) => {
    const last = listed.at(-1);

    return part.item !== undefined
      ? [...listed, part.item]
      : last === undefined || part.options.length === 0
        ? listed
        : [...listed.slice(0, -1), { ...last, options: [...last.options, ...part.options] }];
  }, []);

/** The list under the header block at `start` among `blocks`. */
const listAt = (blocks: readonly Block[], start: number): WrittenList => {
  return {
    header: blocks[start]?.at ?? 0,
    items: itemsOfParts(listParts(blocks.slice(start + 1))),
    topic: blocks.slice(0, start).filter((block) => block.kind === "topic").length,
  };
};

/** Each list a reply writes under the header `header`, before any 📌 roll-up, in the text's order, each with the topic it's under; none inside code. */
export const writtenLists = (text: string, header: string): readonly WrittenList[] => {
  const blocks = parseReply(text);
  const pinned = blocks.findIndex((block) => block.kind === "roll-up");
  const own = pinned < 0 ? blocks : blocks.slice(0, pinned);

  return own.flatMap((block, n) =>
    block.kind === "header" && block.name === header ? [listAt(blocks, n)] : [],
  );
};

/** Those of `values` past what `wanted` holds, by `keyOf`: each one whose key `values` has held, up to and including it, more times than `wanted` holds the key. */
const surplus = <T>(
  values: readonly T[],
  keyOf: (each: T) => string,
  wanted: readonly string[],
): readonly T[] =>
  values.filter((each, n) => {
    const key = keyOf(each);

    return (
      values.slice(0, n + 1).filter((other) => keyOf(other) === key).length >
      wanted.filter((other) => other === key).length
    );
  });

/** An item's number as `surplus` compares it. */
const numberKey = (each: Readonly<{ number: number }>): string => String(each.number);

/** How the letters written under an item the list ought to write differ from the letters it ought to have. */
const letterDifferences = (written: WrittenItem, expected: Expected): readonly Difference[] => [
  ...surplus(written.options, (option) => option.letter, expected.letters).map(
    (option): Difference => ({
      kind: "extra-letter",
      number: written.number,
      letter: option.letter,
      line: option.line,
    }),
  ),
  ...surplus(
    expected.letters,
    (letter) => letter,
    written.options.map((option) => option.letter),
  ).map(
    (letter): Difference => ({
      kind: "missing-letter",
      number: written.number,
      letter,
      line: written.line,
    }),
  ),
];

/**
 * How `list` differs from what it ought to hold, `expected`, by numbers
 * and letters alone, the summaries and option names aside: each item it
 * writes whose number none of `expected` has, or that it writes a second
 * time; each of `expected` it doesn't write; and, under each item it
 * writes once that it ought to, each letter written that the item hasn't,
 * or written a second time, and each the item has that isn't written. In
 * that order, each in its list's order; empty where the list holds every
 * one and no other.
 */
export const listDifferences = (
  list: WrittenList,
  expected: readonly Expected[],
): readonly Difference[] => {
  const extra = surplus(list.items, numberKey, expected.map(numberKey));

  return [
    ...extra.map(
      (item): Difference => ({ kind: "extra-item", number: item.number, line: item.line }),
    ),
    ...surplus(expected, numberKey, list.items.map(numberKey)).map(
      (each): Difference => ({ kind: "missing-item", number: each.number, line: list.header }),
    ),
    ...list.items
      .filter((item) => !extra.includes(item))
      .flatMap((item) => {
        const wanted = expected.find((each) => each.number === item.number);

        return wanted === undefined ? [] : letterDifferences(item, wanted);
      }),
  ];
};
