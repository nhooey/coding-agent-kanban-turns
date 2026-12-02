import { describe, test } from "node:test";
import { expect } from "expect";

import {
  BLOCK,
  INPUT_SCHEMA,
  INSTRUCTIONS,
  INSTRUCTION_FRAGMENTS,
  ITEM_SCHEMA,
  ITEM_TOOL_CALLED,
  KINDS,
  LINT_CALLED,
  OUTSTANDING_CALLED,
  PLUGIN,
  PLUGIN_SKILL,
  TOOL,
  TOOL_CALLED,
  TOOL_DESCRIPTION,
  instructionsFor,
  turnIdSource,
  withInstructions,
} from "../../../src/protocol/instructions.ts";
import { FRAGMENTS } from "../../../src/protocol/fragments.ts";
import {
  filled,
  fragmentProblems,
  placeholderValues,
  unusedFragments,
} from "../../../src/protocol/prose.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import { verbsFor } from "../../../src/protocol/item-model.ts";
import { INPUT_IN_WORDS } from "../../../src/protocol/item-tool.ts";
import { inWords } from "../../../src/text/words.ts";
import { itemsOf } from "../../../src/protocol/options-input.ts";

const engineBlocks: readonly Readonly<{ name: string; text: string }>[] = [
  { name: "claudeMd", text: "the instruction files" },
  { name: "currentDate", text: "Today's date is 2026-11-17." },
];

describe("the instructions", () => {
  test("name the tool as the agent calls it, the one the plugin registers", () => {
    expect(TOOL_CALLED).toBe(`mcp__${PLUGIN}__${TOOL}`);
    expect(INSTRUCTIONS).toContain(`\`${TOOL_CALLED}\``);
  });

  test("are written around whatever tool name they are given", () => {
    expect(instructionsFor("some_tool")).toContain("`some_tool`");
    expect(instructionsFor("some_tool")).not.toContain(TOOL);
  });

  test("say when to call it, what its input holds and what a click does", () => {
    [
      "right before writing a final response that holds Decide items",
      "for a number both give, the later call's options win, and an item the later call leaves out stays raised",
      "or, for an earlier turn's open item raised again as `",
      "kanban_outstanding` gives it, that turn's id",
      "for an earlier turn's item raised again, `number` is its own, as `",
      "each Decide item's summary and its options' names word for word as called",
      "where each item it writes keeps its summary and its options' letters and names as called",
      "A list that rewords an item's summary or an option's name prints as written",
      "an item whose summary it rewords has its button in the pane alone",
      "names each difference between the list and the response's calls, by item number, option letter, summary and option name",
      "An item whose turn isn't this turn's id is held as one raised again, by its summary and its options' letters and names as called, wherever the list writes it, so a new item gives this turn's id; calls that raise only items again hold the list to nothing",
      "An item whose turn isn't this turn's id is held as one raised again, by its summary and its options' letters and names as called, wherever the list writes it, so a new item gives this turn's id; calls that raise only items again, as an `open` reprint's do, hold the list to nothing",
      '`{"items": [...]}`',
      "`turn`",
      "`number` and `summary`",
      "`radio` or `checkbox`",
      "from the item's option glyphs (🔘 or 🔲)",
      "`letter`, `name` and `consequence`",
      "its ➕ and ➖ lines",
      "`pros` and `cons`",
      "such as `0f311c94.Decide.2.B`",
      "sends nothing",
      "exactly as you would without the tool",
    ].forEach((phrase) => expect(INSTRUCTIONS).toContain(phrase));
  });

  test("say an item printed again is answered by its button or its reference with its turn, since a bare answer settles by its called number", () => {
    expect(INSTRUCTIONS).toContain(
      "An item printed again is answered by its button, or by its reference with its turn, `<turn>.Decide.<n>.<letter>`, the turn and number its `(from …)` tag gives: a bare answer such as `2.B` settles by the number the item was called with, not the one printed.",
    );
  });

  test("leave how a list numbers an earlier turn's item raised again to the list's own numbering", () => {
    expect(INSTRUCTIONS).not.toContain("the list writes it at that number");
  });

  test("open with a line naming the plugin's skill, saying the block is its format and what it leaves out, so it needn't be loaded", () => {
    const [opening] = INSTRUCTIONS.split("\n");

    expect(opening?.startsWith(`This block is the \`${PLUGIN_SKILL}\` skill's format,`)).toBe(true);
    expect(opening).toContain("without its worked examples or its preferences files");
    expect(opening).toContain("needn't be loaded");
    expect(INSTRUCTION_FRAGMENTS[0]).toBe("block");
  });

  test("govern alone, deferring to no copy of the skill installed apart from the plugin", () => {
    ["installed apart from the plugin", "that copy governs", "governs"].forEach((phrase) =>
      expect(INSTRUCTIONS).not.toContain(phrase),
    );
  });
});

