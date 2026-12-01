// The link targets' statuses: those the board's accepted observations
// left, the latest by target, a final one kept once given but for a status
// that undoes it, which the fold keeps on the board as it steps them,
// joined by any known elsewhere; and those the readers found live, merged
// into one each by target whatever order they came in, with the targets
// whose status couldn't be read and why, which the pane says. Pure.

import { keeps, statusRank, statusRule, undoes } from "../protocol/targets.ts";
import type { EventOf, ItemShape, StatusRead } from "../../types/index.d.ts";
import type { Board, KnownStatus, StatusIndex } from "./board.ts";

/** A status a reader read, with the word its source gave. */
export type Known = Extract<StatusRead, { status: string }>;

/** A target whose status no reader could read, with each reason given, once each, in order. */
export type Unread = Readonly<{ target: string; why: readonly string[] }>;

/** The statuses read live: the one each target's reads give, by target, and the targets none could read. */
export type Statuses = Readonly<{ known: ReadonlyMap<string, Known>; unread: readonly Unread[] }>;

/** A target's status in the index, with the report that gave it; none where it holds none. */
export const knownIn = (index: StatusIndex, target: string): KnownStatus | undefined => index.get(target);

/** A target's status in the index; none where it holds none. */
export const statusIn = (index: StatusIndex, target: string): string | undefined => knownIn(index, target)?.status;

/**
 * The index after `report`, of `status` on `target`: the target's the
 * reported one, unless it holds a final one already that the reported one
 * doesn't undo, which stays, as a merged pull request never reopens; as it
 * was for a status its type doesn't hold, or the one it holds already.
 */
export const withReport = (
  model: ItemShape,
  index: StatusIndex,
  target: string,
  status: string,
  report: EventOf<ItemShape>,
): StatusIndex => {
  const now = statusIn(index, target);

  return statusRule(model, target, status) === undefined || now === status || keeps(model, target, now ?? "", status)
    ? index
    : index.set(target, { status, report });
};

/** The status a report of `status` on `target` undoes, the one the index holds; none where it holds none, or one `status` doesn't undo. */
export const undoneIn = (model: ItemShape, index: StatusIndex, target: string, status: string): string | undefined => {
  const now = statusIn(index, target);

  return now !== undefined && undoes(model, target, status, now) ? now : undefined;
};

/**
 * A target's latest status: the board's, `statuses`, as its accepted
 * observations left it, unless `given`, known from elsewhere, holds one its
 * type holds and the board's isn't a final one that the given one doesn't
 * undo.
 */
export const statusOf = (
  model: ItemShape,
  statuses: StatusIndex,
  target: string,
  given?: ReadonlyMap<string, string>,
): string | undefined => {
  const own = statusIn(statuses, target);
  const known = given?.get(target);

  return known === undefined || statusRule(model, target, known) === undefined || keeps(model, target, own ?? "", known) ? own : known;
};

/**
 * The latest status of each link target, by target, sorted: the board's,
 * as its accepted observations left them, joined by those `given` knows
 * from elsewhere, as `statusOf` gives each.
 */
export const latestStatuses = (
  model: ItemShape,
  board: Board<ItemShape>,
  given?: ReadonlyMap<string, string>,
): ReadonlyMap<string, string> =>
  new Map(
    [...new Set([...board.statuses.toArray().map(([target]) => target), ...(given?.keys() ?? [])])].toSorted(byText).flatMap((target) => {
      const status = statusOf(model, board.statuses, target, given);

      return status === undefined ? [] : [[target, status] as const];
    }),
  );

/** Text compared by code point, the same in every locale. */
const byText = (one: string, other: string): number => (one < other ? -1 : one > other ? 1 : 0);

/**
 * Where a read stands among the turns, by their places, as the fold steps
 * it in: a stamped read at its stamp's turn, after the entries the stamp
 * held, and nowhere where that turn isn't among them; one with no stamp
 * after its own turn's every entry, or after every turn where it has none
 * among them.
 */
export const readPlace = (read: Known, places: ReadonlyMap<string, number>): readonly [number, number] | undefined => {
  const stamped = read.stood === undefined ? undefined : places.get(read.stood.in);
  const own = read.in === undefined ? undefined : places.get(read.in);

  return read.stood !== undefined
    ? stamped === undefined
      ? undefined
      : [stamped, read.stood.held]
    : [own ?? places.size, Number.POSITIVE_INFINITY];
};

