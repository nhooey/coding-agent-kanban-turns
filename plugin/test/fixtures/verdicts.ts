// What the fold's verdicts on a log of events must be, step by step. Each
// event is judged once, accepted or refused, but for a report that names
// no item, which is judged on each item that watches its target, in order,
// each accepted record naming the one it was judged on, and once where
// none watches it, accepted naming no item from an observer and refused
// as `role` from any other actor; such a report refused before any item
// is looked at is refused once. The items that watch a target are those
// in a state the report's verb fires from that link to it by a relation
// its type's watch rules act through for the item's preset, on the board
// the report is judged on: where its status undoes the target's, with the
// items the undone status's watch rule closed open again, or, where
// nothing is accepted on that board, the board as it was, so records that
// name an item are of the board with those items open again. A refusal is
// only ever of the step's own event. Every other entry the fold accepts
// is a watch rule's resolve, recorded as a report lands or as a link to a
// target already reported is added: by an actor of the observer's class,
// at most one for an item in a step, of an item open before it and closed
// after it with the outcome its rule gives, on an item linking to a target
// whose status on the board resolves the item's preset through that link's
// relation, with the verb the observer resolves an item of the preset
// with, where the step's own event is a report that changed that target's
// status, or added that link to an item the target's status hasn't acted
// on. The fold's any-shape property and the item tool's hold the fold to
// it.

import {
  acceptedCount,
  boardAccepted,
  boardItems,
  boardRefused,
  boardStatuses,
  emptyBoard,
  hasActed,
  itemAt,
  refusedCount,
  watchClosedOf,
} from "../../src/items/board.ts";
import type { Accepted, Board, Reason, Refusal } from "../../src/items/board.ts";
import { step } from "../../src/items/fold.ts";
import { sameJson } from "../../src/json/fields.ts";
import { argOfType, classOf, ruleOf } from "../../src/protocol/item-model.ts";
import { ARG, presetOf } from "../../src/protocol/primitives.ts";
import { actsThrough, isReport, resolveRuleOf, statusRule, undoes } from "../../src/protocol/targets.ts";
import type { EventOf, ItemOf, ItemShape, Link } from "../../types/index.d.ts";

/** The reasons the fold refuses a report for before it looks at any item: its actor's or arguments' shape, or an item no raise has taken. */
const BEFORE_ANY_ITEM: readonly Reason[] = ["payload", "outcome", "item"];

/** A report's target and the status it gives, none for an event that's no report on a target. */
const reportOf = (
  model: ItemShape,
  event: EventOf<ItemShape>,
): Readonly<{ target: string; status: string | undefined }> | undefined => {
  const rule = ruleOf(model, event.verb);
  const given = (type: string): string | undefined => {
    const name = rule === undefined ? undefined : argOfType(rule, type);
    const value = name === undefined ? undefined : event.args?.[name];

    return typeof value === "string" ? value : undefined;
  };
  const target = rule === undefined || !isReport(rule) ? undefined : given(ARG.target);

  return target === undefined ? undefined : { target, status: given(ARG.status) };
};

/**
 * The items a step's event is judged on, as the fold opens them: where
 * it's a report whose status undoes its target's, each item the undone
 * status's watch rule closed, still holding the resolution it gave, open
 * again in the state it was closed from; the board's items else.
 */
const judgedItems = (model: ItemShape, before: Board<ItemShape>, entry: EventOf<ItemShape>): readonly ItemOf<ItemShape>[] => {
  const report = reportOf(model, entry);
  const now = report === undefined ? undefined : boardStatuses(before).get(report.target)?.status;
  const resolves =
    report?.status === undefined || now === undefined || !undoes(model, report.target, report.status, now)
      ? undefined
      : statusRule(model, report.target, now)?.resolves;

  return boardItems(before).map((item) => {
    const closed = watchClosedOf(before, item.id);
    const { resolution, ...open } = item;
    const reopens =
      resolves !== undefined &&
      closed !== undefined &&
      resolution?.outcome === resolves.outcome &&
      sameJson(resolution, closed.resolution) &&
      presetOf(model, item) === resolves.preset &&
      item.links.some((link) => link.rel === resolves.rel && link.to === report?.target);

    return reopens ? { ...open, state: closed.from } : item;
  });
};

/** The ids of the items that watch `target` for a report fired by `verb`, in order. */
const watchersOf = (
  model: ItemShape,
  items: readonly ItemOf<ItemShape>[],
  verb: string,
  target: string,
): readonly number[] =>
  items
    .filter(
      (item) =>
        (ruleOf(model, verb)?.from ?? []).includes(item.state) &&
        item.links.some((link) => link.to === target && actsThrough(model, target, link.rel, presetOf(model, item))),
    )
    .map((item) => item.id);

