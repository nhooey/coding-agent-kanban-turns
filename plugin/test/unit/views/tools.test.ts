import { describe, test } from "node:test";
import { expect } from "expect";

import { LINT_CALLED, TOOL_CALLED } from "../../../src/protocol/instructions.ts";
import { itemsOf } from "../../../src/protocol/options-input.ts";
import { LINT_TOOL, NO_DRAFT, OPTIONS_TOOL, OUTSTANDING_TOOL, calledAs } from "../../../src/protocol/tools.ts";
import { draftLintText } from "../../../src/harness/reply-lint.ts";
import type { Finding } from "../../../src/harness/reply-lint.ts";
import {
  MERGES_UNKNOWN,
  outstandingText,
  unreadSettingsText,
  unreadText,
} from "../../../src/items/roll-up.ts";
import { drewText } from "../../../src/views/view.ts";
import {
  TOOLS,
  firstLine,
  isPluginTool,
  pluginToolName,
  summaryOf,
  toolResultRow,
  toolUseRow,
} from "../../../src/views/tools.ts";
import type { ToolDefinition } from "../../../src/views/tools.ts";
import { NOTHING_CHANGED, NOTHING_OPEN } from "../../../src/views/item-tool.ts";
import { ITEM_TOOL } from "../../../src/protocol/item-tool.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import { turnOf } from "../../fixtures/turns.ts";

const BR = "  ";
const MARK = "·";

/** A finding on `line`, of a rule the lint knows. */
const finding = (line: number): Finding => ({ line, rule: "no-separator" });

/** What `kanban_outstanding` reads over here: the default window and width, every merge known. */
const OVER = { window: 20, width: 100, merged: new Set<string>(), isMergeKnown: true } as const;

/** The Decide items' summaries, by number, each its own subject. */
const SUMMARIES = ["", "Which cache to keep", "Ship tonight", "Rename the loader"];

/** A Decide item a `kanban_options` call hands over, numbered `number`. */
const decideItem = (number: number) => ({
  turn: "9efb08a1",
  number,
  summary: SUMMARIES[number] ?? "",
  options: [
    { letter: "A", name: "Disk" },
    { letter: "B", name: "Memory" },
  ],
});

/** A turn whose reply prints a Pending item and two Decide items, which it raises through the tool. */
const OPEN_TURNS = [
  turnOf("9efb08a1", "go", {
    replies: [
      [
        `🚧 **Pending:**${BR}`,
        "1. **Rework the loader**",
        "",
        `🧠 **Decide:**${BR}`,
        `1. **Which cache to keep**${BR}`,
        "   🔘 A. **Disk**",
        "   🔘 B. **Memory**",
        `2. **Ship tonight**${BR}`,
        "   🔘 A. **Disk**",
        "   🔘 B. **Memory**",
        "",
      ].join("\n"),
    ],
    decide: itemsOf({ items: [decideItem(1), decideItem(2)] }),
  }),
];

/** A tool registered in a fixture, which declares no summary of its own. */
const FIXTURE: ToolDefinition = {
  name: "fixture_tool",
  description: "A tool the fixture registers.",
  inputSchema: { type: "object" },
  summary: firstLine,
};

/** A plain call of `tool`, resolved with `output`, drawn compact. */
const call = (tool: string, output?: unknown) => ({
  tool,
  isExpanded: false,
  isErrored: false,
  isInterrupted: false,
  output,
});

describe("the plugin's tools", () => {
  test("are kanban_options, kanban_outstanding, kanban_lint and the item tool, by the spec's name, each with a description of its own and an object's input schema", () => {
    expect(TOOLS.map((tool) => tool.name)).toEqual(["kanban_options", "kanban_outstanding", "kanban_lint", SPEC["item-tool"].name]);
    expect(new Set(TOOLS.map((tool) => tool.description)).size).toBe(TOOLS.length);
    expect(TOOLS.every((tool) => tool.description.length > 0 && tool.inputSchema["type"] === "object")).toBe(true);
  });
});

