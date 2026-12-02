// What the fold over a session's log gives, and what the log holds: the
// items, each event it accepted with the items that event named, and each
// it refused with why, held in persistent collections with the indexes the
// fold and the derived fields read them by; and the log's entries, the
// events, the person's words about an item and each turn's end. A board
// with an item or an event added is a new board that shares its structure
// with the one it was made from, which is left as it was, so adding one
// costs time logarithmic in the board, and copies none of its lists. Pure,
// as every module of the core is.

import { List, Map as PersistentMap, Set as PersistentSet } from "../../vendor/immutable/immutable.js";
import type { SpecItem } from "../protocol/item-model.ts";
import type { EventOf, ItemOf, ItemShape, ItemWords, Link, Resolution } from "../../types/index.d.ts";

/**
 * Why the fold refused an event: `verb`, the table holds no such verb;
 * `item`, it names no item the log has raised; `state`, the verb doesn't
 * fire from the item's state, or moves it to one its kind doesn't hold;
 * `role`, the actor holds no role the verb lets fire it, or none on a
 * link's target item that the link's relation lets add it, with that
 * item's id, such as another agent's supersede; `condition`, a
 * condition of the verb's, or of each role the actor holds, is unmet;
 * `outcome`, the item's kind has no such outcome; `payload`, an argument
 * or a field of the wrong shape, or one the verb doesn't take; `option`,
 * an answer's letter its question never offered; `edited`, an answer's
 * letter an edit of its question's options retired; `picks`, more of
 * an answer's letters than its question picks; `cycle`, a link that would
 * close a cycle of a relation that holds none; and `superseded`, the
 * person's event on a superseded question whose head takes other answers,
 * picking otherwise or with options that aren't letter for letter and word
 * for word its own, with the head's id; and, by its name, an invariant of
 * the model's the event would leave its item breaking.
 */
export type Reason =
  | "verb"
  | "item"
  | "state"
  | "role"
  | "condition"
  | "outcome"
  | "payload"
  | "option"
  | "edited"
  | "picks"
  | "cycle"
  | "superseded"
  | Invariant;

/** An invariant of the spec's item model, by its name, which the fold refuses an event that breaks it as. */
export type Invariant = Extract<keyof SpecItem["invariants"], string>;

/** An event the fold accepted: the item it acted on, the one it created among them, and every item it named or changed. */
export type Accepted<M extends ItemShape = SpecItem> = Readonly<{
  event: EventOf<M>;
  item?: number;
  names: readonly number[];
}>;

/**
 * An event the fold refused, and why; `head` the superseded question's
 * head, where the event was refused for it, or redirected to it and refused
 * there, for any reason; `target` the item a link may
 * not be added to by the actor, for a link refused as `role`. The
 * person's words about an item are listed as the event they decide, and
 * as given where they decide none: from an actor who isn't the person,
 * refused as `role`; on an item the log hasn't raised, as `item`; or on
 * one whose kind's words decide no event, as `verb`.
 */
export type Refusal<M extends ItemShape = SpecItem> = Readonly<{
  event: EventOf<M> | ItemWords;
  reason: Reason;
  head?: number;
  target?: number;
}>;

/** A link target's latest status, with the accepted report that gave it. */
export type KnownStatus = Readonly<{ status: string; report: EventOf<ItemShape> }>;

/** The latest status of each link target, by target. */
export type StatusIndex = PersistentMap<string, KnownStatus>;

/** How a watch rule closed an item: the state it closed it from, and the resolution it gave it. */
export type WatchClosed<M extends ItemShape = SpecItem> = Readonly<{ from: string; resolution: Resolution<M> }>;

/** The items that link to each link target, by the target and then by the link's relation, each by id. */
export type Linkers = PersistentMap<string, PersistentMap<string, PersistentSet<number>>>;

/** The places among the accepted events of those each key holds, in order. */
type Places<K> = PersistentMap<K, List<number>>;

/**
 * What the fold gives: the items, by id, the first at 0, and the events it
 * accepted and refused, in log order; the latest status of each link
 * target the accepted observations reported, a final one kept once given
 * but for a status that undoes it, as the fold steps them, so no
 * predicate reads the log again for it; by link target, the items its
 * status has acted on, its watch rule judged on each, which it does once
 * until a status that undoes it comes; and, by id, how a watch rule last
 * closed each item it closed, so a status that undoes the one that closed
 * it opens it again as it stood.
 * Its indexes, kept as each item and accepted event is added: `linkers`,
 * the items that link to each link target; `touched`, the places of the
 * accepted events on each item; `named`, of those that name it; and
 * `itemless`, of those on no item, by their turn.
 */
export type Board<M extends ItemShape = SpecItem> = Readonly<{
  items: List<ItemOf<M>>;
  accepted: List<Accepted<M>>;
  refused: List<Refusal<M>>;
  statuses: StatusIndex;
  acted: PersistentMap<string, PersistentSet<number>>;
  watchClosed: PersistentMap<number, WatchClosed<M>>;
  linkers: Linkers;
  touched: Places<number>;
  named: Places<number>;
  itemless: Places<string>;
}>;