/** Whether a step's own records of a report that names no item fit the items `watching` its target. */
const judgedOnWatchers = (
  model: ItemShape,
  entry: EventOf<ItemShape>,
  watching: readonly number[],
  own: readonly Accepted<ItemShape>[],
  refused: readonly Refusal<ItemShape>[],
): boolean => {
  const named = own.flatMap((each) => (each.item === undefined ? [] : [each.item]));
  const isObserver = classOf(entry.by) === model.observer;
  const refusedFirst = own.length === 0 && refused.length === 1 && refused.every((each) => BEFORE_ANY_ITEM.includes(each.reason));

  return watching.length === 0
    ? (own.length === 1 && named.length === 0 && isObserver && refused.length === 0) ||
        refusedFirst ||
        (own.length === 0 && refused.length === 1 && !isObserver && refused.every((each) => each.reason === "role"))
    : refusedFirst ||
        (own.length + refused.length === watching.length &&
          named.length === own.length &&
          sameJson(
            named,
            watching.filter((id) => named.includes(id)),
          ));
};

/** Whether `link` of the item an accepted event acts on is new to it in the step from `before`. */
const isAdded = (before: Board<ItemShape>, id: number, link: Link): boolean =>
  !(itemAt(before, id)?.links ?? []).some((old) => old.rel === link.rel && old.to === link.to);

/**
 * Whether an accepted event is a watch rule's resolve that the step's own
 * event `entry` gave: by an actor of the observer's class, of an item open
 * before the step, as the fold judges it, or raised by it, and closed after
 * it, through a link to a target whose status on the board after the step
 * resolves the item's preset through the link's relation, with that
 * status's outcome and the verb the observer resolves an item of the
 * preset with, where `entry` is a report that changed that target's
 * status, or added the link to an item the target's status hadn't acted
 * on before the step.
 */
const isWatchResolve = (
  model: ItemShape,
  before: Board<ItemShape>,
  opened: readonly ItemOf<ItemShape>[],
  after: Board<ItemShape>,
  entry: EventOf<ItemShape>,
  event: EventOf<ItemShape>,
): boolean => {
  const id = event.item;
  const item = id === undefined ? undefined : itemAt(after, id);
  const was = [itemAt(before, id), opened.find((each) => each.id === id)];
  const wasOpen =
    was.some((each) => each !== undefined && each.resolution === undefined) || was.every((each) => each === undefined);
  const target = reportOf(model, entry)?.target;

  return (
    classOf(event.by) === model.observer &&
    id !== undefined &&
    item !== undefined &&
    wasOpen &&
    item.links.some((link) => {
      const status = boardStatuses(after).get(link.to)?.status;
      const resolves = status === undefined ? undefined : statusRule(model, link.to, status)?.resolves;
      const resolver = resolves === undefined ? undefined : resolveRuleOf(model, resolves.outcome, resolves.preset);

      return (
        resolves !== undefined &&
        resolver !== undefined &&
        resolves.rel === link.rel &&
        presetOf(model, item) === resolves.preset &&
        event.verb === resolver.verb &&
        event.args?.[resolver.outcome] === resolves.outcome &&
        item.resolution?.outcome === resolves.outcome &&
        ((target === link.to && boardStatuses(before).get(link.to)?.status !== status) ||
          (isAdded(before, id, link) && !hasActed(before, id, link.to)))
      );
    })
  );
};

/** What's wrong with the fold's records of the step that took `before` to `after` with the event `entry`, the log's `at`th. */
const stepFaults = (
  model: ItemShape,
  before: Board<ItemShape>,
  after: Board<ItemShape>,
  entry: EventOf<ItemShape>,
  at: number,
): readonly string[] => {
  const accepted = boardAccepted(after, acceptedCount(before));
  const refused = boardRefused(after, refusedCount(before));
  const own = accepted.filter((each) => each.event === entry);
  const derived = accepted.filter((each) => each.event !== entry);
  const derivedItems = derived.map((each) => each.event.item);
  const opened = judgedItems(model, before, entry);
  const target = entry.item === undefined ? reportOf(model, entry)?.target : undefined;
  const judged = own.length + refused.length;
  const boards = own.some((each) => each.item !== undefined) ? [opened] : [boardItems(before), opened];
  const fits =
    target === undefined
      ? judged === 1
      : boards.some((items) =>
          judgedOnWatchers(model, entry, watchersOf(model, items, entry.verb, target), own, refused),
        );

  return [
    ...(refused.every((each) => each.event === entry) ? [] : [`entry ${at}: a refusal of an event the step wasn't given`]),
    ...(fits ? [] : [`entry ${at}: judged ${judged} times, not as the items watching its target ask`]),
    ...(derived.every((each) => isWatchResolve(model, before, opened, after, entry, each.event))
      ? []
      : [`entry ${at}: an accepted event no log holds that is no watch rule's resolve`]),
    ...(new Set(derivedItems).size === derivedItems.length ? [] : [`entry ${at}: two watch rule resolves of one item`]),
  ];
};

/** What's wrong with the fold's verdicts on a log of events, step by step; none where they hold. */
export const verdictFaults = (model: ItemShape, log: readonly EventOf<ItemShape>[]): readonly string[] =>
  log.reduce<Readonly<{ board: Board<ItemShape>; faults: readonly string[] }>>(
    (sofar, entry, at) => {
      const after = step(model, sofar.board, entry);

      return { board: after, faults: [...sofar.faults, ...stepFaults(model, sofar.board, after, entry, at)] };
    },
    { board: emptyBoard<ItemShape>(), faults: [] },
  ).faults;