describe("the instructions on the item tool", () => {
  test("come last, naming the tool as the agent calls it, or as they are given it", () => {
    expect(INSTRUCTION_FRAGMENTS.at(-1)).toBe("item-tool");
    expect(INSTRUCTIONS).toContain(`the tool \`${ITEM_TOOL_CALLED}\``);
    expect(instructionsFor("t", "o", "l", "the_item")).toContain("the tool `the_item`");
    expect(instructionsFor("t", "o", "l", "the_item")).not.toContain(ITEM_TOOL_CALLED);
  });

  test("teach a raise once and changes by id, an edit against a raise again, the result's count line, the events the tool's actor may fire, a refusal, the watched link, the board, and a subagent's call and one while no turn runs", () => {
    [
      "Raise an item once, with a `raise` event",
      "The result opens on a line counting what the call did",
      "`item` left out of an event that creates an item, `raise`.",
      `The events you may declare are ${inWords(verbsFor(SPEC.item, SPEC["item-tool"].actor).map((verb) => `\`${verb}\``))};`,
      `Your events are by \`${SPEC["item-tool"].actor}\`.`,
      `\`${SPEC.item["id-mark"]}1\``,
      "Change an item by later events naming its id, never by raising it again.",
      "Input: `{\"events\": [...]}`, one entry per event, in order, each `{\"verb\": ..., \"item\": ..., \"args\": {...}}`,",
      "A refused event changes nothing, and the result names it by its place in the call and says why, and, where the spec says, what in it was wrong; the events around it stand.",
      `An item owned by \`${SPEC.item.invariants.unwatched.of.owner}\`, outside the session, is closed by a report or by an event such as its raiser's \`withdraw\` or one of the \`${SPEC.item.person}\`'s.`,
      "with no events to read the board",
      "After a compaction, call it so before you name an item by its id: the plugin puts the same board in the context of the next prompt sent between turns, and neither a prompt sent while a turn runs nor",
      "a subagent's call is denied",
      "a call while no turn runs, as in a headless session, is denied too, and declares nothing",
      "a task list of the harness's holds none of the session's items",
      "Correct an item's words with an `edit` event on its id",
      "The item keeps its id, state, owner and links, so the reply and the person go on naming it by that id.",
      "A letter names one option for the item's whole life: to change an option's words, give them a letter the item never had and leave the old one out, which retires it, and a pick of a retired letter is refused.",
      "Changing the default option's words takes the new letter and `default` naming it, as the default's letter is never left out without one in its place.",
      "`default` only moves a default the question was raised with: a question the person saw with no default gets none.",
      "Raise an item again, with a `raise` event giving `supersedes`, only for another question or task, never for the same one in other words.",
    ].forEach((phrase) => expect(INSTRUCTIONS).toContain(phrase));
  });
});

describe("PLUGIN_SKILL", () => {
  test("is the plugin's name and the spec's skill name, as Claude Code names a plugin's skill", () => {
    expect(PLUGIN_SKILL).toBe(`${PLUGIN}:${SPEC.skill.name}`);
  });
});

describe("turnIdSource", () => {
  test("follows the turn id's length", () => {
    expect(turnIdSource(8)).toBe("the first 8 characters");
    expect(turnIdSource(6)).toBe("the first 6 characters");
  });

  test("is how the instructions and the schema say where the turn id comes from, by the spec's length", () => {
    const source = turnIdSource(SPEC.reference["turn-id"].length);

    expect(INSTRUCTIONS).toContain(`the turn id, ${source} of the latest prompt's promptId`);
    expect(ITEM_SCHEMA.properties.turn.description).toBe(
      `The turn id, ${source} of this turn's promptId, or of the earlier turn's for its open item raised again as kanban_outstanding gives it.`,
    );
  });
});

const values = placeholderValues(SPEC, {
  plugin: PLUGIN,
  tool: TOOL_CALLED,
  "outstanding-tool": OUTSTANDING_CALLED,
  "lint-tool": LINT_CALLED,
  "item-tool": ITEM_TOOL_CALLED,
  ...INPUT_IN_WORDS,
  "roll-up-drafter": `The tool \`${OUTSTANDING_CALLED}\` drafts`,
});