/** An accepted event, with its place among the accepted. */
export type Touch<M extends ItemShape = SpecItem> = Readonly<{ at: number; accepted: Accepted<M> }>;

/** A turn's end, in the log after the turn's events: whether the turn ended with a final response. */
export type TurnEnd = Readonly<{ ended: string; answered: boolean }>;

/** One entry of a session's log: an event, the person's words about an item, undecided until the fold, or a turn's end. */
export type Entry<M extends ItemShape = SpecItem> = EventOf<M> | ItemWords | TurnEnd;

/**
 * What a predicate reads of the link targets that are no item besides the
 * board's own statuses: statuses known elsewhere, by target, which join
 * the board's, a final status of either kept but for a known one that
 * undoes the board's; a target with none reads as never closed.
 */
export type Context = Readonly<{ statuses?: ReadonlyMap<string, string> }>;

/** The board before any event: no items, nothing accepted or refused, no status reported, none acted or closed by a watch rule, and its indexes empty. */
export const emptyBoard = <M extends ItemShape = SpecItem>(): Board<M> => ({
  items: List(),
  accepted: List(),
  refused: List(),
  statuses: PersistentMap(),
  acted: PersistentMap(),
  watchClosed: PersistentMap(),
  linkers: PersistentMap(),
  touched: PersistentMap(),
  named: PersistentMap(),
  itemless: PersistentMap(),
});

/** Whether a log's entry is a turn's end, rather than an event. */
export const isTurnEnd = <M extends ItemShape>(entry: Entry<M>): entry is TurnEnd => "ended" in entry;

/** Whether a log's entry is the person's words about an item, with no verb, rather than an event or a turn's end. */
export const isWords = <M extends ItemShape>(entry: Entry<M>): entry is ItemWords =>
  !("verb" in entry) && !("ended" in entry);

/** The board's items, oldest first. */
export const boardItems = <M extends ItemShape>(board: Board<M>): readonly ItemOf<M>[] => board.items.toArray();

/** How many items the board holds: the last one's id. */
export const itemCount = <M extends ItemShape>(board: Board<M>): number => board.items.size;

/** The item with the id `id`; none where the board holds none, or for no whole id. */
export const itemAt = <M extends ItemShape>(board: Board<M>, id: number | undefined): ItemOf<M> | undefined =>
  id !== undefined && Number.isSafeInteger(id) && id >= 1 ? board.items.get(id - 1) : undefined;

/** The events the board accepted, in log order, from the place `from` on. */
export const boardAccepted = <M extends ItemShape>(board: Board<M>, from = 0): readonly Accepted<M>[] =>
  board.accepted.slice(from).toArray();

/** How many events the board accepted. */
export const acceptedCount = <M extends ItemShape>(board: Board<M>): number => board.accepted.size;

/** The events the board refused, in log order, from the place `from` on. */
export const boardRefused = <M extends ItemShape>(board: Board<M>, from = 0): readonly Refusal<M>[] =>
  board.refused.slice(from).toArray();

/** How many events the board refused. */
export const refusedCount = <M extends ItemShape>(board: Board<M>): number => board.refused.size;

/** The ids of the items with a link of `rel` to the target `to`, oldest first. */
export const linkersOf = <M extends ItemShape>(board: Board<M>, to: string, rel: string): readonly number[] =>
  (board.linkers.get(to)?.get(rel)?.toArray() ?? []).toSorted((one, other) => one - other);

/** Whether any item links to the target `to` by `rel`, read from the index's size, in time logarithmic in the board. */
export const hasLinkers = <M extends ItemShape>(board: Board<M>, to: string, rel: string): boolean =>
  (board.linkers.get(to)?.get(rel)?.size ?? 0) > 0;

/** Whether the status of the link target `target` has acted on the item `id`. */
export const hasActed = <M extends ItemShape>(board: Board<M>, id: number, target: string): boolean =>
  board.acted.get(target)?.has(id) ?? false;

/** The board with the status of `target` marked as having acted on the item `id`. */
export const withActed = <M extends ItemShape>(board: Board<M>, id: number, target: string): Board<M> => ({
  ...board,
  acted: board.acted.update(target, PersistentSet(), (ids) => ids.add(id)),
});

/** The board with no item marked as acted on by the status of `target`, as once a status that undoes it comes; the board itself where none is. */
export const withoutActed = <M extends ItemShape>(board: Board<M>, target: string): Board<M> =>
  board.acted.get(target) === undefined ? board : { ...board, acted: board.acted.remove(target) };

/** How a watch rule last closed the item `id`; none where none closed it. */
export const watchClosedOf = <M extends ItemShape>(board: Board<M>, id: number): WatchClosed<M> | undefined => board.watchClosed.get(id);

/** The board with how a watch rule closed the item `id`, in place of any earlier. */
export const withWatchClosed = <M extends ItemShape>(board: Board<M>, id: number, closed: WatchClosed<M>): Board<M> => ({
  ...board,
  watchClosed: board.watchClosed.set(id, closed),
});

