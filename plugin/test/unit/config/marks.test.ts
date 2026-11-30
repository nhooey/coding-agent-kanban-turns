// The marks, settings in defaults/config.yaml's `marks`: the shipped ones
// are the pane's marks, the transcript's tool-row mark and a card's
// warning mark, a user's file changes any of them alone, and a mark that isn't a string, is empty
// or would break its line refuses the file as any wrong type does.

import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { expect } from "expect";

import { DEFAULTS_FILE, loaded, parseYaml } from "../../../src/config/config.ts";
import { field, isObject } from "../../../src/json/fields.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import { cellWidth } from "../../../src/text/cells.ts";
import { COMMAND_MARKERS, unselected } from "../../fixtures/command-markers.ts";

const defaults = {
  path: "defaults/config.yaml",
  text: readFileSync(new URL(`../../../${DEFAULTS_FILE}`, import.meta.url), "utf8"),
};
const U = "~/.config/x/config.yaml";
const user = (text: string) => ({ path: U, text });

// The pane's marks: an option's sent and chosen marks, the notes mark, a
// Done item's bar, the toggles' marks and the buttons' glyphs.
const PANE_MARKS = {
  sent: "✅",
  chosen: "✅",
  note: "💬",
  "settled-bar": "▌",
  collapsed: "▸",
  expanded: "▾",
  buttons: {
    next: "↓",
    previous: "↑",
    submit: "📤",
    reassess: "🔄",
    help: "?",
    kanban: "📋",
  },
};

// The transcript's mark, which the pane never drew: the one between a
// tool's name and its summary on its call's compact row.
const TRANSCRIPT_MARKS = { "tool-summary": "·" };

// A card's mark: what follows a link's target whose status unblocked its
// item with a warning, the heavy exclamation mark, an emoji by default.
const CARD_MARKS = { warns: "\u{2757}" };

// Every shipped mark.
const TODAY = { ...PANE_MARKS, ...TRANSCRIPT_MARKS, ...CARD_MARKS };

// The shipped settings whose mark is the Done list's glyph on purpose: each
// means done, as that glyph does.
const DONE_ON_PURPOSE: readonly string[] = ["marks.sent", "marks.chosen", "actions.done.emoji"];

/** Every string under `value`, by its dotted path from `path`. */
const strings = (value: unknown, path: string): readonly (readonly [string, string])[] =>
  typeof value === "string"
    ? [[path, value]]
    : isObject(value)
      ? Object.entries(value).flatMap(([key, child]) => strings(child, `${path}.${key}`))
      : [];

/** Every shipped mark, its buttons' among them, and every control's emoji, by its setting's path. */
const shippedMarks = (): readonly (readonly [string, string])[] => {
  const shipped = field(parseYaml(defaults.text), "value");

  return [
    ...strings(field(shipped, "marks"), "marks"),
    ...strings(field(shipped, "actions"), "actions").filter(([path]) => path.endsWith(".emoji")),
  ];
};

describe("the shipped marks", () => {
  test("are the pane's marks, the transcript's tool-row mark and a card's warning mark", () => {
    const got = loaded(defaults, undefined);
    expect(got.problems).toEqual([]);
    expect(got.settings?.marks).toEqual(TODAY);
  });

  test("mark an answered option as a picked one, the sent mark being the chosen mark", () => {
    const marks = loaded(defaults, undefined).settings?.marks;
    expect(marks?.sent).toBe(marks?.chosen);
  });

  test("draw the warning mark two cells wide, as the layout measures it, with no emoji selector it could lose", () => {
    const warns = loaded(defaults, undefined).settings?.marks.warns ?? "";

    expect(cellWidth(warns)).toBe(2);
    expect([...warns]).not.toContain("\u{FE0F}");
  });

  test("and every control's emoji take a width no selector decides: none holds one, and each emoji is two cells wide", () => {
    const marks = shippedMarks();
    const isEmoji = (mark: string) => new RegExp("^\\p{RGI_Emoji}$", "v").test(mark);

    expect(marks.map(([path]) => path)).toEqual(expect.arrayContaining(["marks.buttons.kanban", "actions.note.emoji"]));
    expect(marks.filter(([, mark]) => mark !== unselected(mark))).toEqual([]);
    expect(marks.filter(([, mark]) => cellWidth(mark) !== cellWidth(unselected(mark)))).toEqual([]);
    expect(marks.filter(([, mark]) => isEmoji(mark) && cellWidth(mark) !== 2)).toEqual([]);
  });

  test("and every control's emoji are no list's glyph and no command marker, with or without a selector, but those meaning done, which are the Done list's glyph", () => {
    const marks = shippedMarks();
    const listGlyphs: readonly string[] = Object.values(SPEC.lists).map((list) => list.glyph);
    const protocol: readonly string[] = [...listGlyphs, ...COMMAND_MARKERS].map(unselected);
    const done: string = unselected(SPEC.lists.done.glyph);

    expect(marks.map(([path]) => path)).toEqual(expect.arrayContaining([...DONE_ON_PURPOSE]));
    expect(marks.filter(([path, mark]) => !DONE_ON_PURPOSE.includes(path) && protocol.includes(unselected(mark)))).toEqual([]);
    expect(marks.filter(([path, mark]) => DONE_ON_PURPOSE.includes(path) && unselected(mark) !== done)).toEqual([]);
  });

  test("give the sent mark back to a user who sets it", () => {
    expect(loaded(defaults, user("marks:\n  sent: ☑️\n")).settings?.marks.sent).toBe("☑️");
  });
});

