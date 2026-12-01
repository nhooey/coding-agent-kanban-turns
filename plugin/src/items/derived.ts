// What's worked out from the board and the view and never stored: the
// derived fields, `blocked`, `ready`, `new`, `stale`, `queued`,
// `reassessing` and the rest the spec's `derived` entries name, each by
// its predicate; and an item's notes, the words its accepted events with
// the `note` effect kept. What an item frees is the inverse of
// `blocked-by`, which links.ts's inverseOf gives.

import { NOTE, hasEffect } from "../protocol/item-model.ts";
import type { SpecItem } from "../protocol/item-model.ts";
import { ARG } from "../protocol/primitives.ts";
import type { EventOf, ItemShape, ItemWords, Note, Settings } from "../../types/index.d.ts";
import { boardItems, touchesOf } from "./board.ts";
import type { Board, Context } from "./board.ts";
import { queued } from "./fold.ts";
import { holds } from "./predicates.ts";

/** A minute, in milliseconds. */
const MINUTE_MS = 60_000;

/**
 * What a derived field reads besides the board: the link targets' statuses
 * known elsewhere, which join the board's own;
 * the pending events and the person's pending words about items, the
 * draft's parse; the turn that's running and the latest turn, by id; and
 * the time, with how long a watch may be silent.
 */
export type View<M extends ItemShape = SpecItem> = Context &
  Readonly<{
    pending?: readonly (EventOf<M> | ItemWords)[];
    running?: string;
    latest?: string;
    now?: number;
    silence?: number;
  }>;

/**
 * Each item's derived fields, by its id, each field by its name in the
 * model, whether it holds: each read from the board's indexes, and the
 * items an accepted pending event names, `queued`, given as a set, so
 * every item's costs no scan of the others.
 */
export const derivedByItem = <M extends ItemShape = SpecItem>(
  model: M,
  board: Board<M>,
  view: Omit<View<M>, "pending"> & Readonly<{ queued: ReadonlySet<number> }>,
): ReadonlyMap<number, Readonly<Record<string, boolean>>> => {
  const loose = board as unknown as Board<ItemShape>;

  return new Map(
    boardItems(loose).map((item) => [
      item.id,
      Object.fromEntries(
        Object.entries(model.derived).map(([name, predicate]) => [name, holds(model, loose, item, predicate, view)]),
      ),
    ]),
  );
};

/** Each derived field of the item `id`, by its name in the model: whether it holds; none for an item the board doesn't hold. */
export const derived = <M extends ItemShape = SpecItem>(
  model: M,
  board: Board<M>,
  id: number,
  view: View<M>,
): Readonly<Record<string, boolean>> =>
  derivedByItem(model, board, { ...view, queued: new Set(queued(model, board, view.pending ?? [], view)) }).get(id) ?? {};

/** How long a watch may report nothing before the item it's on is stale, in milliseconds, by the setting in minutes; none, so no item is ever stale, for a setting of 0 or less. */
export const silenceOf = (settings: Settings): number | undefined => {
  const minutes = settings.watch["stale-after-minutes"];

  return minutes > 0 ? minutes * MINUTE_MS : undefined;
};

/**
 * The notes on the item `id`, oldest first: the words each accepted event
 * on it with the `note` effect gives in its argument of words, with who
 * wrote them and in which turn, read from the board's index of the events
 * on each item. An event redirected to a superseded question's head notes
 * the head.
 */
export const notesOf = <M extends ItemShape = SpecItem>(model: M, board: Board<M>, id: number): readonly Note[] =>
  touchesOf(board, id).flatMap(({ accepted }) => {
    const rule = model.events[accepted.event.verb];
    const name = Object.entries(rule?.args ?? {}).find(([, type]) => type === ARG.words)?.[0];
    const words = name === undefined ? undefined : accepted.event.args?.[name];

    return accepted.item === id && rule !== undefined && hasEffect(rule, NOTE) && typeof words === "string"
      ? [{ words, by: accepted.event.by, in: accepted.event.in }]
      : [];
  });