/** The latest status of each link target the board's accepted observations reported, by target. */
export const boardStatuses = <M extends ItemShape>(board: Board<M>): StatusIndex => board.statuses;

/** The accepted events at the places given, each with its place, in order. */
const touchesAt = <M extends ItemShape>(board: Board<M>, places: List<number> | undefined): readonly Touch<M>[] =>
  (places?.toArray() ?? []).flatMap((at) => {
    const accepted = board.accepted.get(at);

    return accepted === undefined ? [] : [{ at, accepted }];
  });

/** The accepted events on the item `id`, each with its place, in order. */
export const touchesOf = <M extends ItemShape>(board: Board<M>, id: number): readonly Touch<M>[] =>
  touchesAt(board, board.touched.get(id));

/** The accepted events that name the item `id`, each with its place, in order. */
export const namingOf = <M extends ItemShape>(board: Board<M>, id: number): readonly Touch<M>[] =>
  touchesAt(board, board.named.get(id));

/** The accepted events of the turn `turn` on no item, each with its place, in order. */
export const itemlessIn = <M extends ItemShape>(board: Board<M>, turn: string): readonly Touch<M>[] =>
  touchesAt(board, board.itemless.get(turn));

/** A link as a key, its relation and target apart from any other's. */
const linkKey = (link: Link<ItemShape>): string => JSON.stringify([link.rel, link.to]);

/** Of `links`, those `others` doesn't hold, by relation and target. */
const missingFrom = (links: readonly Link<ItemShape>[], others: readonly Link<ItemShape>[]): readonly Link<ItemShape>[] => {
  const held = new Set(others.map(linkKey));

  return links.filter((link) => !held.has(linkKey(link)));
};

/** The linkers with the item `id` among those linking to a link's target by its relation. */
const withLinker = (linkers: Linkers, link: Link<ItemShape>, id: number): Linkers =>
  linkers.update(link.to, PersistentMap(), (rels) => rels.update(link.rel, PersistentSet(), (ids) => ids.add(id)));

/** The linkers without the item `id` among those linking to a link's target by its relation, an empty set or map left out. */
const withoutLinker = (linkers: Linkers, link: Link<ItemShape>, id: number): Linkers => {
  const rels = linkers.get(link.to);
  const ids = rels?.get(link.rel)?.remove(id);
  const left = rels === undefined || ids === undefined ? undefined : ids.size > 0 ? rels.set(link.rel, ids) : rels.remove(link.rel);

  return left === undefined ? linkers : left.size > 0 ? linkers.set(link.to, left) : linkers.remove(link.to);
};

/** Whether `id` is the place of an item the board holds, or the place just after its last. */
const placeable = <M extends ItemShape>(board: Board<M>, id: number): boolean =>
  Number.isSafeInteger(id) && id >= 1 && id <= board.items.size + 1;

/**
 * The board with `item` in its id's place, after the others where it's
 * new, and the linkers of each target it links to, and of those it
 * dropped, changed to match: time logarithmic in the board for each link
 * changed. A board is left as it is for an item whose id is neither one it
 * holds nor the next, so its items hold every id from 1 up, with no gap.
 */
export const withItem = <M extends ItemShape>(board: Board<M>, item: ItemOf<M>): Board<M> =>
  placeable(board, item.id) ? placed(board, item) : board;

/** The board with `item` in its id's place, which `placeable` holds of. */
const placed = <M extends ItemShape>(board: Board<M>, item: ItemOf<M>): Board<M> => {
  const was = itemAt(board, item.id);
  const before = (was?.links ?? []) as readonly Link<ItemShape>[];
  const after = item.links as readonly Link<ItemShape>[];
  const linkers =
    was === item
      ? board.linkers
      : missingFrom(after, before).reduce(
          (sofar, link) => withLinker(sofar, link, item.id),
          missingFrom(before, after).reduce((sofar, link) => withoutLinker(sofar, link, item.id), board.linkers),
        );

  return { ...board, items: board.items.set(item.id - 1, item), linkers };
};

/** The places with `at` added after those `key` holds. */
const withPlace = <K>(places: Places<K>, key: K, at: number): Places<K> =>
  places.update(key, List(), (list) => list.push(at));

/** The board with an event accepted after the others, and its place in the indexes: of the item it's on, of each item it names, and of its turn where it's on none. */
export const withAccepted = <M extends ItemShape>(board: Board<M>, accepted: Accepted<M>): Board<M> => {
  const at = board.accepted.size;

  return {
    ...board,
    accepted: board.accepted.push(accepted),
    touched: accepted.item === undefined ? board.touched : withPlace(board.touched, accepted.item, at),
    named: [...new Set(accepted.names)].reduce((named, id) => withPlace(named, id, at), board.named),
    itemless: accepted.item === undefined ? withPlace(board.itemless, accepted.event.in, at) : board.itemless,
  };
};

/** The board with an event refused after the others. */
export const withRefused = <M extends ItemShape>(board: Board<M>, refusal: Refusal<M>): Board<M> => ({
  ...board,
  refused: board.refused.push(refusal),
});
