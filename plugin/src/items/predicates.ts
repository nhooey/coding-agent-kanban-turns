// The item model's predicates, which its derived fields and a session
// event's `covers` are: each test a primitive, read over the board, the
// item's links and their targets, and what the view knows that the log
// doesn't: the targets' statuses, the pending events' items, the running
// turn and the latest, and the time.

import { CLOSED, OPEN, WATCH, hasEffect, isSession } from "../protocol/item-model.ts";
import type { Category, ItemOf, ItemShape, LinkedFrom, Predicate } from "../../types/index.d.ts";
import { classOf } from "./actors.ts";
import type { Board, Context } from "./board.ts";
import { itemOfTarget, linkersOf } from "./links.ts";

/** What a predicate reads besides the board: the fold's context, and what the view adds to it. */
export type Reading = Context &
  Readonly<{
    /** The items an accepted pending event names. */
    queued?: readonly number[];
    /** The turn that's running, by id, if one is. */
    running?: string;
    /** The latest turn, by id. */
    latest?: string;
    /** The time, in milliseconds since the epoch, and how long a watch may be silent. */
    now?: number;
    silence?: number;
  }>;

/** The values a predicate's tests take that are no name of the model's: the schema's. */
const LATEST_TURN = "latest-turn";
const ACCEPTED = "accepted";
const ANY_WATCH = "any";
const SILENT = "silent";
const RUNNING = "running";

/** A state's category, in the model; undefined for a state it doesn't name. */
export const categoryOf = (model: ItemShape, state: string): string | undefined => model.states[state]?.category;

/** A link target's category: an item's state's, or a target's status, a target with none never closed. */
const targetCategory = (model: ItemShape, board: Board<ItemShape>, to: string, reading: Reading): Category => {
  const id = itemOfTarget(to);
  const item = id === undefined ? undefined : board.items.find((each) => each.id === id);
  const category = item === undefined ? reading.statusOf?.(to) : categoryOf(model, item.state);

  return category === CLOSED ? CLOSED : OPEN;
};

/** The accepted events on an item whose rule has the effect `primitive`, with their place among the accepted, in order. */
const withEffect = (
  model: ItemShape,
  board: Board<ItemShape>,
  id: number,
  primitive: string,
): readonly Readonly<{ at: number; when?: string }>[] =>
  board.accepted.flatMap((accepted, at) => {
    const rule = model.events[accepted.event.verb];

    return accepted.item === id && rule !== undefined && hasEffect(rule, primitive)
      ? [{ at, ...(accepted.event.at === undefined ? {} : { when: accepted.event.at }) }]
      : [];
  });

/** Whether an item has a watch, `any`, or has one silent for longer than the reading allows, `silent`. */
const watchHolds = (model: ItemShape, board: Board<ItemShape>, id: number, value: string, reading: Reading): boolean => {
  const watches = withEffect(model, board, id, WATCH);
  const last = watches.at(-1)?.when;

  return value === ANY_WATCH
    ? watches.length > 0
    : value === SILENT &&
        last !== undefined &&
        reading.now !== undefined &&
        reading.silence !== undefined &&
        reading.now - Date.parse(last) > reading.silence;
};

/**
 * Whether a session event of the verb `verb` covers the item, among those
 * the board accepted: while its turn runs, where the predicate asks it, and
 * with no event with the effect `unless` on the item since, where it names
 * one, as the turn's end reads `keep`.
 */
const coveredHolds = (
  model: ItemShape,
  board: Board<ItemShape>,
  id: number,
  predicate: Predicate,
  reading: Reading,
): boolean =>
  board.accepted.some((accepted, at) => {
    const rule = model.events[accepted.event.verb];
    const unless = predicate["unless"];

    return (
      accepted.event.verb === predicate["covered-by"] &&
      rule !== undefined &&
      isSession(rule) &&
      accepted.names.includes(id) &&
      (predicate["turn"] !== RUNNING || accepted.event.in === reading.running) &&
      (typeof unless !== "string" || !touchedSince(model, board, id, at, unless))
    );
  });

/** Whether some item with a link of the test's relation to the item, of the owner's class and the category given, is on the board. */
const linkedFromHolds = (model: ItemShape, board: Board<ItemShape>, id: number, test: LinkedFrom): boolean =>
  linkersOf(board.items, id, [test.rel]).some(
    (item) =>
      (test.owner === undefined || classOf(item.owner) === test.owner) &&
      (test.category === undefined || categoryOf(model, item.state) === test.category),
  );

/** Whether one test of a predicate holds of the item; a test another reads with it, `target`, `turn` or `unless`, holds alone. */
const testHolds = (
  model: ItemShape,
  board: Board<ItemShape>,
  item: ItemOf<ItemShape>,
  predicate: Predicate,
  test: string,
  value: string | boolean | LinkedFrom,
  reading: Reading,
): boolean =>
  typeof value === "boolean"
    ? holds(model, board, item, model.derived[test] ?? {}, reading) === value
    : typeof value === "object"
      ? test === "linked-from" && linkedFromHolds(model, board, item.id, value)
      : test === "state"
        ? item.state === value
        : test === "category"
          ? categoryOf(model, item.state) === value
          : test === "raised-by"
            ? classOf(item["raised-by"]) === value
            : test === "owner"
              ? classOf(item.owner) === value
              : test === "raised-in"
                ? value === LATEST_TURN && item["raised-in"] === reading.latest
                : test === "any-link"
                  ? item.links.some(
                      (link) =>
                        link.rel === value &&
                        targetCategory(model, board, link.to, reading) === predicate["target"],
                    )
                  : test === "watch"
                    ? watchHolds(model, board, item.id, value, reading)
                    : test === "pending-event"
                      ? value === ACCEPTED && (reading.queued ?? []).includes(item.id)
                      : test === "covered-by"
                        ? coveredHolds(model, board, item.id, predicate, reading)
                        : test === "target" || test === "turn" || test === "unless";

/** Whether a predicate holds of an item on the board: each of its tests does. */
export const holds = (
  model: ItemShape,
  board: Board<ItemShape>,
  item: ItemOf<ItemShape>,
  predicate: Predicate,
  reading: Reading,
): boolean =>
  Object.entries(predicate).every(([test, value]) => testHolds(model, board, item, predicate, test, value, reading));

/** Whether an item had an event with the effect `primitive` after the accepted event at `at`. */
export const touchedSince = (
  model: ItemShape,
  board: Board<ItemShape>,
  id: number,
  at: number,
  primitive: string,
): boolean => withEffect(model, board, id, primitive).some((touched) => touched.at > at);
