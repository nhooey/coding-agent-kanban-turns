// The box an item is drawn in, under a reply and in the pane alike, and
// the line that links one item to another.
//
// An item is drawn as the skill writes it: its summary, its note, then its
// answers, by its list's feedback, each option as `glyph letter. name:
// consequence` with its ➕ and ➖ lines indented under it, or a row of its
// list's actions, inside a rounded border. The option the draft picks is
// marked ✅ and underlined; a bar in the column left of an option lights
// under the pointer, and stays lit in another colour once the item is Done.

import type { EngineInterface } from "claude-code";

import { lettersFor, noteFor, wordFor } from "../src/items/answers.ts";
import { freesLineOf } from "../src/items/frees.ts";
import { feedbackOfItem, hasOptions } from "../src/items/items.ts";
import { isSettled, settlementOf, supersedesOf } from "../src/items/raised.ts";
import { refOf } from "../src/protocol/options-input.ts";
import { cellWidth } from "../src/text/cells.ts";
import { LAYOUT } from "../src/views/layout.ts";
import { actionKey, lineKey } from "../src/views/sections.ts";
import {
  actionsOf,
  boxLines,
  itemTitle,
  noteRows,
  notePlaceholder,
  notesKey,
  notesMode,
  sentLetters,
  sentWord,
  wordSaidBy,
} from "../src/views/view.ts";
import type { ItemLink } from "../src/views/view.ts";
import type { ListedItem, Raised, Settings } from "../types/index.d.ts";
import { ANSWER_VIEWS } from "./answers.tsx";
import { hanging, inlineOf } from "./elements.tsx";
import type { BoxView, Elements } from "./elements.tsx";
import { answer, note, openNotes, pressWord, showRef } from "./presses.ts";

/**
 * A line naming another item, `Superseded by <ref>` or `Supersedes <ref>`,
 * drawn underlined: a button that shows that item, as showRef does.
 */
export function itemLink(
  $: EngineInterface,
  elements: Pick<Elements, "Button" | "Text">,
  key: string,
  link: ItemLink,
) {
  const { Button, Text } = elements;

  return (
    <Button key={key} label={link.text} plain dimColor onPress={() => showRef($, link.to)}>
      <Text key={`${key}-text`} dimColor underline>
        {link.text}
      </Text>
    </Button>
  );
}

/**
 * Each item in its own rounded box, keyed by its ref, a Done one dimmed but
 * for its options, which pick as an open item's do, its sent options marked
 * beside what the draft chooses afresh: the pane's drawing and a reply's
 * alike, but for the notes, which a Done item has none of. In the pane an
 * open item has its notes field, `noting`'s taking the focus; under a
 * reply, which can't take the keyboard, a ✏️ Add a note button opens the
 * pane at that field. With `onTitle`, a Done item's summary is a button
 * that runs it.
 */
export function itemBoxes(
  $: EngineInterface,
  elements: Elements,
  s: Settings,
  r: Raised,
  items: readonly ListedItem[],
  at: Readonly<{
    key: string;
    text: string;
    isPane: boolean;
    noting: string;
    onTitle?: () => unknown;
  }>,
) {
  const { Box } = elements;

  return (
    <Box key={at.key} flexDirection="column">
      {items.map((item) => {
        const isDone = isSettled(r, item);
        const settlement = isDone ? settlementOf(r, item) : undefined;
        const common = {
          title: itemTitle(item, isDone),
          ...boxLines(isDone, settlement, supersedesOf(r, item), wordSaidBy(s.actions)),
          link: (key: string, link: ItemLink) => itemLink($, elements, key, link),
          note: isDone ? "" : noteFor(at.text, item),
          isSettled: isDone,
          notes: notesMode({
            isSettled: isDone,
            isPane: at.isPane,
            isNoting: at.noting === refOf(item),
          }),
          keyOf: (part: string) => actionKey(item, part),
          onNote: (said: string) => (isDone ? undefined : note($, item, said)),
          onOpenNotes: () => openNotes($, item),
          ...(at.onTitle ? { onTitle: at.onTitle } : {}),
        };

        return (
          <Box
            key={refOf(item)}
            flexDirection="column"
            borderStyle={LAYOUT.border}
            borderColor={s.colors.border}
            borderDimColor={isDone}
            paddingX={LAYOUT.boxPadding}
          >
            {itemView(elements, s, item, {
              ...common,
              chosen: { letters: lettersFor(at.text, item), word: wordFor(at.text, item) },
              sent: { letters: sentLetters(settlement), word: sentWord(settlement) },
              onPick: (letter) => (hasOptions(item) ? answer($, item, letter) : undefined),
              onWord: (word) => pressWord($, item, word),
            })}
          </Box>
        );
      })}
    </Box>
  );
}

/**
 * An item's title line, the label bold on its background, the summary
 * plain after it on the same line, wrapping under its own start; a Done
 * item's label is dimmed with the rest, with no background. With
 * `onTitle` the summary is a button that runs it.
 */
