import { describe, test } from "node:test";
import { expect } from "expect";

import { linkersOf, withItem } from "../../../src/items/board.ts";
import type { Board } from "../../../src/items/board.ts";
import { closesCycle, closingRelations, headOf, inverseOf, itemOfTarget, itemTarget, linkedIds } from "../../../src/items/links.ts";
import type { Added } from "../../../src/items/links.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import type { Item, SpecItem } from "../../../src/protocol/item-model.ts";
import { boardOf } from "../../fixtures/boards.ts";
import { LINEAR_GROWTH, growth } from "../../fixtures/growth.ts";

const MODEL = SPEC.item;

/** An open task, with the links given. */
const itemWith = (id: number, links: Item["links"] = []): Item => ({
  id,
  kind: "task",
  "raised-by": "agent:main",
  "raised-in": "a0000001",
  owner: "agent:main",
  state: "open",
  links,
});

describe("itemTarget and itemOfTarget", () => {
  test("write an item's target and read its id back", () => {
    expect([itemTarget(12), itemOfTarget(itemTarget(12))]).toEqual(["item:12", 12]);
  });

  test("read no id from a target that's no item's, or no whole id", () => {
    expect(["github:o/r#1", "session:peer", "item:0", "item:01", "item:1.5", "item:"].map(itemOfTarget)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe("linkedIds and the board's linkers", () => {
  const items = [
    itemWith(1),
    itemWith(2, [{ rel: "blocked-by", to: "item:1" }, { rel: "about", to: "github:o/r#1" }]),
    itemWith(3, [{ rel: "supersedes", to: "item:1" }]),
  ];

  test("give the items an item links to by the relations, and the items linking to one", () => {
    expect([linkedIds(items[1]?.links ?? [], ["blocked-by", "about"]), linkersOf(boardOf(items), "item:1", "blocked-by")]).toEqual([
      [1],
      [2],
    ]);
  });

  test("give the items linking to one oldest first, whatever order their links were indexed in", () => {
    const board = withItem(boardOf([itemWith(1), itemWith(2), itemWith(3, [{ rel: "blocked-by", to: "item:1" }])]), itemWith(2, [{ rel: "blocked-by", to: "item:1" }]));

    expect(linkersOf(board, "item:1", "blocked-by")).toEqual([2, 3]);
  });
});

describe("closingRelations", () => {
  test("gives the relations whose link closes its target", () => {
    expect(closingRelations(MODEL)).toEqual(["supersedes"]);
  });
});

describe("headOf", () => {
  test("gives the item itself where none supersedes it, and stops on a cycle at the last item before one repeats", () => {
    const cycle = [itemWith(1, [{ rel: "supersedes", to: "item:2" }]), itemWith(2, [{ rel: "supersedes", to: "item:1" }])];

    expect([headOf(MODEL, boardOf([itemWith(1)]), 1), headOf(MODEL, boardOf(cycle), 1)]).toEqual([1, 2]);
  });

  test("follows a chain of 10,000 items to its end without overflowing the stack", () => {
    const chain = boardOf(
      Array.from({ length: 10_000 }, (_, n) => itemWith(n + 1, n === 0 ? [] : [{ rel: "supersedes", to: `item:${n}` }])),
    );

    expect([headOf(MODEL, chain, 1), headOf(MODEL, chain, 5000), headOf(MODEL, chain, 10_000)]).toEqual([
      10_000, 10_000, 10_000,
    ]);
  });
});

describe("inverseOf", () => {
  test("gives what an item frees, by the inverse's label", () => {
    const board = boardOf([itemWith(1), itemWith(2, [{ rel: "blocked-by", to: "item:1" }])]);

    expect([inverseOf(MODEL, board, 1), inverseOf(MODEL, board, 2)]).toEqual([{ frees: [2] }, { frees: [] }]);
  });

  test("gives each linker once, oldest first, as a scan of the items finds them", () => {
    const items = [
      itemWith(1),
      itemWith(3, [{ rel: "blocked-by", to: "item:1" }, { rel: "supersedes", to: "item:2" }]),
      itemWith(2, [
        { rel: "blocked-by", to: "item:1" },
        { rel: "blocked-by", to: "item:1" },
        { rel: "about", to: "github:o/r#1" },
      ]),
    ].toSorted((one, other) => one.id - other.id);
    const board = boardOf(items);
    const scanned = (id: number, rel: string): readonly number[] =>
      items.filter((item) => linkedIds(item.links, [rel]).includes(id)).map((item) => item.id);

    expect([1, 2, 3, 4].map((id) => inverseOf(MODEL, board, id))).toEqual([1, 2, 3, 4].map((id) => ({ frees: scanned(id, "blocked-by") })));
    expect(inverseOf(MODEL, board, 1)).toEqual({ frees: [2, 3] });
  });

  test("is read in time linear in the items, each blocked by the one before it", () => {
    const chain = (n: number) =>
      boardOf(Array.from({ length: n }, (_, k) => itemWith(k + 1, k === 0 ? [] : [{ rel: "blocked-by", to: `item:${k}` }])));
    const grew = growth(
      (board: Board<SpecItem>) => Array.from({ length: board.items.size }, (_, k) => inverseOf(MODEL, board, k + 1)),
      chain,
      4000,
      { repeats: 10 },
    );

    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });
});

/** The links each item holds in `after` and didn't in `before`, with the item that holds them, by a scan of both. */
const addedBetween = (before: readonly Item[], after: readonly Item[]): readonly Added[] =>
  after.flatMap((item) => {
    const was = before.find((each) => each.id === item.id);

    return item.links
      .filter((link) => !(was?.links ?? []).some((each) => each.rel === link.rel && each.to === link.to))
      .map((link) => ({ from: item.id, link }));
  });

/** Whether the links `after` adds to the items `before` close a cycle, on the board of `after`. */
const closes = (before: readonly Item[], after: readonly Item[]): boolean =>
  closesCycle(MODEL, boardOf(after), addedBetween(before, after));

describe("closesCycle", () => {
  const chain = [itemWith(1, [{ rel: "blocked-by", to: "item:3" }]), itemWith(2, [{ rel: "blocked-by", to: "item:1" }]), itemWith(3)];

  test("holds where a new link closes a cycle of an acyclic relation, through more than one item, or to its own item", () => {
    const closing = chain.toSpliced(2, 1, itemWith(3, [{ rel: "blocked-by", to: "item:2" }]));
    const self = chain.toSpliced(2, 1, itemWith(3, [{ rel: "blocked-by", to: "item:3" }]));

    expect([closes(chain, closing), closes(chain, self)]).toEqual([true, true]);
  });

  test("holds where a raise's new item closes one, by its own links and by the links it gives others", () => {
    const raised = [...chain.slice(0, 2), itemWith(3, [{ rel: "blocked-by", to: "item:4" }]), itemWith(4, [{ rel: "blocked-by", to: "item:2" }])];

    expect(closes(chain, raised)).toBe(true);
  });

  test("holds of no new link that leaves a chain, of a removed link, and of no cycle of a relation that allows one", () => {
    const longer = [...chain, itemWith(4, [{ rel: "blocked-by", to: "item:2" }])];
    const removed = chain.toSpliced(1, 1, itemWith(2));
    const about = chain.toSpliced(2, 1, itemWith(3, [{ rel: "about", to: "item:2" }]));

    expect([closes(chain, longer), closes(chain, removed), closes(chain, about)]).toEqual([false, false, false]);
  });

  /**
   * Items each blocked by the `width` before it, then an item that blocks
   * one more, as a board, and the board with that item blocked by the
   * lattice's last: the search from the lattice's last walks every item of
   * it and finds no cycle.
   */
  const raisedOnto = (width: number) => (size: number): Readonly<{ before: readonly Item[]; after: readonly Item[] }> => {
    const lattice = Array.from({ length: size }, (_, n) =>
      itemWith(
        n + 1,
        Array.from({ length: width }, (_, back) => n - back)
          .filter((id) => id >= 1)
          .map((id) => ({ rel: "blocked-by", to: `item:${id}` })),
      ),
    );
    const waiter = itemWith(size + 2, [{ rel: "blocked-by", to: `item:${size + 1}` }]);

    return {
      before: [...lattice, itemWith(size + 1), waiter],
      after: [...lattice, itemWith(size + 1, [{ rel: "blocked-by", to: `item:${size}` }]), waiter],
    };
  };

  test("costs about the items times log2 of them: a lattice 4 times larger costs a little over 4 times more", () => {
    // A lattice of 2,500 items, then 10,000, each blocked by the two before
    // it: a walk of every path through them would grow as the Fibonacci
    // numbers, and one that copied its seen items at each step as their
    // square.
    const onBoard = (size: number) => (({ before, after }) => ({ board: boardOf(after), added: addedBetween(before, after) }))(raisedOnto(2)(size));
    const grew = growth(({ board, added }) => closesCycle(MODEL, board, added), onBoard, 2500, { repeats: 16 });

    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });

  test("searches nothing for a link from an item no item links to, as a raise's own links are: it reads no item of the board", () => {
    // The lattice of 100 items and a raise blocked by its last item, on a
    // board whose items throw when read: the board's index of linkers says
    // no item reaches the raise, so the check reads none. Where an item
    // links to the raise, the search from the lattice's last reads them,
    // and the board throws, so a check that searched here would too.
    const unreadable = (board: Board<SpecItem>): Board<SpecItem> => ({
      ...board,
      items: {
        get: () => {
          throw new Error("an item was read");
        },
      } as unknown as Board<SpecItem>["items"],
    });
    const lattice = raisedOnto(2)(100).before.slice(0, 100);
    const raised = [...lattice, itemWith(101, [{ rel: "blocked-by", to: "item:100" }])];
    const awaited = [...raised, itemWith(102, [{ rel: "blocked-by", to: "item:101" }])];
    const added = addedBetween(lattice, raised);

    expect(added).toEqual([{ from: 101, link: { rel: "blocked-by", to: "item:100" } }]);
    expect(closesCycle(MODEL, unreadable(boardOf(raised)), added)).toBe(false);
    expect(() => closesCycle(MODEL, unreadable(boardOf(awaited)), added)).toThrow("an item was read");
  });

  test("walks a chain of 10,000 items without overflowing the stack, and finds a cycle at its far end", () => {
    const { before, after } = raisedOnto(1)(10_000);
    const looped = after.toSpliced(0, 1, itemWith(1, [{ rel: "blocked-by", to: "item:10002" }]));

    expect([closes(before, after), closes(before, looped)]).toEqual([false, true]);
  });
});
