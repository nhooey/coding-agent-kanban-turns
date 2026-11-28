// The item model's predicates, which its derived fields and a session
// event's `covers` are: each test a primitive, read over the board, the
// item's links and their targets, and what the view knows that the log
// doesn't: the targets' statuses, the pending events' items, the running
// turn and the latest, and the time. The board is read once into an
// index, so a predicate asked of every item scans none of them.

import { CLOSED, CREATE, OPEN, WATCH, effectValues, hasEffect, isSession } from "../protocol/item-model.ts";
import { statusRule } from "../protocol/targets.ts";
import type { Category, ItemOf, ItemShape, LinkedFrom, Predicate } from "../../types/index.d.ts";
import { classOf } from "./actors.ts";
import type { Accepted, Board, Context, StatusIndex } from "./board.ts";
import { groupedBy } from "./grouped.ts";
import { itemOfTarget, linkersByTarget, linkersIn } from "./links.ts";
import type { Linkers } from "./links.ts";
import { statusOf } from "./statuses.ts";

/** The field the primitives read an item's owner by. */
const OWNER_FIELD = "owner";

/** An accepted event, with its place among the accepted. */
type Touch = Readonly<{ at: number; accepted: Accepted<ItemShape> }>;

/**
 * The board read once, for the predicates over every item of it: each item
 * by its id; the items linking to each, by the relation; the accepted
 * events on each item, and those naming it, each with its place, in order;
 * and the statuses its observations left the targets that are no item.
 */
export type BoardIndex = Readonly<{
  items: ReadonlyMap<number, ItemOf<ItemShape>>;
  linkers: Linkers<ItemShape>;
  touched: ReadonlyMap<number, readonly Touch[]>;
  named: ReadonlyMap<number, readonly Touch[]>;
  statuses: StatusIndex;
}>;

/** The board read once, as `BoardIndex` holds it. */
export const boardIndex = (board: Board<ItemShape>): BoardIndex => {
  const touches = board.accepted.map((accepted, at) => ({ at, accepted }));

  return {
    items: new Map(board.items.map((item) => [item.id, item] as const)),
    linkers: linkersByTarget(board.items),
    touched: groupedBy(
      touches.flatMap((touch) => (touch.accepted.item === undefined ? [] : [[touch.accepted.item, touch] as const])),
    ),
    named: groupedBy(touches.flatMap((touch) => [...new Set(touch.accepted.names)].map((id) => [id, touch] as const))),
    statuses: board.statuses,
  };
};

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
const SILENT = "silent";
const RUNNING = "running";

/** A state's category, in the model; undefined for a state it doesn't name. */
export const categoryOf = (model: ItemShape, state: string): string | undefined => model.states[state]?.category;

/**
 * A link target's category: an item's state's; another's closed where its
 * latest status is one its type's watch rule unblocks by, as a finished
 * shell's is, and open otherwise, a target with no status never closed.
 */
const targetCategory = (model: ItemShape, index: BoardIndex, to: string, reading: Reading): Category => {
  const id = itemOfTarget(to);
  const item = id === undefined ? undefined : index.items.get(id);
  const status = id === undefined ? statusOf(model, index.statuses, to, reading.statuses) : undefined;
  const isClosed =
    item !== undefined
      ? categoryOf(model, item.state) === CLOSED
      : status !== undefined && statusRule(model, to, status)?.unblocks === true;

  return isClosed ? CLOSED : OPEN;
};

/** Of an item's accepted events, those whose rule has the effect `primitive`, with their place among the accepted, in order. */
const withEffect = (
  model: ItemShape,
  touches: readonly Touch[],
  primitive: string,
): readonly Readonly<{ at: number; when?: string }>[] =>
  touches.flatMap(({ accepted, at }) => {
    const rule = model.events[accepted.event.verb];

    return rule !== undefined && hasEffect(rule, primitive)
      ? [{ at, ...(accepted.event.at === undefined ? {} : { when: accepted.event.at }) }]
      : [];
  });

/** The accepted events on the item `id`, from the index. */
const touchesOf = (index: BoardIndex, id: number): readonly Touch[] => index.touched.get(id) ?? [];

/** Of an item's accepted events, those that gave it its owner: its raise, and each that set the owner field, with their place among the accepted, in order. */
const owned = (model: ItemShape, touches: readonly Touch[]): readonly Readonly<{ at: number; when?: string }>[] =>
  touches.flatMap(({ accepted, at }) => {
    const rule = model.events[accepted.event.verb];

    return rule !== undefined && (hasEffect(rule, CREATE) || effectValues(rule, "set").includes(OWNER_FIELD))
      ? [{ at, ...(accepted.event.at === undefined ? {} : { when: accepted.event.at }) }]
      : [];
  });

