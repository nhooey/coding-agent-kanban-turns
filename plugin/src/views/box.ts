// What an item's box draws from, under a reply and in the pane alike,
// worked out apart from drawing it: whether it's Done and what made it so,
// the draft's note on it and the answers the draft and its settlement
// give, how its notes are drawn, whether an option or an action is chosen
// or sent, the pieces of an option's line and the lines under it, a
// separator only where there's something to part, the lines a line or an
// optional field is drawn on, the title label's style, and a pressable
// row's lead, which takes the row's press. Pure.

import { lettersFor, noteFor, wordFor } from "../items/answers.ts";
import { isSettled, settlementOf, supersedesOf } from "../items/raised.ts";
import { refOf } from "../protocol/options-input.ts";
import { SPEC } from "../protocol/spec.ts";
import { cellWidth } from "../text/cells.ts";
import type { DecideOption, ListedItem, Raised, Settings } from "../../types/index.d.ts";
import { boxLines, itemTitle, notesMode, sentLetters, sentWord, wordSaidBy } from "./view.ts";
import type { ItemLink, NotesMode } from "./view.ts";

/** An answer as the draft gives it, or as the one that made an item Done gave it: its letters and its settling word, each empty for none. */
export type Given = Readonly<{ letters: readonly string[]; word: string }>;

/**
 * What an item's box draws from: whether it's Done; its title; the line
 * saying what made it Done, where that's no link, and the lines linking it
 * to other items; the draft's note on it, none once it's Done; how its
 * notes are drawn; and the answers the draft and its settlement give.
 */
export type Box = Readonly<{
  isDone: boolean;
  title: Readonly<{ label: string; summary: string }>;
  settled: string;
  links: readonly ItemLink[];
  note: string;
  notes: NotesMode;
  chosen: Given;
  sent: Given;
}>;

/** Where a box is drawn: the draft's text, whether in the pane, and the ref of the item `✏️ Add a note` opened the pane at, empty for none. */
export type BoxAt = Readonly<{ text: string; isPane: boolean; noting: string }>;

/**
 * An item's box: Done as the raised items say, with its settlement and
 * none of the draft's note, its notes field taking the focus only where `✏️
 * Add a note` opened the pane at it.
 */
export const boxOf = (r: Raised, item: ListedItem, s: Pick<Settings, "actions">, at: BoxAt): Box => {
  const isDone = isSettled(r, item);
  const settlement = isDone ? settlementOf(r, item) : undefined;

  return {
    isDone,
    title: itemTitle(item, isDone),
    ...boxLines(isDone, settlement, supersedesOf(r, item), wordSaidBy(s.actions)),
    note: isDone ? "" : noteFor(at.text, item),
    notes: notesMode({ isSettled: isDone, isPane: at.isPane, isNoting: at.noting === refOf(item) }),
    chosen: { letters: lettersFor(at.text, item), word: wordFor(at.text, item) },
    sent: { letters: sentLetters(settlement), word: sentWord(settlement) },
  };
};

/** Whether an answer is chosen, the draft giving it, and sent, the answer that made its item Done giving it. */
export type Is = Readonly<{ chosen: boolean; sent: boolean }>;

/** Whether the option `letter` is chosen and sent. */
export const optionIs = (box: Pick<Box, "chosen" | "sent">, letter: string): Is => ({
  chosen: box.chosen.letters.includes(letter),
  sent: box.sent.letters.includes(letter),
});

/** Whether the action that writes `word` is chosen and sent. */
export const actionIs = (box: Pick<Box, "chosen" | "sent">, word: string): Is => ({
  chosen: box.chosen.word === word,
  sent: box.sent.word === word,
});

/** The style a chosen option's or action's text takes: underlined while chosen, else none. */
export const chosenStyle = (is: Pick<Is, "chosen">): Readonly<{ underline?: true }> =>
  is.chosen ? { underline: true } : {};

/** A line's lead from its prefix: the prefix and a space, or nothing for none. */
export const prefixed = (prefix: string): string => (prefix === "" ? "" : `${prefix} `);

/**
 * A pressable row's lead: its text; the cells it stands in, its text's and
 * the gap after it; and, where its text holds anything to press, the
 * Button it is, keyed by its row with `-lead` and labelled by its text
 * trimmed, which takes the row's press.
 */
export type Lead = Readonly<{ text: string; width: number; button?: Readonly<{ key: string; label: string }> }>;

/** The lead of the row keyed `key`, `🔘 A. ` or an item's label, with `gap` cells after it. */
export const leadOf = (key: string, text: string, gap = 0): Lead => ({
  text,
  width: cellWidth(text) + gap,
  ...(text.trim() === "" ? {} : { button: { key: `${key}-lead`, label: text.trim() } }),
});

/** A piece of an option's line, and the style it adds: its name, bold, then, where it has one, the label separator and its consequence. */
export type Piece = Readonly<{ text: string; style: Readonly<{ bold?: true }> }>;

/** A line under an option that opens on a mark: its key among the option's lines, the spec's mark, and its text. */
export type LedLine = Readonly<{ key: string; lead: string; text: string }>;

/** The lines under an option: its pros, then its cons, each opening on the spec's mark; then its notes, which open on none. */
export const optionUnder = (option: DecideOption): Readonly<{ led: readonly LedLine[]; notes: readonly string[] }> => ({
  led: [
    ...(option.pros ?? []).map((text, n) => ({ key: `pro-${n}`, lead: SPEC.options.pro, text })),
    ...(option.cons ?? []).map((text, n) => ({ key: `con-${n}`, lead: SPEC.options.con, text })),
  ],
  notes: option.notes ?? [],
});

/** A line as the lines it's drawn on: itself, or none where it's empty. */
export const linesOf = (line: string): readonly string[] => (line === "" ? [] : [line]);

/** The lines an item's optional field holds: its own, or none where it has none. */
export const fieldLines = (lines: readonly string[] | undefined): readonly string[] => lines ?? [];

/** The style an item's title label takes: bold, in its colour on its background, while open; none once Done, which dims it with the rest. */
export const titleLabelStyle = (
  isDone: boolean,
  colors: Pick<Settings["colors"], "title-label" | "title-background">,
): Readonly<{ weight?: "bold"; color?: string; backgroundColor?: string }> =>
  isDone ? {} : { weight: "bold", color: colors["title-label"], backgroundColor: colors["title-background"] };

/** The pieces of an option's line: its name, and its consequence after the label separator `separator` where it has one. */
export const optionPieces = (option: DecideOption, separator: string): readonly Piece[] => [
  { text: option.name, style: { bold: true } },
  ...(option.consequence === undefined || option.consequence === ""
    ? []
    : [
        { text: separator, style: {} },
        { text: option.consequence, style: {} },
      ]),
];
