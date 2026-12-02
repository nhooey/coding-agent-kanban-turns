import { expect, test } from "claude-code/testing";
import type { Engine } from "claude-code/testing";
import type { On } from "claude-code";

import { boardItems } from "../../src/items/board.ts";
import { fold } from "../../src/items/fold.ts";
import { pressed, withoutAnswerWords, withoutEvent, withoutLetter } from "../../src/items/draft-references.ts";
import type { Kept, TakenBack } from "../../src/items/draft-references.ts";
import type { PersonEntry } from "../../src/protocol/references.ts";
import type { ItemShape } from "../../types/index.d.ts";
import { SPEC } from "../../src/protocol/spec.ts";
import { escaped } from "../../src/text/patterns.ts";
import { askedWith, render, sceneOf } from "../../src/views/render.ts";
import type { Press, RenderSettings, Target } from "../../src/views/render.ts";
import { itemDrawing } from "../../hooks/item-card.tsx";

// The renderer's layout mapped onto the engine's elements, as the hooks
// draw it, mounted in a pane the test's own hook draws: each row a
// press reaches, a control, an option with its ➕ and ➖ lines, and the
// head that opens its item, pressed and read through the engine. The test
// kit loads this file alone, so it gives its own settings: the defaults'
// values, the chosen mark set apart.

const SETTINGS: RenderSettings = {
  controls: {
    note: { emoji: "💬", label: "Add a note" },
    done: { emoji: "✅", label: "Done" },
    skip: { emoji: "🚫", label: "Skip" },
    start: { emoji: "🚀", label: "Start" },
    withdraw: { emoji: "🧹", label: "Withdraw" },
    "hand-over": { emoji: "🔀", label: "To agent" },
    reopen: { emoji: "🔁", label: "Reopen" },
  },
  answer: { emoji: "💬", label: "Answer in words" },
  marks: { chosen: "👉", warns: "❗" },
  labels: {
    actors: { user: "you", agent: "agent" },
    relations: { "blocked-by": "blocked by", frees: "frees", supersedes: "supersedes", about: "about", after: "after" },
    special: { "blocks-agent": "blocks the agent", reassessing: "being reassessed" },
    queued: "queued",
    refused: "refused",
    refusals: {
      verb: "no such action",
      item: "no such item",
      state: "not in this state",
      role: "not yours to do",
      condition: "a condition is unmet",
      outcome: "no such outcome",
      payload: "not in the right shape",
      option: "no such option",
      edited: "edited since",
      picks: "too many picks",
      cycle: "would close a cycle",
      superseded: "replaced by a question that takes other answers",
      unwatched: "owned outside the session, with no link a report watches",
    },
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
  {
    verb: "raise",
    by: AGENT,
    in: "t1",
    args: {
      preset: "decision",
      summary: "Which caches to clear",
      response: {
        picks: "any",
        options: [
          { letter: "A", name: "The build cache" },
          { letter: "B", name: "The test cache" },
          { letter: "C", name: "The package cache" },
        ],
      },
    },
  },
]);

/** A question of the person's, and a second with its options that supersedes it, its head. */
const SUPERSEDED = fold(SPEC.item, [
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
          { letter: "A", name: "Keep the fast loader" },
          { letter: "B", name: "Keep the small loader" },
        ],
      },
    },
  },
  {
    verb: "raise",
    by: AGENT,
    in: "t1",
    args: {
      preset: "decision",
      summary: "Which loader to keep, now both are built",
      response: {
        picks: "one",
        options: [
          { letter: "A", name: "Keep the fast loader" },
          { letter: "B", name: "Keep the small loader" },
        ],
      },
      supersedes: [1],
    },
  },
]);

/**
 * What the test's plugin holds: the draft its presses write, every press,
 * in order, the words it writes where a press asks for them, each reason
 * the writer gave for writing nothing, and each answer it kept.
 */
const held: { draft: string; presses: Press[]; words: string; refused: string[]; kept: KeptBack[] } = {
  draft: "",
  presses: [],
  words: WORDS,
  refused: [],
  kept: [],
};

/** A test's start: the draft it begins on, no press yet, the caller's words, and no refusal or answer kept. */
const begin = (draft: string) => {
  held.draft = draft;
  held.presses = [];
  held.words = WORDS;
  held.refused = [];
  held.kept = [];
};

/** What stayed in the draft after a take-back: an entry a control's or a note's row stands for, or an answer the writer names kept, by its row and its text. */
type Stayed = PersonEntry<ItemShape> | Kept;

/**
 * A take-back that fell short: the pressed row, by its key, still chosen
 * once the draft after is read, and what stayed there.
 */
type KeptBack = Readonly<{ key: string; stays: readonly Stayed[] }>;

