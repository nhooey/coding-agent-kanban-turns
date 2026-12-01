// The pane that lists every item raised in the session, newest turn first,
// top to bottom: a header row, `📋 Kanban · 📌 <count line>`, how many
// open items the draft answers, and ↑ Previous, ↓ Next and ? Keys, the
// pane closed by Claude Code's own close mark in its frame's top right;
// under it, once ? Keys opens it, a panel listing every key; then each
// branch, Open, Queued and Done, its turns under faint headers, each a
// toggle, Done collapsed until a click opens it; then a footer saying what
// Submit will send, beside 🔄 Reassess and 📤 Submit.

import type { Hook, MatchedHook } from "claude-code";

import { problemsOf } from "../src/items/raised.ts";
import { REASSESS } from "../src/protocol/rules.ts";
import { capitalized } from "../src/text/words.ts";
import { LAYOUT } from "../src/views/layout.ts";
import { submitShown } from "../src/views/pane-submit.ts";
import {
  STEPS,
  countOf,
  drawnBranches,
  isRingStop,
  isStepInert,
} from "../src/views/sections.ts";
import {
  answeredText,
  draftSummary,
  isSubmitInert,
  keyRows,
  keysColumnWidth,
  noItemsText,
  reassessGlyph,
} from "../src/views/view.ts";
import type { Settings } from "../types/index.d.ts";
import { hanging } from "./elements.tsx";
import type { Elements } from "./elements.tsx";
import { PANE, dispatch } from "./effects.ts";
import { itemBoxes } from "./item-box.tsx";
import { branchSection, doneItems, listSections } from "./pane-sections.tsx";
import { ringMoved, step, toggleKeys, toggleReassess } from "./presses.ts";
import { kanbanLine } from "./prompt-line.tsx";
import {
  paneNow,
  readKeysOpen,
  readNoting,
  settingsNow,
  updateFocused,
  updateHeld,
  updateKeysOpen,
  updateNoting,
} from "./state.ts";

/**
 * One of the pane's controls, each pressed by its key: `[ glyph label ]`,
 * in the engine's bracket chrome, which, unlike a plain button's `k: `,
 * draws no hint of the key, listed instead in the panel `? Keys` opens;
 * inverted under the pointer, dim while it can't act. A press always runs
 * `onPress`, which itself does nothing while it can't act, as it reads
 * that afresh: what the drawing knew may be a moment old.
 */
const control = (
  elements: Pick<Elements, "Button">,
  c: Readonly<{
    key: string;
    glyph: string;
    label: string;
    hotkey: string;
    onPress: () => unknown;
    isInert?: boolean;
  }>,
) => {
  const { Button } = elements;

  return (
    <Button
      key={c.key}
      label={c.label}
      hotkey={c.hotkey}
      dimColor={c.isInert === true}
      onPress={() => c.onPress()}
    >
      {`${c.glyph} ${c.label}`}
    </Button>
  );
};

/**
 * The keys panel `? Keys` opens under the pane's header: a row per key,
 * the key bold in a column as wide as the widest, then what it does, which
 * wraps under its own start. The keys are the settings', so a rebound key
 * shows as rebound.
 */
const keysPanel = (elements: Pick<Elements, "Box" | "Text">, s: Settings) => {
  const { Box, Text } = elements;
  const rows = keyRows(s.keys, s.marks.buttons);
  const width = keysColumnWidth(rows);

  return (
    <Box
      key="keys-panel"
      flexDirection="column"
      marginBottom={LAYOUT.blockGap}
    >
      {rows.map((row, n) =>
        hanging(
          elements,
          `keys-${n}`,
          { width, node: <Text weight="bold">{row.key}</Text> },
          <Text dimColor wrap="wrap">
            {row.does}
          </Text>,
        ),
      )}
    </Box>
  );
};

/**
 * The pane: the header row, the keys panel when it's open, then each
 * branch, Open, Queued and Done, its turns newest first, then the footer.
 */
export const paneDrawn: MatchedHook<
  "ui.render",
  { readonly component: "Pane"; readonly requestId: typeof PANE.id }
