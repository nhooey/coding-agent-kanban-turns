// An item's answers, drawn in its box by its list's feedback through
// `ANSWER_VIEWS`: its options, each a line that picks it with its ➕ and ➖
// lines under it, or its list's actions, a row of settling words.

import type { RenderNode } from "claude-code";

import { hasOptions } from "../src/items/items.ts";
import type { Feedback } from "../src/protocol/rules.ts";
import { refOf } from "../src/protocol/options-input.ts";
import { actionIs, chosenStyle, optionIs, optionPieces, optionUnder, prefixed } from "../src/views/box.ts";
import { LAYOUT } from "../src/views/layout.ts";
import { actionLead, actionsOf, gutterStyle, optionLead } from "../src/views/view.ts";
import type { DecideItem, ListedItem, Settings } from "../types/index.d.ts";
import { inlineOf, ledRow, rowPress } from "./elements.tsx";
import type { BoxView, Elements } from "./elements.tsx";

/** How an item's answers are drawn in its box, by its list's feedback. */
type AnswerView = (
  elements: Elements,
  s: Settings,
  item: ListedItem,
  view: BoxView,
) => RenderNode | null;

/**
 * An item's actions: a row of them, each a plain button labelled as
 * `actionsOf` says, `Done` and `Skip`, opening on the chosen mark while
 * the draft gives its word, or the sent mark where the word made the item
 * Done.
 */
const actionsView: AnswerView = (elements, s, item, view) => {
  const { Box, Button, Text } = elements;

  return (
    <Box
      key={`${refOf(item)}.actions`}
      marginLeft={LAYOUT.indent}
      columnGap={LAYOUT.controlGap}
      flexWrap="wrap"
    >
      {actionsOf(item, s.actions).map(({ word, label }) => {
        const is = actionIs(view, word);

        return (
          <Button
            key={view.keyOf(word)}
            label={label}
            plain
            onPress={() => view.onWord(word)}
          >
            {`${actionLead(is, s.marks)} `}
            <Text key={`${view.keyOf(word)}-label`} {...chosenStyle(is)}>
              {label}
            </Text>
          </Button>
        );
      })}
    </Box>
  );
};

/**
 * An item's options, as the skill writes them: each a plain button reading
 * `glyph letter. name: consequence`, its ➕ and ➖ lines indented under it,
 * always in full; none for an item without options.
 */
const optionsView: AnswerView = (elements, s, item, view) =>
  hasOptions(item) ? optionRows(elements, s, item, view) : null;

/**
 * How each feedback's answers are drawn: by options, the item's options;
 * by settling words, its list's actions; by none, nothing. Every list
 * draws by its feedback alone, so a list that gains one needs no view of
 * its own.
 */
export const ANSWER_VIEWS: Readonly<Record<Feedback, AnswerView>> = {
  options: optionsView,
  "settling-words": actionsView,
  none: () => null,
};

/** The option rows of an item answered by options, each as `optionsView` says. */
const optionRows = (
  elements: Elements,
  s: Settings,
  item: DecideItem,
  view: BoxView,
) => {
  const { Box, Button, Text } = elements;
  const { colors } = s;
  const dim = view.isSettled;
  const inline = inlineOf(elements, s);

  return (
    <Box key={`${refOf(item)}.options`} flexDirection="column">
      {item.options.map((option) => {
        // An option the answer that made the item Done picked is sent: its
        // own mark, at full strength in the dimmed item, never underlined.
        const is = optionIs(view, option.letter);
        // A chosen option's line is underlined, its glyph turned to the
        // chosen mark; nothing of it, and none of its ➕ and ➖ lines, is
        // highlighted.
        const pick = chosenStyle(is);
        const key = view.keyOf(option.letter);
        // A Button holds only text, so each of the option's lines is a button
        // of its own that picks it. They share a hover group, so the pointer
        // on any of them lights the gutter beside every one: a bar the
        // option's height. A Done item's gutter stays lit in the settled
        // colour instead beside an option its answer picked, is unlit
        // beside the others, and never hovers.
        const gutter = gutterStyle(
          { isSettled: dim, answered: view.sent.letters, letter: option.letter, scope: key },
          colors,
        );
        // Every option picks, a Done item's too, so none is dim.
        const press = { scope: key, onPress: () => view.onPick(option.letter) };
        // A line with a lead, a glyph and a letter or a ➕ or ➖, is one
        // button, the lead then the text, so a press anywhere on it picks
        // the option and it is one stop of the focus ring; its wrapped rows
        // start under the lead's first cell, and it is named by its lead and
        // its text, `said`. A note has no lead.
        const led = (at: string, lead: string, said: string, text: readonly RenderNode[]) =>
          ledRow(
            elements,
            at,
            { name: { lead, text: said }, lead: <Text key={`${at}-lead`}>{lead}</Text>, gap: 0, text },
            press,
          );
        // One line of the option: the gutter cell, a blank gap, then the
        // line, which wraps beside them; the gutter's Box stretches to the
        // line's rows.
        const row = (rowKey: string, content: RenderNode) => (
          <Box key={`${rowKey}-row`}>
            <Box
              key={`${rowKey}-gutter`}
              width={LAYOUT.gutter}
              marginRight={LAYOUT.gutterGap}
              flexShrink={0}
              {...gutter}
            >
              <Text {...gutter}> </Text>
            </Box>
            {content}
          </Box>
        );
        // A line under the option, indented under its text: its button.
        const underRow = (at: string, button: RenderNode) =>
          row(
            at,
            <Box key={`${at}-box`} marginLeft={LAYOUT.indent} flexGrow={1} flexShrink={1}>
              {button}
            </Box>,
          );
        const under = optionUnder(option);
        const pieces = optionPieces(option, s.labels.separators.label);

        return (
          <Box
            key={`${key}-box`}
            flexDirection="column"
            marginLeft={LAYOUT.indent - LAYOUT.gutter - LAYOUT.gutterGap}
          >
            {row(
              key,
              <Box key={`${key}-led`} flexGrow={1} flexShrink={1}>
                {led(
                  key,
                  optionLead(item, option.letter, is, s.marks),
                  pieces.map((piece) => piece.text).join(""),
                  pieces.flatMap((piece, n) =>
                    inline(piece.text, `${option.letter}-${n}`, { ...pick, ...piece.style }),
                  ),
                )}
              </Box>,
            )}
            {under.led.map((line) =>
              underRow(
                `${key}-${line.key}`,
                led(`${key}-${line.key}`, prefixed(line.lead), line.text, inline(line.text, `${key}-${line.key}`)),
              ),
            )}
            {under.notes.map((line, n) =>
              underRow(
                `${key}-note-${n}`,
                <Button key={`${key}-note-${n}`} label={line} {...rowPress(press)}>
                  {inline(line, `${key}-note-${n}`)}
                </Button>,
              ),
            )}
          </Box>
        );
      })}
    </Box>
  );
};