/** What the writer gives a caller for a press: the draft, with what it kept, or why it wrote nothing. */
type Written = Readonly<{ draft: string; kept: readonly KeptBack[] } | { refused: string }>;

/** The card row with `key` as the renderer draws it on `draft`, of any item on the board; none where no card has it. */
const rowOn = (model: ItemShape, draft: string, key: string) => {
  const scene = sceneOf<ItemShape>({ site: SITE, model, board: BOARD, draft, settings: SETTINGS });

  return boardItems(BOARD).flatMap((item) => render(item, "card", scene).controls).find((target) => target.key === key);
};

/**
 * The draft after a take-back of any kind, and the pressed row named kept
 * exactly where the renderer still draws it chosen on that draft, which is
 * the fold's reading of the references left; `stays` says which stayed.
 */
const keptAfter = (model: ItemShape, key: string, draft: string, stays: (row: Target) => readonly Stayed[]): Written =>
  ((row) => ({ draft, kept: row?.chosen === true ? [{ key, stays: stays(row) }] : [] }))(rowOn(model, draft, key));

/**
 * What a press on the row with `key` gives the draft, as a caller writes
 * it, against the board the view holds: an event written in, or why the
 * writer wrote nothing; an ask's event with the caller's words in,
 * likewise; and for a take-back, the draft after it, the row named kept
 * where it's still chosen there: each queued entry the press names taken
 * out, its words with it, what stayed the entries the row stands for
 * after; the letter taken back off every answer of the item, or the
 * words, what stayed the answers the writer names kept; the draft as it
 * is for a press that opens an item.
 */
const written = (model: ItemShape, draft: string, press: Press, key: string): Written => {
  const writing = { board: BOARD };
  const said = (result: ReturnType<typeof pressed>): Written => ("draft" in result ? { ...result, kept: [] } : result);
  const answers = (taken: TakenBack): Written => keptAfter(model, key, taken.draft, () => taken.kept);
  const letter = "unpick" in press ? withoutLetter(draft, press.unpick.item, press.unpick.letter, writing) : undefined;

  return "event" in press
    ? said(pressed(draft, press.event, writing))
    : "ask" in press
      ? said(pressed(draft, askedWith(press.ask, held.words), writing))
      : "unqueue" in press
        ? keptAfter(
            model,
            key,
            press.unqueue.reduce((sofar, entry) => withoutEvent(sofar, entry, writing).draft, draft),
            (row) => ("unqueue" in row.press ? row.press.unqueue : []),
          )
        : letter !== undefined
          ? "draft" in letter
            ? answers(letter)
            : letter
          : "unsay" in press
            ? answers(withoutAnswerWords(draft, press.unsay.item, writing))
            : { draft, kept: [] };
};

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
 * items of `board`, the test's board unless it says otherwise, as cards,
 * by the hooks' mapping of the renderer's layout, keeping each press and
 * writing the draft as a caller would. An inline plugin is loaded from its
 * source alone, so the drawing is the test's, which can import.
 */
const drawsItems = (on: On, model: ItemShape = SPEC.item, settings: RenderSettings = SETTINGS, board = BOARD) =>
  on("ui.render", { component: "Pane", requestId: REQUEST }, ($, e) => {
    const elements = $.ui.resolve(e);
    const { Box } = elements;
    const scene = sceneOf<ItemShape>({ site: SITE, model, board, draft: held.draft, settings });
    const onPress = (press: Press, key: string) => {
      const result = written(model, held.draft, press, key);

      held.presses.push(press);
      held.draft = "draft" in result ? result.draft : held.draft;
      held.refused.push(...("refused" in result ? [result.refused] : []));
      held.kept.push(...("kept" in result ? result.kept : []));
    };

    return (
      <Box flexDirection="column">
        {boardItems(board).map((item) => itemDrawing(elements, COLORS, render(item, "card", scene), onPress))}
      </Box>
    );
  });

type Found = Readonly<{ type: string; key: string | undefined; text: string; props: Record<string, unknown>; children: unknown[] }>;

/** The elements an element's children hold, depth first. */
const within = (found: Found): readonly Found[] =>
  found.children.flatMap((child) =>
    typeof child === "object" && child !== null && "type" in child ? [child as Found, ...within(child as Found)] : [],
  );

/** A row's key, in the test's site: an item's head, `item-1`, or a row of its card, by its role and its name, `item-2.option.B`. */
const keyOf = (part: string): string => `${SITE}.${part}`;

/** A Text a row's Button holds: its words, and whether it's underlined. */
type Part = Readonly<{ text: string; underline: boolean }>;

