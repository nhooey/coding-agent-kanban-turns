// The renderer's layout mapped onto the engine's elements: an item's head,
// a card's lines, and each control a row of its own under it. Every row a
// press reaches, the head, a control and an option, is one Button, whose
// children are a Text for each piece the core gives of what the row draws
// before its text, none empty, each keyed by its role, so a piece keeps
// its key whichever others the row draws; its text's Texts; and the lines
// under it, each on a line of its own. A row the draft picks has one
// unbroken underline, by the one rule for every row, from its mark, or
// its letter or its label where it has none, through its text: the core
// says which of its lead's pieces it covers, and its text's Texts carry
// it on; the lines under it are plain.
// A Button holds strings and Text, so the lead and the text are one
// target: the pointer anywhere on them inverts the whole button, as the
// engine draws a hovered one, the focus ring stops on it once, and a press
// anywhere on them gives the row's press. A dim item's head and lines are
// dim; its controls, which still take a press, are not.
// A Box can't go inside a Button, so a row's wrapped text starts at its
// lead's edge rather than under its text.

import type { RenderNode } from "claude-code";

import { LAYOUT, chosenStyle, spanStyle } from "../src/views/layout.ts";
import type { Layout, Press, Span, Target } from "../src/views/render.ts";
import { leadPieces, rowName, underCells } from "../src/views/render-text.ts";
import type { Settings } from "../types/index.d.ts";
import type { Elements } from "./elements.tsx";

/**
 * An element's key beside the row it draws: its role, then the row's key,
 * `row:card.item-1.control.done`. A row's Button takes the row's key
 * itself; every other element opens on a role, one word and its places,
 * before a `:`, so no two of a drawing's elements share a key, whatever
 * the model names its controls.
 */
const elementKey = (role: string, key: string): string => `${role}:${key}`;

/** Spans as Texts, each code span in the code colour, keyed by their role and their place, each with `style` beside. */
function spanTexts(
  elements: Pick<Elements, "Text">,
  colors: Pick<Settings["colors"], "code">,
  spans: readonly Span[],
  role: string,
  key: string,
  style: Readonly<{ underline?: true }>,
) {
  const { Text } = elements;

  return spans.map((span, n) => (
    <Text key={elementKey(`${role}-${n}`, key)} {...style} {...spanStyle(span, colors.code)}>
      {span.text}
    </Text>
  ));
}

/**
 * A row as one Button: its lead, its text, and each line under it on a
 * line of its own under its text, dim where `dim` says. A row the draft
 * picks is underlined in one run, whatever row it is, from the lead's
 * first chosen piece through its text; the lines under it aren't.
 */
function targetButton(
  elements: Pick<Elements, "Button" | "Text">,
  colors: Pick<Settings["colors"], "code">,
  dim: boolean,
  target: Target,
  onPress: (press: Press, key: string) => unknown,
) {
  const { Button, Text } = elements;
  const indent = " ".repeat(underCells(target));
  const pick = chosenStyle(target);

  return (
    <Button key={target.key} label={rowName(target)} plain dimColor={dim} onPress={() => onPress(target.press, target.key)}>
      {leadPieces(target).map((piece) => (
        <Text key={elementKey(`lead-${piece.role}`, target.key)} {...chosenStyle(piece)}>
          {piece.text}
        </Text>
      ))}
      {spanTexts(elements, colors, target.text, "text", target.key, pick)}
      {target.under.flatMap((under, n) => [
        <Text key={elementKey(`under-${n}`, target.key)}>{`\n${indent}${under.lead} `}</Text>,
        ...spanTexts(elements, colors, under.text, `under-${n}-text`, target.key, {}),
      ])}
    </Button>
  );
}

/**
 * An item as the renderer laid it out: its head, then a card's lines and
 * its controls, each `LAYOUT.cardIndent` cells in; what a press on any row
 * gives goes to `onPress`, with the row's key, so a caller can read the
 * row again in the draft it writes; the drawing never runs it itself.
 */
export function itemDrawing(
  elements: Pick<Elements, "Box" | "Button" | "Text">,
  colors: Pick<Settings["colors"], "code">,
  layout: Layout,
  onPress: (press: Press, key: string) => unknown,
): RenderNode {
  const { Box, Text } = elements;

  return (
    <Box key={elementKey("item", layout.head.key)} flexDirection="column">
      {targetButton(elements, colors, layout.dim, layout.head, onPress)}
      {layout.lines.map((spans, n) => (
        <Box key={elementKey(`line-${n}`, layout.head.key)} marginLeft={LAYOUT.cardIndent}>
          <Text key={elementKey(`line-${n}-text`, layout.head.key)} dimColor={layout.dim} wrap="wrap">
            {spanTexts(elements, colors, spans, `line-${n}-span`, layout.head.key, {})}
          </Text>
        </Box>
      ))}
      {layout.controls.map((target) => (
        <Box key={elementKey("row", target.key)} marginLeft={LAYOUT.cardIndent}>
          {targetButton(elements, colors, false, target, onPress)}
        </Box>
      ))}
    </Box>
  );
}