const titleRow = (
  elements: Elements,
  s: Settings,
  item: ListedItem,
  view: BoxView,
) => {
  const { Button, Text } = elements;
  const { colors } = s;
  const inline = inlineOf(elements, s);
  const dim = view.isSettled === true;
  const ref = refOf(item);
  const label = (
    <Text
      key={`${ref}.title-label`}
      dimColor={dim}
      {...(dim
        ? {}
        : {
            weight: "bold" as const,
            color: colors["title-label"],
            backgroundColor: colors["title-background"],
          })}
    >
      {view.title.label}
    </Text>
  );
  const summary = (
    <Text key={`${ref}.title-summary`} dimColor={dim} wrap="wrap">
      {inline(view.title.summary, "title")}
    </Text>
  );
  const onTitle = view.onTitle;

  return hanging(
    elements,
    `${ref}.title`,
    { width: cellWidth(view.title.label) + LAYOUT.titleGap, node: label },
    onTitle === undefined ? (
      summary
    ) : (
      <Button
        key={lineKey(item)}
        label={item.summary}
        plain
        dimColor={dim}
        onPress={() => onTitle()}
      >
        {summary}
      </Button>
    ),
  );
};

/** The lines under an item's title naming other items, each a link indented under it, keyed `<ref>.link.<to>`. */
const linkLines = (
  elements: Pick<Elements, "Box">,
  item: ListedItem,
  view: BoxView,
) => {
  const { Box } = elements;
  const ref = refOf(item);

  return view.links.map((link) => (
    <Box key={`${ref}.link.${link.to}-box`} marginLeft={LAYOUT.indent}>
      {view.link(`${ref}.link.${link.to}`, link)}
    </Box>
  ));
};

/** Lines indented under an item's title, dimmed while it's Done, each opening on `prefix` where it has one. */
const indentedLines = (
  elements: Pick<Elements, "Box" | "Text">,
  s: Settings,
  dim: boolean,
  texts: readonly string[] | undefined,
  key: string,
) => {
  const { Box, Text } = elements;
  const inline = inlineOf(elements, s);

  return (texts ?? []).map((line, n) => (
    <Box key={`${key}-${n}`} marginLeft={LAYOUT.indent}>
      <Text dimColor={dim} wrap="wrap">
        {inline(line, `${key}-${n}`)}
      </Text>
    </Box>
  ));
};

/** The notes under an item: none, a button labelled by the `actions.note` setting that opens the pane at the field under a reply, or the field, taking the focus where that button asked for it. */
const notesView = (
  elements: Elements,
  s: Settings,
  item: ListedItem,
  view: BoxView,
  placeholder: string,
) => {
  const { Box, Button, Input } = elements;

  return view.notes === "none" ? null : view.notes === "button" ? (
    <Box key={`${view.keyOf("add-note")}-box`} marginLeft={LAYOUT.indent}>
      <Button
        key={view.keyOf("add-note")}
        label={s.actions.note.label}
        plain
        onPress={() => view.onOpenNotes()}
      >
        {`${s.marks.note} ${s.actions.note.label}`}
      </Button>
    </Box>
  ) : (
    <Box key={`${notesKey(item)}-box`} marginLeft={LAYOUT.indent}>
      <Input
        key={notesKey(item)}
        label={`${s.marks.note} `}
        placeholder={placeholder}
        submitLabel="add to the draft"
        rows={noteRows(s.notes.rows)}
        {...(view.notes === "focused" ? { autoFocus: true as const } : {})}
        value={view.note}
        onSubmit={(said) => view.onNote(said)}
      />
    </Box>
  );
};

/**
 * One item, whatever its list, as the skill writes it: the title, what
 * made it Done, its links, its body, the lines the reply printed under its
 * summary, then its answers, as `ANSWER_VIEWS` draws them for its list's
 * feedback, then the `Frees:` line naming what it frees, where it frees
 * anything, and the notes. Its answers write the draft whether it's open
 * or Done.
 */
const itemView = (
  elements: Elements,
  s: Settings,
  item: ListedItem,
  view: BoxView,
) => {
  const { Box, Text } = elements;
  const dim = view.isSettled === true;

  return (
    <Box flexDirection="column">
      {titleRow(elements, s, item, view)}
      {view.settled ? (
        <Box key="done-by" marginLeft={LAYOUT.indent}>
          <Text dimColor wrap="wrap">
            {view.settled}
          </Text>
        </Box>
      ) : null}
      {linkLines(elements, item, view)}
      {indentedLines(elements, s, dim, item.note, "note")}
      {ANSWER_VIEWS[feedbackOfItem(item)](elements, s, item, view)}
      {indentedLines(elements, s, dim, freesLineOf(item.frees ?? []), "frees")}
      {notesView(elements, s, item, view, notePlaceholder(item, actionsOf(item, s.actions)))}
    </Box>
  );
};
