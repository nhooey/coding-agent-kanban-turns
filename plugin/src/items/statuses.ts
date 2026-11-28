// The link targets' statuses: those the board's accepted observations
// left, the latest by target, a final one kept once given, which the fold
// keeps on the board as it steps them, joined by any known elsewhere; and
// those the readers found live, merged into one each by target whatever
// order they came in, with the targets whose status couldn't be read and
// why, which the pane says. Pure.

import { isFinal, statusRank, statusRule } from "../protocol/targets.ts";
import type { EventOf, ItemShape, StatusRead } from "../../types/index.d.ts";
import type { Board, Index, KnownStatus, StatusIndex } from "./board.ts";

/** A status a reader read, with the word its source gave. */
export type Known = Extract<StatusRead, { status: string }>;

/** A target whose status no reader could read, with each reason given, once each, in order. */
export type Unread = Readonly<{ target: string; why: readonly string[] }>;

/** The statuses read live: the one each target's reads give, by target, and the targets none could read. */
export type Statuses = Readonly<{ known: ReadonlyMap<string, Known>; unread: readonly Unread[] }>;

/** A key's value in an index: the newest level's that holds it; none where none does. */
export const entryIn = <V>(index: Index<V>, key: string): V | undefined => index.findLast((level) => level.has(key))?.get(key);

/** A target's status in the index, with the report that gave it: the newest level's that holds it; none where none does. */
export const knownIn = (index: StatusIndex, target: string): KnownStatus | undefined => entryIn(index, target);

/** A target's status in the index: the newest level's that holds it; none where none does. */
export const statusIn = (index: StatusIndex, target: string): string | undefined => knownIn(index, target)?.status;

/** The index with a level added, each level no larger than it merged into it, the newer's values over the older's. */
const pushed = <V>(index: Index<V>, level: ReadonlyMap<string, V>): Index<V> => {
  const last = index.at(-1);

  return last !== undefined && last.size <= level.size ? pushed(index.slice(0, -1), new Map([...last, ...level])) : [...index, level];
};

/** The index with `key` holding `value`. */
export const withEntry = <V>(index: Index<V>, key: string, value: V): Index<V> => pushed(index, new Map([[key, value]]));

/**
 * The index after `report`, of `status` on `target`: the target's the
 * reported one, unless it holds a final one already, which stays once
 * given, as a merged pull request never reopens; as it was for a status
 * its type doesn't hold, or the one it holds already.
 */
export const withReport = (
  model: ItemShape,
  index: StatusIndex,
  target: string,
  status: string,
  report: EventOf<ItemShape>,
): StatusIndex => {
  const now = statusIn(index, target);

  return statusRule(model, target, status) === undefined || now === status || isFinal(model, target, now ?? "")
    ? index
    : withEntry(index, target, { status, report });
};

/**
 * A target's latest status: the board's, `statuses`, as its accepted
 * observations left it, unless `given`, known from elsewhere, holds one its
 * type holds and the board's isn't final already.
 */
export const statusOf = (
  model: ItemShape,
  statuses: StatusIndex,
  target: string,
  given?: ReadonlyMap<string, string>,
): string | undefined => {
  const own = statusIn(statuses, target);
  const known = given?.get(target);

  return known === undefined || statusRule(model, target, known) === undefined || isFinal(model, target, own ?? "") ? own : known;
};

/**
 * The latest status of each link target, by target: the board's, as its
 * accepted observations left them, joined by those `given` knows from
 * elsewhere, as `statusOf` gives each.
 */
export const latestStatuses = (
  model: ItemShape,
  board: Board<ItemShape>,
  given?: ReadonlyMap<string, string>,
): ReadonlyMap<string, string> => {
  const own = new Map(board.statuses.flatMap((level) => [...level].map(([target, known]) => [target, known.status] as const)));

  return new Map(
    [...new Set([...own.keys(), ...(given?.keys() ?? [])])].flatMap((target) => {
      const status = statusOf(model, board.statuses, target, given);

      return status === undefined ? [] : [[target, status] as const];
    }),
  );
};

/** Text compared by code point, the same in every locale. */
const byText = (one: string, other: string): number => (one < other ? -1 : one > other ? 1 : 0);

/**
 * Two reads of one target in the order the later wins in: a final status
 * over an open one; then the later read; then the status further on among
 * its type's; then by word, observer, evidence and turn, so that no two
 * reads tie unless they're the same.
 */
const readOrder = (model: ItemShape) => (one: Known, other: Known): number =>
  Number(isFinal(model, one.target, one.status)) - Number(isFinal(model, other.target, other.status)) ||
  byText(one.at ?? "", other.at ?? "") ||
  statusRank(model, one.target, one.status) - statusRank(model, other.target, other.status) ||
  byText(one.word, other.word) ||
  byText(one.by, other.by) ||
  byText(one.evidence ?? "", other.evidence ?? "") ||
  byText(one.in ?? "", other.in ?? "");

/**
 * The statuses read live, merged: for each target, the read that wins of
 * those that read a status its type holds, whatever order they came in;
 * and each target no read could read, with why, sorted. A read that could
 * read the target outweighs one that couldn't.
 */
export const statusesOf = (model: ItemShape, reads: readonly StatusRead[]): Statuses => {
  const read = reads
    .flatMap((each): readonly Known[] => ("status" in each && statusRule(model, each.target, each.status) !== undefined ? [each] : []))
    .toSorted(readOrder(model));
  const known = new Map(read.map((each) => [each.target, each] as const));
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
