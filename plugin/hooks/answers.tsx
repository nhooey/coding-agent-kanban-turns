// An item's answers, drawn in its box by its list's feedback through
// `ANSWER_VIEWS`: its options, each a line that picks it with its ➕ and ➖
// lines under it, or its list's actions, a row of settling words.

import type { RenderNode } from "claude-code";

import { hasOptions } from "../src/items/items.ts";
import type { Feedback } from "../src/protocol/rules.ts";
import { SPEC } from "../src/protocol/spec.ts";
import { cellWidth } from "../src/text/cells.ts";
import { refOf } from "../src/protocol/options-input.ts";
import { LAYOUT } from "../src/views/layout.ts";
import { actionLead, actionsOf, gutterStyle, optionLead } from "../src/views/view.ts";
import type { DecideItem, ListedItem, Settings } from "../types/index.d.ts";
import { hanging, inlineOf } from "./elements.tsx";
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
        const isChosen = view.chosen.word === word;

        return (
          <Button
            key={view.keyOf(word)}
            label={label}
            plain
            onPress={() => view.onWord(word)}
          >
            {`${actionLead({ chosen: isChosen, sent: view.sent.word === word }, s.marks)} `}
            <Text key={`${view.keyOf(word)}-label`} {...(isChosen ? { underline: true } : {})}>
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
  const dim = view.isSettled === true;
  const inline = inlineOf(elements, s);

  return (
    <Box key={`${refOf(item)}.options`} flexDirection="column">
      {item.options.map((option) => {
        const isChosen = view.chosen.letters.includes(option.letter);
        // An option the answer that made the item Done picked: its own mark,
        // at full strength in the dimmed item, never underlined.
        const isSent = view.sent.letters.includes(option.letter);
        // A chosen option's line is underlined, its glyph turned to the
        // chosen mark; nothing of it, and none of its ➕ and ➖ lines, is
        // highlighted.
        const pick = isChosen ? { underline: true } : {};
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
        const press = {
          plain: true,
          hover: { scope: key },
          onPress: () => view.onPick(option.letter),
        } as const;
        // A line's lead, a glyph and a letter or a ➕ or ➖, is plain text in
        // a Box as wide as its cells; the line's text, the one button that
        // picks, wraps beside it, so its rows start under the text. A
        // Button holds only text, so one button can't hold both: the lead
        // takes no press of its own, and a line is one focus stop.
        const led = (at: string, lead: string, body: RenderNode) =>
          lead === ""
            ? body
            : hanging(
                elements,
                at,
                { width: cellWidth(lead), node: <Text>{lead}</Text> },
                body,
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
        const under = (
          prefix: string,
          texts: readonly string[] | undefined,
          part: string,
        ) =>
          (texts ?? []).map((line, n) =>
            row(
              `${key}-${part}-${n}`,
              <Box key={`${key}-${part}-${n}-box`} marginLeft={LAYOUT.indent} flexGrow={1} flexShrink={1}>
                {led(
                  `${key}-${part}-${n}`,
                  prefix ? `${prefix} ` : "",
                  <Button key={`${key}-${part}-${n}`} label={line} {...press}>
                    {inline(line, `${key}-${part}-${n}`)}
                  </Button>,
                )}
              </Box>,
            ),
          );

        return (
          <Box
            key={`${key}-box`}
            flexDirection="column"
            marginLeft={LAYOUT.indent - LAYOUT.gutter - LAYOUT.gutterGap}
          >
            {row(
              key,
              led(
                key,
                optionLead(item, option.letter, { chosen: isChosen, sent: isSent }, s.marks),
                <Button key={key} label={option.name} {...press}>
                {inline(option.name, `${option.letter}-name`, {
                  ...pick,
                  bold: true,
                })}
                {option.consequence ? <Text {...pick}>: </Text> : null}
                {option.consequence
                  ? inline(option.consequence, `${option.letter}-then`, pick)
                  : null}
                </Button>,
              ),
            )}
            {under(SPEC.options.pro, option.pros, "pro")}
            {under(SPEC.options.con, option.cons, "con")}
            {under("", option.notes, "note")}
          </Box>
        );
      })}
    </Box>
  );
};
