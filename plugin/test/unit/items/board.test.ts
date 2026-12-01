import { describe, test } from "node:test";
import { expect } from "expect";

import {
  acceptedCount,
  boardAccepted,
  boardItems,
  boardRefused,
  boardStatuses,
  emptyBoard,
  hasActed,
  hasLinkers,
  isTurnEnd,
  itemAt,
  itemCount,
  itemlessIn,
  linkersOf,
  namingOf,
  refusedCount,
  touchesOf,
  watchClosedOf,
  withAccepted,
  withActed,
  withItem,
  withRefused,
  withWatchClosed,
  withoutActed,
} from "../../../src/items/board.ts";
import type { Item } from "../../../src/protocol/item-model.ts";
import { boardOf } from "../../fixtures/boards.ts";
import { AGENT, TURNS, event } from "../../fixtures/events.ts";

const [FIRST, SECOND] = TURNS;

/** An open task, with the links given. */
const itemWith = (id: number, links: Item["links"] = []): Item => ({
  id,
  kind: "task",
  "raised-by": AGENT,
  "raised-in": FIRST,
  owner: AGENT,
  state: "open",
  links,
});

describe("emptyBoard", () => {
  test("holds no items, no accepted or refused events, no target's status, none acted or closed by a watch rule, and empty indexes", () => {
    const board = emptyBoard();

    expect([
      boardItems(board),
      boardAccepted(board),
      boardRefused(board),
      board.statuses.size,
      board.acted.size,
      board.watchClosed.size,
      board.linkers.size,
      board.touched.size,
      board.named.size,
      board.itemless.size,
    ]).toEqual([[], [], [], 0, 0, 0, 0, 0, 0, 0]);
  });
});

describe("withWatchClosed", () => {
  test("keeps how a watch rule last closed an item, in place of any earlier, read back by its id, and leaves the board it was given as it was", () => {
    const dropped = { from: "active", resolution: { outcome: "dropped" as const, by: "external:github", in: FIRST } };
    const done = { from: "open", resolution: { outcome: "done" as const, by: "external:github", in: SECOND } };
    const once = withWatchClosed(emptyBoard(), 1, dropped);
    const twice = withWatchClosed(once, 1, done);

    expect([watchClosedOf(once, 1), watchClosedOf(twice, 1), watchClosedOf(twice, 2), watchClosedOf(emptyBoard(), 1)]).toEqual([
      dropped,
      done,
      undefined,
      undefined,
    ]);
    expect(twice.watchClosed.size).toBe(1);
  });
});

