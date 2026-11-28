// The reference grammar over the fixture item model, whose every name is
// another and to which a control is added here: each control is read by
// its word, and the answer by the model's own outcome, with no code
// changed.

import { describe, test } from "node:test";
import { expect } from "expect";

import { withEventIn } from "../../../src/items/draft-references.ts";
import { GRAMMAR } from "../../../src/protocol/reference-grammar.ts";
import { eventsIn } from "../../../src/protocol/references.ts";
import type { ItemShape } from "../../../types/index.d.ts";
import { RENAMED_ITEM } from "../../fixtures/item-spec.ts";

/** The fixture model with a control added: `hold on`, which fires its `hold`. */
const MODEL: ItemShape = {
  ...RENAMED_ITEM,
  controls: { ...RENAMED_ITEM.controls, "hold-on": { event: "hold", word: "hold on" } },
};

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
    const event = { verb: "hold", item: 3, by: "human" };

    expect(withEventIn(MODEL, GRAMMAR, "", event, { kind: "chore" })).toBe("3 hold on\n");
    expect(read(withEventIn(MODEL, GRAMMAR, "", event, { kind: "chore" }))).toEqual([event]);
    expect(withEventIn(MODEL, GRAMMAR, "", { verb: "remark", item: 1, by: "human", args: { words: "rotated" } }, { kind: "chore" })).toBe(
      "1: rotated\n",
    );
  });
});
