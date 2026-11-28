// What an item's box draws from, worked out apart from drawing it: a Done
// item's settlement and note, whether its notes field takes the focus,
// whether an option or an action is chosen or sent, and a separator only
// where there's something to part.

import { describe, test } from "node:test";
import { expect } from "expect";

import { emptyRaised } from "../../../src/items/raised.ts";
import {
  actionIs,
  boxOf,
  chosenStyle,
  fieldLines,
  leadOf,
  linesOf,
  optionIs,
  optionPieces,
  optionUnder,
  prefixed,
  titleLabelStyle,
} from "../../../src/views/box.ts";
import type { DecideItem, Raised, TodoItem } from "../../../types/index.d.ts";
import { SETTINGS } from "../../fixtures/settings.ts";

const radio: DecideItem = {
  turn: "9efb08a1",
  list: "Decide",
  number: 1,
  summary: "Which cache to keep",
  kind: "radio",
  ref: "9efb08a1.Decide.1",
  options: [
    { letter: "A", name: "Disk" },
    { letter: "B", name: "Memory" },
  ],
};
const todo: TodoItem = { turn: "9efb08a1", list: "Todo", number: 1, summary: "Rotate the deploy token", ref: "9efb08a1.Todo.1" };

const open: Raised = {
  ...emptyRaised,
  items: [
    { item: radio, state: { tag: "open" } },
    { item: todo, state: { tag: "open" } },
  ],
};
const done: Raised = {
  ...emptyRaised,
  items: [
    { item: radio, state: { tag: "settled", settlement: { how: "answered", turn: "b2c3d4e5", letters: ["B"], note: "" } } },
    { item: todo, state: { tag: "settled", settlement: { how: "worded", turn: "b2c3d4e5", word: "skip", note: "" } } },
  ],
};
const DRAFT = "coding-agent-kanban-turns:\n9efb08a1.Decide.1.A: after lunch\n9efb08a1.Todo.1: done\n";
const PANE = { text: DRAFT, isPane: true, noting: "" } as const;

describe("an item's box", () => {
  test("of an open item: no settlement, the draft's note, its choices, and the notes field", () => {
    expect(boxOf(open, radio, SETTINGS, PANE)).toEqual({
      isDone: false,
      title: { label: " 🧠 Decide.1 ", summary: "Which cache to keep" },
      settled: "",
      links: [],
      note: "after lunch",
      notes: "field",
      chosen: { letters: ["A"], word: "" },
      sent: { letters: [], word: "" },
    });
    expect(boxOf(open, todo, SETTINGS, PANE).chosen).toEqual({ letters: [], word: "done" });
  });

  test("of a Done item: its settlement, no note and no notes field, whatever the draft says", () => {
    expect(boxOf(done, radio, SETTINGS, PANE)).toEqual({
      isDone: true,
      title: { label: " 🧠 Decide.1 ", summary: "Which cache to keep (done)" },
      settled: "Answered in b2c3d4e5: B",
      links: [],
      note: "",
      notes: "none",
      chosen: { letters: ["A"], word: "" },
      sent: { letters: ["B"], word: "" },
    });
    expect(boxOf(done, todo, SETTINGS, PANE)).toMatchObject({ settled: "Done: skipped", sent: { letters: [], word: "skip" } });
  });

  test("takes the focus in its notes field only where ✏️ Add a note opened the pane at that item, and is a button under a reply", () => {
    expect(boxOf(open, radio, SETTINGS, { ...PANE, noting: radio.ref }).notes).toBe("focused");
    expect(boxOf(open, todo, SETTINGS, { ...PANE, noting: radio.ref }).notes).toBe("field");
    expect(boxOf(open, radio, SETTINGS, { ...PANE, isPane: false, noting: radio.ref }).notes).toBe("button");
  });
});

