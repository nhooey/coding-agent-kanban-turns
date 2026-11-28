// An item's links read across the items: a link's item target, the head a
// superseded item's chain leads to, what an item is to the items that link
// to it, by each relation's inverse, and whether the links an event adds
// close a cycle of a relation that holds none.

import type { ItemOf, ItemShape, Link } from "../../types/index.d.ts";
import { groupedBy } from "./grouped.ts";
import { EMPTY_ORDINALS, hasOrdinal, withOrdinal } from "./ordinal-set.ts";
import type { OrdinalSet } from "./ordinal-set.ts";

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

/** The items with a link to `id` by any of `rels`, oldest first. */
export const linkersOf = <M extends ItemShape>(
  items: readonly ItemOf<M>[],
  id: number,
  rels: readonly string[],
): readonly ItemOf<M>[] => items.filter((item) => linkedIds(item.links, rels).includes(id));

/** The relations a link of which closes its target. */
export const closingRelations = (model: ItemShape): readonly string[] =>
  Object.entries(model.relations)
    .filter(([, relation]) => relation.closes !== undefined)
    .map(([rel]) => rel);

/** A walk along a superseding chain so far: the item it stands on, the items it has stood on, and whether it has stopped. */
type Chain = Readonly<{ id: number; seen: OrdinalSet; stopped: boolean }>;

/**
 * The item that stands for `id`: the newest item that supersedes it, by a
 * relation whose link closes its target, followed to the item none
 * supersedes; `id` itself where none does. On a cycle it stops at the last
 * item before one repeats. The chain is read once into each item's newest
 * superseder, and walked in a fold bounded by the items, not by recursion,
 * so a long chain can't overflow the stack.
 */
export const headOf = <M extends ItemShape>(model: M, items: readonly ItemOf<M>[], id: number): number => {
  const rels = closingRelations(model);
  const newest = new Map(items.flatMap((item) => linkedIds(item.links, rels).map((target) => [target, item.id] as const)));

  return Array.from({ length: items.length }).reduce<Chain>(
    (chain) => {
      const newer = chain.stopped ? undefined : newest.get(chain.id);

      return newer === undefined || hasOrdinal(chain.seen, newer)
        ? { ...chain, stopped: true }
        : { id: newer, seen: withOrdinal(chain.seen, newer), stopped: false };
    },
    { id, seen: withOrdinal(EMPTY_ORDINALS, id), stopped: false },
  ).id;
};

/** The items with a link to each item, by the relation and the item, oldest first: what `linkersOf` finds, read once over the items. */
export type Linkers<M extends ItemShape> = ReadonlyMap<string, readonly ItemOf<M>[]>;

/** A relation and an item, as `Linkers` keys them. */
const linkerKey = (rel: string, id: number): string => JSON.stringify([rel, id]);

/** The items with a link to each item, by the relation, each linker once for each relation and target its links give. */
export const linkersByTarget = <M extends ItemShape>(items: readonly ItemOf<M>[]): Linkers<M> =>
  groupedBy(
    items.flatMap((item) =>
      [
        ...new Set(
          item.links.flatMap((link) => {
            const id = itemOfTarget(link.to);

            return id === undefined ? [] : [linkerKey(link.rel, id)];
          }),
        ),
      ].map((key) => [key, item] as const),
    ),
  );

/** The items with a `rel` link to `id`, from the linkers read once, oldest first. */
export const linkersIn = <M extends ItemShape>(linkers: Linkers<M>, id: number, rel: string): readonly ItemOf<M>[] =>
  linkers.get(linkerKey(rel, id)) ?? [];

/** What an item is to the items linking to it, by each relation's inverse's label, from the linkers read once. */
export const inverseIn = <M extends ItemShape>(
  model: M,
  linkers: Linkers<M>,
  id: number,
): Readonly<Record<string, readonly number[]>> =>
  Object.fromEntries(
    Object.entries(model.relations).flatMap(([rel, relation]) =>
      relation.inverse === undefined
        ? []
        : [[relation.inverse, linkersIn(linkers, id, rel).map((item) => item.id)] as const],
    ),
  );

