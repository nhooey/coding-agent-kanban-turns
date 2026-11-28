// What every drawing shares: the elements an item is drawn with, what an
// item's box draws from, a line whose wrapped rows hang under its text, a
// pressable row whose lead takes its press, and a text's code spans in the
// code colour.

import type { EngineInterface, RenderNode } from "claude-code";

import type { Given, Lead } from "../src/views/box.ts";
import { codeSpans } from "../src/views/layout.ts";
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
 * A line with a lead, `🔘 A. `, `➕ ` or an item's label, whose wrapped rows
 * start under the text after the lead rather than at the lead's edge: the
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

/** What a press on a row runs, the hover group every button of the row is in, and whether its buttons are drawn dim. */
export type RowPress = Readonly<{ scope: string; dimColor?: boolean; onPress: () => unknown }>;

/** The props every button of a pressable row takes: plain, in the row's hover group, running its press. */
export const rowPress = (press: RowPress) =>
  ({
    plain: true,
    ...(press.dimColor === undefined ? {} : { dimColor: press.dimColor }),
    hover: { scope: press.scope },
    onPress: () => press.onPress(),
  }) as const;

/**
 * A pressable row with a lead, as `hanging` lays it out: the lead, `node`,
 * a Text, in a button of its own where `leadOf` makes it one and the row
 * takes a press, so a press on the lead is one on the row's text; the
 * text, `body`, the row's own buttons, beside it.
 */
export const ledRow = (
  elements: Pick<Elements, "Box" | "Button">,
  key: string,
  lead: Lead,
  node: RenderNode,
  body: RenderNode,
  press?: RowPress,
) => {
  const { Button } = elements;
  const button = lead.button;

  return hanging(
    elements,
    key,
    {
      width: lead.width,
      node:
        press === undefined || button === undefined ? (
          node
        ) : (
          <Button key={button.key} label={button.label} {...rowPress(press)}>
            {node}
          </Button>
        ),
    },
    body,
  );
};

/** A text's code spans in the code colour, the rest plain, each a Text. */
export const inlineOf =
  (elements: Pick<Elements, "Text">, s: Settings) =>
  (line: string, key: string, props: Record<string, unknown> = {}) => {
    const { Text } = elements;

    return codeSpans(line).map((part, n) => (
      <Text
        key={`${key}-${n}`}
        {...props}
        {...(part.isCode ? { color: s.colors.code } : {})}
      >
        {part.text}
      </Text>
    ));
  };
