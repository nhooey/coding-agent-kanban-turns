// The fixture item model, every name in it other than the spec's and a kind
// and a state added, folds a log written in its own names, with no code
// changed: the fold reads every name from the model it's given.

import { describe, test } from "node:test";
import { expect } from "expect";

import { derived } from "../../../src/items/derived.ts";
import { fold } from "../../../src/items/fold.ts";
import { boardItems, boardRefused } from "../../../src/items/board.ts";
import type { Entry } from "../../../src/items/board.ts";
import { headOf } from "../../../src/items/links.ts";
import type { EventOf, ItemShape, Json } from "../../../types/index.d.ts";
import { RENAMED_ITEM } from "../../fixtures/item-spec.ts";
import { TURNS } from "../../fixtures/events.ts";

const MODEL: ItemShape = RENAMED_ITEM;
const BOT = "bot:main";
const [FIRST, SECOND] = TURNS;

const named = (
  verb: string,
  by: string,
  fields: Readonly<{ item?: number; in?: string; args?: Readonly<Record<string, Json>> }> = {},
): EventOf<ItemShape> => ({ verb, by, in: FIRST, ...fields });

const options = {
  picks: "one",
  options: [
    { letter: "A", name: "North" },
    { letter: "B", name: "South" },
  ],
};

const LOG: readonly Entry<ItemShape>[] = [
  named("file", BOT, { args: { kind: "chore", owner: "human", summary: "Rotate the key" } }),
  named("file", BOT, { args: { template: "choice", summary: "Which way", response: options } }),
  named("file", BOT, { args: { kind: "alarm", owner: BOT, summary: "Wake at nine", unblocks: [1] } }),
  named("begin", BOT, { item: 3 }),
  named("begin", "human", { item: 1 }),
  named("park", "human", { item: 1 }),
  named("settle", BOT, { item: 1, args: { outcome: "completed", proof: "bash-output-1" } }),
  named("file", BOT, { args: { template: "choice", summary: "Which way now", response: options, replaces: [2] } }),
  named("settle", "human", { item: 2, in: SECOND, args: { outcome: "replied", payload: { letters: ["B"] } } }),
  named("rethink", "human", { in: SECOND }),
  { ended: SECOND, answered: true },
];

describe("the fixture model with other names", () => {
  test("folds a log in its own names to the items it gives", () => {
    const board = fold(MODEL, LOG);

    expect(boardItems(board).map((item) => [item.id, item.kind, item.state, item.resolution?.outcome])).toEqual([
      [1, "chore", "finished", "completed"],
      [2, "query", "finished", "replaced"],
      [3, "alarm", "finished", "retracted"],
      [4, "query", "finished", "replied"],
    ]);
    expect(boardItems(board)[0]?.links).toEqual([{ rel: "waits-on", to: "item:3" }]);
    expect(boardItems(board)[1]?.resolution?.payload).toBe(4);
    expect(boardItems(board)[3]?.resolution).toEqual({
      outcome: "replied",
      payload: { letters: ["B"] },
      by: "human",
      in: SECOND,
    });
    expect(boardRefused(board).map(({ event, reason }) => ["verb" in event ? event.verb : undefined, reason])).toEqual([
      ["begin", "state"],
      ["park", "condition"],
    ]);
  });

  test("gives an item its preset's defaults by its own preset field, and its preset's requires", () => {
    const board = fold(MODEL, LOG);

    expect(boardItems(board)[1]).toMatchObject({ template: "choice", owner: "human" });
    expect(
      boardRefused(fold(MODEL, [named("file", BOT, { args: { template: "check", summary: "Look it over" } })])).map(
        (refusal) => refusal.reason,
      ),
    ).toEqual(["payload"]);
  });

  test("follows its own superseding relation to an item's head", () => {
    expect(headOf(MODEL, fold(MODEL, LOG), 2)).toBe(4);
  });

  test("derives its own fields by its own names", () => {
    const board = fold(MODEL, LOG.slice(0, 3));

    expect(derived(MODEL, board, 1, {})).toMatchObject({ blocked: true, ready: false });
    expect(derived(MODEL, board, 3, {})).toMatchObject({ blocked: false, ready: true });
  });
});