/** A row as drawn: its text, its Texts' underlines, what they cover, whether they reach its first line's end, and how many unbroken runs they make. */
type Drawn = Readonly<{
  text: string;
  parts: readonly Part[];
  underlined: string;
  anyUnderlined: boolean;
  underlinedToEnd: boolean;
  underlineRuns: number;
}>;

/**
 * A row's Button as drawn: its text; each Text it holds, in order, with
 * its underline, `parts`; what the underline covers, `underlined`: its
 * first line with every part not underlined blanked, its trailing blanks
 * dropped, so a row underlined from its first mark or word through its
 * text reads as its first line; whether any part is underlined; whether
 * the underline reaches the last word of its first line, its text's end;
 * and how many unbroken runs of underlined parts it holds.
 */
const drawnRow = (found: Found | undefined): Drawn => {
  const parts = (found?.children ?? [])
    .filter((child): child is Found => typeof child === "object" && child !== null && "type" in child)
    .map((child) => ({ text: child.children.map(String).join(""), underline: (child.props ?? {})["underline"] === true }));
  const covered = parts.map((part) => (part.underline ? part.text : part.text.replace(/\S/gu, " "))).join("");
  const underlined = (covered.split("\n")[0] ?? "").trimEnd();
  const firstLine = (
    parts
      .map((part) => part.text)
      .join("")
      .split("\n")[0] ?? ""
  ).trimEnd();

  return {
    text: found?.text ?? "",
    parts,
    underlined,
    anyUnderlined: parts.some((part) => part.underline),
    underlinedToEnd: underlined !== "" && underlined === firstLine,
    underlineRuns: parts.filter((part, n) => part.underline && !(parts[n - 1]?.underline ?? false)).length,
  };
};

/** A row's text opening on `lead`, its words whole. */
const opensOn = (lead: string) => expect.stringMatching(new RegExp(`^${escaped(lead)}( |$)`, "u"));

/**
 * A row drawn chosen, opening on `lead`: its text starting with it, and its
 * underline one unbroken run from the start of its marks through the end
 * of its words.
 */
const chosenOn = (lead: string) => ({
  text: opensOn(lead),
  parts: expect.anything(),
  underlined: opensOn(lead),
  anyUnderlined: true,
  underlinedToEnd: true,
  underlineRuns: 1,
});

/** A row drawn unchosen, opening on `lead`: its text starting with it, and no part of it underlined. */
const unchosenOn = (lead: string) => ({
  text: opensOn(lead),
  parts: expect.anything(),
  underlined: "",
  anyUnderlined: false,
  underlinedToEnd: false,
  underlineRuns: 0,
});

test("a press on a card's control gives the control's event, and nothing else", async ($, on) => {
  drawsItems(on);
  begin("");
  const ui = await $.ui.mount(PANE);

  await ui.press({ key: keyOf("item-1.control.done"), plugin: DRAWER });
  expect(held.presses).toEqual([{ event: { verb: "resolve", item: 1, by: "user", args: { outcome: "done" } } }]);
  await ui.unmount();
});

test("a pressed control keeps its own emoji, underlined: a pressed Done reads ✅ Done and a pressed Skip 🚫 Skip; a pressed option opens on the chosen mark with its letter, underlined", async ($, on) => {
  drawsItems(on);
  begin("");
  const ui = await $.ui.mount(PANE);
  const row = async (part: string) => drawnRow(await ui.find({ type: "Button", key: keyOf(part) }));

  expect(await row("item-1.control.done")).toEqual(unchosenOn("✅ Done"));
  await ui.press({ key: keyOf("item-1.control.done"), plugin: DRAWER });
  await ui.redraw();
  expect([await row("item-1.control.done"), await row("item-1.control.skip")]).toEqual([chosenOn("✅ Done"), unchosenOn("🚫 Skip")]);
  begin("");
  await ui.redraw();
  await ui.press({ key: keyOf("item-1.control.skip"), plugin: DRAWER });
  await ui.redraw();
  expect([await row("item-1.control.done"), await row("item-1.control.skip")]).toEqual([unchosenOn("✅ Done"), chosenOn("🚫 Skip")]);
  await ui.press({ key: keyOf("item-2.option.B"), plugin: DRAWER });
  await ui.redraw();
  expect([await row("item-2.option.B"), await row("item-2.option.A")]).toEqual([
    chosenOn(`${SETTINGS.marks.chosen} B`),
    unchosenOn("🔘 A"),
  ]);
  await ui.unmount();
});

