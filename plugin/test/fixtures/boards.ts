// Boards for the tests: a board of the items given, with no events; a
// board as plain data, its persistent collections as sorted arrays, which
// two boards equal in content give equal whatever shape their collections
// took inside; and the indexes a board keeps, worked out instead by a scan
// of its items and accepted events.

import { boardAccepted, boardItems, boardRefused, emptyBoard, itemAt, itemCount, withItem } from "../../src/items/board.ts";
import type { Board } from "../../src/items/board.ts";
import type { ItemOf, ItemShape } from "../../types/index.d.ts";

/**
 * A board holding the items given, by their ids, and no events. Refuses,
 * by a throw, a list with an item that takes no place on the board, an id
 * that is neither one the board holds by then nor the next, since
 * `withItem` leaves the board as it is for one.
 */
export const boardOf = <M extends ItemShape>(items: readonly ItemOf<M>[]): Board<M> =>
  items.reduce((board, item) => {
    const next = withItem(board, item);
    if (itemAt(next, item.id) !== item) {
      throw new RangeError(`item ${String(item.id)} takes no place on a board of ${String(itemCount(board))} items`);
    }

    return next;
  }, emptyBoard<M>());

/** Entries sorted by their keys, each key's text. */
const byKey = <K, V>(entries: readonly (readonly [K, V])[]): readonly (readonly [K, V])[] =>
  entries.toSorted(([one], [other]) => (String(one) < String(other) ? -1 : String(one) > String(other) ? 1 : 0));

/** A board's indexes as plain data: each target's linkers by relation, and the places of the accepted events on, naming and of no item, each key's entries sorted, each id set sorted. */
export type PlainIndexes = Readonly<{
  linkers: readonly (readonly [string, readonly (readonly [string, readonly number[]])[]])[];
  touched: readonly (readonly [number, readonly number[]])[];
  named: readonly (readonly [number, readonly number[]])[];
  itemless: readonly (readonly [string, readonly number[]])[];
}>;

/** The indexes the board keeps, as plain data. */
export const keptIndexes = <M extends ItemShape>(board: Board<M>): PlainIndexes => ({
  linkers: byKey(
    board.linkers
      .toArray()
      .map(([to, rels]) => [to, byKey(rels.toArray().map(([rel, ids]) => [rel, ids.toArray().toSorted((a, b) => a - b)] as const))] as const),
  ),
  touched: byKey(board.touched.toArray().map(([id, places]) => [id, places.toArray()] as const)),
  named: byKey(board.named.toArray().map(([id, places]) => [id, places.toArray()] as const)),
  itemless: byKey(board.itemless.toArray().map(([turn, places]) => [turn, places.toArray()] as const)),
});

/** The keys a list gives, each once, in order. */
const keysOf = <K>(keys: readonly K[]): readonly K[] => [...new Set(keys)];

/** The places of the accepted events that hold of each key, by a scan of every accepted event for every key. */
const placesBy = <K>(keys: readonly K[], holds: (at: number, key: K) => boolean, count: number): readonly (readonly [K, readonly number[]])[] =>
  byKey(
    keysOf(keys).map((key) => [key, Array.from({ length: count }, (_, at) => at).filter((at) => holds(at, key))] as const),
  );

/** The indexes the board should keep, worked out by a scan of its items and accepted events, as plain data. */
export const scannedIndexes = <M extends ItemShape>(board: Board<M>): PlainIndexes => {
  const items = boardItems(board) as readonly ItemOf<ItemShape>[];
  const accepted = boardAccepted(board);
  const at = (n: number) => accepted[n];

  return {
    linkers: byKey(
      keysOf(items.flatMap((item) => item.links.map((link) => link.to))).map(
        (to) =>
          [
            to,
            byKey(
              keysOf(items.flatMap((item) => item.links.filter((link) => link.to === to).map((link) => link.rel))).map(
                (rel) =>
                  [rel, items.filter((item) => item.links.some((link) => link.to === to && link.rel === rel)).map((item) => item.id)] as const,
              ),
            ),
          ] as const,
      ),
    ),
    touched: placesBy(
      accepted.flatMap((each) => (each.item === undefined ? [] : [each.item])),
      (n, id) => at(n)?.item === id,
      accepted.length,
    ),
    named: placesBy(
      accepted.flatMap((each) => each.names),
      (n, id) => at(n)?.names.includes(id) ?? false,
      accepted.length,
    ),
    itemless: placesBy(
      accepted.flatMap((each) => (each.item === undefined ? [each.event.in] : [])),
      (n, turn) => at(n)?.item === undefined && at(n)?.event.in === turn,
      accepted.length,
    ),
  };
};

/** A board as plain data: its items and its accepted and refused events in order, its statuses, the items each target's status acted on and the items closed by a watch rule sorted, and its indexes. */
export const plainBoard = <M extends ItemShape>(board: Board<M>) => ({
  items: boardItems(board),
  accepted: boardAccepted(board),
  refused: boardRefused(board),
  statuses: byKey(board.statuses.toArray()),
  acted: byKey(board.acted.toArray().map(([target, ids]) => [target, ids.toArray().toSorted((a, b) => a - b)] as const)),
  watchClosed: byKey(board.watchClosed.toArray()),
  ...keptIndexes(board),
});
