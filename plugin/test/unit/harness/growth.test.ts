// The helper the harness's linear-time tests measure growth with: the
// median it takes of the rounds' ratios, and the measures it refuses.

import { describe, test } from "node:test";
import { expect } from "expect";

import { FLOOR_MS, growth, median } from "../../fixtures/growth.ts";

describe("median", () => {
  test("is the middle value, or the mean of the middle two, whatever their order", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([7])).toBe(7);
  });

  test("is NaN for no values", () => {
    expect(median([])).toBeNaN();
  });
});

describe("growth", () => {
  test("refuses a measure of no rounds or no runs", () => {
    expect(() => growth(() => 0, (n) => n, 1, { rounds: 0 })).toThrow(RangeError);
    expect(() => growth(() => 0, (n) => n, 1, { repeats: 0 })).toThrow(RangeError);
  });

  test("refuses a measure whose smaller input runs too briefly for a clock that advances by ticks", () => {
    expect(() => growth(() => 0, (n) => n, 1)).toThrow(`under the ${FLOOR_MS} ms`);
  });
});
