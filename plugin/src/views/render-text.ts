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

/** Spans as text, a code span between backticks. */
export const spansText = (spans: readonly Span[]): string =>
  spans.map((span) => (span.isCode ? `${CODE}${span.text}${CODE}` : span.text)).join("");

/** The cells the lines under a row stand in from the row's start: past its lead and the space after it, so they start under its text. */
export const underCells = (target: Pick<Target, "lead">): number => cellWidth(leadText(target.lead)) + 1;

/** A text that starts `cells` cells in, each line after its first standing in as far, under its start. */
const hung = (text: string, cells: number): string => text.split("\n").join(`\n${" ".repeat(cells)}`);

/** A row's line, its lead then its text, and the lines under it, each `indent` cells in, those under it past its lead. */
const rowLines = (target: Target, indent: number): readonly string[] => {
  const under = indent + underCells(target);

  return [
    `${" ".repeat(indent)}${leadText(target.lead)} ${hung(spansText(target.text), under)}`,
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