describe("the instructions' fragments", () => {
  test("are every fragment but the derived skill's own, its description, preferences, scripts and examples", () => {
    expect(unusedFragments(Object.keys(FRAGMENTS), [INSTRUCTION_FRAGMENTS])).toEqual([
      "examples",
      "preferences",
      "scripts",
      "skill-description",
    ]);
  });

  test("each find a value in the spec for every placeholder", () => {
    expect(fragmentProblems(FRAGMENTS, values)).toEqual([]);
  });

  test("are each in the instructions, filled from the spec, in their order", () => {
    const at = INSTRUCTION_FRAGMENTS.map((name) =>
      INSTRUCTIONS.indexOf(filled(FRAGMENTS[name], values)),
    );

    expect(at.every((n) => n >= 0)).toBe(true);
    expect(at).toEqual(at.toSorted((a, b) => a - b));
    expect(INSTRUCTIONS).not.toContain("{{");
  });
});

describe("the instructions teach the whole format", () => {
  test("hold every list's header, as a final response writes it", () => {
    Object.values(SPEC.lists).forEach((list) =>
      expect(INSTRUCTIONS).toContain(`${list.glyph} **${list.header}:**`),
    );
  });

  test("hold the roll-up's header, its count line and the 🔖 tag", () => {
    expect(INSTRUCTIONS).toContain(`${SPEC["roll-up"].glyph} **${SPEC["roll-up"].header}:**`);
    expect(INSTRUCTIONS).toContain(`${SPEC["roll-up"].glyph} ${SPEC["roll-up"]["count-label"]}: `);
    expect(INSTRUCTIONS).toContain(SPEC.tag.glyph);
  });

  test("name every command and its synonyms", () => {
    Object.entries(SPEC.commands.names).forEach(([name, command]) =>
      [name, ...command.synonyms].forEach((word) =>
        expect(INSTRUCTIONS).toContain(`\`${word}\``),
      ),
    );
  });

  test("tell an item that blocks other work to end on the line naming what it frees, by the spec's label", () => {
    expect(INSTRUCTIONS).toContain(filled(FRAGMENTS["frees"], values));
    expect(INSTRUCTIONS).toContain(`\`${SPEC.frees.label}:\``);
    expect(INSTRUCTIONS).toContain(values["example.frees"]);
  });

  test("give the rules a parser can't check", () => {
    [
      "A progress update is any text the agent writes between tool calls",
      "names its subject, never its category",
      "a ➕ line for what it gains and a ➖ line for what it costs",
      "A question is never a choice.",
      "The roll-up interval.",
      "otherwise the final response closes on one count line",
    ].forEach((phrase) => expect(INSTRUCTIONS).toContain(phrase));
  });
});

describe("the tool's input schema", () => {
  test("describes an option's letters, list and lines from the spec", () => {
    const option = ITEM_SCHEMA.properties.options.items.properties;

    expect(ITEM_SCHEMA.properties.number.description).toBe(
      "The item number in the Decide list; for an earlier turn's item raised again, its own number, as kanban_outstanding gives it.",
    );
    expect(option.letter.description).toBe(
      "The capital letter, A, B, C and on, in the options' order.",
    );
    expect(option.pros.description).toBe("The option's ➕ lines, without the ➕.");
    expect(option.cons.description).toBe("The option's ➖ lines, without the ➖.");
    expect(ITEM_SCHEMA.properties.list.enum).toEqual(["Decide"]);
    expect(ITEM_SCHEMA.properties.ref.description).toBe(
      "`<turn>.Decide.<number>`; filled in when left out.",
    );
  });
});

describe("adding the instructions to the context", () => {
  test("appends them as the plugin's block and keeps the others in order", () => {
    expect(withInstructions({ blocks: engineBlocks }).blocks).toEqual([
      ...engineBlocks,
      { name: BLOCK, text: INSTRUCTIONS },
    ]);
  });

  test("keeps the context's other fields", () => {
    const files = [{ path: "/work/AGENTS.md" }];

    expect(
      withInstructions({ blocks: engineBlocks, instructionFiles: files })
        .instructionFiles,
    ).toBe(files);
  });

  test("holds one copy however often it runs", () => {
    const twice = withInstructions(withInstructions({ blocks: engineBlocks }));

    expect(twice.blocks.filter((block) => block.name === BLOCK)).toHaveLength(
      1,
    );
  });
});

const option = {
  letter: "A",
  name: "Keep it",
  consequence: "nothing moves",
  pros: ["cheap"],
  cons: ["slow"],
};

const item = {
  turn: "0f311c94",
  list: "Decide",
  number: 2,
  summary: "Which cache to keep",
  kind: "radio",
  ref: "0f311c94.Decide.2",
  frees: ["0f311c94.Todo.1"],
  supersedes: ["682e71fb.Decide.1"],
  options: [option],
};

const without = (
  record: Readonly<Record<string, unknown>>,
  field: string,
): Readonly<Record<string, unknown>> =>
  Object.fromEntries(Object.entries(record).filter(([key]) => key !== field));

