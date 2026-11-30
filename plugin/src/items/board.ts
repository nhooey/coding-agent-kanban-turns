// What the fold over a session's log gives, and what the log holds: the
// items, each event it accepted with the items that event named, and each
// it refused with why; and the log's entries, the events, the person's
// words about an item and each turn's end. Pure, as every module of the
// core is.

import type { SpecItem } from "../protocol/item-model.ts";
import type { EventOf, ItemOf, ItemShape, ItemWords } from "../../types/index.d.ts";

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
 * an answer's letter its question offers no option for; `picks`, more of
 * an answer's letters than its question picks; `cycle`, a link that would
 * close a cycle of a relation that holds none; and `superseded`, the
 * person's event on a superseded question whose head's options aren't
 * letter for letter its own, with the head's id.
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
  | "picks"
  | "cycle"
  | "superseded";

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

/**
 * Values by key, as levels, the oldest first, each a newer one's values
 * over the older ones', no level as large as the one before it, as a
 * binary counter's digits: adding a value adds a level of one and merges
 * each level no larger than it into it, so adding costs time logarithmic
 * in the keys, amortized, and so does a lookup, which reads the newest
 * level that holds the key.
 */
export type Index<V> = readonly ReadonlyMap<string, V>[];

/** The latest status of each link target, by target. */
export type StatusIndex = Index<KnownStatus>;

/**
 * What the fold gives: the items, oldest first, and the events it accepted
 * and refused, in log order; the latest status of each link target the
 * accepted observations reported, a final one kept once given, as the fold
 * steps them, so no predicate reads the log again for it; and each item
 * and link target whose status has acted on the item, its watch rule
 * judged on it, which it does once, keyed as `actedKey` writes them.
 */
export type Board<M extends ItemShape = SpecItem> = Readonly<{
  items: readonly ItemOf<M>[];
  accepted: readonly Accepted<M>[];
  refused: readonly Refusal<M>[];
  statuses: StatusIndex;
  acted: Index<true>;
}>;

/** The key of an item and a link target among the board's `acted`. */
export const actedKey = (id: number, target: string): string => JSON.stringify([id, target]);

/** A turn's end, in the log after the turn's events: whether the turn ended with a final response. */
export type TurnEnd = Readonly<{ ended: string; answered: boolean }>;

/** One entry of a session's log: an event, the person's words about an item, undecided until the fold, or a turn's end. */
export type Entry<M extends ItemShape = SpecItem> = EventOf<M> | ItemWords | TurnEnd;

/**
 * What a predicate reads of the link targets that are no item besides the
 * board's own statuses: statuses known elsewhere, by target, which join
 * the board's, a final status of either kept; a target with none reads as
 * never closed.
 */
export type Context = Readonly<{ statuses?: ReadonlyMap<string, string> }>;

/** The board before any event: no items, nothing accepted or refused, no status reported, and none acted. */
export const emptyBoard = <M extends ItemShape = SpecItem>(): Board<M> => ({
  items: [],
  accepted: [],
  refused: [],
  statuses: [],
  acted: [],
});

/** Whether a log's entry is a turn's end, rather than an event. */
export const isTurnEnd = <M extends ItemShape>(entry: Entry<M>): entry is TurnEnd => "ended" in entry;

/** Whether a log's entry is the person's words about an item, with no verb, rather than an event or a turn's end. */
export const isWords = <M extends ItemShape>(entry: Entry<M>): entry is ItemWords =>
  !("verb" in entry) && !("ended" in entry);
