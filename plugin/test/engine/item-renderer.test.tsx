import { expect, test } from "claude-code/testing";
import type { On } from "claude-code";

import { fold } from "../../src/items/fold.ts";
import { pressed, withoutEvent, withoutWords } from "../../src/items/draft-references.ts";
import type { Pressed } from "../../src/items/draft-references.ts";
import { SPEC } from "../../src/protocol/spec.ts";
import { askedWith, render, sceneOf } from "../../src/views/render.ts";
import type { Press, RenderSettings } from "../../src/views/render.ts";
import { itemDrawing } from "../../hooks/item-card.tsx";

// The renderer's layout mapped onto the engine's elements, as the hooks
// draw it, mounted in a pane the test's own hook draws: each row a
// press reaches, a control, an option with its ➕ and ➖ lines, and the
// head that opens its item, pressed and read through the engine. The test
// kit loads this file alone, so it gives its own settings: the defaults'
// values, the chosen mark set apart.

const SETTINGS: RenderSettings = {
  controls: {
    note: { emoji: "✏️", label: "Add a note" },
    done: { emoji: "✅", label: "Done" },
    skip: { emoji: "🚫", label: "Skip" },
    start: { emoji: "▶️", label: "Start" },
    withdraw: { emoji: "🗑️", label: "Withdraw" },
    "hand-over": { emoji: "↪️", label: "To agent" },
    reopen: { emoji: "🔁", label: "Reopen" },
  },
  answer: { emoji: "✏️", label: "Answer in words" },
  marks: { chosen: "👉" },
  labels: {
    actors: { user: "you", agent: "agent" },
    relations: { "blocked-by": "blocked by", frees: "frees", supersedes: "supersedes", about: "about" },
    special: { "blocks-agent": "blocks the agent", reassessing: "being reassessed" },
    queued: "queued",
    separators: { label: ": ", list: ", ", word: " " },
  },
};

const COLORS = { code: "permission" };

/** Who drew the rows, for a press: the test's own hooks, which the kit names `test`. */
const DRAWER = "test";

/** The site the test's pane draws in, which opens every row's key. */
const SITE = "card";

/** The words the test's caller writes where a press asks for them. */
const WORDS = "after lunch";

const AGENT = "agent:main";

/** A task of the person's, a question for them with an option that has a pro and a con, and a task of theirs done. */
const BOARD = fold(SPEC.item, [
  { verb: "raise", by: AGENT, in: "t1", args: { kind: "task", owner: "user", summary: "Rotate the deploy token" } },
  {
    verb: "raise",
    by: AGENT,
    in: "t1",
    args: {
      preset: "decision",
      summary: "Which loader to keep",
      response: {
        picks: "one",
        options: [
          { letter: "A", name: "Keep the fast loader", pros: ["faster cold starts"], cons: ["disk use"] },
          { letter: "B", name: "Keep the small loader" },
        ],
      },
    },
  },
  { verb: "raise", by: AGENT, in: "t1", args: { kind: "task", owner: "user", summary: "Pin the toolchain" } },
  { verb: "resolve", by: "user", in: "t1", item: 3, args: { outcome: "done" } },
]);

/**
 * What the test's plugin holds: the draft its presses write, every press,
 * in order, the words it writes where a press asks for them, and each
 * reason the writer gave for writing nothing.
 */
const held: { draft: string; presses: Press[]; words: string; refused: string[] } = {
  draft: "",
  presses: [],
  words: WORDS,
  refused: [],
};

/** A test's start: the draft it begins on, no press yet, the caller's words, and no refusal. */
const begin = (draft: string) => {
  held.draft = draft;
  held.presses = [];
  held.words = WORDS;
  held.refused = [];
};

/**
 * What a press gives the draft, as a caller writes it, against the board
 * the view holds: an event written in, or why the writer wrote nothing;
 * an ask's event with the caller's words in, likewise; each queued entry
 * the press names taken out, its words with it; the words taken off the
 * entry it names, its letters kept; the draft as it is for a press that
 * opens an item.
 */
const written = (draft: string, press: Press): Pressed =>
  "event" in press
    ? pressed(draft, press.event, { board: BOARD })
    : "ask" in press
      ? pressed(draft, askedWith(press.ask, held.words), { board: BOARD })
      : "unqueue" in press
        ? { draft: press.unqueue.reduce((sofar, entry) => withoutEvent(sofar, entry, { board: BOARD }), draft) }
        : "unsay" in press
          ? { draft: withoutWords(draft, press.unsay, { board: BOARD }) }
          : { draft };

