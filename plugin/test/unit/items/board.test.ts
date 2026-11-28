import { describe, test } from "node:test";
import { expect } from "expect";

import { actedKey, emptyBoard, isTurnEnd } from "../../../src/items/board.ts";
import type { Index } from "../../../src/items/board.ts";
import { entryIn, withEntry } from "../../../src/items/statuses.ts";
import { event } from "../../fixtures/events.ts";

describe("emptyBoard", () => {
  test("holds no items, no accepted or refused events, no target's status and no status acted", () => {
    expect(emptyBoard()).toEqual({ items: [], accepted: [], refused: [], statuses: [], acted: [] });
  });
});

describe("an index", () => {
  test("gives each key its newest value, its levels each smaller than the one before, as a binary counter's digits", () => {
    const keys = Array.from({ length: 11 }, (_, n) => `k${n % 7}`);
    const index = keys.reduce<Index<number>>((sofar, key, n) => withEntry(sofar, key, n), []);

    expect(keys.map((key) => entryIn(index, key))).toEqual(keys.map((key) => keys.lastIndexOf(key)));
    expect(entryIn(index, "absent")).toBeUndefined();
    expect(index.every((level, n) => n === 0 || level.size < (index[n - 1]?.size ?? 0))).toBe(true);
  });
});

describe("actedKey", () => {
  test("keys an item and a target apart from any other pair, whatever the target holds", () => {
    const pairs = [
      [1, "github:o/r#1"],
      [11, "github:o/r#1"],
      [1, "1 github:o/r#1"],
      [1, '"],[2,"x'],
    ] as const;

    expect(new Set(pairs.map(([id, target]) => actedKey(id, target))).size).toBe(pairs.length);
  });
});

describe("isTurnEnd", () => {
  test("tells a turn's end from an event", () => {
    expect([isTurnEnd({ ended: "a0000001", answered: true }), isTurnEnd(event("reassess", "user"))]).toEqual([true, false]);
  });
});