test("a pressed option's underline is one unbroken run from its mark through its text, and nothing after its text, its ➕ and ➖ lines, is underlined", async ($, on) => {
  drawsItems(on);
  begin("");
  const ui = await $.ui.mount(PANE);

  await ui.press({ key: keyOf("item-2.option.A"), plugin: DRAWER });
  await ui.redraw();
  const drawn = drawnRow(await ui.find({ type: "Button", key: keyOf("item-2.option.A") }));
  const under = drawn.parts.findIndex((part) => part.text.startsWith("\n"));

  expect(drawn).toEqual(chosenOn(`${SETTINGS.marks.chosen} A`));
  // Every part of its first line, its mark, the blank after it, its
  // letter, the gap and its text, is underlined, as one run.
  expect(under).toBeGreaterThan(0);
  expect(drawn.parts.slice(0, under).map((part) => part.underline)).toEqual(drawn.parts.slice(0, under).map(() => true));
  expect(drawn.underlined).toBe(drawn.text.split("\n")[0]);
  expect(drawn.underlineRuns).toBe(1);
  // Every part from its first line under it on, the ➕ and ➖ lines, is not.
  expect(drawn.parts.slice(under).map((part) => part.underline)).toEqual(drawn.parts.slice(under).map(() => false));
  expect(drawn.text).toContain("➕ faster cold starts");
  expect(drawn.text).toContain("➖ disk use");
  await ui.unmount();
});

test("a chosen row whose emoji is narrower than its card's widest underlines its emoji, the padding after it, the gap and its words, as one run", async ($, on) => {
  drawsItems(on, SPEC.item, { ...SETTINGS, controls: { ...SETTINGS.controls, done: { emoji: "*", label: "Done" } } });
  begin("");
  const ui = await $.ui.mount(PANE);

  await ui.press({ key: keyOf("item-1.control.done"), plugin: DRAWER });
  await ui.redraw();
  expect(drawnRow(await ui.find({ type: "Button", key: keyOf("item-1.control.done") })).parts).toEqual([
    { text: "*", underline: true },
    { text: " ", underline: true },
    { text: " ", underline: true },
    { text: "Done", underline: true },
  ]);
  expect((await ui.find({ type: "Button", key: keyOf("item-1.control.skip") }))?.text).toMatch(/^🚫 Skip/u);
  await ui.unmount();
});

test("a row whose emoji is empty draws no lead Text, only its pad and the gap, blank and never underlined, its label lined up with the others'", async ($, on) => {
  drawsItems(on, SPEC.item, { ...SETTINGS, controls: { ...SETTINGS.controls, done: { emoji: "", label: "Done" } } });
  begin("");
  const ui = await $.ui.mount(PANE);
  const done = async () => drawnRow(await ui.find({ type: "Button", key: keyOf("item-1.control.done") }));

  expect((await done()).parts).toEqual([
    { text: "  ", underline: false },
    { text: " ", underline: false },
    { text: "Done", underline: false },
  ]);
  await ui.press({ key: keyOf("item-1.control.done"), plugin: DRAWER });
  await ui.redraw();
  expect((await done()).parts).toEqual([
    { text: "  ", underline: false },
    { text: " ", underline: false },
    { text: "Done", underline: true },
  ]);
  expect((await done()).underlineRuns).toBe(1);
  expect((await ui.find({ type: "Button", key: keyOf("item-1.control.skip") }))?.text).toMatch(/^🚫 Skip/u);
  await ui.unmount();
});

test("an option whose chosen mark is empty draws its pad where the mark's column ends, plain, and its underline from its letter, where a sibling's letter stands, through its text", async ($, on) => {
  drawsItems(on, SPEC.item, { ...SETTINGS, marks: { ...SETTINGS.marks, chosen: "" } });
  begin("");
  const ui = await $.ui.mount(PANE);
  const row = async (part: string) => drawnRow(await ui.find({ type: "Button", key: keyOf(part) }));

  expect((await row("item-2.option.B")).parts.slice(0, 4)).toEqual([
    { text: "🔘", underline: false },
    { text: " ", underline: false },
    { text: "B", underline: false },
    { text: " ", underline: false },
  ]);
  await ui.press({ key: keyOf("item-2.option.B"), plugin: DRAWER });
  await ui.redraw();
  expect((await row("item-2.option.B")).parts.slice(0, 4)).toEqual([
    { text: "   ", underline: false },
    { text: "B", underline: true },
    { text: " ", underline: true },
    { text: "Keep the small loader", underline: true },
  ]);
  // The 🔘 is two cells wide, so the letters stand in one column.
  expect([(await row("item-2.option.A")).text, (await row("item-2.option.B")).text]).toEqual([
    expect.stringMatching(/^🔘 A Keep the fast loader/u),
    expect.stringMatching(/^ {3}B Keep the small loader/u),
  ]);
  await ui.unmount();
});