describe("an option or an action", () => {
  const given = { chosen: { letters: ["A"], word: "done" }, sent: { letters: ["B"], word: "skip" } };

  test("is chosen where the draft gives it, and sent where the answer that made its item Done did", () => {
    expect(["A", "B", "C"].map((letter) => optionIs(given, letter))).toEqual([
      { chosen: true, sent: false },
      { chosen: false, sent: true },
      { chosen: false, sent: false },
    ]);
    expect(["done", "skip", "later"].map((word) => actionIs(given, word))).toEqual([
      { chosen: true, sent: false },
      { chosen: false, sent: true },
      { chosen: false, sent: false },
    ]);
  });

  test("is underlined while chosen, and only then", () => {
    expect(chosenStyle({ chosen: true })).toEqual({ underline: true });
    expect(chosenStyle({ chosen: false })).toEqual({});
  });
});

describe("a separator", () => {
  test("follows a line's prefix where it has one, and nothing where it has none", () => {
    expect(prefixed("➕")).toBe("➕ ");
    expect(prefixed("")).toBe("");
  });

  test("parts an option's name from its consequence by the separator it's given, only where it has one", () => {
    expect(optionPieces({ letter: "A", name: "Disk", consequence: "survives restarts" }, " — ")).toEqual([
      { text: "Disk", style: { bold: true } },
      { text: " — ", style: {} },
      { text: "survives restarts", style: {} },
    ]);
    expect(optionPieces({ letter: "A", name: "Disk" }, ": ")).toEqual([{ text: "Disk", style: { bold: true } }]);
    expect(optionPieces({ letter: "A", name: "Disk", consequence: "" }, ": ")).toEqual([
      { text: "Disk", style: { bold: true } },
    ]);
  });

  test("gives an option's pros and cons each on the spec's mark, keyed by its place among its own, and its notes on none", () => {
    expect(
      optionUnder({ letter: "A", name: "Disk", pros: ["fast", "cheap"], cons: ["fills up"], notes: ["ask ops"] }),
    ).toEqual({
      led: [
        { key: "pro-0", lead: "➕", text: "fast" },
        { key: "pro-1", lead: "➕", text: "cheap" },
        { key: "con-0", lead: "➖", text: "fills up" },
      ],
      notes: ["ask ops"],
    });
    expect(optionUnder({ letter: "A", name: "Disk" })).toEqual({ led: [], notes: [] });
  });

  test("draws a line on a line of its own, and none where it's empty; an optional field's lines, none where it has none", () => {
    expect(linesOf("Done by you")).toEqual(["Done by you"]);
    expect(linesOf("")).toEqual([]);
    expect(fieldLines(["a", "b"])).toEqual(["a", "b"]);
    expect(fieldLines(undefined)).toEqual([]);
  });

  test("styles an open item's title label bold in its colours, and a Done one's not at all", () => {
    const colors = { "title-label": "inverseText", "title-background": "permission" };

    expect(titleLabelStyle(false, colors)).toEqual({ weight: "bold", color: "inverseText", backgroundColor: "permission" });
    expect(titleLabelStyle(true, colors)).toEqual({});
  });
});

describe("a pressable row's lead", () => {
  test("is a button of its own, keyed by its row, labelled by its text, as wide as its cells and the gap after it", () => {
    expect(leadOf("9efb08a1.Decide.1.A", "🔘 A. ")).toEqual({
      text: "🔘 A. ",
      width: 6,
      button: { key: "9efb08a1.Decide.1.A-lead", label: "🔘 A." },
    });
    expect(leadOf("9efb08a1.Decide.1.line", "🧠 Decide.1", 2)).toEqual({
      text: "🧠 Decide.1",
      width: 13,
      button: { key: "9efb08a1.Decide.1.line-lead", label: "🧠 Decide.1" },
    });
  });

  test("is no button where it holds nothing to press, as a note's line has none", () => {
    expect(leadOf("9efb08a1.Decide.1.A-note-0", "")).toEqual({ text: "", width: 0 });
    expect(leadOf("9efb08a1.Decide.1.A-note-0", " ")).toEqual({ text: " ", width: 1 });
  });
});