/**
 * Whether an item has a watch, `any`, or has had no report for longer than
 * the reading allows, `silent`: since its watch's last, or since it was
 * raised or last given an owner where no report came since, whichever
 * came last; a time that's unknown is never silent.
 */
const watchHolds = (model: ItemShape, index: BoardIndex, id: number, value: string, reading: Reading): boolean => {
  const touches = touchesOf(index, id);
  const watches = withEffect(model, touches, WATCH);
  const latest = [...watches, ...owned(model, touches)].toSorted((one, other) => one.at - other.at).at(-1);
  const last = latest?.when;

  return value === ANY_WATCH
    ? watches.length > 0
    : value === SILENT &&
        last !== undefined &&
        reading.now !== undefined &&
        reading.silence !== undefined &&
        reading.now - Date.parse(last) > reading.silence;
};

/** Whether, of an item's accepted events, one with the effect `primitive` came after the accepted event at `at`. */
const touchedAfter = (model: ItemShape, touches: readonly Touch[], at: number, primitive: string): boolean =>
  withEffect(model, touches, primitive).some((touched) => touched.at > at);

/**
 * Whether a session event of the verb `verb` covers the item, among those
 * the board accepted: while its turn runs, where the predicate asks it, and
 * with no event with the effect `unless` on the item since, where it names
 * one, as the turn's end reads `keep`.
 */
const coveredHolds = (
  model: ItemShape,
  index: BoardIndex,
  id: number,
  predicate: Predicate,
  reading: Reading,
): boolean =>
  (index.named.get(id) ?? []).some(({ accepted, at }) => {
    const rule = model.events[accepted.event.verb];
    const unless = predicate["unless"];

    return (
      accepted.event.verb === predicate["covered-by"] &&
      rule !== undefined &&
      isSession(rule) &&
      (predicate["turn"] !== RUNNING || accepted.event.in === reading.running) &&
      (typeof unless !== "string" || !touchedAfter(model, touchesOf(index, id), at, unless))
    );
  });

/** Whether some item with a link of the test's relation to the item, of the owner's class and the category given, is on the board. */
const linkedFromHolds = (model: ItemShape, index: BoardIndex, id: number, test: LinkedFrom): boolean =>
  linkersIn(index.linkers, id, test.rel).some(
    (item) =>
      (test.owner === undefined || classOf(item.owner) === test.owner) &&
      (test.category === undefined || categoryOf(model, item.state) === test.category),
  );

/** Whether one test of a predicate holds of the item; a test another reads with it, `target`, `turn` or `unless`, holds alone. */
const testHolds = (
  model: ItemShape,
  index: BoardIndex,
  item: ItemOf<ItemShape>,
  predicate: Predicate,
  test: string,
  value: string | boolean | LinkedFrom,
  reading: Reading,
): boolean =>
  typeof value === "boolean"
    ? holdsIn(model, index, item, model.derived[test] ?? {}, reading) === value
    : typeof value === "object"
      ? test === "linked-from" && linkedFromHolds(model, index, item.id, value)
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
                        targetCategory(model, index, link.to, reading) === predicate["target"],
                    )
                  : test === "watch"
                    ? watchHolds(model, index, item.id, value, reading)
                    : test === "pending-event"
                      ? value === ACCEPTED && reading.queued?.has(item.id) === true
                      : test === "covered-by"
                        ? coveredHolds(model, index, item.id, predicate, reading)
                        : test === "target" || test === "turn" || test === "unless";

/** Whether a predicate holds of an item, over the board read once: each of its tests does. */
export const holdsIn = (
  model: ItemShape,
  index: BoardIndex,
  item: ItemOf<ItemShape>,
  predicate: Predicate,
  reading: Reading,
): boolean =>
  Object.entries(predicate).every(([test, value]) => testHolds(model, index, item, predicate, test, value, reading));

/** Whether a predicate holds of an item on the board: each of its tests does. */
export const holds = (
  model: ItemShape,
  board: Board<ItemShape>,
  item: ItemOf<ItemShape>,
  predicate: Predicate,
  reading: Reading,
): boolean => holdsIn(model, boardIndex(board), item, predicate, reading);

/** Whether an item had an event with the effect `primitive` after the accepted event at `at`. */
export const touchedSince = (
  model: ItemShape,
  board: Board<ItemShape>,
  id: number,
  at: number,
  primitive: string,
): boolean =>
  touchedAfter(
    model,
    board.accepted.flatMap((accepted, place) => (accepted.item === id ? [{ at: place, accepted }] : [])),
    at,
    primitive,
  );
