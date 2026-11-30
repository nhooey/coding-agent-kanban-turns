// The renderer on the fixture item model with other names, and a kind
// (`alarm`), a state (`waiting`) and a control (`ring`) added: each is
// drawn in the one shape, its marks from the model and its rows from the
// model's controls and its settings, with no code changed.

import { describe, test } from "node:test";
import { expect } from "expect";

import { itemAt } from "../../../src/items/board.ts";
import { fold } from "../../../src/items/fold.ts";
import { itemText } from "../../../src/views/render-text.ts";
import { sceneOf } from "../../../src/views/render.ts";
import type { RenderView } from "../../../src/views/render.ts";
import type { EventOf, ItemShape, Json } from "../../../types/index.d.ts";
import { RENAMED_ITEM } from "../../fixtures/item-spec.ts";
import { RENAMED_SETTINGS } from "../../fixtures/render.ts";

const MODEL: ItemShape = RENAMED_ITEM;
const BOT = "bot:main";

/** An event of the fixture model, in its one turn. */
const event = (verb: string, by: string, more: Readonly<{ item?: number; args?: Readonly<Record<string, Json>> }> = {}): EventOf<ItemShape> => ({
  verb,
  by,
  in: "t1",
  ...more,
});

const LOG = [
  event("file", BOT, { args: { kind: "alarm", owner: "human", summary: "Wake the build" } }),
  event("file", BOT, { args: { kind: "chore", owner: BOT, summary: "Tidy the cache" } }),
  event("begin", BOT, { item: 2 }),
  event("park", BOT, { item: 2 }),
  event("file", BOT, {
    args: {
      template: "choice",
      summary: "Which cache",
      response: { picks: "one", options: [{ letter: "A", name: "Disk" }, { letter: "B", name: "Memory" }] },
    },
  }),
];

const VIEW: RenderView<ItemShape> = {
  site: "test",
  model: MODEL,
  board: fold(MODEL, LOG),
  draft: "",
  settings: RENAMED_SETTINGS,
};

/** Item `id` drawn at every density, as text. */
const drawn = (id: number, view: RenderView<ItemShape> = VIEW): readonly string[] => {
  const item = itemAt(view.board, id);
  const scene = sceneOf(view);

  return item === undefined ? [] : (["chip", "line", "card"] as const).map((density) => itemText(item, density, scene));
};

describe("the fixture model with other names", () => {
  test("draws the added kind with its glyph, and its added control among the rows the person may fire", () => {
    expect(drawn(1)).toEqual([
      "○ ⏰ №1 Wake the build",
      "○ ⏰ №1 Wake the build · me",
      ["○ ⏰ №1 Wake the build · me", "    🔔 Ring", "    🤖 To bot", "    💬 Remark"].join("\n"),
    ]);
  });

  test("draws the added state with its mark", () => {
    expect(drawn(2)).toEqual([
      "◌ ▢ №2 Tidy the cache",
      "◌ ▢ №2 Tidy the cache · bot",
      ["◌ ▢ №2 Tidy the cache · bot", "    ✔️ Complete", "    ✖️ Drop", "    🤖 To bot", "    💬 Remark"].join("\n"),
    ]);
  });

  test("draws a preset's question with its preset's glyph and its options, then its answer in words and its controls", () => {
    expect(drawn(3)[2]).toBe(
      [
        "○ 🤔 №3 Which cache · me",
        "    🔘 A Disk",
        "    🔘 B Memory",
        "    💭 Reply in words",
        "    ↩️ Retract",
        "    🤖 To bot",
      ].join("\n"),
    );
  });

  test("marks what the draft queues by the model's own words, with the settings' own words and separators", () => {
    expect(drawn(1, { ...VIEW, draft: "1 ring" })[2]).toBe(
      ["● ⏰ №1 Wake the build · me · on hold — ring", "    🔔 Ring", "    🤖 To bot", "    💬 Remark"].join("\n"),
    );
    expect(drawn(3, { ...VIEW, draft: "3.B" })[1]).toBe("● 🤔 №3 Which cache · me · on hold — B");
    expect(drawn(3, { ...VIEW, draft: "3.B" })[2]?.split("\n")[2]).toBe(`    ${RENAMED_SETTINGS.marks.chosen} B Memory`);
  });

  test("names a link whose target's status unblocks the item with a warning by the model's released name, its label and its warning mark from the settings", () => {
    const log = [event("file", BOT, { args: { kind: "chore", owner: "human", summary: "Ship it", links: [{ rel: "waits-on", to: "job:x" }] } })];
    const view = (status: string): RenderView<ItemShape> => ({ ...VIEW, board: fold(MODEL, log), statuses: new Map([["job:x", status]]) });

    expect(drawn(1, view("going"))[1]).toBe("○ ▢ №1 Ship it · me · waits on job:x (going)");
    expect(drawn(1, view("crashed"))[1]).toBe("○ ▢ №1 Ship it · me · past job:x (crashed) 🚨");
    expect(drawn(1, view("finished"))[1]).toBe("○ ▢ №1 Ship it · me");
  });
});
