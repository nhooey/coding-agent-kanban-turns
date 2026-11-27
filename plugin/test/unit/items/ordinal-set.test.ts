import { describe, test } from "node:test";
import { expect } from "expect";

import { EMPTY_ORDINALS, hasOrdinal, withOrdinal } from "../../../src/items/ordinal-set.ts";

describe("hasOrdinal and withOrdinal", () => {
  test("hold an ordinal once it's inserted, and none before", () => {
    const set = withOrdinal(EMPTY_ORDINALS, 12);

    expect([hasOrdinal(EMPTY_ORDINALS, 12), hasOrdinal(set, 12), hasOrdinal(set, 6), hasOrdinal(set, 0)]).toEqual([
      false,
      true,
      false,
      false,
    ]);
  });

  test("leave the set inserted into as it was, so a copy and its original differ by the ordinal alone", () => {
    const original = [1, 2, 3].reduce(withOrdinal, EMPTY_ORDINALS);
    const copy = withOrdinal(original, 4);

    expect([1, 2, 3, 4].map((ordinal) => [hasOrdinal(original, ordinal), hasOrdinal(copy, ordinal)])).toEqual([
      [true, true],
      [true, true],
      [true, true],
      [false, true],
    ]);
  });

  test("tell apart ordinals whose bit paths share a prefix, one path running on past the other", () => {
    // 5 is 101 and 13 is 1101, lowest bit first both begin 1, 0, 1; 1 and 3 begin 1.
    const set = [5, 1].reduce(withOrdinal, EMPTY_ORDINALS);

    expect([5, 13, 1, 3, 0].map((ordinal) => hasOrdinal(set, ordinal))).toEqual([true, false, true, false, false]);
  });

  test("hold a large, sparse ordinal and an ordinal of 0, and inserting one twice changes nothing", () => {
    const large = 2 ** 40 + 1;
    const set = withOrdinal(withOrdinal(EMPTY_ORDINALS, large), 0);

    expect([hasOrdinal(set, large), hasOrdinal(set, 2 ** 40), hasOrdinal(set, 1), hasOrdinal(set, 0)]).toEqual([
      true,
      false,
      false,
      true,
    ]);
    expect(withOrdinal(set, large)).toEqual(set);
  });
});
