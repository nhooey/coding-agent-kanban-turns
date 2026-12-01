// The renderer's layout written as text, for whatever draws an item where
// the engine's elements don't reach, such as a tool's result: the head on
// its line, a card's other text fields and its controls each on a line of
// their own under it, indented, and the lines under a control under its
// text. A text that runs over several lines keeps its indent on each, so
// its later lines stand under its first. A code span is written back
// between backticks. Pure.

import type { ItemOf, ItemShape } from "../../types/index.d.ts";
import type { SpecItem } from "../protocol/item-model.ts";
import { cellWidth } from "../text/cells.ts";
import { LAYOUT } from "./layout.ts";
import { render } from "./render.ts";
import type { Density, Layout, Scene, Span, Target } from "./render.ts";

/** What marks a code span in text. */
const CODE = "`";

/** A lead's parts, the mark, the glyph and the id, or the emoji and the letter, parted by a space. */
export const leadText = (lead: readonly string[]): string => lead.join(" ");

/** A row's whole lead: its mark, where it has one, then its tail. */
export const leadOf = (target: Pick<Target, "mark" | "tail">): readonly string[] => [...target.mark, ...target.tail];

/** A role of a piece of a row's lead. */
type LeadRole = "mark" | "blank" | "tail" | "gap";

/**
 * A piece of what a row draws before its text: its role, which names its
 * Text whatever other pieces the row draws; its words; and whether it's
 * underlined, part of a chosen row's one underline.
 */
export type LeadPiece = Readonly<{ role: LeadRole; text: string; chosen: boolean }>;

/** The roles whose pieces draw a mark or a word, where a chosen row's underline may start or end; the others are blank. */
const DRAWN: ReadonlySet<LeadRole> = new Set(["mark", "tail"]);

/**
 * What a row draws before its text, in pieces, none empty: its mark; the
 * blank after its mark's column, its `pad` and, where its tail follows
 * something, the space before that; its tail, the letter, or the glyph
 * and the id; and the gap before its text, where the row draws anything
 * before it. The blank stands where the mark's column ends, mark or no
 * mark, so a row with none keeps its tail and its text where a sibling's
 * are. A row with no lead and no pad draws nothing before its text.
 *
 * A chosen row's underline is one unbroken run, from the first piece that
 * draws a mark or a word, its mark, or its tail where it has no mark,
 * through its text: a piece is chosen where the row is and it stands in
 * that run. A blank before the run's start, or after the last thing the
 * row draws, is not.
 */
export const leadPieces = (target: Pick<Target, "mark" | "tail" | "pad" | "text" | "chosen">): readonly LeadPiece[] => {
  const before = target.mark.length > 0 || target.pad > 0;
  const pieces = [
    { role: "mark" as const, text: leadText(target.mark) },
    { role: "blank" as const, text: `${" ".repeat(target.pad)}${before && target.tail.length > 0 ? " " : ""}` },
    { role: "tail" as const, text: leadText(target.tail) },
    { role: "gap" as const, text: before || target.tail.length > 0 ? " " : "" },
  ].filter((piece) => piece.text !== "");
  const start = pieces.findIndex((piece) => DRAWN.has(piece.role));
  const end = target.text.every((span) => span.text === "") ? pieces.findLastIndex((piece) => DRAWN.has(piece.role)) : pieces.length - 1;

  return pieces.map((piece, n) => ({ ...piece, chosen: target.chosen && start >= 0 && n >= start && n <= end }));
};

/** What a row draws before its text, as text: its lead padded to its card's other leads, and the gap after it, or nothing for a row with neither. */
export const rowLeadText = (target: Pick<Target, "mark" | "tail" | "pad">): string =>
  leadPieces({ ...target, text: [], chosen: false })
    .map((piece) => piece.text)
    .join("");

/** Spans as text, a code span between backticks. */
export const spansText = (spans: readonly Span[]): string =>
  spans.map((span) => (span.isCode ? `${CODE}${span.text}${CODE}` : span.text)).join("");

/** A row's name, the label of its one Button: its lead's parts and its text, parted by a space, without the blanks that line it up. */
export const rowName = (target: Pick<Target, "mark" | "tail" | "text">): string => leadText([...leadOf(target), spansText(target.text)]);

/** The cells the lines under a row stand in from the row's start: past what it draws before its text, so they start under its text. */
export const underCells = (target: Pick<Target, "mark" | "tail" | "pad">): number => cellWidth(rowLeadText(target));

/** A text that starts `cells` cells in, each line after its first standing in as far, under its start. */
const hung = (text: string, cells: number): string => text.split("\n").join(`\n${" ".repeat(cells)}`);

/** A row's line, its lead then its text, and the lines under it, each `indent` cells in, those under it past its lead. */
const rowLines = (target: Target, indent: number): readonly string[] => {
  const under = indent + underCells(target);

  return [
    `${" ".repeat(indent)}${rowLeadText(target)}${hung(spansText(target.text), under)}`,
    ...target.under.map(
      (line) => `${" ".repeat(under)}${line.lead} ${hung(spansText(line.text), under + cellWidth(line.lead) + 1)}`,
    ),
  ];
};

/** A layout as text: the head, then a card's lines and its controls, each `LAYOUT.cardIndent` cells in. */
export const layoutText = (layout: Layout): string => {
  const indent = LAYOUT.cardIndent;

  return [
    ...rowLines(layout.head, 0),
    ...layout.lines.map((spans) => `${" ".repeat(indent)}${hung(spansText(spans), indent)}`),
    ...layout.controls.flatMap((target) => rowLines(target, indent)),
  ].join("\n");
};

/** An item drawn at a density, as text: what a tool's result writes for one item, at line density for a row. */
export const itemText = <M extends ItemShape = SpecItem>(item: ItemOf<M>, density: Density, scene: Scene<M>): string =>
  layoutText(render(item, density, scene));
