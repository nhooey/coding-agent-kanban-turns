// The reference grammar over the fixture item model, whose every name is
// another and to which controls are added here: each control is read by
// its word, and the answer by the model's own outcome, and the writer
// writes them against a board of the model, with no code changed.

import { describe, test } from "node:test";
import { expect } from "expect";

import { withEventIn } from "../../../src/items/draft-references.ts";
import { fold } from "../../../src/items/fold.ts";
import { GRAMMAR } from "../../../src/protocol/reference-grammar.ts";
import { eventsIn } from "../../../src/protocol/references.ts";
import type { EventOf, ItemShape } from "../../../types/index.d.ts";
import { TURNS } from "../../fixtures/events.ts";
import { RENAMED_ITEM } from "../../fixtures/item-spec.ts";

/** The fixture model with controls added: `hold on`, which fires its `hold`, and `take on`, which hands an item to its person. */
const MODEL: ItemShape = {
  ...RENAMED_ITEM,
  controls: {
    ...RENAMED_ITEM.controls,
    "hold-on": { event: "hold", word: "hold on" },
    "take-on": { event: "hand", args: { owner: "human" }, word: "take on" },
  },
};

/** A board of the fixture model: chores 1 to 3, the bot's. */
const BOARD = fold(
  MODEL,
  Array.from({ length: 3 }, (): EventOf<ItemShape> => ({ verb: "file", by: "bot:main", in: TURNS[0], args: { kind: "chore", owner: "bot:main", summary: "Rotate the key" } })),
);

const read = (text: string) => eventsIn(MODEL, GRAMMAR, text).map((candidate) => candidate.entry);

describe("the fixture model's references", () => {
  test("a control added to the model is read by its word", () => {
    expect(read("3 hold on")).toEqual([{ verb: "hold", item: 3, by: "human" }]);
  });

  test("each control is read by its own word, as the model's person", () => {
    expect(read("1 complete, 2 drop\n4 to bot\n5 revive")).toEqual([
      { verb: "settle", item: 1, by: "human", args: { outcome: "completed" } },
      { verb: "settle", item: 2, by: "human", args: { outcome: "abandoned" } },
      { verb: "hand", item: 4, by: "human", args: { owner: "bot" } },
      { verb: "revive", item: 5, by: "human" },
    ]);
  });

  test("letters answer by the model's outcome of an answer, and words alone are the model's person's words", () => {
    expect(read("2.{A,B}")).toEqual([
      { verb: "settle", item: 2, by: "human", args: { outcome: "replied", payload: { letters: ["A", "B"] } } },
    ]);
    expect(read("2: north")).toEqual([{ item: 2, by: "human", words: "north" }]);
  });

  test("the spec's own words are no control of the fixture model", () => {
    expect(read("1 done\n2 to agent")).toEqual([]);
  });

  test("withEventIn writes what eventsIn reads back, and a remark on a chore as the words alone", () => {
    const event = { verb: "hand", item: 3, by: "human", args: { owner: "human" } };

    expect(withEventIn(MODEL, GRAMMAR, "", event, { board: BOARD })).toBe("3 take on\n");
    expect(read(withEventIn(MODEL, GRAMMAR, "", event, { board: BOARD }))).toEqual([event]);
    expect(withEventIn(MODEL, GRAMMAR, "", { verb: "remark", item: 1, by: "human", args: { words: "rotated" } }, { board: BOARD })).toBe(
      "1: rotated\n",
    );
  });

  test("withEventIn writes nothing the fold refuses on the board, as the person's hold, which only the bot may fire", () => {
    expect(withEventIn(MODEL, GRAMMAR, "", { verb: "hold", item: 3, by: "human" }, { board: BOARD })).toBe("");
  });
});
