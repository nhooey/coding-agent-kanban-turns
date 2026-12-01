import { expect, test } from "claude-code/testing";

import { boardItems } from "../../src/items/board.ts";
import { fold } from "../../src/items/fold.ts";
import { SPEC } from "../../src/protocol/spec.ts";
import { render, sceneOf } from "../../src/views/render.ts";
import type { RenderSettings } from "../../src/views/render.ts";
import { itemDrawing } from "../../hooks/item-card.tsx";

// A task's card, drawn through the engine as the hooks draw it, blocked by
// shells whose statuses the view knows: one still running, one failed and
// one killed, which unblock it with a warning, and one completed, which
// unblocks it without. Read back from the drawing, its line names the
// running one by the blocking label, the failed and the killed ones by the
// released label with the warning mark as the settings give it, and the
// completed one not at all. The test kit loads this file alone, so it
// gives its own settings: the defaults' values.

const WARNS = "\u{2757}";

const SETTINGS: RenderSettings = {
  controls: {
    done: { emoji: "✅", label: "Done" },
    skip: { emoji: "🚫", label: "Skip" },
  },
  answer: { emoji: "💬", label: "Answer in words" },
  marks: { chosen: "✅", warns: WARNS },
  labels: {
    actors: { user: "you", agent: "agent" },
    relations: { "blocked-by": "blocked by", frees: "frees", supersedes: "supersedes", about: "about", after: "after" },
    special: { "blocks-agent": "blocks the agent", reassessing: "being reassessed" },
    queued: "queued",
    refused: "refused",
    refusals: {},
    separators: { label: ": ", list: ", ", word: " " },
  },
};

const STATUSES = new Map([
  ["shell:b1", "running"],
  ["shell:b2", "failed"],
  ["shell:b3", "killed"],
  ["shell:b4", "completed"],
]);

const BOARD = fold(SPEC.item, [
  {
    verb: "raise",
    by: "agent:main",
    in: "t1",
    args: {
      kind: "task",
      owner: "user",
      summary: "Ship the release",
      links: [...STATUSES.keys()].map((to) => ({ rel: "blocked-by", to })),
    },
  },
]);

const REQUEST = "item-renderer-released";
const PANE = {
  plugin: "coding-agent-kanban-turns",
  surface: "terminal",
  component: "Pane",
  requestId: REQUEST,
  props: {
    title: "Items",
    isFocused: false,
    bodyColumns: 160,
    placement: "dock",
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const;

test("a card names a blocker still running by the blocking label, one whose status unblocks it with a warning by the released label and the warning mark, and one that unblocks it without not at all", async ($, on) => {
  on("ui.render", { component: "Pane", requestId: REQUEST }, ($, e) => {
    const elements = $.ui.resolve(e);
    const { Box } = elements;
    const scene = sceneOf({ site: "card", model: SPEC.item, board: BOARD, draft: "", settings: SETTINGS, statuses: STATUSES });

    return (
      <Box key="cards" flexDirection="column">
        {boardItems(BOARD).map((item) => itemDrawing(elements, { code: "permission" }, render(item, "card", scene), () => undefined))}
      </Box>
    );
  });
  const ui = await $.ui.mount(PANE);
  const text = (await ui.find({ key: "cards" }))?.text ?? "";

  expect(text).toContain(
    `Ship the release · you · blocked by shell:b1 (running) · after shell:b2 (failed) ${WARNS}, shell:b3 (killed) ${WARNS}`,
  );
  expect(text).not.toContain("shell:b4");
  await ui.unmount();
});