const PLUGIN = "coding-agent-kanban-turns";
const REQUEST = "item-renderer";
const PANE = {
  plugin: PLUGIN,
  surface: "terminal",
  component: "Pane",
  requestId: REQUEST,
  props: {
    title: "Items",
    isFocused: false,
    bodyColumns: 100,
    placement: "dock",
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const;

/**
 * The test's own pane, beneath the plugin's, which draws only its own: the
 * items as cards, by the hooks' mapping of the renderer's layout, keeping
 * each press and writing the draft as a caller would. An inline plugin is
 * loaded from its source alone, so the drawing is the test's, which can
 * import.
 */
const drawsItems = (on: On) =>
  on("ui.render", { component: "Pane", requestId: REQUEST }, ($, e) => {
    const elements = $.ui.resolve(e);
    const { Box } = elements;
    const scene = sceneOf({ site: SITE, model: SPEC.item, board: BOARD, draft: held.draft, settings: SETTINGS });
    const onPress = (press: Press) => {
      const result = written(held.draft, press);

      held.presses.push(press);
      held.draft = "draft" in result ? result.draft : held.draft;
      held.refused.push(...("refused" in result ? [result.refused] : []));
    };

    return (
      <Box flexDirection="column">
        {BOARD.items.map((item) => itemDrawing(elements, COLORS, render(item, "card", scene), onPress))}
      </Box>
    );
  });

type Found = Readonly<{ type: string; key: string | undefined; text: string; props: Record<string, unknown>; children: unknown[] }>;

/** The elements an element's children hold, depth first. */
const within = (found: Found): readonly Found[] =>
  found.children.flatMap((child) =>
    typeof child === "object" && child !== null && "type" in child ? [child as Found, ...within(child as Found)] : [],
  );

/** A row's key, in the test's site. */
const keyOf = (part: string): string => `${SITE}.${part}`;

test("a press on a card's control gives the control's event, and nothing else", async ($, on) => {
  drawsItems(on);
  begin("");
  const ui = await $.ui.mount(PANE);

  await ui.press({ key: keyOf("item-1.done"), plugin: DRAWER });
  expect(held.presses).toEqual([{ event: { verb: "resolve", item: 1, by: "user", args: { outcome: "done" } } }]);
  await ui.unmount();
});

test("a press on an option gives its answer, and once the draft holds it the option opens on the chosen mark", async ($, on) => {
  drawsItems(on);
  begin("");
  const ui = await $.ui.mount(PANE);

  expect((await ui.find({ type: "Button", key: keyOf("item-2.B") }))?.text).toMatch(/^🔘 B Keep the small loader/);
  await ui.press({ key: keyOf("item-2.B"), plugin: DRAWER });
  expect(held.presses).toEqual([
    { event: { verb: "resolve", item: 2, by: "user", args: { outcome: "answered", payload: { letters: ["B"] } } } },
  ]);
  await ui.redraw();
  expect((await ui.find({ type: "Button", key: keyOf("item-2.B") }))?.text).toMatch(/^👉 B Keep the small loader/);
  expect((await ui.find({ type: "Button", key: keyOf("item-2.A") }))?.text).toMatch(/^🔘 A Keep the fast loader/);
  await ui.unmount();
});

test("a second press on the option the draft picks takes the pick back, and the draft is empty again", async ($, on) => {
  drawsItems(on);
  begin("");
  const ui = await $.ui.mount(PANE);

  await ui.press({ key: keyOf("item-2.B"), plugin: DRAWER });
  await ui.redraw();
  await ui.press({ key: keyOf("item-2.B"), plugin: DRAWER });
  await ui.redraw();
  expect(held.presses.at(-1)).toEqual({
    unqueue: [{ verb: "resolve", item: 2, by: "user", args: { outcome: "answered", payload: { letters: ["B"] } } }],
  });
  expect(held.draft.trim()).toBe("");
  expect((await ui.find({ type: "Button", key: keyOf("item-2.B") }))?.text).toMatch(/^🔘 B Keep the small loader/);
  await ui.unmount();
});

test("on a draft that answers in words, a press on an option keeps the words, and a second press takes the pick back with them", async ($, on) => {
  drawsItems(on);
  begin("2: fine");
  const ui = await $.ui.mount(PANE);

  await ui.press({ key: keyOf("item-2.B"), plugin: DRAWER });
  expect(held.draft.trim()).toBe("2.B: fine");
  await ui.redraw();
  expect((await ui.find({ type: "Button", key: keyOf("item-2.B") }))?.text).toMatch(/^👉 B Keep the small loader/);
  await ui.press({ key: keyOf("item-2.B"), plugin: DRAWER });
  expect(held.presses.at(-1)).toEqual({
    unqueue: [
      {
        verb: "resolve",
        item: 2,
        by: "user",
        args: { outcome: "answered", payload: { letters: ["B"], words: "fine" } },
      },
    ],
  });
  await ui.redraw();
  expect((await ui.find({ type: "Button", key: keyOf("item-2.B") }))?.text).toMatch(/^🔘 B Keep the small loader/);
  expect(held.draft.trim()).toBe("");
  await ui.unmount();
});

test("on a draft that picks an option with words, a press on the answer in words takes the words off and keeps the pick", async ($, on) => {
  drawsItems(on);
  begin("2.B: fine");
  const ui = await $.ui.mount(PANE);

  expect((await ui.find({ type: "Button", key: keyOf("item-2.words") }))?.text).toMatch(/^👉 Answer in words/);
  await ui.press({ key: keyOf("item-2.words"), plugin: DRAWER });
  expect(held.presses).toEqual([
    {
      unsay: {
        verb: "resolve",
        item: 2,
        by: "user",
        args: { outcome: "answered", payload: { letters: ["B"], words: "fine" } },
      },
    },
  ]);
  expect(held.draft.trim()).toBe("2.B");
  await ui.redraw();
  expect((await ui.find({ type: "Button", key: keyOf("item-2.B") }))?.text).toMatch(/^👉 B Keep the small loader/);
  expect((await ui.find({ type: "Button", key: keyOf("item-2.words") }))?.text).toMatch(/^✏️ Answer in words/);
  await ui.unmount();
});

test("words that are a pick, written through the answer in words, reach the caller refused with the writer's reason, the ask saying it takes a payload", async ($, on) => {
  drawsItems(on);
  begin("");
  held.words = "B";
  const ui = await $.ui.mount(PANE);

  await ui.press({ key: keyOf("item-2.words"), plugin: DRAWER });
  expect(held.presses).toEqual([
    {
      ask: {
        event: { verb: "resolve", item: 2, by: "user", args: { outcome: "answered" } },
        arg: "payload",
        takes: "payload",
      },
    },
  ]);
  expect(held.refused).toEqual(["unstated"]);
  expect(held.draft).toBe("");
  await ui.unmount();
});

test("a press on the note's row or the answer in words hands the caller an ask, which the caller's words complete into the draft", async ($, on) => {
  drawsItems(on);
  begin("");
  const ui = await $.ui.mount(PANE);

  await ui.press({ key: keyOf("item-1.note"), plugin: DRAWER });
  await ui.press({ key: keyOf("item-2.words"), plugin: DRAWER });
  expect(held.presses).toEqual([
    { ask: { event: { verb: "note", item: 1, by: "user" }, arg: "words", takes: "words" } },
    {
      ask: {
        event: { verb: "resolve", item: 2, by: "user", args: { outcome: "answered" } },
        arg: "payload",
        takes: "payload",
      },
    },
  ]);
  expect(held.draft.split("\n").filter((line) => line !== "")).toEqual([`1: ${WORDS}`, `2: ${WORDS}`]);
  await ui.redraw();
  expect((await ui.find({ type: "Button", key: keyOf("item-1.note") }))?.text).toMatch(/^👉 Add a note/);
  expect((await ui.find({ type: "Button", key: keyOf("item-2.words") }))?.text).toMatch(/^👉 Answer in words/);
  await ui.unmount();
});

test("a row's lead, its emoji or mark and its letter, is inside the one button its text is, under one hover and at one focus stop, for a control, an option and a row that opens its item", async ($, on) => {
  drawsItems(on);
  begin("");
  const ui = await $.ui.mount(PANE);
  const rows = [
    { key: keyOf("item-1.done"), lead: "✅", text: "Done" },
    { key: keyOf("item-2.A"), lead: "🔘 A", text: "Keep the fast loader" },
    { key: keyOf("item-1"), lead: "○ ☐ #1", text: "Rotate the deploy token" },
  ];

  for (const row of rows) {
    const buttons = (await ui.findAll({ type: "Button" })).filter((found) => found.key === row.key);
    const [button] = buttons;

    expect(buttons.length).toBe(1);
    expect(button?.text.startsWith(`${row.lead} ${row.text}`)).toBe(true);
    // The lead is the button's first child, a Text of its own, inside the one press.
    expect(button?.children[0]).toMatchObject({ type: "Text", children: [`${row.lead} `] });
    // The row is the one button the pointer inverts and the focus stops on:
    // nothing in it is a press, or a focus stop, of its own.
    expect(within(button as Found).filter((each) => ["Button", "Input", "Select"].includes(each.type))).toEqual([]);
  }

  // A press anywhere on the row, its lead among it, is the press on its text.
  await ui.press({ key: keyOf("item-2.A"), plugin: DRAWER });
  await ui.press({ key: keyOf("item-1"), plugin: DRAWER });
  expect(held.presses).toEqual([
    { event: { verb: "resolve", item: 2, by: "user", args: { outcome: "answered", payload: { letters: ["A"] } } } },
    { open: 1 },
  ]);
  await ui.unmount();
});

test("an option's ➕ and ➖ lines are part of its row's one target", async ($, on) => {
  drawsItems(on);
  begin("");
  const ui = await $.ui.mount(PANE);
  const option = await ui.find({ type: "Button", key: keyOf("item-2.A") });

  expect(option?.text).toContain("➕ faster cold starts");
  expect(option?.text).toContain("➖ disk use");
  expect((await ui.findAll({ type: "Button", text: /faster cold starts/ })).map((found) => found.key)).toEqual([keyOf("item-2.A")]);
  await ui.unmount();
});

test("a closed item's head is dim, and its control, which still takes a press, is not", async ($, on) => {
  drawsItems(on);
  begin("");
  const ui = await $.ui.mount(PANE);

  expect((await ui.find({ type: "Button", key: keyOf("item-3") }))?.props["dimColor"]).toBe(true);
  expect((await ui.find({ type: "Button", key: keyOf("item-3.reopen") }))?.props["dimColor"]).toBe(false);
  expect((await ui.find({ type: "Button", key: keyOf("item-1") }))?.props["dimColor"]).toBe(false);
  await ui.unmount();
});
