// The renderer's layout mapped onto the engine's elements: an item's head,
// a card's lines, and each control a row of its own under it. Every row a
// press reaches, the head, a control and an option, is one Button, whose
// children are its lead's Text, the emoji or mark and the letter, its
// text's, and the lines under it, each on a line of its own: a Button holds
// strings and Text, so the lead and the text are one target: the pointer
// anywhere on them inverts the whole button, as the engine draws a hovered
// one, the focus ring stops on it once, and a press anywhere on them gives
// the row's press. A dim item's head and lines are dim; its controls, which
// still take a press, are not.
// A Box can't go inside a Button, so a row's wrapped text starts at its
// lead's edge rather than under its text.

import type { RenderNode } from "claude-code";

import { LAYOUT, spanStyle } from "../src/views/layout.ts";
import type { Layout, Press, Span, Target } from "../src/views/render.ts";
import { leadText, spansText, underCells } from "../src/views/render-text.ts";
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

/** Spans as Texts, each code span in the code colour, keyed by their role and their place. */
function spanTexts(elements: Pick<Elements, "Text">, colors: Pick<Settings["colors"], "code">, spans: readonly Span[], role: string, key: string) {
  const { Text } = elements;

  return spans.map((span, n) => (
    <Text key={elementKey(`${role}-${n}`, key)} {...spanStyle(span, colors.code)}>
      {span.text}
    </Text>
  ));
}

/** A row as one Button: its lead, its text, and each line under it on a line of its own under its text, dim where `dim` says. */
function targetButton(
  elements: Pick<Elements, "Button" | "Text">,
  colors: Pick<Settings["colors"], "code">,
  dim: boolean,
  target: Target,
  onPress: (press: Press, key: string) => unknown,
) {
  const { Button, Text } = elements;
  const pad = " ".repeat(underCells(target));

  return (
    <Button
      key={target.key}
      label={`${leadText(target.lead)} ${spansText(target.text)}`}
      plain
      dimColor={dim}
      onPress={() => onPress(target.press, target.key)}
    >
      <Text key={elementKey("lead", target.key)}>{`${leadText(target.lead)} `}</Text>
      {spanTexts(elements, colors, target.text, "text", target.key)}
      {target.under.flatMap((under, n) => [
        <Text key={elementKey(`under-${n}`, target.key)}>{`\n${pad}${under.lead} `}</Text>,
        ...spanTexts(elements, colors, under.text, `under-${n}-text`, target.key),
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
            {spanTexts(elements, colors, spans, `line-${n}-span`, layout.head.key)}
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