/** Two numbers in order, the smaller first, infinite ones among them. */
const byNumber = (one: number, other: number): number => (one < other ? -1 : one > other ? 1 : 0);

/** Two reads by where they stand among the turns, the earlier first, a read that stands nowhere among them, which the fold drops, after every other. */
const byPlace = (places: ReadonlyMap<string, number>) => (one: Known, other: Known): number => {
  const [firstTurn, firstHeld] = readPlace(one, places) ?? [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
  const [secondTurn, secondHeld] = readPlace(other, places) ?? [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];

  return byNumber(firstTurn, secondTurn) || byNumber(firstHeld, secondHeld);
};

/**
 * Reads in the order they're taken in, as the fold takes the same reports
 * in the log: by target; then where they stand among the turns, as their
 * stamps place them; then the earlier read; then the status earlier among
 * its type's; then by word, observer, evidence and turn, so that no two
 * reads tie unless they're the same.
 */
const readOrder =
  (model: ItemShape, places: ReadonlyMap<string, number>) =>
  (one: Known, other: Known): number =>
    byText(one.target, other.target) ||
    byPlace(places)(one, other) ||
    byText(one.at ?? "", other.at ?? "") ||
    statusRank(model, one.target, one.status) - statusRank(model, other.target, other.status) ||
    byText(one.word, other.word) ||
    byText(one.by, other.by) ||
    byText(one.evidence ?? "", other.evidence ?? "") ||
    byText(one.in ?? "", other.in ?? "");

/** Of a target's reads, in order, the one that stands: each takes the place of the one before, unless that one is final and it doesn't undo it, as a merge stays. */
const standing = (model: ItemShape, reads: readonly Known[]): Known | undefined =>
  reads.reduce<Known | undefined>((now, next) => (now !== undefined && keeps(model, now.target, now.status, next.status) ? now : next), undefined);

/**
 * Of a target's reads, those the fold can place among the turns `over`,
 * where it has any and turns are given; else all of them: with no turns
 * given, a stamp places no read, and a target whose every read is stamped
 * outside them keeps them all.
 */
const placeable = (reads: readonly Known[], over: readonly string[], places: ReadonlyMap<string, number>): readonly Known[] => {
  const placed = reads.filter((each) => readPlace(each, places) !== undefined);

  return over.length === 0 || placed.length === 0 ? reads : placed;
};

/**
 * The statuses read live, merged: for each target, the read that stands
 * of those that read a status its type holds, whatever order they came in,
 * taken in the order their stamps place them among the turns `over`, so a
 * closed read and an open one stamped after it give the open one, and a
 * merge stands once read; a read stamped in a turn not among them, which
 * the fold drops, stands only where the target has no read placed among
 * them; and each target no read could read, with why, sorted. A read that
 * could read the target outweighs one that couldn't.
 */
export const statusesOf = (model: ItemShape, reads: readonly StatusRead[], over: readonly string[] = []): Statuses => {
  const places = new Map(over.map((id, place) => [id, place] as const));
  const read = reads
    .flatMap((each): readonly Known[] => ("status" in each && statusRule(model, each.target, each.status) !== undefined ? [each] : []))
    .toSorted(readOrder(model, places));
  const firsts = read.flatMap((each, n) => (n === 0 || each.target !== read[n - 1]?.target ? [n] : []));
  const known = new Map(
    firsts.flatMap((first, k) => {
      const stands = standing(model, placeable(read.slice(first, firsts[k + 1]), over, places));

      return stands === undefined ? [] : [[stands.target, stands] as const];
    }),
  );
  const failed = reads
    .flatMap((each) => ("unreadable" in each && !known.has(each.target) ? [each] : []))
    .toSorted((one, other) => byText(one.target, other.target));
  const starts = failed.flatMap((each, n) => (n === 0 || each.target !== failed[n - 1]?.target ? [n] : []));

  return {
    known,
    unread: starts.map((start, k) => ({
      target: failed[start]?.target ?? "",
      why: [...new Set(failed.slice(start, starts[k + 1]).map((each) => each.unreadable))],
    })),
  };
};

/** What the pane says of the targets whose status couldn't be read, one sentence each; empty where every one was read. */
export const unreadText = (unread: readonly Unread[]): string =>
  unread
    .map((each) => `Couldn't read the status of ${each.target}, so it closes nothing: ${each.why.join("; ")}.`)
    .join(" ");
