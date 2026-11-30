// The pane's sections: a branch under its toggle, `▾ Open (3)`; in it each
// turn under a faint header of its own, a toggle too; in each turn its
// items, list by list under a faint header naming the list; and a Done
// item's one dim line, which a click opens to its full box.

import type { EngineInterface, RenderNode } from "claude-code";

import { settlementOf } from "../src/items/raised.ts";
import { refOf } from "../src/protocol/options-input.ts";
import { LAYOUT } from "../src/views/layout.ts";
import {
  BRANCH_NAMES,
  boxToggle,
  branchHeader,
  branchToggle,
  countOf,
  countedLabel,
  isOpen,
  lineKey,
  listRuns,
  turnHeader,
  turnToggle,
} from "../src/views/sections.ts";
import type { Branch, TurnGroup } from "../src/views/sections.ts";
import { doneRowOf, wordSaidBy } from "../src/views/view.ts";
import type { DoneRow } from "../src/views/view.ts";
import type { Folds, ListedItem, Raised, Settings } from "../types/index.d.ts";
import { ledRow } from "./elements.tsx";
import type { Elements } from "./elements.tsx";
import { itemBoxes, itemLink } from "./item-box.tsx";
import { fold } from "./presses.ts";

/**
 * A Done item's one dim line in its open group, `▌🧠 Decide.1  <summary> ·
 * <what made it Done>`, the label and the summary one button, which wraps
 * under the label; a click on it opens the item's full box. Where what
 * made it Done is a link, the link follows the button.
 */
function doneRow(
  $: EngineInterface,
  elements: Elements,
  s: Settings,
  item: ListedItem,
  { line, link }: DoneRow,
) {
  const { Box, Text } = elements;
  const key = lineKey(item);
  // The button's own dim governs the whole row, its label with its text,
  // and lifts under the pointer or the focus.
  const summary = ledRow(
    elements,
    key,
    {
      name: { lead: line.label, text: line.text },
      lead: <Text key={`${key}-lead`}>{line.label}</Text>,
      gap: LAYOUT.labelGap,
      text: line.text,
    },
    { scope: key, dimColor: true, onPress: () => fold($, boxToggle(item)) },
  );

  return (
    <Box key={`${refOf(item)}.row`}>
      {/* The bar is the row's gutter, not its lead: a mark in the settled
          colour, as a Done item's option gutter lights in it, which
          nothing presses, so it stays plain Text outside the row's press. */}
      <Text key={`${refOf(item)}.bar`} color={s.colors.settled}>
        {s.marks["settled-bar"]}
      </Text>
      <Box key={`${key}-led`} flexGrow={1} flexShrink={1}>
        {link === undefined ? (
          summary
        ) : (
          <Box key={`${key}-linked`} flexWrap="wrap">
            {summary}
            {itemLink($, elements, `${refOf(item)}.superseded-by`, link)}
          </Box>
        )}
      </Box>
    </Box>
  );
}

/**
 * A branch: its header, `▾ Open (3)`, `▾ Queued (1)` or `▸ Done (2)`, a
 * toggle, Open and Queued expanded at first and Done collapsed; once
 * expanded, each turn with an item in it, newest first, under its own
 * header, and in each what `body` draws of the turn's items there.
 */
export function branchSection(
  $: EngineInterface,
  elements: Elements,
  s: Settings,
  branch: Branch,
  groups: readonly TurnGroup[],
  folded: Folds,
  marginTop: number,
  body: (group: TurnGroup) => RenderNode,
) {
  const { Box, Button } = elements;
  const count = countOf(groups);
  const toggle = branchToggle(branch);
  const isExpanded = isOpen(folded, toggle);

  return (
    <Box key={`${branch}-branch`} flexDirection="column" marginTop={marginTop}>
      <Button
        key={branch}
        label={countedLabel(BRANCH_NAMES[branch], count)}
        plain
        onPress={() => fold($, toggle)}
      >
        {branchHeader(branch, count, isExpanded, s.marks)}
      </Button>
      {isExpanded
        ? groups.map((group, n) =>
            turnSection(
              $,
              elements,
              s,
              group,
              folded,
              n === 0 ? 0 : LAYOUT.blockGap,
              () => body(group),
            ),
          )
        : null}
    </Box>
  );
}

/**
 * A turn's group in a branch: its faint header, `▾ ── 9efb08a1 ₋₂ (2) ──`,
 * a toggle that folds the group's items, in this branch alone; once
 * expanded, which it is at first, what `body` draws of its items.
 */
function turnSection(
  $: EngineInterface,
  elements: Elements,
  s: Settings,
  group: TurnGroup,
  folded: Folds,
  marginTop: number,
  body: () => RenderNode,
) {
  const { Box, Button } = elements;
  const toggle = turnToggle(group);
  const isExpanded = isOpen(folded, toggle);

  return (
    <Box key={`${group.key}-box`} flexDirection="column" marginTop={marginTop}>
      <Button
        key={group.key}
        label={countedLabel(group.label, group.items.length)}
        plain
        dimColor
        onPress={() => fold($, toggle)}
      >
        {turnHeader(group.label, group.items.length, isExpanded, s.marks)}
      </Button>
      {isExpanded ? body() : null}
    </Box>
  );
}

/**
 * A turn's group's items, list by list in the spec's order, each list's
 * run under a faint header naming it, `👉 Todo`, then what `body` draws of
 * the run's items, under `key`.
 */
export const listSections = (
  elements: Pick<Elements, "Box" | "Text">,
  group: TurnGroup,
  body: (items: readonly ListedItem[], key: string) => RenderNode,
) => {
  const { Box, Text } = elements;

  return (
    <Box key={`${group.key}-lists`} flexDirection="column">
      {listRuns(group.items).map((run) => (
        <Box key={`${group.key}.${run.list.header}-list`} flexDirection="column">
          <Text key={`${group.key}.${run.list.header}`} dimColor>
            {run.header}
          </Text>
          {body(run.items, `${group.key}.${run.list.header}-items`)}
        </Box>
      ))}
    </Box>
  );
};

/**
 * A turn's Done items of one list: each one dim line, `▌🧠 Decide.1
 * <summary> · <what made it Done>`, which a click opens to the item's full
 * box, whose title closes it again.
 */
export function doneItems(
  $: EngineInterface,
  elements: Elements,
  s: Settings,
  r: Raised,
  items: readonly ListedItem[],
  key: string,
  folded: Folds,
  text: string,
) {
  const { Box } = elements;

  return (
    <Box key={key} flexDirection="column">
      {items.map((item) =>
        isOpen(folded, boxToggle(item)) ? (
          <Box key={`${refOf(item)}.full`} flexDirection="column">
            {itemBoxes($, elements, s, r, [item], {
              key: `${refOf(item)}.boxes`,
              text,
              isPane: true,
              noting: "",
              onTitle: () => fold($, boxToggle(item)),
            })}
          </Box>
        ) : (
          doneRow(
            $,
            elements,
            s,
            item,
            doneRowOf(item, settlementOf(r, item), wordSaidBy(s.actions)),
          )
        ),
      )}
    </Box>
  );
}