test("a press on an option gives its answer, and once the draft holds it the option opens on the chosen mark", async ($, on) => {
  drawsItems(on);
  begin("");
  const ui = await $.ui.mount(PANE);

  expect((await ui.find({ type: "Button", key: keyOf("item-2.option.B") }))?.text).toMatch(/^🔘 B Keep the small loader/);
  await ui.press({ key: keyOf("item-2.option.B"), plugin: DRAWER });
  expect(held.presses).toEqual([
    { event: { verb: "resolve", item: 2, by: "user", args: { outcome: "answered", payload: { letters: ["B"] } } } },
  ]);
  await ui.redraw();
  expect((await ui.find({ type: "Button", key: keyOf("item-2.option.B") }))?.text).toMatch(/^👉 B Keep the small loader/);
  expect((await ui.find({ type: "Button", key: keyOf("item-2.option.A") }))?.text).toMatch(/^🔘 A Keep the fast loader/);
  await ui.unmount();
});

test("a second press on the option the draft picks takes the pick back, and the draft is empty again", async ($, on) => {
  drawsItems(on);
  begin("");
  const ui = await $.ui.mount(PANE);

  await ui.press({ key: keyOf("item-2.option.B"), plugin: DRAWER });
  await ui.redraw();
  await ui.press({ key: keyOf("item-2.option.B"), plugin: DRAWER });
  await ui.redraw();
  expect(held.presses.at(-1)).toEqual({ unpick: { item: 2, letter: "B" } });
  expect(held.draft.trim()).toBe("");
  expect(held.kept).toEqual([]);
  expect((await ui.find({ type: "Button", key: keyOf("item-2.option.B") }))?.text).toMatch(/^🔘 B Keep the small loader/);
  await ui.unmount();
});

test("on a draft that answers in words, a press on an option keeps the words, and a second press takes the pick back with them", async ($, on) => {
  drawsItems(on);
  begin("2: fine");
  const ui = await $.ui.mount(PANE);

  await ui.press({ key: keyOf("item-2.option.B"), plugin: DRAWER });
  expect(held.draft.trim()).toBe("2.B: fine");
  await ui.redraw();
  expect((await ui.find({ type: "Button", key: keyOf("item-2.option.B") }))?.text).toMatch(/^👉 B Keep the small loader/);
  await ui.press({ key: keyOf("item-2.option.B"), plugin: DRAWER });
  expect(held.presses.at(-1)).toEqual({ unpick: { item: 2, letter: "B" } });
  await ui.redraw();
  expect((await ui.find({ type: "Button", key: keyOf("item-2.option.B") }))?.text).toMatch(/^🔘 B Keep the small loader/);
  expect(held.draft.trim()).toBe("");
  await ui.unmount();
});

test("a press on an option takes its letter back off every answer of the item: over `4.A` then `4.{A,C}`, a press on A leaves `4.C`, A no longer chosen", async ($, on) => {
  drawsItems(on);
  begin("4.A\n4.{A,C}");
  const ui = await $.ui.mount(PANE);

  expect((await ui.find({ type: "Button", key: keyOf("item-4.option.A") }))?.text).toMatch(/^👉 A The build cache/);
  await ui.press({ key: keyOf("item-4.option.A"), plugin: DRAWER });
  expect(held.presses).toEqual([{ unpick: { item: 4, letter: "A" } }]);
  expect(held.draft.trim()).toBe("4.C");
  expect(held.kept).toEqual([]);
  await ui.redraw();
  expect((await ui.find({ type: "Button", key: keyOf("item-4.option.A") }))?.text).not.toMatch(/^👉/);
  expect((await ui.find({ type: "Button", key: keyOf("item-4.option.C") }))?.text).toMatch(/^👉 C The package cache/);
  await ui.unmount();
});

test("an answer the writer can't take off its line reaches the caller as kept, and its row stays chosen", async ($, on) => {
  drawsItems(on);
  begin("1: rotated it, 4.A, thanks");
  const ui = await $.ui.mount(PANE);

  expect((await ui.find({ type: "Button", key: keyOf("item-4.option.A") }))?.text).toMatch(/^👉 A The build cache/);
  await ui.press({ key: keyOf("item-4.option.A"), plugin: DRAWER });
  expect(held.presses).toEqual([{ unpick: { item: 4, letter: "A" } }]);
  expect(held.kept).toEqual([{ key: keyOf("item-4.option.A"), stays: [{ row: 0, text: "4.A" }] }]);
  expect(held.draft).toBe("1: rotated it, 4.A, thanks");
  await ui.redraw();
  expect((await ui.find({ type: "Button", key: keyOf("item-4.option.A") }))?.text).toMatch(/^👉 A The build cache/);
  await ui.unmount();
});