describe("the item tool's summary", () => {
  test("is the line the result opens on, which counts what the call did or the items open, holding none of their words", () => {
    expect(
      [
        "1 item\n○ ☐ #1 Rotate the key · agent",
        "2 items, 1 refused\n○ ☐ #1 Rotate the key\n2 open · agent\n◐ ☐ #2 Drop the loader · agent\nrefused 3: start #9 (no such item)",
        "2 open\nyou\n  ○ ☐ #1 Run the migration · you\nagent\n  ○ ☐ #2 Rotate the key · agent",
      ].map((result) => summaryOf(ITEM_TOOL, result)),
    ).toEqual(["1 item", "2 items, 1 refused", "2 open"]);
  });

  test("is that nothing is open, or that nothing changed", () => {
    expect([NOTHING_OPEN, NOTHING_CHANGED].map((result) => summaryOf(ITEM_TOOL, result))).toEqual(["nothing open", "nothing changed"]);
  });
});

describe("firstLine", () => {
  test("is a result's first line, past any blank ones", () => {
    expect([firstLine("Did it.\nThe rest."), firstLine("\n\n  Did it.  \nmore"), firstLine("")]).toEqual([
      "Did it.",
      "Did it.",
      "",
    ]);
  });
});

describe("kanban_options' summary", () => {
  test("is how many Decide items it drew, by the list's header", () => {
    expect(
      [[], [decideItem(1)], [decideItem(1), decideItem(2), decideItem(3)]].map((items) =>
        summaryOf(OPTIONS_TOOL, drewText(itemsOf({ items }))),
      ),
    ).toEqual(["no Decide items", "1 Decide item", "3 Decide items"]);
  });

  test("leaves out what the result says it ignored", () => {
    expect(
      summaryOf(
        OPTIONS_TOOL,
        drewText(itemsOf({ items: [decideItem(1), decideItem(2)] }), [
          { ref: "9efb08a1.Decide.2", values: ["7"], left: "some" },
        ]),
      ),
    ).toBe("2 Decide items");
  });

  test("is the result's first line, for a result the tool's builder didn't write", () => {
    expect(summaryOf(OPTIONS_TOOL, "The buttons could not be drawn; the reply reads as before.")).toBe(
      "The buttons could not be drawn; the reply reads as before.",
    );
  });
});

describe("kanban_outstanding's summary", () => {
  test("is how many items are open, the count line's counts added up", () => {
    expect(summaryOf(OUTSTANDING_TOOL, outstandingText(OPEN_TURNS, OVER))).toBe("3 open");
  });

  test("says the merges are unknown, after the count, where gh didn't answer", () => {
    const text = outstandingText(OPEN_TURNS, { ...OVER, isMergeKnown: false });

    expect(text.startsWith(MERGES_UNKNOWN)).toBe(true);
    expect(summaryOf(OUTSTANDING_TOOL, text)).toBe("3 open, merges unknown");
  });

  test("says nothing is open, where nothing is outstanding", () => {
    expect(summaryOf(OUTSTANDING_TOOL, outstandingText([turnOf("9efb08a1", "go", { replies: ["Prose."] })], OVER))).toBe(
      "nothing open",
    );
  });

  test("says the open items could not be read, where the transcript or the settings couldn't be", () => {
    expect([
      summaryOf(OUTSTANDING_TOOL, unreadText("no such file")),
      summaryOf(OUTSTANDING_TOOL, unreadSettingsText(["config.yaml: counts is a list"])),
    ]).toEqual(["could not be read", "could not be read"]);
  });

  test("is the result's first line, for a result the tool's builder didn't write", () => {
    expect(summaryOf(OUTSTANDING_TOOL, "Something else.\nMore.")).toBe("Something else.");
  });
});

describe("kanban_lint's summary", () => {
  test("is how many findings the lint gives", () => {
    expect([
      summaryOf(LINT_TOOL, draftLintText([finding(4)])),
      summaryOf(LINT_TOOL, draftLintText([finding(4), finding(9), finding(12)])),
    ]).toEqual(["1 finding", "3 findings"]);
  });

  test("says there are none, where the draft keeps every rule", () => {
    expect(summaryOf(LINT_TOOL, draftLintText([]))).toBe("no findings");
  });

  test("says no draft was given, where the call gave none", () => {
    expect(summaryOf(LINT_TOOL, NO_DRAFT)).toBe("no draft");
  });

  test("is the result's first line, for a result the lint didn't write, and empty for an empty one", () => {
    expect([summaryOf(LINT_TOOL, "Something else."), summaryOf(LINT_TOOL, "Two\nlines"), summaryOf(LINT_TOOL, "")]).toEqual([
      "Something else.",
      "Two",
      "",
    ]);
  });
});

