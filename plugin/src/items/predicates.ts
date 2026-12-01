// The item model's predicates, which its derived fields, a session
// event's `covers` and its invariants are: each test a primitive, read
// over the board, the item's links and their targets, and what the view
// knows that the log doesn't: the targets' statuses, the pending events'
// items, the running turn and the latest, and the time. Each reads the
// board's indexes, so a predicate asked of every item scans none of them.

import { CLOSED, CREATE, FIELD, OPEN, WATCH, classOf, effectValues, hasEffect, isSession } from "../protocol/item-model.ts";
import { presetOf } from "../protocol/primitives.ts";
import { actsThrough, statusRule } from "../protocol/targets.ts";
import type { Category, ItemOf, ItemShape, LinkedFrom, Predicate } from "../../types/index.d.ts";
import { itemAt, linkersOf, namingOf, touchesOf } from "./board.ts";
import type { Board, Context, Touch } from "./board.ts";
import { itemOfTarget, itemTarget } from "./links.ts";
import { statusOf } from "./statuses.ts";

/** The board as every predicate reads it, on any model. */
type LBoard = Board<ItemShape>;

/** What a predicate reads besides the board: the fold's context, and what the view adds to it. */
export type Reading = Context &
  Readonly<{
    /** The items an accepted pending event names, as a set, which each item's test looks itself up in. */
    queued?: ReadonlySet<number>;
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
const LINKED = "linked";
const SILENT = "silent";
const RUNNING = "running";

/** A state's category, in the model; undefined for a state it doesn't name. */
export const categoryOf = (model: ItemShape, state: string): string | undefined => model.states[state]?.category;

/**
 * A link target's category: an item's state's; another's closed where its
 * latest status is one its type's watch rule unblocks by, as a finished
 * shell's is, and open otherwise, a target with no status never closed.
 */
const targetCategory = (model: ItemShape, board: LBoard, to: string, reading: Reading): Category => {
  const id = itemOfTarget(to);
  const item = itemAt(board, id);
  const status = id === undefined ? statusOf(model, board.statuses, to, reading.statuses) : undefined;
  const isClosed =
    item !== undefined
      ? categoryOf(model, item.state) === CLOSED
      : status !== undefined && statusRule(model, to, status)?.unblocks === true;

  return isClosed ? CLOSED : OPEN;
};

/** Of an item's accepted events, those whose rule has the effect `primitive`, with their place among the accepted, in order. */
const withEffect = (
  model: ItemShape,
  touches: readonly Touch<ItemShape>[],
  primitive: string,
): readonly Readonly<{ at: number; when?: string }>[] =>
  touches.flatMap(({ accepted, at }) => {
    const rule = model.events[accepted.event.verb];

    return rule !== undefined && hasEffect(rule, primitive)
      ? [{ at, ...(accepted.event.at === undefined ? {} : { when: accepted.event.at }) }]
      : [];
  });

/** Of an item's accepted events, those that gave it its owner: its raise, and each that set the owner field, with their place among the accepted, in order. */
const owned = (model: ItemShape, touches: readonly Touch<ItemShape>[]): readonly Readonly<{ at: number; when?: string }>[] =>
  touches.flatMap(({ accepted, at }) => {
    const rule = model.events[accepted.event.verb];

    return rule !== undefined && (hasEffect(rule, CREATE) || effectValues(rule, "set").includes(FIELD.owner))
      ? [{ at, ...(accepted.event.at === undefined ? {} : { when: accepted.event.at }) }]
      : [];
  });

/**
 * Whether an item has a watch, `any`; has a link to a target a watch rule
 * acts through, for its preset, whether or not a report has come,
 * `linked`; or has had no report for longer than the reading allows,
 * `silent`: since its watch's last, or since it was raised or last given
 * an owner where no report came since, whichever came last; a time that's
 * unknown is never silent.
 */
const watchHolds = (model: ItemShape, board: LBoard, item: ItemOf<ItemShape>, value: string, reading: Reading): boolean => {
  const touches = touchesOf(board, item.id);
  const watches = withEffect(model, touches, WATCH);
  const latest = [...watches, ...owned(model, touches)].toSorted((one, other) => one.at - other.at).at(-1);
  const last = latest?.when;

  return value === ANY_WATCH
    ? watches.length > 0
    : value === LINKED
      ? item.links.some((link) => actsThrough(model, link.to, link.rel, presetOf(model, item)))
      : value === SILENT &&
        last !== undefined &&
        reading.now !== undefined &&
        reading.silence !== undefined &&
        reading.now - Date.parse(last) > reading.silence;
};

/** Whether, of an item's accepted events, one with the effect `primitive` came after the accepted event at `at`. */
const touchedAfter = (model: ItemShape, touches: readonly Touch<ItemShape>[], at: number, primitive: string): boolean =>
  withEffect(model, touches, primitive).some((touched) => touched.at > at);

/**
 * Whether a session event of the verb `verb` covers the item, among those
 * the board accepted: while its turn runs, where the predicate asks it, and
 * with no event with the effect `unless` on the item since, where it names
 * one, as the turn's end reads `keep`.
 */
const coveredHolds = (model: ItemShape, board: LBoard, id: number, predicate: Predicate, reading: Reading): boolean => {
  const unless = predicate["unless"];
  const covering = namingOf(board, id).filter(({ accepted }) => {
    const rule = model.events[accepted.event.verb];

    return (
      accepted.event.verb === predicate["covered-by"] &&
      rule !== undefined &&
      isSession(rule) &&
      (predicate["turn"] !== RUNNING || accepted.event.in === reading.running)
    );
  });

  return (
    covering.length > 0 &&
    (typeof unless !== "string" || ((touches) => covering.some(({ at }) => !touchedAfter(model, touches, at, unless)))(touchesOf(board, id)))
  );
};

/** Whether some item with a link of the test's relation to the item, of the owner's class and the category given, is on the board. */
const linkedFromHolds = (model: ItemShape, board: LBoard, id: number, test: LinkedFrom): boolean =>
  linkersOf(board, itemTarget(id), test.rel).some((linker) => {
    const item = itemAt(board, linker);

    return (
      item !== undefined &&
      (test.owner === undefined || classOf(item.owner) === test.owner) &&
      (test.category === undefined || categoryOf(model, item.state) === test.category)
    );
  });

/** Whether one test of a predicate holds of the item; a test another reads with it, `target`, `turn` or `unless`, holds alone. */
const testHolds = (
  model: ItemShape,
  board: LBoard,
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
                    ? watchHolds(model, board, item, value, reading)
                    : test === "pending-event"
                      ? value === ACCEPTED && reading.queued?.has(item.id) === true
                      : test === "covered-by"
                        ? coveredHolds(model, board, item.id, predicate, reading)
                        : test === "target" || test === "turn" || test === "unless";

/** Whether a predicate holds of an item on the board: each of its tests does, each read from the board's indexes. */
export const holds = (
  model: ItemShape,
  board: LBoard,
  item: ItemOf<ItemShape>,
  predicate: Predicate,
  reading: Reading,
): boolean =>
  Object.entries(predicate).every(([test, value]) => testHolds(model, board, item, predicate, test, value, reading));

/** Whether an item breaks an invariant: its `of` holds of the item and its `needs` doesn't, read from the board alone. */
const breaksOne = (model: ItemShape, board: LBoard, item: ItemOf<ItemShape>, invariant: ItemShape["invariants"][string]): boolean =>
  holds(model, board, item, invariant.of, {}) && !holds(model, board, item, invariant.needs, {});

/**
 * The first of the model's invariants an item breaks as an event leaves
 * it, by its name; none where it breaks none. Each invariant's predicates
 * read the item and the log alone, as the build step holds them to, so no
 * reading beyond the board is given. The fold refuses an event that leaves
 * its item breaking one, so a log, folded from its first event, holds no
 * item that does; and a card draws no control for such an event.
 */
export const brokenBy = (model: ItemShape, board: LBoard, item: ItemOf<ItemShape>): string | undefined =>
  Object.entries(model.invariants).find(([, invariant]) => breaksOne(model, board, item, invariant))?.[0];

/** Whether an item had an event with the effect `primitive` after the accepted event at `at`. */
export const touchedSince = (model: ItemShape, board: LBoard, id: number, at: number, primitive: string): boolean =>
  touchedAfter(model, touchesOf(board, id), at, primitive);