/** Item 1's Done, as the draft's parse reads it, with the words it's written with where it has any. */
const doneWith = (words?: string) => ({
  verb: "resolve",
  item: 1,
  by: "user",
  args: { outcome: "done", ...(words === undefined ? {} : { words }) },
});

/** A press on item 1's Done, then what the caller holds and how Done and Skip are drawn on the draft after. */
const pressDone = async ($: Engine, on: On, draft: string) => {
  drawsItems(on);
  begin(draft);
  const ui = await $.ui.mount(PANE);
  const before = drawnRow(await ui.find({ type: "Button", key: keyOf("item-1.control.done") }));

  await ui.press({ key: keyOf("item-1.control.done"), plugin: DRAWER });
  await ui.redraw();
  const drawn = {
    before,
    done: drawnRow(await ui.find({ type: "Button", key: keyOf("item-1.control.done") })),
    skip: drawnRow(await ui.find({ type: "Button", key: keyOf("item-1.control.skip") })),
  };

  await ui.unmount();

  return drawn;
};

test("a control's pick the writer can't take off its line reaches the caller as kept, its row still chosen on the draft after, which comes back unchanged", async ($, on) => {
  const drawn = await pressDone($, on, "2: rotated it, 1 done, thanks");

  expect(held.presses).toEqual([{ unqueue: [doneWith()] }]);
  expect(held.draft).toBe("2: rotated it, 1 done, thanks");
  expect(held.kept).toEqual([{ key: keyOf("item-1.control.done"), stays: [doneWith()] }]);
  expect([drawn.before, drawn.done]).toEqual([chosenOn("✅ Done"), chosenOn("✅ Done")]);
});

test("a control's pick written twice, once on a line of its own and once between words, reaches the caller as kept though the draft changed", async ($, on) => {
  const drawn = await pressDone($, on, "1 done\n2: rotated it, 1 done, thanks");

  expect(held.draft).toBe("2: rotated it, 1 done, thanks");
  expect(held.kept).toEqual([{ key: keyOf("item-1.control.done"), stays: [doneWith()] }]);
  expect(drawn.done).toEqual(chosenOn("✅ Done"));
});

test("a control's pick with words, written again without them between words, reaches the caller as kept by the reference without words that stayed", async ($, on) => {
  const drawn = await pressDone($, on, "1 done: because\n2: rotated it, 1 done, thanks");

  expect(held.presses).toEqual([{ unqueue: [doneWith("because")] }]);
  expect(held.draft).toBe("2: rotated it, 1 done, thanks");
  expect(held.kept).toEqual([{ key: keyOf("item-1.control.done"), stays: [doneWith()] }]);
  expect(drawn.done).toEqual(chosenOn("✅ Done"));
});

test("a control's pick written again with words that run to the line's end is taken off that line too, and nothing is kept", async ($, on) => {
  const drawn = await pressDone($, on, "1 done\n2: rotated it, 1 done: because, thanks");

  expect(held.presses).toEqual([{ unqueue: [doneWith()] }]);
  expect(held.draft).toBe("2: rotated it");
  expect(held.kept).toEqual([]);
  expect(drawn.done).toEqual(unchosenOn("✅ Done"));
});

test("a take-back that lets a refused pick of another control through, and leaves its own between words refused, keeps nothing: the other row is chosen", async ($, on) => {
  const drawn = await pressDone($, on, "1 done\n1 skip\n2: rotated it, 1 done, thanks");

  expect(held.draft).toBe("1 skip\n2: rotated it, 1 done, thanks");
  expect(held.kept).toEqual([]);
  expect([drawn.done, drawn.skip]).toEqual([unchosenOn("✅ Done"), chosenOn("🚫 Skip")]);
});

test("a letter's take-back the writer names kept between words, past an answer the fold refused that its take-back lets through, keeps nothing: the other option is chosen", async ($, on) => {
  drawsItems(on);
  begin("2.A\n2.B\n1: rotated it, 2.A, thanks");
  const ui = await $.ui.mount(PANE);

  expect((await ui.find({ type: "Button", key: keyOf("item-2.option.A") }))?.text).toMatch(/^👉 A/);
  await ui.press({ key: keyOf("item-2.option.A"), plugin: DRAWER });
  expect(held.presses).toEqual([{ unpick: { item: 2, letter: "A" } }]);
  expect(held.draft).toBe("2.B\n1: rotated it, 2.A, thanks");
  expect(held.kept).toEqual([]);
  await ui.redraw();
  expect((await ui.find({ type: "Button", key: keyOf("item-2.option.A") }))?.text).toMatch(/^🔘 A/);
  expect((await ui.find({ type: "Button", key: keyOf("item-2.option.B") }))?.text).toMatch(/^👉 B/);
  await ui.unmount();
});

