// What every drawing shares: the elements an item is drawn with, what an
// item's box draws from, a line whose wrapped rows hang under its text, a
// pressable row as one Button, its lead and its text, and a text's code
// spans in the code colour.

import type { EngineInterface, RenderNode } from "claude-code";

import { rowLabel } from "../src/views/box.ts";
import type { Given } from "../src/views/box.ts";
import { codeSpans, spanStyle } from "../src/views/layout.ts";
import type { ItemLink, NotesMode } from "../src/views/view.ts";
import type { Settings } from "../types/index.d.ts";

/** The elements an item is drawn with, from the surface's table. */
export type Elements = Pick<
  ReturnType<EngineInterface["ui"]["resolve"]>,
  "Box" | "Button" | "Text" | "Input"
>;

/** What every item's box draws from, whatever its list: the title, what made the item Done, its links, the draft's note, the answers the draft and the settlement give, the notes, the keys and the presses every item takes. */
export type BoxView = {
  title: Readonly<{ label: string; summary: string }>;
  /** What made the item Done, the line under its title; empty while open, or where that's a link. */
  settled: string;
  /** The lines under it naming other items, each a link: the item that superseded it, then those it supersedes. */
  links: readonly ItemLink[];
  /** A link's line, as a button keyed `key`. */
  link: (key: string, link: ItemLink) => RenderNode;
  note: string;
  isSettled: boolean;
  /** The notes: none, the field, the field taking the focus, or a button that opens the pane at it. */
  notes: NotesMode;
  keyOf: (part: string) => string;
  onNote: (note: string) => unknown;
  onOpenNotes: () => unknown;
  /** What a press on the title runs, which makes it a button; none, a plain line. */
  onTitle?: () => unknown;
  /** The answer the draft gives the item. */
  chosen: Given;
  /** The answer that made the item Done. */
  sent: Given;
  /** What a press on an option runs, by its letter. */
  onPick: (letter: string) => unknown;
  /** What a press on an action runs, by its settling word. */
  onWord: (word: string) => unknown;
};

/**
 * A line no press reaches, with a lead, an item's label or a key, whose
 * wrapped rows start under the text after the lead, not at its edge: the
 * lead in a Box as wide as its cells, which never shrinks, the text in one
 * that takes the rest of the row and wraps there. The engine lays it out;
 * only the lead's width is counted here.
 */
export const hanging = (
  elements: Pick<Elements, "Box">,
  key: string,
  lead: Readonly<{ width: number; node: RenderNode }>,
  body: RenderNode,
) => {
  const { Box } = elements;

  return (
    <Box key={`${key}-hang`} flexGrow={1} flexShrink={1}>
      <Box key={`${key}-hang-lead`} width={lead.width} flexShrink={0}>
        {lead.node}
      </Box>
      <Box key={`${key}-hang-text`} flexGrow={1} flexShrink={1}>
        {body}
      </Box>
    </Box>
  );
};

/**
 * What a press on a row's one Button runs, the hover group it is in, and
 * whether it is drawn dim. An option's lines, its own, its ➕ and ➖ and its
 * notes, each one Button, share one press and one hover group.
 */
export type RowPress = Readonly<{ scope: string; dimColor?: boolean; onPress: () => unknown }>;

/** The props a pressable row's one Button takes: plain, in the press's hover group, running it. */
export const rowPress = (press: RowPress) =>
  ({
    plain: true,
    ...(press.dimColor === undefined ? {} : { dimColor: press.dimColor }),
    hover: { scope: press.scope },
    onPress: () => press.onPress(),
  }) as const;

/**
 * A pressable row as one Button keyed `key`: its lead, `🔘 A. `, `➕ ` or
 * an item's label, a Text; `gap` blank cells; then its text, so the row is
 * one press, one hover and one stop of the focus ring. A Button holds only
 * strings and Text, so the row's wrapped lines start under the lead's
 * first cell, not under the text. The Button is named by its lead and its
 * text, `name`, as `rowLabel` joins them.
 */
export const ledRow = (
  elements: Pick<Elements, "Button">,
  key: string,
  row: Readonly<{
    name: Readonly<{ lead: string; text: string }>;
    lead: RenderNode;
    gap: number;
    text: RenderNode | readonly RenderNode[];
  }>,
  press: RowPress,
) => {
  const { Button } = elements;

  return (
    <Button key={key} label={rowLabel(row.name.lead, row.name.text)} {...rowPress(press)}>
      {row.lead}
      {" ".repeat(row.gap)}
      {row.text}
    </Button>
  );
};

/** A text's code spans in the code colour, the rest plain, each a Text. */
export const inlineOf =
  (elements: Pick<Elements, "Text">, s: Settings) =>
  (line: string, key: string, props: Record<string, unknown> = {}) => {
    const { Text } = elements;

    return codeSpans(line).map((part, n) => (
      <Text key={`${key}-${n}`} {...props} {...spanStyle(part, s.colors.code)}>
        {part.text}
      </Text>
    ));
  };