describe("a user's marks over the shipped ones", () => {
  test("change only the marks they name", () => {
    const got = loaded(defaults, user('marks:\n  chosen: "✔"\n'));
    expect(got.problems).toEqual([]);
    expect(got.settings?.marks).toEqual({ ...TODAY, chosen: "✔" });
    expect(got.effective).toContain(`marks.chosen = "✔"  # user: ${U}`);
  });

  test("change one button's glyph, keeping the others", () => {
    const got = loaded(defaults, user('marks:\n  buttons:\n    submit: ">"\n'));
    expect(got.problems).toEqual([]);
    expect(got.settings?.marks.buttons).toEqual({ ...TODAY.buttons, submit: ">" });
    expect(got.effective).toContain(`marks.buttons.submit = ">"  # user: ${U}`);
  });

  test("with a null buttons section, as one with every key commented out reads, keep every button's", () => {
    const got = loaded(defaults, user("marks:\n  buttons:\n"));
    expect(got.problems).toEqual([]);
    expect(got.settings?.marks).toEqual(TODAY);
  });
});

describe("a mark that can't be used", () => {
  test("refuses the user's file when it isn't a string, saying to quote a number", () => {
    expect(loaded(defaults, user("marks:\n  chosen: 1\n")).problems).toEqual([
      `${U}: marks.chosen is number, not a string; quote it`,
    ]);
    expect(loaded(defaults, user("marks:\n  collapsed: [a]\n")).problems).toEqual([
      `${U}: marks.collapsed is a list, not a string`,
    ]);
    expect(loaded(defaults, user("marks:\n  buttons:\n    help: true\n")).problems).toEqual([
      `${U}: marks.buttons.help is boolean, not a string; quote it`,
    ]);
  });

  test("refuses the user's file when the buttons aren't a section, or name no button", () => {
    expect(loaded(defaults, user("marks:\n  buttons: x\n")).problems).toEqual([
      `${U}: marks.buttons is string, not a section`,
    ]);
    expect(loaded(defaults, user("marks:\n  buttons:\n    close: x\n")).problems).toEqual([
      `${U}: marks.buttons.close is no setting; the keys here are next, previous, submit, reassess, help, kanban`,
    ]);
  });

  test("refuses an empty mark, which the pane would draw as nothing, saying to quote a glyph", () => {
    expect(loaded(defaults, user('marks:\n  chosen: ""\n')).problems).toEqual([
      `${U}: marks.chosen is "", not a mark; write a glyph, quoted where YAML would read it otherwise, such as ">"`,
    ]);
  });

  test("refuses a bare `>`, which YAML reads as an empty folded scalar", () => {
    const text = "marks:\n  buttons:\n    submit: >\n";
    expect(parseYaml(text)).toEqual({ value: { marks: { buttons: { submit: "" } } } });
    expect(loaded(defaults, user(text)).problems).toEqual([
      `${U}: marks.buttons.submit is "", not a mark; write a glyph, quoted where YAML would read it otherwise, such as ">"`,
    ]);
    expect(loaded(defaults, user('marks:\n  buttons:\n    submit: ">"\n')).problems).toEqual([]);
  });

  test("refuses a mark holding a control character, or a line or paragraph separator", () => {
    const undrawable = [0x09, 0x0a, 0x07, 0x7f, 0x85, 0x2028, 0x2029].map(
      (point) => `a${String.fromCodePoint(point)}`,
    );

    for (const mark of undrawable) {
      expect(loaded(defaults, user(JSON.stringify({ marks: { note: mark } }))).problems).toEqual([
        `${U}: marks.note is ${JSON.stringify(mark)}, which holds a control character or a line break; a mark is drawn on one line`,
      ]);
    }
  });

  test("takes any other string: an emoji with its joiners, or several characters", () => {
    const coder = String.fromCodePoint(0x1f469, 0x200d, 0x1f4bb);
    const got = loaded(defaults, user(JSON.stringify({ marks: { note: coder, chosen: "[x]" } })));
    expect(got.problems).toEqual([]);
    expect(got.settings?.marks).toMatchObject({ note: coder, chosen: "[x]" });
  });

  test("leaves the shipped marks in effect when it refuses the file", () => {
    expect(loaded(defaults, user("marks:\n  chosen: 1\n")).settings?.marks).toEqual(TODAY);
  });
});
