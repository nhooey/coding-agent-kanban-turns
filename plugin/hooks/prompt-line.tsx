// The line above the prompt: 🖥️ Kanban, then a faint ` · ` and the skill's
// count line, then, while the draft answers open items, ` · ✏️ 2 picked`,
// each opening the pane with the keyboard; 🖥️ Kanban alone when nothing is
// open. Atop the pane the same line is drawn unpressable.

import type { MatchedHook, RenderNode } from "claude-code";

import { answeredCount } from "../src/items/raised.ts";
import { SPEC } from "../src/protocol/spec.ts";
import { shownOf } from "../src/views/pane-state.ts";
import { PANE_NAME, drawnPieces, pickedText } from "../src/views/view.ts";
import type { LinePiece } from "../src/views/view.ts";
import type { Settings } from "../types/index.d.ts";
import type { Elements } from "./elements.tsx";
import { openPane } from "./effects.ts";
import { readDraft, readPane, settingsNow } from "./state.ts";

/**
 * `🖥️ Kanban`, the word in its colour, then each of `pieces` that isn't
 * empty after a faint ` · `: above the prompt each a button that runs
 * `onOpen`; atop the pane, which is already open, the same text unpressable.
 * The line carries on the count line, so its pieces part by the count
 * line's own separator, the spec's, and the two can't differ.
 */
export const kanbanLine = (
  elements: Pick<Elements, "Box" | "Button" | "Text">,
  s: Settings,
  pieces: readonly LinePiece[],
  onOpen?: () => unknown,
) => {
  const { Box, Button, Text } = elements;
  const piece = (key: string, label: string, content: readonly RenderNode[]) =>
    onOpen === undefined ? (
      <Text key={key}>{content}</Text>
    ) : (
      <Button key={key} label={label} plain onPress={() => onOpen()}>
        {content}
      </Button>
    );

  return (
    <Box key="kanban-line">
      {piece("kanban", `Open the ${PANE_NAME} pane`, [
        `${s.marks.buttons.kanban} `,
        <Text key="kanban-word" color={s.colors.kanban}>
          {PANE_NAME}
        </Text>,
      ])}
      {drawnPieces(pieces).flatMap((p) => [
        <Text key={p.key === "counts" ? "divider" : `${p.key}-divider`} dimColor>
          {SPEC["roll-up"]["count-separator"]}
        </Text>,
        piece(p.key, p.text, [p.text]),
      ])}
    </Box>
  );
};

/**
 * The line above the prompt. Claude Code stacks each plugin's drawing here
 * itself, so another plugin's band, such as the usage mod's agents tree, is
 * drawn beside this one.
 */
export const abovePromptDrawn: MatchedHook<"ui.render", { readonly component: "AbovePrompt" }> = async ($, e, next) => {
  const s = await settingsNow($);

  if (e.props.hasSurvey || s === null) {
    return next(e);
  }

  const elements = $.ui.resolve(e);
  const state = await readPane($);
  const picked = answeredCount(shownOf(state), await readDraft($));

  return kanbanLine(
    elements,
    s,
    [
      { key: "counts", text: state.counts },
      { key: "picked", text: pickedText(picked, s.marks.note) },
    ],
    () => openPane($, true),
  );
};
