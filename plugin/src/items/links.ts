// An item's links read across the board: a link's item target, the head a
// superseded item's chain leads to, what an item is to the items that link
// to it, by each relation's inverse, and whether the links an event adds
// close a cycle of a relation that holds none. Each reads the board's
// index of the items linking to each target, so none scans the items.

import { Set as PersistentSet, Stack } from "../../vendor/immutable/immutable.js";
import type { ItemShape, Link } from "../../types/index.d.ts";
import { hasLinkers, itemAt, linkersOf } from "./board.ts";
import type { Board } from "./board.ts";

/** What opens a link's target when it's an item, `item:12`: the target type an item is. */
const ITEM_PREFIX = "item:";

/** The target a link to the item `id` names. */
export const itemTarget = (id: number): string => `${ITEM_PREFIX}${id}`;

/** Whether a target opens as an item's does, whether or not a whole id follows, whatever its case and the space around it. */
export const isItemShaped = (to: string): boolean => to.trim().toLowerCase().startsWith(ITEM_PREFIX);

/** The item a link's target names, by id; undefined for a target that's no item. */
export const itemOfTarget = (to: string): number | undefined => {
  const id = to.startsWith(ITEM_PREFIX) ? Number(to.slice(ITEM_PREFIX.length)) : Number.NaN;

  return Number.isSafeInteger(id) && id > 0 && to === itemTarget(id) ? id : undefined;
};

/** The ids an item links to by any of `rels`, in its links' order. */
export const linkedIds = (links: readonly Link<ItemShape>[], rels: readonly string[]): readonly number[] =>
  links.flatMap((link) => {
    const id = rels.includes(link.rel) ? itemOfTarget(link.to) : undefined;

    return id === undefined ? [] : [id];
  });

/** The relations a link of which closes its target. */
export const closingRelations = (model: ItemShape): readonly string[] =>
  Object.entries(model.relations)
    .filter(([, relation]) => relation.closes !== undefined)
    .map(([rel]) => rel);

/** The values `next` steps `start` through, `start` first, until it gives none: a loop, so a long walk can't overflow the stack. */
function* iterated<T>(start: T, next: (value: T) => T | undefined): Generator<T> {
  for (let value: T | undefined = start; value !== undefined; value = next(value)) {
    yield value;
  }
}

/** The last value `next` steps `start` to, `start` where it gives none at once. */
const lastOf = <T>(start: T, next: (value: T) => T | undefined): T => [...iterated(start, next)].at(-1) ?? start;

/** A walk along a superseding chain so far: the item it stands on, and the items it has stood on. */
type Chain = Readonly<{ id: number; seen: PersistentSet<number> }>;

/**
 * The item that stands for `id`: the newest item that supersedes it, by a
 * relation whose link closes its target, followed to the item none
 * supersedes; `id` itself where none does. On a cycle it stops at the last
 * item before one repeats. Each step reads the newest superseder from the
 * board's index of linkers, and the walk is a loop, not recursion, so a
 * long chain costs its length and can't overflow the stack.
 */
export const headOf = <M extends ItemShape>(model: M, board: Board<M>, id: number): number => {
  const rels = closingRelations(model);
  const newest = (of: number): number | undefined =>
    rels
      .flatMap((rel) => linkersOf(board, itemTarget(of), rel))
      .reduce<number | undefined>((most, linker) => (most === undefined || linker > most ? linker : most), undefined);

  return lastOf<Chain>({ id, seen: PersistentSet([id]) }, (chain) => {
    const newer = newest(chain.id);

    return newer === undefined || chain.seen.has(newer) ? undefined : { id: newer, seen: chain.seen.add(newer) };
  }).id;
};

/** What an item is to the items linking to it, by each relation's inverse's label: what it frees, the items blocked by it, oldest first. */
export const inverseOf = <M extends ItemShape>(
  model: M,
  board: Board<M>,
  id: number,
): Readonly<Record<string, readonly number[]>> =>
  Object.fromEntries(
    Object.entries(model.relations).flatMap(([rel, relation]) =>
      relation.inverse === undefined ? [] : [[relation.inverse, linkersOf(board, itemTarget(id), rel)] as const],
    ),
  );

/** A link an event added, with the item that holds it. */
export type Added = Readonly<{ from: number; link: Link<ItemShape> }>;

/** A depth-first search so far: the items it has yet to visit, newest on top, the items it has visited, and whether it has reached its goal. */
type Search = Readonly<{ frontier: Stack<number>; seen: PersistentSet<number>; found: boolean }>;

/**
 * The search after one more step toward `goal` by the links of `rel` on
 * the board: the next item taken off the frontier, and, unless it's the
 * goal or seen already, marked seen and the items it links to put on the
 * frontier; none once the goal is found or the frontier is empty.
 */
const searched =
  <M extends ItemShape>(board: Board<M>, rel: string, goal: number) =>
  (search: Search): Search | undefined => {
    const top = search.frontier.peek();

    return search.found || top === undefined
      ? undefined
      : top === goal
        ? { ...search, found: true }
        : search.seen.has(top)
          ? { ...search, frontier: search.frontier.pop() }
          : {
              frontier: linkedIds(itemAt(board, top)?.links ?? [], [rel]).reduce((below, id) => below.push(id), search.frontier.pop()),
              seen: search.seen.add(top),
              found: false,
            };
  };

/**
 * Whether the links of `rel` on the board lead from `from` to `goal`. Each
 * link puts one item on the frontier, so the items and links the search
 * reaches bound its steps, each costing about log2 of the items; the steps
 * run in a loop, not by recursion, so a long chain can't overflow the
 * stack.
 */
const reaches = <M extends ItemShape>(board: Board<M>, rel: string, from: number, goal: number): boolean =>
  lastOf<Search>({ frontier: Stack([from]), seen: PersistentSet(), found: false }, searched(board, rel, goal)).found;

/**
 * Whether the links `added` close a cycle of a relation the model holds
 * acyclic, on the board they're on. A cycle through a new link runs from
 * its target back to its item, so where no item links to the link's item
 * by its relation, as none does to an item just raised, there's none;
 * else the link's target is searched from, by that relation's links, back
 * toward the link's own item. The board before them holds no cycle, so a
 * cycle runs through a new link, and a removed link closes none.
 */
export const closesCycle = <M extends ItemShape>(model: M, board: Board<M>, added: readonly Added[]): boolean =>
  added.some(({ from, link }) => {
    const to = itemOfTarget(link.to);

    return (
      model.relations[link.rel]?.acyclic === true &&
      to !== undefined &&
      (to === from || (hasLinkers(board, itemTarget(from), link.rel) && reaches(board, link.rel, to, from)))
    );
  });