describe("withItem", () => {
  test("puts an item in its id's place, a new one after the others and a changed one over its old self, and leaves the board it was given as it was", () => {
    const one = withItem(emptyBoard(), itemWith(1));
    const two = withItem(one, itemWith(2));
    const changed = withItem(two, { ...itemWith(1), owner: "user" });

    expect([itemCount(one), boardItems(two).map((item) => item.id), itemAt(changed, 1)?.owner, itemAt(two, 1)?.owner]).toEqual([
      1,
      [1, 2],
      "user",
      AGENT,
    ]);
  });

  test("reads no item for an id it doesn't hold, or no whole id", () => {
    const board = withItem(emptyBoard(), itemWith(1));

    expect([0, 2, -1, 1.5, Number.NaN, undefined].map((id) => itemAt(board, id))).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  test("keeps the linkers of each target as the item's links change, a target no item links to left out", () => {
    const linked = [itemWith(1), itemWith(2, [{ rel: "blocked-by", to: "item:1" }]), itemWith(3, [{ rel: "blocked-by", to: "item:1" }])].reduce(
      (board, item) => withItem(board, item),
      emptyBoard(),
    );
    const moved = withItem(linked, itemWith(2, [{ rel: "about", to: "github:o/r#1" }]));
    const unlinked = withItem(withItem(moved, itemWith(3)), itemWith(2));

    expect([
      linkersOf(linked, "item:1", "blocked-by"),
      linkersOf(moved, "item:1", "blocked-by"),
      linkersOf(moved, "github:o/r#1", "about"),
      linkersOf(linked, "item:1", "about"),
      unlinked.linkers.size,
    ]).toEqual([[2, 3], [3], [2], [], 0]);
  });

  test("leaves the board as it is for an item whose id is neither one it holds nor the next, so no id is skipped", () => {
    const one = withItem(emptyBoard(), itemWith(1));

    expect([3, 0, -1, 1.5, Number.NaN].map((id) => withItem(one, itemWith(id, [{ rel: "about", to: "github:o/r#1" }])) === one)).toEqual([
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(boardItems(withItem(one, itemWith(2))).map((item) => item.id)).toEqual([1, 2]);
  });
});

describe("the tests' boardOf", () => {
  test("holds the items given, one given again over its old self, and refuses by a throw an item that takes no place, as one out of order", () => {
    expect(boardItems(boardOf([itemWith(1), itemWith(2), { ...itemWith(1), owner: "user" }])).map((item) => [item.id, item.owner])).toEqual([
      [1, "user"],
      [2, AGENT],
    ]);
    expect(() => boardOf([itemWith(1), itemWith(3), itemWith(2)])).toThrow("item 3 takes no place on a board of 1 items");
    expect(() => boardOf([itemWith(0)])).toThrow(RangeError);
  });
});

describe("hasLinkers", () => {
  test("holds where an item links to the target by the relation, and stops holding once the last such link is dropped", () => {
    const linked = withItem(withItem(emptyBoard(), itemWith(1)), itemWith(2, [{ rel: "blocked-by", to: "item:1" }]));
    const dropped = withItem(linked, itemWith(2));

    expect([
      hasLinkers(linked, "item:1", "blocked-by"),
      hasLinkers(linked, "item:1", "about"),
      hasLinkers(linked, "item:2", "blocked-by"),
      hasLinkers(dropped, "item:1", "blocked-by"),
    ]).toEqual([true, false, false, false]);
  });
});

describe("boardStatuses", () => {
  test("gives the board's index of the targets' statuses, empty before any report", () => {
    const board = emptyBoard();

    expect([boardStatuses(board) === board.statuses, boardStatuses(board).size]).toEqual([true, 0]);
  });
});

describe("withAccepted and withRefused", () => {
  test("add an event after the others, and index each accepted one by the item it's on, the items it names, and its turn where it's on none", () => {
    const board = [
      { event: event("raise", AGENT, { in: FIRST }), item: 1, names: [1] },
      { event: event("reassess", "user", { in: FIRST }), names: [1, 1] },
      { event: event("start", AGENT, { item: 1, in: SECOND }), item: 1, names: [1, 2] },
    ].reduce((sofar, accepted) => withAccepted(sofar, accepted), withItem(emptyBoard(), itemWith(1)));
    const refused = withRefused(board, { event: event("shout", AGENT), reason: "verb" });

    expect([
      acceptedCount(board),
      touchesOf(board, 1).map(({ at }) => at),
      namingOf(board, 1).map(({ at }) => at),
      namingOf(board, 2).map(({ at }) => at),
      itemlessIn(board, FIRST).map(({ at }) => at),
      itemlessIn(board, SECOND),
      boardAccepted(board, 2).map(({ event: accepted }) => accepted.in),
      [refusedCount(board), refusedCount(refused)],
      boardRefused(refused).map(({ reason }) => reason),
    ]).toEqual([3, [0, 2], [0, 1, 2], [2], [1], [], [SECOND], [0, 1], ["verb"]]);
  });
});

describe("withActed, hasActed and withoutActed", () => {
  test("mark an item and a target apart from any other pair, whatever the target holds, and take a target's marks off for every item, the others' left", () => {
    const pairs = [
      [1, "github:o/r#1"],
      [11, "github:o/r#1"],
      [1, "1 github:o/r#1"],
      [1, '"],[2,"x'],
    ] as const;
    const marked = pairs.reduce((board, [id, target]) => withActed(board, id, target), emptyBoard());
    const unmarked = withoutActed(marked, "github:o/r#1");
    const asked = (board: typeof marked) => [...pairs, [2, "github:o/r#1"] as const].map(([id, target]) => hasActed(board, id, target));

    expect(asked(emptyBoard())).toEqual([false, false, false, false, false]);
    expect(asked(marked)).toEqual([true, true, true, true, false]);
    expect(asked(unmarked)).toEqual([false, false, true, true, false]);
    expect(withoutActed(unmarked, "github:o/r#1")).toBe(unmarked);
    expect(asked(withActed(marked, 1, "github:o/r#1"))).toEqual(asked(marked));
  });
});

describe("isTurnEnd", () => {
  test("tells a turn's end from an event", () => {
    expect([isTurnEnd({ ended: "a0000001", answered: true }), isTurnEnd(event("reassess", "user"))]).toEqual([true, false]);
  });
});