describe("a tool's summary", () => {
  test("is the result's first line, for a tool that declares none", () => {
    expect(summaryOf(FIXTURE.name, "Did it.\nThe rest.", [FIXTURE])).toBe("Did it.");
  });

  test("is the result's first line, for a tool no definition names", () => {
    expect(summaryOf("kanban_later", "Did it.\nThe rest.")).toBe("Did it.");
  });

  test("draws no control character, each one a space, as no mark may hold one", () => {
    expect(summaryOf(FIXTURE.name, "Did\tit\u001b[31m.\r\nThe rest.", [FIXTURE])).toBe("Did it [31m.");
  });

  test("is empty for a result that isn't text, or none", () => {
    expect([summaryOf(LINT_TOOL, { content: [] }), summaryOf(LINT_TOOL, undefined)]).toEqual(["", ""]);
  });
});

describe("pluginToolName", () => {
  test("is the name the plugin registered a tool by, from the name the agent calls it by", () => {
    expect(pluginToolName(LINT_CALLED)).toBe(LINT_TOOL);
    expect(pluginToolName(TOOL_CALLED)).toBe(OPTIONS_TOOL);
  });

  test("is none for any other tool", () => {
    expect(
      [
        "Bash",
        "mcp__another-plugin__kanban_lint",
        calledAs("coding-agent-kanban-turns", ""),
        `x${LINT_CALLED}`,
      ].map(pluginToolName),
    ).toEqual([undefined, undefined, undefined, undefined]);
  });
});

describe("isPluginTool", () => {
  test("is whether the plugin registered a tool, by the name the agent calls it by", () => {
    expect(
      [
        LINT_CALLED,
        calledAs("coding-agent-kanban-turns", FIXTURE.name),
        "Bash",
        "mcp__another-plugin__kanban_lint",
        calledAs("coding-agent-kanban-turns", ""),
      ].map(isPluginTool),
    ).toEqual([true, true, false, false, false]);
  });
});

describe("toolUseRow", () => {
  const LINTED = call(LINT_CALLED, draftLintText([finding(4), finding(9)]));

  test("is one line for a plain call of the plugin's: the tool's name, the mark and its summary", () => {
    expect(toolUseRow(LINTED, MARK)).toEqual({ kind: "line", text: "kanban_lint · 2 findings" });
  });

  test("holds none of the call's input", () => {
    const draft = "A draft whose words are its own";
    const row = toolUseRow({ ...LINTED, input: { text: draft } } as never, MARK);

    expect(JSON.stringify(row)).not.toContain(draft);
  });

  test("is the tool's name alone while the call runs", () => {
    expect(toolUseRow(call(LINT_CALLED), MARK)).toEqual({ kind: "line", text: "kanban_lint" });
  });

  test("is the tool's name alone without a mark, before the settings are read or where they can't be used", () => {
    expect(toolUseRow(LINTED, undefined)).toEqual({ kind: "line", text: "kanban_lint" });
  });

  test("is one line for a tool registered with no row of its own, its result's first line its summary", () => {
    expect(toolUseRow(call(calledAs("coding-agent-kanban-turns", FIXTURE.name), "Did it.\nThe rest."), MARK, [FIXTURE])).toEqual({
      kind: "line",
      text: "fixture_tool · Did it.",
    });
  });

  test("is the engine's row under ctrl+o, after an error or an interruption", () => {
    expect(
      [{ isExpanded: true }, { isErrored: true }, { isInterrupted: true }].map((change) =>
        toolUseRow({ ...LINTED, ...change }, MARK),
      ),
    ).toEqual([{ kind: "engine" }, { kind: "engine" }, { kind: "engine" }]);
  });

  test("is the engine's row for a tool not the plugin's", () => {
    expect(toolUseRow(call("Bash", "ok"), MARK)).toEqual({ kind: "engine" });
  });
});

describe("toolResultRow", () => {
  const RESULT = { tool: LINT_CALLED, isExpanded: false, isErrored: false };

  test("draws nothing for a plain result of the plugin's, its row holding the summary", () => {
    expect(toolResultRow(RESULT)).toEqual({ kind: "nothing" });
  });

  test("is the engine's under ctrl+o or after an error", () => {
    expect([toolResultRow({ ...RESULT, isExpanded: true }), toolResultRow({ ...RESULT, isErrored: true })]).toEqual([
      { kind: "engine" },
      { kind: "engine" },
    ]);
  });

  test("is the engine's for a tool not the plugin's", () => {
    expect(toolResultRow({ ...RESULT, tool: "Bash" })).toEqual({ kind: "engine" });
  });
});