test("a note's take-back takes out every note the row stands for, one between words among them, since a note's words run to its line's end, and keeps nothing", async ($, on) => {
  drawsItems(on);
  begin("1: why\n2: rotated it, 1: why, thanks");
  const ui = await $.ui.mount(PANE);

  expect(drawnRow(await ui.find({ type: "Button", key: keyOf("item-1.control.note") }))).toEqual(chosenOn("💬 Add a note"));
  await ui.press({ key: keyOf("item-1.control.note"), plugin: DRAWER });
  expect(held.presses).toEqual([
    {
      unqueue: [
        { item: 1, by: "user", words: "why" },
        { item: 1, by: "user", words: "why, thanks" },
      ],
    },
  ]);
  expect(held.draft).toBe("2: rotated it");
  expect(held.kept).toEqual([]);
  await ui.unmount();
});

test("while a pick stays between words, Add a note is still written, on a line above it", async ($, on) => {
  drawsItems(on);
  begin("2: rotated it, 1 done, thanks");
  const ui = await $.ui.mount(PANE);

  await ui.press({ key: keyOf("item-1.control.note"), plugin: DRAWER });
  expect(held.refused).toEqual([]);
  expect(held.draft).toBe(`1: ${WORDS}\n2: rotated it, 1 done, thanks`);
  await ui.redraw();
  expect(drawnRow(await ui.find({ type: "Button", key: keyOf("item-1.control.done") }))).toEqual(chosenOn("✅ Done"));
  await ui.unmount();
});

test("a press of another control that moves the item's state, while a pick stays between words, is written where the pick stands, and its row is chosen in the pick's place", async ($, on) => {
  drawsItems(on);
  begin("2: rotated it, 1 done, thanks");
  const ui = await $.ui.mount(PANE);

  await ui.press({ key: keyOf("item-1.control.skip"), plugin: DRAWER });
  expect(held.refused).toEqual([]);
  expect(held.draft).toBe("2: rotated it, 1 skip, thanks");
  await ui.redraw();
  expect([
    drawnRow(await ui.find({ type: "Button", key: keyOf("item-1.control.done") })),
    drawnRow(await ui.find({ type: "Button", key: keyOf("item-1.control.skip") })),
  ]).toEqual([unchosenOn("✅ Done"), chosenOn("🚫 Skip")]);
  await ui.unmount();
});

test("every element of a drawing has a key of its own, a control named as another's row with a suffix among them", async ($, on) => {
  const done = SPEC.item.controls["done"];

  drawsItems(on, { ...SPEC.item, controls: { ...SPEC.item.controls, ...(done === undefined ? {} : { "done-row": done }) } });
  begin("");
  const ui = await $.ui.mount(PANE);
  const keys = [...(await ui.findAll({ type: "Box" })), ...(await ui.findAll({ type: "Button" })), ...(await ui.findAll({ type: "Text" }))]
    .map((found) => found.key)
    .filter((key): key is string => key !== undefined);

  // The Button of `done-row` and the Box around `done`'s row have keys of their own: the Box's opens on its role.
  expect(keys).toEqual(
    expect.arrayContaining([keyOf("item-1.control.done-row"), `row:${keyOf("item-1.control.done")}`, keyOf("item-1.control.done")]),
  );
  expect(new Set(keys).size).toBe(keys.length);
  await ui.unmount();
});

test("on a draft that picks an option with words, a press on the answer in words takes the words off and keeps the pick", async ($, on) => {
  drawsItems(on);
  begin("2.B: fine");
  const ui = await $.ui.mount(PANE);

  expect(drawnRow(await ui.find({ type: "Button", key: keyOf("item-2.words") }))).toEqual(chosenOn("💬 Answer in words"));
  await ui.press({ key: keyOf("item-2.words"), plugin: DRAWER });
  expect(held.presses).toEqual([{ unsay: { item: 2 } }]);
  expect(held.draft.trim()).toBe("2.B");
  await ui.redraw();
  expect((await ui.find({ type: "Button", key: keyOf("item-2.option.B") }))?.text).toMatch(/^👉 B Keep the small loader/);
  expect(drawnRow(await ui.find({ type: "Button", key: keyOf("item-2.words") }))).toEqual(unchosenOn("💬 Answer in words"));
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

  await ui.press({ key: keyOf("item-1.control.note"), plugin: DRAWER });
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
  expect([
    drawnRow(await ui.find({ type: "Button", key: keyOf("item-1.control.note") })),
    drawnRow(await ui.find({ type: "Button", key: keyOf("item-2.words") })),
  ]).toEqual([chosenOn("💬 Add a note"), chosenOn("💬 Answer in words")]);
  await ui.unmount();
});