const accepts = (candidate: unknown): boolean =>
  itemsOf({ items: [candidate] }).length === 1;

describe("the tool's schema", () => {
  test("covers every field of the example item and its option", () => {
    expect(Object.keys(ITEM_SCHEMA.properties).sort()).toEqual(
      Object.keys(item).sort(),
    );
    expect(
      Object.keys(ITEM_SCHEMA.properties.options.items.properties).sort(),
    ).toEqual(Object.keys(option).sort());
  });

  test("requires exactly the item fields itemsOf won't do without", () => {
    expect(
      Object.keys(ITEM_SCHEMA.properties).filter(
        (field) => !accepts(without(item, field)),
      ),
    ).toEqual([...ITEM_SCHEMA.required]);
  });

  test("requires exactly the option fields itemsOf won't do without", () => {
    const options = ITEM_SCHEMA.properties.options.items;

    expect(
      Object.keys(options.properties).filter(
        (field) => !accepts({ ...item, options: [without(option, field)] }),
      ),
    ).toEqual([...options.required]);
  });

  test("takes every kind the spec holds, and the instructions teach each of them", () => {
    const kinds = Object.entries(SPEC.options.kinds);

    expect(ITEM_SCHEMA.properties.kind.enum).toEqual(KINDS);
    expect(KINDS).toEqual(kinds.map(([name]) => name));
    kinds.forEach(([name, kind]) => {
      expect(INSTRUCTIONS).toContain(`\`${name}\``);
      expect(INSTRUCTIONS).toContain(kind.glyph);
    });
  });

  test("gives the kind an item takes when it names none, the one itemsOf fills in", () => {
    const [read] = itemsOf({ items: [without(item, "kind")] });

    expect(ITEM_SCHEMA.properties.kind.description).toBe(
      `From the item's option glyphs; ${read?.kind ?? ""} when left out.`,
    );
    expect(read?.kind).toBe("radio");
  });

  test("is the items array of the tool's input", () => {
    expect(INPUT_SCHEMA.required).toEqual(["items"]);
    expect(INPUT_SCHEMA.properties.items.items).toBe(ITEM_SCHEMA);
  });

  test("names in the instructions every field the agent fills in", () => {
    [
      ...ITEM_SCHEMA.required,
      "kind",
      "frees",
      "supersedes",
      ...Object.keys(ITEM_SCHEMA.properties.options.items.properties),
    ].forEach((field) => expect(INSTRUCTIONS).toContain(`\`${field}\``));
  });

  test("tells an item that restates an earlier one to name it in supersedes, which supersedes it", () => {
    const [read] = itemsOf({ items: [item] });

    expect(read?.supersedes).toEqual(["682e71fb.Decide.1"]);
    expect(ITEM_SCHEMA.properties.supersedes.description).toContain('`["<turn>.Decide.<n>"]`');
    expect(INSTRUCTIONS).toContain(filled(FRAGMENTS["tool"], values).split("\n").find((line) => line.includes("`supersedes`")) ?? "-");
    expect(INSTRUCTIONS).toContain('`["<turn>.Decide.<n>"]`, such as `["0f311c94.Decide.2"]`');
  });
});

describe("the tool's description", () => {
  test("says where the buttons go, when to call it and that a click sends nothing", () => {
    [
      "just under the final response",
      "the plugin's pane",
      "right before writing the final response",
      "nothing is sent",
    ].forEach((phrase) => expect(TOOL_DESCRIPTION).toContain(phrase));
  });

  test("says the buttons stand in the list's place where it writes each item as called", () => {
    [
      "in place of the final response's one Decide list where each item it writes keeps its summary and its options' letters and names word for word as called",
      "else just under the final response for each item whose summary it writes as called",
    ].forEach((phrase) => expect(TOOL_DESCRIPTION).toContain(phrase));
    expect(TOOL_DESCRIPTION).not.toContain("every one and no other");
  });

  test("says a later call adds its items, its options winning for a number given twice", () => {
    expect(TOOL_DESCRIPTION).toContain(
      "A later call before the same response adds its items: a number given twice takes the later call's options, and an item it leaves out stays raised.",
    );
    expect(TOOL_DESCRIPTION).not.toContain("Call it once");
  });

  test("describes the input's shape itself, naming no script that prints it", () => {
    ["turn id", "number", "summary", "kind", "supersedes", "letter", "name", "consequence", "pros", "cons"].forEach(
      (field) => expect(TOOL_DESCRIPTION).toContain(field),
    );
    expect(TOOL_DESCRIPTION).not.toContain("outstanding.py");
  });
});