> = async ($, e) => {
  const elements = $.ui.resolve(e);
  const { Box, Text } = elements;
  const s = await settingsNow($);
  const { state, shown: r, text, ring, groups, folded, stops } =
    await paneNow($);

  if (s === null) {
    return <Text dimColor>{noItemsText(problemsOf(r))}</Text>;
  }

  const { isBusy, problem } = submitShown(state.submit);
  const drawn = drawnBranches(groups);
  const notingNow = await readNoting($);
  const line = state.counts;
  const queuedCount = countOf(groups.queued);
  const openCount = countOf(groups.open) + queuedCount;

  return (
    <Box flexDirection="column">
      <Box
        key="header"
        marginBottom={LAYOUT.blockGap}
        columnGap={LAYOUT.controlGap}
        flexWrap="wrap"
        justifyContent="space-between"
      >
        <Box key="header-status" columnGap={LAYOUT.controlGap} flexWrap="wrap">
          {kanbanLine(elements, s, [{ key: "counts", text: line }])}
          {openCount === 0 ? null : (
            <Text key="answered">
              {answeredText(queuedCount, openCount)}
            </Text>
          )}
        </Box>
        <Box key="header-controls" columnGap={LAYOUT.controlGap}>
          {control(elements, {
            key: STEPS.previous,
            glyph: s.marks.buttons.previous,
            label: "Previous",
            hotkey: s.keys.previous,
            isInert: isStepInert(stops, ring, -1),
            onPress: () => step($, -1),
          })}
          {control(elements, {
            key: STEPS.next,
            glyph: s.marks.buttons.next,
            label: "Next",
            hotkey: s.keys.next,
            isInert: isStepInert(stops, ring, 1),
            onPress: () => step($, 1),
          })}
          {control(elements, {
            key: "keys",
            glyph: s.marks.buttons.help,
            label: "Keys",
            hotkey: s.keys.help,
            onPress: () => toggleKeys($),
          })}
        </Box>
      </Box>
      {(await readKeysOpen($)) ? keysPanel(elements, s) : null}
      {/* The filters will go here, a row under the header. */}
      {/* What a Submit a reload overtook said as it ended, on a line of
          its own, apart from what the pane says of the press since. */}
      {state.aside.said ? (
        <Text key="submit-overtaken" wrap="wrap">
          {state.aside.said}
        </Text>
      ) : null}
      {problem ? (
        <Text key="submit-problem" wrap="wrap">
          {problem}
        </Text>
      ) : null}
      {problemsOf(r) ? (
        <Text key="problems" dimColor wrap="wrap">
          {problemsOf(r)}
        </Text>
      ) : null}
      {/* The statuses the status readers couldn't read, which close
          nothing, and why. */}
      {state.unread ? (
        <Text key="unread-statuses" dimColor wrap="wrap">
          {state.unread}
        </Text>
      ) : null}
      {openCount === 0 ? (
        <Text key="nothing-open" dimColor>
          Nothing open
        </Text>
      ) : null}
      {drawn.map((branch, n) =>
        branchSection(
          $,
          elements,
          s,
          branch,
          groups[branch],
          folded,
          n === 0 && openCount > 0 ? 0 : LAYOUT.blockGap,
          (group) =>
            listSections(elements, group, (items, key) =>
              branch === "done"
                ? doneItems($, elements, s, r, items, key, folded, text)
                : itemBoxes($, elements, s, r, items, {
                    key,
                    text,
                    isPane: true,
                    noting: notingNow,
                  }),
            ),
        ),
      )}
      <Box
        key="footer"
        marginTop={LAYOUT.blockGap}
        columnGap={LAYOUT.controlGap}
        flexWrap="wrap"
        justifyContent="space-between"
      >
        <Text key="draft-summary" wrap="wrap">
          {draftSummary(text)}
        </Text>
        <Box key="footer-controls" columnGap={LAYOUT.controlGap}>
          {/* A toggle: it adds `reassess` as the draft's last line, for
              Submit to send after any answers, or alone, and takes it out
              again; its glyph is the chosen mark while the line is there. */}
          {control(elements, {
            key: REASSESS,
            glyph: reassessGlyph(text, s.marks),
            label: capitalized(REASSESS),
            hotkey: s.keys.reassess,
            onPress: () => toggleReassess($),
          })}
          {control(elements, {
            key: "submit",
            glyph: s.marks.buttons.submit,
            label: "Submit",
            hotkey: s.keys.submit,
            isInert: isSubmitInert(text, isBusy),
            onPress: () => dispatch($, { type: "submit-pressed" }),
          })}
        </Box>
      </Box>
    </Box>
  );
};

/**
 * Any close of the pane, the person's mark, ctrl+x x or Escape, another
 * plugin's, or the plugin's own after a Submit: its notes field no longer
 * waits for the focus, its ring is on nothing, no item is held, and its
 * keys panel is closed.
 */
export const paneClosed: Hook<"ui.close"> = async ($, e, next) => {
  const closed = await next(e);

  if (e.id === PANE.id) {
    await updateNoting($, () => "");
    await updateFocused($, () => "");
    await updateHeld($, () => "");
    await updateKeysOpen($, () => false);
  }

  return closed;
};

/**
 * Where the pane's focus ring lands, for j and k to count from; a ring a
 * hotkey left on ↑ or ↓ keeps the item it was on. The ring moves whatever
 * becomes of the note.
 */
export const paneFocused: MatchedHook<
  "ui.focus",
  { readonly requestId: typeof PANE.id }
> = async ($, e, next) => {
  const moved = await next(e);
  const key = e.element ?? "";

  if (moved.deny === undefined && isRingStop(key)) {
    await ringMoved($, key).catch(() => undefined);
  }

  return moved;
};