test("a row's lead, its emoji or mark and its letter, is inside the one button its text is, under one hover and at one focus stop, for a control, an option and a row that opens its item", async ($, on) => {
  drawsItems(on);
  begin("");
  const ui = await $.ui.mount(PANE);
  const rows = [
    { key: keyOf("item-1.control.done"), lead: "✅", text: "Done" },
    { key: keyOf("item-2.option.A"), lead: "🔘 A", text: "Keep the fast loader" },
    { key: keyOf("item-1"), lead: "○ ☐ #1", text: "Rotate the deploy token" },
  ];

  for (const row of rows) {
    const buttons = (await ui.findAll({ type: "Button" })).filter((found) => found.key === row.key);
    const [button] = buttons;

    expect(buttons.length).toBe(1);
    expect(button?.text.startsWith(`${row.lead} ${row.text}`)).toBe(true);
    // The lead is the button's first children, Texts of their own, its
    // first part first, and the gap after it the last of them, inside the
    // one press.
    const { parts } = drawnRow(button);
    const gap = parts.findIndex((_, n) => parts.slice(0, n + 1).map((part) => part.text).join("") === `${row.lead} `);

    expect(gap).toBeGreaterThan(0);
    expect(new Set((button?.children ?? []).slice(0, gap + 1).map((child) => (child as Found).type))).toEqual(new Set(["Text"]));
    expect([parts[0]?.text, parts[gap]?.text]).toEqual([row.lead.split(" ")[0], " "]);
    // The row is the one button the pointer inverts and the focus stops on:
    // nothing in it is a press, or a focus stop, of its own.
    expect(within(button as Found).filter((each) => ["Button", "Input", "Select"].includes(each.type))).toEqual([]);
  }

  // A press anywhere on the row, its lead among it, is the press on its text.
  await ui.press({ key: keyOf("item-2.option.A"), plugin: DRAWER });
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
  const option = await ui.find({ type: "Button", key: keyOf("item-2.option.A") });

  expect(option?.text).toContain("➕ faster cold starts");
  expect(option?.text).toContain("➖ disk use");
  expect((await ui.findAll({ type: "Button", text: /faster cold starts/ })).map((found) => found.key)).toEqual([
    keyOf("item-2.option.A"),
  ]);
  await ui.unmount();
});

test("a card's head draws the draft's answer the fold refused, what was typed and why, and each question it names stays open, every option row of it drawn and none chosen", async ($, on) => {
  drawsItems(on);
  begin("2.C\n4.{A,D}");
  const ui = await $.ui.mount(PANE);
  const options = await Promise.all(
    ["item-2.option.A", "item-2.option.B", "item-4.option.A", "item-4.option.B", "item-4.option.C"].map(async (part) =>
      drawnRow(await ui.find({ type: "Button", key: keyOf(part) })),
    ),
  );

  expect((await ui.find({ type: "Button", key: keyOf("item-2") }))?.text).toBe("○ 🧠 #2 Which loader to keep · you · refused: C (no such option)");
  expect((await ui.find({ type: "Button", key: keyOf("item-4") }))?.text).toBe(
    "○ 🧠 #4 Which caches to clear · you · refused: {A,D} (no such option)",
  );
  expect(options.map((row) => [row.text.length > 0, row.anyUnderlined])).toEqual(options.map(() => [true, false]));
  await ui.unmount();
});

test("an answer to a superseded question the fold judged on its head is drawn on the head's card, after the id of the question typed, and not on the question's", async ($, on) => {
  drawsItems(on, SPEC.item, SETTINGS, SUPERSEDED);
  begin("1.C");
  const ui = await $.ui.mount(PANE);

  expect((await ui.find({ type: "Button", key: keyOf("item-2") }))?.text).toBe(
    "○ 🧠 #2 Which loader to keep, now both are built · you · supersedes #1 · refused: #1 C (no such option)",
  );
  expect((await ui.find({ type: "Button", key: keyOf("item-1") }))?.text).not.toContain("refused");
  await ui.unmount();
});

test("a closed item's head is dim, and its control, which still takes a press, is not", async ($, on) => {
  drawsItems(on);
  begin("");
  const ui = await $.ui.mount(PANE);

  expect((await ui.find({ type: "Button", key: keyOf("item-3") }))?.props["dimColor"]).toBe(true);
  expect((await ui.find({ type: "Button", key: keyOf("item-3.control.reopen") }))?.props["dimColor"]).toBe(false);
  expect((await ui.find({ type: "Button", key: keyOf("item-1") }))?.props["dimColor"]).toBe(false);
  await ui.unmount();
});
