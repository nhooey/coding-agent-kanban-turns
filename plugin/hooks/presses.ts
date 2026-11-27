// What a press on the pane's or a reply's elements runs: the prompt draft
// rewritten with an item's answer, its note or `reassess`; the focus ring
// moved on, by j and k or after a pick; a toggle flipped; and the pane
// opened at an item, by /answers, a question's link or an item's.
//
// Function declarations, not arrows, for every function `$` is passed to:
// `claude plugin validate` follows `$` past an import only into a
// declaration.

import type { EngineInterface } from "claude-code";

import {
  choose,
  draftHeader,
  headed,
  reassessKept,
  toggledReassess,
  toggledWord,
  withNote,
} from "../src/items/answers.ts";
import { listedItemsOf } from "../src/items/raised.ts";
import { refOf } from "../src/protocol/options-input.ts";
import { itemOfRef, refOfLink } from "../src/views/links.ts";
import {
  branchOf,
  firstUnansweredIn,
  heldAfterFocus,
  heldAfterPick,
  ringAfterMove,
  steppedStop,
  withItemShown,
  withToggled,
} from "../src/views/sections.ts";
import type { Toggle } from "../src/views/sections.ts";
import { notesKey } from "../src/views/view.ts";
import type { DecideItem, ListedItem, Raised } from "../types/index.d.ts";
import { dispatch, openPane, refresh, reveal, ringTo } from "./effects.ts";
import {
  paneNow,
  readDraft,
  readFocused,
  shownNow,
  updateDraft,
  updateFocused,
  updateFolds,
  updateHeld,
  updateKeysOpen,
  updateNoting,
} from "./state.ts";

/**
 * Rewrites the prompt draft with `edit`: the one way a click, a note or
 * Reassess reaches the draft. A draft a click starts opens with a line
 * naming the plugin, which stays first, once, until nothing is left.
 */
async function rewriteDraft(
  $: EngineInterface,
  edit: (text: string) => string,
): Promise<void> {
  const box = await $.prompt.read();
  // The engine names the plugin, not its marketplace: the header is the name.
  const text = headed(box.text, draftHeader($.plugin.name), edit);
  await $.prompt.fill({ text, mode: "replace" });
  await updateDraft($, () => text);
}

/**
 * Rewrites the draft with `edit` for `item`, then, where that moved the item
 * out of Open with the ring on it, moves the ring on as `ringAfterMove`
 * says, so the person picks down the list without scrolling. The folds stay
 * as they are.
 */
async function answerItem(
  $: EngineInterface,
  item: ListedItem,
  edit: (text: string) => string,
): Promise<void> {
  const before = await paneNow($);
  await rewriteDraft($, edit);
  await updateHeld($, () =>
    heldAfterPick(item, branchOf(before.groups, item)),
  );
  const after = await paneNow($);
  const key = ringAfterMove(
    before.groups,
    after.groups,
    after.folded,
    item,
    after.ring,
  );

  if (key !== undefined) {
    await reveal($, { key }, "nearest");

    if (await ringTo($, key)) {
      await ringMoved($, key);
    }
  }
}

/** The ring landed on `key`: the element j and k count from, and a held item let go once the ring leaves it. */
export async function ringMoved($: EngineInterface, key: string): Promise<void> {
  await updateFocused($, () => key);
  await updateHeld($, (now) => heldAfterFocus(now, key));
}

/** Writes the draft with the item's answer for `letter`, a `reassess` line kept last. */
export function answer($: EngineInterface, item: DecideItem, letter: string) {
  return answerItem($, item, (text) =>
    reassessKept(text, (body) => choose(body, item, letter)),
  );
}

/** Writes the draft with the item's settling word, `word`, or takes the one there out, its note kept and a `reassess` line kept last. */
export function pressWord($: EngineInterface, item: ListedItem, word: string) {
  return answerItem($, item, (text) =>
    reassessKept(text, (body) => toggledWord(body, item, word)),
  );
}

/** Writes the item's note into the draft, on a line of its own, a `reassess` line kept last. */
export function note($: EngineInterface, item: ListedItem, said: string) {
  return answerItem($, item, (text) =>
    reassessKept(text, (body) => withNote(body, item, said)),
  );
}

/** Adds a `reassess` line at the draft's end, or takes the one there out. */
export function toggleReassess($: EngineInterface) {
  return rewriteDraft($, toggledReassess);
}

/**
 * ✏️ Add a note under a reply: the pane, with the keyboard, every level its
 * item is under opened, its notes field in sight, the item above it, and
 * the ring on the field.
 * The field also takes the focus as the pane draws it, until the ring is
 * on it: a pane already open with the ring elsewhere moves it there.
 */
export async function openNotes($: EngineInterface, item: ListedItem): Promise<void> {
  await showLevels($, item);
  await openPane($, true, refOf(item));
  await reveal($, { key: notesKey(item) }, "end");

  if (await ringTo($, notesKey(item))) {
    await updateNoting($, () => "");
  }
}

/**
 * j or k: the focus ring to the next or the previous item, or header, from
 * the one it's on, the pane scrolled to show it; nothing past either end.
 */
export async function step($: EngineInterface, by: 1 | -1): Promise<void> {
  const { stops } = await paneNow($);
  const key = steppedStop(stops, await readFocused($), by);

  if (key !== undefined) {
    await reveal($, { key }, "nearest");

    if (await ringTo($, key)) {
      await ringMoved($, key);
    }
  }
}

/** A click on a toggle, a branch's header, a turn's, a Done item's line or its box's title: that toggle flipped. */
export function fold($: EngineInterface, toggle: Toggle) {
  return updateFolds($, (now) => withToggled(now, toggle));
}

/** Every level `item` is under opened, to scroll to it: its branch, its turn there and, for a Done item, its box. */
async function showLevels($: EngineInterface, item: ListedItem): Promise<void> {
  const branch = branchOf((await paneNow($)).groups, item);

  if (branch !== undefined) {
    await updateFolds($, (now) => withItemShown(now, item, branch));
  }
}

/** `? Keys`: the keys panel opened, or closed again. */
export function toggleKeys($: EngineInterface) {
  return updateKeysOpen($, (isOpen) => !isOpen);
}

/** /answers: re-reads the open items and opens the pane with the keyboard, at the first item the draft doesn't answer. */
export async function reopen($: EngineInterface): Promise<Raised> {
  await refresh($);
  await dispatch($, { type: "seen" });
  await openPane($, true);
  const { shown, groups } = await paneNow($);
  const item = firstUnansweredIn(groups, await readDraft($));

  if (item !== undefined) {
    await showLevels($, item);
    await reveal($, { key: refOf(item) });
  }

  return shown;
}

/** A question's link pressed: its item shown, as showRef shows it. */
export function showItem($: EngineInterface, href: string): Promise<void> {
  return showRef($, refOfLink(href));
}

/**
 * A link to the item `ref` names pressed, a question's or one between a
 * superseded item and the item that replaced it: the pane, with the
 * keyboard, scrolled to the item, every level it's under opened, as
 * showLevels opens them, and its box when it's Done.
 */
export async function showRef($: EngineInterface, ref: string): Promise<void> {
  const r = await shownNow($);
  const items = listedItemsOf(r);
  const item = items[itemOfRef(items, ref)];
  await openPane($, true);

  if (item !== undefined) {
    await showLevels($, item);
    await reveal($, { key: refOf(item) });
  }
}
