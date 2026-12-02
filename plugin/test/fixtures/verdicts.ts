// What the fold's verdicts on a log of events must be, step by step. Each
// event is judged once, accepted or refused, but for a report that names
// no item, which is judged on each item that watches its target, each
// record a different one of them, and at least once. A refusal is only
// ever of the step's own event. Every other entry the fold accepts is a
// watch rule's resolve, recorded as a report lands or as a link to a
// target already reported is added: by an actor of the observer's class,
// at most one for an item in a step, on an item linking to a target whose
// status on the board resolves the item's preset through that link's
// relation, with the outcome that status gives and the verb the observer
// resolves an item of the preset with. The fold's any-shape property and
// the item tool's hold the fold to it.

import {
  acceptedCount,
  boardAccepted,
  boardItems,
  boardRefused,
  boardStatuses,
  emptyBoard,
  itemAt,
  refusedCount,
} from "../../src/items/board.ts";
import type { Board } from "../../src/items/board.ts";
import { step } from "../../src/items/fold.ts";
import { presetOf } from "../../src/protocol/primitives.ts";
import { TARGET_ARG, isReport, resolveRuleOf, statusRule } from "../../src/protocol/targets.ts";
import type { EventOf, ItemShape } from "../../types/index.d.ts";

/** An actor's class: what's before its colon. */
const classOf = (actor: string): string => actor.split(":")[0] ?? actor;

/** The target of a report that names no item; none for any other event. */
const unnamedReportTarget = (model: ItemShape, event: EventOf<ItemShape>): string | undefined => {
  const rule = Object.hasOwn(model.events, event.verb) ? model.events[event.verb] : undefined;
  const arg =
    rule === undefined || !isReport(rule) || event.item !== undefined
      ? undefined
      : Object.entries(rule.args ?? {}).find(([, type]) => type === TARGET_ARG)?.[0];
  const target = arg === undefined ? undefined : event.args?.[arg];

  return typeof target === "string" ? target : undefined;
};

/**
 * Whether an accepted event is a watch rule's resolve, as the board the
 * step that gave it leaves says: by an actor of the observer's class, on
 * an item linking to a target whose status on the board resolves the
 * item's preset through that link's relation, with that status's outcome
 * and the verb the observer resolves an item of the preset with.
 */
const isWatchResolve = (model: ItemShape, board: Board<ItemShape>, event: EventOf<ItemShape>): boolean => {
  const item = event.item === undefined ? undefined : itemAt(board, event.item);

  return (
    classOf(event.by) === model.observer &&
    item !== undefined &&
    item.links.some((link) => {
      const status = boardStatuses(board).get(link.to)?.status;
      const resolves = status === undefined ? undefined : statusRule(model, link.to, status)?.resolves;
      const resolver = resolves === undefined ? undefined : resolveRuleOf(model, resolves.outcome, resolves.preset);

      return (
        resolves !== undefined &&
        resolver !== undefined &&
        resolves.rel === link.rel &&
        presetOf(model, item) === resolves.preset &&
        event.verb === resolver.verb &&
        event.args?.[resolver.outcome] === resolves.outcome
      );
    })
  );
};

/** Whether a step's own records of a report that names no item fit the items watching `target` on the board before it. */
const judgedOnWatchers = (
  before: Board<ItemShape>,
  target: string,
  judged: number,
  named: readonly number[],
): boolean => {
  const watching = boardItems(before)
    .filter((item) => item.links.some((link) => link.to === target))
    .map((item) => item.id);

  return (
    judged >= 1 &&
    judged <= Math.max(1, watching.length) &&
    (judged === 1 || (new Set(named).size === named.length && named.every((id) => watching.includes(id))))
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
  const target = unnamedReportTarget(model, entry);
  const judged = own.length + refused.length;
  const named = own.flatMap((each) => (each.item === undefined ? [] : [each.item]));

  return [
    ...(refused.every((each) => each.event === entry) ? [] : [`entry ${at}: a refusal of an event the step wasn't given`]),
    ...((target === undefined ? judged === 1 : judgedOnWatchers(before, target, judged, named))
      ? []
      : [`entry ${at}: judged ${judged} times`]),
    ...(derived.every((each) => isWatchResolve(model, after, each.event))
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
