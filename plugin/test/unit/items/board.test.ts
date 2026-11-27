import { describe, test } from "node:test";
import { expect } from "expect";

import { emptyBoard, isTurnEnd } from "../../../src/items/board.ts";
import { event } from "../../fixtures/events.ts";

describe("emptyBoard", () => {
  test("holds no items and no accepted or refused events", () => {
    expect(emptyBoard()).toEqual({ items: [], accepted: [], refused: [] });
  });
});

describe("isTurnEnd", () => {
  test("tells a turn's end from an event", () => {
    expect([isTurnEnd({ ended: "a0000001", answered: true }), isTurnEnd(event("reassess", "user"))]).toEqual([true, false]);
  });
});
