import { describe, test } from "node:test";
import { expect } from "expect";
import fc from "fast-check";

import { groupedBy } from "../../../src/items/grouped.ts";

describe("groupedBy", () => {
  test("gives each key's values in the pairs' order, and no key the pairs don't give", () => {
    const grouped = groupedBy([
      ["b", 1],
      ["a", 2],
      ["b", 3],
      ["c", 4],
      ["a", 5],
    ] as const);

    expect([...grouped.entries()].toSorted(([a], [b]) => a.localeCompare(b))).toEqual([
      ["a", [2, 5]],
      ["b", [1, 3]],
      ["c", [4]],
    ]);
    expect(groupedBy([]).size).toBe(0);
  });

  test("holds, for every key, what filtering the pairs by it gives", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: 0, max: 5 }), fc.nat())), (pairs) => {
        const grouped = groupedBy(pairs);

        return [...new Set(pairs.map(([key]) => key))].every(
          (key) =>
            JSON.stringify(grouped.get(key)) ===
            JSON.stringify(pairs.filter(([each]) => each === key).map(([, value]) => value)),
        );
      }),
    );
  });
});
