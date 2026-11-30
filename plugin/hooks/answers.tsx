// An item's answers, drawn in its box by its list's feedback through
// `ANSWER_VIEWS`: its options, each one button that picks it and holds its
// ➕, ➖ and note lines, or its list's actions, a row of settling words.

import type { RenderNode } from "claude-code";

import { hasOptions } from "../src/items/items.ts";
import type { Feedback } from "../src/protocol/rules.ts";
import { refOf } from "../src/protocol/options-input.ts";
import { actionIs, chosenStyle, optionIs, optionPieces, optionUnder, underOpening } from "../src/views/box.ts";
import { LAYOUT } from "../src/views/layout.ts";
import { actionLead, actionsOf, gutterStyle, optionLead } from "../src/views/view.ts";
import type { DecideItem, ListedItem, Settings } from "../types/index.d.ts";
import { inlineOf, ledRow } from "./elements.tsx";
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
  const { Box, Text } = elements;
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
        // An option is one button: its lead, a glyph and a letter, its text,
        // then each ➕, ➖ and note line under it on a line of its own, an
        // indent in from the glyph, since a Button holds only strings and
        // Text. So a press anywhere on it picks the option, the pointer
        // anywhere on it lights its gutter, a bar the button's height, and it
        // is one stop of the focus ring; a wrapped row starts under the
        // lead's first cell, and it is named by its lead and its line. A Done
        // item's gutter stays lit in the settled colour instead beside an
        // option its answer picked, is unlit beside the others, and never
        // hovers.
        const gutter = gutterStyle(
          { isSettled: dim, answered: view.sent.letters, letter: option.letter, scope: key },
          colors,
        );
        const lead = optionLead(item, option.letter, is, s.marks);
        const pieces = optionPieces(option, s.labels.separators.label);

        // The gutter cell, a blank gap, then the button, which wraps beside
        // them; the gutter's Box stretches to the button's rows.
        return (
          <Box key={`${key}-box`} marginLeft={LAYOUT.indent - LAYOUT.gutter - LAYOUT.gutterGap}>
            <Box
              key={`${key}-gutter`}
              width={LAYOUT.gutter}
              marginRight={LAYOUT.gutterGap}
              flexShrink={0}
              {...gutter}
            >
              <Text {...gutter}> </Text>
            </Box>
            <Box key={`${key}-led`} flexGrow={1} flexShrink={1}>
              {ledRow(
                elements,
                key,
                {
                  name: { lead, text: pieces.map((piece) => piece.text).join("") },
                  lead: <Text key={`${key}-lead`}>{lead}</Text>,
                  gap: 0,
                  text: [
                    ...pieces.flatMap((piece, n) =>
                      inline(piece.text, `${option.letter}-${n}`, { ...pick, ...piece.style }),
                    ),
                    ...optionUnder(option).flatMap((line) => [
                      <Text key={`${key}-${line.key}-lead`}>{underOpening(line.lead, LAYOUT.indent)}</Text>,
                      ...inline(line.text, `${key}-${line.key}`),
                    ]),
                  ],
                },
                // Every option picks, a Done item's too, so none is dim.
                { scope: key, onPress: () => view.onPick(option.letter) },
              )}
            </Box>
          </Box>
        );
      })}
    </Box>
  );
};
