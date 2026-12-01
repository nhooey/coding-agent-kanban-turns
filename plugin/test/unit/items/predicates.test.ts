import { describe, test } from "node:test";
import { expect } from "expect";

import { itemAt } from "../../../src/items/board.ts";
import type { Board, Entry } from "../../../src/items/board.ts";
import { fold } from "../../../src/items/fold.ts";
import { brokenBy, categoryOf, holds, touchedSince } from "../../../src/items/predicates.ts";
import type { Reading } from "../../../src/items/predicates.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import type { ItemOf, ItemShape, Predicate } from "../../../types/index.d.ts";
import { AGENT, TURNS, event, task } from "../../fixtures/events.ts";

const MODEL: ItemShape = SPEC.item;
const [FIRST, SECOND] = TURNS;

/** A board of two of the agent's tasks, the second blocked by the first and by a pull request. */
const LOG: readonly Entry<ItemShape>[] = [
  task(),
  task("external:ci", { links: [{ rel: "blocked-by", to: "github:o/r#1" }], frees: [] }),
  event("link", AGENT, { item: 2, args: { link: { rel: "blocked-by", to: "item:1" } } }),
];

const BOARD: Board<ItemShape> = fold(MODEL, LOG);

/** Whether the predicate holds of item `id` on the board, in the reading. */
const of = (id: number, predicate: Predicate, reading: Reading = {}, board: Board<ItemShape> = BOARD): boolean => {
  const item = itemAt(board, id);

  return item !== undefined && holds(MODEL, board, item, predicate, reading);
};

describe("categoryOf", () => {
  test("gives a state's category, and none for a state the model doesn't name", () => {
    expect([categoryOf(MODEL, "active"), categoryOf(MODEL, "closed"), categoryOf(MODEL, "shut")]).toEqual([
      "open",
      "closed",
      undefined,
    ]);
  });
});

describe("holds", () => {
  test("tests an item's state, category, raiser's class and owner's class", () => {
    expect([
      of(1, { state: "open" }),
      of(1, { category: "closed" }),
      of(1, { "raised-by": "agent" }),
      of(2, { owner: "external" }),
      of(2, { owner: "agent" }),
    ]).toEqual([true, false, true, true, false]);
  });

  test("tests the turn an item was raised in against the latest", () => {
    expect([of(1, { "raised-in": "latest-turn" }, { latest: FIRST }), of(1, { "raised-in": "latest-turn" }, { latest: SECOND })]).toEqual([
      true,
      false,
    ]);
  });

  test("tests a link's target's category, an item's by its state and another's by its status, none read as open", () => {
    const blocked = { "any-link": "blocked-by", target: "open" };
    const closedTargets = { statuses: new Map([["github:o/r#1", "merged"]]) };

    expect([of(2, blocked), of(2, { "any-link": "blocked-by", target: "closed" }, closedTargets), of(1, blocked)]).toEqual([
      true,
      true,
      false,
    ]);
  });

  test("tests the items linking to an item, by relation, owner's class and category", () => {
    expect([
      of(1, { "linked-from": { rel: "blocked-by", owner: "external", category: "open" } }),
      of(1, { "linked-from": { rel: "blocked-by", owner: "agent" } }),
      of(2, { "linked-from": { rel: "blocked-by" } }),
    ]).toEqual([true, false, false]);
  });

  test("tests whether a pending event names the item, by the ids queued", () => {
    expect([of(1, { "pending-event": "accepted" }, { queued: new Set([1]) }), of(2, { "pending-event": "accepted" }, { queued: new Set([1]) })]).toEqual([
      true,
      false,
    ]);
  });

  test("tests a session event's cover while its turn runs, unless the item was kept since", () => {
    const reassessed = fold(MODEL, [...LOG, event("reassess", "user")]);
    const kept = fold(MODEL, [...LOG, event("reassess", "user"), event("keep", AGENT, { item: 1 })]);
    const covered = { "covered-by": "reassess", turn: "running", unless: "keep" };

    expect([
      of(1, covered, { running: FIRST }, reassessed),
      of(1, covered, { running: SECOND }, reassessed),
      of(1, covered, { running: FIRST }, kept),
      of(1, covered, { running: FIRST }),
    ]).toEqual([true, false, false, false]);
  });

  test("tests a derived field by its name, as true or false", () => {
    expect([of(2, { blocked: true }), of(1, { blocked: false }), of(2, { state: "open", blocked: false })]).toEqual([
      true,
      true,
      false,
    ]);
  });
});

describe("watch: linked", () => {
  test("holds of an item with a link a watch rule acts through, for its preset, whether or not a report came", () => {
    const board = fold<ItemShape>(MODEL, [
      task(AGENT, { links: [{ rel: "about", to: "github:o/r#1" }] }),
      event("raise", AGENT, { args: { preset: "review", summary: "Review it", owner: "user", links: [{ rel: "about", to: "github:o/r#1" }] } }),
    ]);

    expect([of(2, { watch: "linked" }), of(1, { watch: "linked" }), of(1, { watch: "linked" }, {}, board), of(2, { watch: "linked" }, {}, board)]).toEqual([
      true,
      false,
      false,
      true,
    ]);
    expect(of(2, { watch: "any" })).toBe(false);
  });
});

describe("brokenBy", () => {
  const unheld: ItemShape = { ...MODEL, invariants: {} };
  const board = fold<ItemShape>(unheld, [task("external:ci"), task("external:ci", { links: [{ rel: "blocked-by", to: "ci:o/r/7" }] }), task()]);
  const at = (id: number): ItemOf<ItemShape> => itemAt(board, id) as ItemOf<ItemShape>;

  test("names the invariant an item breaks as an event leaves it, none where it breaks none", () => {
    expect([
      brokenBy(MODEL, board, at(1)),
      brokenBy(MODEL, board, at(2)),
      brokenBy(MODEL, board, { ...at(3), owner: "external:ci" }),
      brokenBy(MODEL, board, { ...at(2), links: [] }),
      brokenBy(MODEL, board, { ...at(2), state: "closed", links: [] }),
      brokenBy(MODEL, board, at(3)),
    ]).toEqual(["unwatched", undefined, "unwatched", "unwatched", undefined, undefined]);
  });
});

describe("touchedSince", () => {
  test("holds where an event with the effect touched the item after the accepted event at a place", () => {
    const kept = fold(MODEL, [...LOG, event("reassess", "user"), event("keep", AGENT, { item: 1 })]);

    expect([
      touchedSince(MODEL, kept, 1, 3, "keep"),
      touchedSince(MODEL, kept, 1, 4, "keep"),
      touchedSince(MODEL, kept, 2, 3, "keep"),
      touchedSince(MODEL, kept, 1, 3, "watch"),
    ]).toEqual([true, false, false, false]);
  });
});