/** What an item is to the items linking to it, by each relation's inverse's label: what it frees, the items blocked by it. */
export const inverseOf = <M extends ItemShape>(
  model: M,
  items: readonly ItemOf<M>[],
  id: number,
): Readonly<Record<string, readonly number[]>> => inverseIn(model, linkersByTarget(items), id);

/** The items a search has yet to visit, newest first: a persistent stack, each push sharing the stack below it. */
type Frontier = Readonly<{ id: number; below: Frontier | undefined }> | undefined;

/** A depth-first search so far: the items it has yet to visit, the items it has visited, and whether it has reached its goal. */
type Search = Readonly<{ frontier: Frontier; seen: OrdinalSet; found: boolean }>;

/**
 * The search after one more step toward `goal` by the links in `graph`:
 * the next item taken off the frontier, and, unless it's the goal or seen
 * already, marked seen and the items it links to put on the frontier.
 * Once the goal is found or the frontier is empty, a step changes nothing.
 */
const stepped = (graph: ReadonlyMap<number, readonly number[]>, goal: number, search: Search): Search => {
  const { frontier, seen } = search;

  return search.found || frontier === undefined
    ? search
    : frontier.id === goal
      ? { ...search, found: true }
      : hasOrdinal(seen, frontier.id)
        ? { ...search, frontier: frontier.below }
        : {
            frontier: (graph.get(frontier.id) ?? []).reduce<Frontier>((below, id) => ({ id, below }), frontier.below),
            seen: withOrdinal(seen, frontier.id),
            found: false,
          };
};

/**
 * Whether the links in `graph` lead from `from` to `goal`. Each link puts
 * one item on the frontier, so the frontier's first item and the links
 * bound the steps; the steps run in a fold, not by recursion, so a long
 * chain can't overflow the stack, and the seen items are a persistent set,
 * so each step costs about log2 of the items.
 */
const reaches = (graph: ReadonlyMap<number, readonly number[]>, from: number, goal: number): boolean => {
  const steps = 1 + [...graph.values()].reduce((sum, ids) => sum + ids.length, 0);

  return Array.from({ length: steps }).reduce<Search>(
    (search) => stepped(graph, goal, search),
    { frontier: { id: from, below: undefined }, seen: EMPTY_ORDINALS, found: false },
  ).found;
};

/** The links each item holds in `after` and didn't in `before`, with the item that holds them: an event keeps each item in its place and adds after them. */
const newLinks = <M extends ItemShape>(
  before: readonly ItemOf<M>[],
  after: readonly ItemOf<M>[],
): readonly Readonly<{ from: number; link: Link<ItemShape> }>[] =>
  after.flatMap((item, n) => {
    const was = before[n];

    return was === item
      ? []
      : item.links
          .filter((link) => !(was?.links ?? []).some((each) => each.rel === link.rel && each.to === link.to))
          .map((link) => ({ from: item.id, link }));
  });

/**
 * Whether the links `after` adds to the items `before` close a cycle of a
 * relation the model holds acyclic. Each new link's target is searched
 * from, by that relation's links, back toward the link's own item: since
 * `before` holds no cycle, a cycle in `after` runs through a new link. A
 * removed link closes none, so an event that adds no link searches
 * nothing. Each search costs about the items and links times log2 of the
 * items.
 */
export const closesCycle = <M extends ItemShape>(
  model: M,
  before: readonly ItemOf<M>[],
  after: readonly ItemOf<M>[],
): boolean => {
  const added = newLinks(before, after);
  const acyclic = Object.entries(model.relations)
    .filter(([rel, relation]) => relation.acyclic === true && added.some(({ link }) => link.rel === rel))
    .map(([rel]) => rel);

  return acyclic.some((rel) => {
    const graph = new Map(after.map((item) => [item.id, linkedIds(item.links, [rel])] as const));

    return added.some(({ from, link }) => {
      const to = link.rel === rel ? itemOfTarget(link.to) : undefined;

      return to !== undefined && reaches(graph, to, from);
    });
  });
};
