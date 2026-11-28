import { describe, test } from "node:test";
import { expect } from "expect";

import {
  closesCycle,
  closingRelations,
  headOf,
  inverseIn,
  inverseOf,
  itemOfTarget,
  itemTarget,
  linkedIds,
  linkersByTarget,
  linkersIn,
  linkersOf,
} from "../../../src/items/links.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import type { Item } from "../../../src/protocol/item-model.ts";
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

describe("linkedIds and linkersOf", () => {
  const items = [
    itemWith(1),
    itemWith(2, [{ rel: "blocked-by", to: "item:1" }, { rel: "about", to: "github:o/r#1" }]),
    itemWith(3, [{ rel: "supersedes", to: "item:1" }]),
  ];

  test("give the items an item links to by the relations, and the items linking to one", () => {
    expect([linkedIds(items[1]?.links ?? [], ["blocked-by", "about"]), linkersOf(items, 1, ["blocked-by"]).map((item) => item.id)]).toEqual([
      [1],
      [2],
    ]);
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

    expect([headOf(MODEL, [itemWith(1)], 1), headOf(MODEL, cycle, 1)]).toEqual([1, 2]);
  });

  test("follows a chain of 10,000 items to its end without overflowing the stack", () => {
    const chain = Array.from({ length: 10_000 }, (_, n) =>
      itemWith(n + 1, n === 0 ? [] : [{ rel: "supersedes", to: `item:${n}` }]),
    );

    expect([headOf(MODEL, chain, 1), headOf(MODEL, chain, 5000), headOf(MODEL, chain, 10_000)]).toEqual([
      10_000, 10_000, 10_000,
    ]);
  });
});

describe("inverseOf", () => {
  test("gives what an item frees, by the inverse's label", () => {
    const items = [itemWith(1), itemWith(2, [{ rel: "blocked-by", to: "item:1" }])];

    expect([inverseOf(MODEL, items, 1), inverseOf(MODEL, items, 2)]).toEqual([{ frees: [2] }, { frees: [] }]);
  });
});

describe("linkersByTarget, linkersIn and inverseIn", () => {
  const items = [
    itemWith(1),
    itemWith(2, [
      { rel: "blocked-by", to: "item:1" },
      { rel: "blocked-by", to: "item:1" },
      { rel: "about", to: "github:o/r#1" },
    ]),
    itemWith(3, [{ rel: "blocked-by", to: "item:1" }, { rel: "supersedes", to: "item:2" }]),
  ];
  const linkers = linkersByTarget(items);

  test("give, from the items read once, what linkersOf and inverseOf give of each item, a linker once", () => {
    for (const id of [1, 2, 3, 4]) {
      for (const rel of Object.keys(MODEL.relations)) {
        expect(linkersIn(linkers, id, rel)).toEqual(linkersOf(items, id, [rel]));
      }
      expect(inverseIn(MODEL, linkers, id)).toEqual(inverseOf(MODEL, items, id));
    }
    expect(linkersIn(linkers, 1, "blocked-by").map((item) => item.id)).toEqual([2, 3]);
  });

  test("are read in time linear in the items, each blocked by the one before it", () => {
    const chain = (n: number) =>
      Array.from({ length: n }, (_, k) => itemWith(k + 1, k === 0 ? [] : [{ rel: "blocked-by", to: `item:${k}` }]));
    const grew = growth(
      (items: readonly Item[]) => {
        const read = linkersByTarget(items);

        return items.map((item) => inverseIn(MODEL, read, item.id));
      },
      chain,
      4000,
      { repeats: 10 },
    );

    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });
});

describe("closesCycle", () => {
  const chain = [itemWith(1, [{ rel: "blocked-by", to: "item:3" }]), itemWith(2, [{ rel: "blocked-by", to: "item:1" }]), itemWith(3)];

  test("holds where a new link closes a cycle of an acyclic relation, through more than one item, or to its own item", () => {
    const closing = chain.toSpliced(2, 1, itemWith(3, [{ rel: "blocked-by", to: "item:2" }]));
    const self = chain.toSpliced(2, 1, itemWith(3, [{ rel: "blocked-by", to: "item:3" }]));

    expect([closesCycle(MODEL, chain, closing), closesCycle(MODEL, chain, self)]).toEqual([true, true]);
  });

  test("holds where a raise's new item closes one, by its own links and by the links it gives others", () => {
    const raised = [...chain.slice(0, 2), itemWith(3, [{ rel: "blocked-by", to: "item:4" }]), itemWith(4, [{ rel: "blocked-by", to: "item:2" }])];

    expect(closesCycle(MODEL, chain, raised)).toBe(true);
  });

  test("holds of no new link that leaves a chain, of a removed link, and of no cycle of a relation that allows one", () => {
    const longer = [...chain, itemWith(4, [{ rel: "blocked-by", to: "item:2" }])];
    const removed = chain.toSpliced(1, 1, itemWith(2));
    const about = chain.toSpliced(2, 1, itemWith(3, [{ rel: "about", to: "item:2" }]));

    expect([closesCycle(MODEL, chain, longer), closesCycle(MODEL, chain, removed), closesCycle(MODEL, chain, about)]).toEqual([
      false,
      false,
      false,
    ]);
  });

  /** Items each blocked by the `width` before it, as a board, and the board with a raise blocked by the last: the search from it walks every item and finds no cycle. */
  const raisedOnto = (width: number) => (size: number): Readonly<{ before: readonly Item[]; after: readonly Item[] }> => {
    const before = Array.from({ length: size }, (_, n) =>
      itemWith(
        n + 1,
        Array.from({ length: width }, (_, back) => n - back)
          .filter((id) => id >= 1)
          .map((id) => ({ rel: "blocked-by", to: `item:${id}` })),
      ),
    );

    return { before, after: [...before, itemWith(size + 1, [{ rel: "blocked-by", to: `item:${size}` }])] };
  };

  test("costs about the items times log2 of them: a lattice 4 times larger costs a little over 4 times more", () => {
    // A lattice of 1000 items, then 4000, each blocked by the two before it:
    // a walk of every path through them would grow as the Fibonacci numbers,
    // and one that copied its seen items at each step as their square.
    const grew = growth(({ before, after }) => closesCycle(MODEL, before, after), raisedOnto(2), 1000, { repeats: 40 });

    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });

  test("walks a chain of 10,000 items without overflowing the stack, and finds a cycle at its far end", () => {
    const { before, after } = raisedOnto(1)(10_000);
    const looped = after.toSpliced(0, 1, itemWith(1, [{ rel: "blocked-by", to: "item:10001" }]));

    expect([closesCycle(MODEL, before, after), closesCycle(MODEL, before, looped)]).toEqual([false, true]);
  });
});
