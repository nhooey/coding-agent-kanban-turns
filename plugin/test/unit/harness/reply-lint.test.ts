// The reply lint's own tests: what the golden cases' replies don't show,
// spec/cases/lint-*.yaml holding a reply that breaks each rule; and its
// rules on a draft's Decide list beside the turn's kanban_options calls,
// which no golden case states, the CLI that runs them knowing no calls.

import { describe, test } from "node:test";
import { expect } from "expect";
import { readFileSync } from "node:fs";

import { parseYaml } from "../../../src/config/config.ts";
import {
  RULES,
  RULE_NAMES,
  draftFindings,
  draftLintText,
  findingLine,
  indentOf,
  isKanbanReply,
  lintReply,
  replyLintText,
} from "../../../src/harness/reply-lint.ts";
import { CALL_RULES, CALL_RULE_NAMES, answerCall, callFindings, runningCall } from "../../../src/harness/call-lint.ts";
import type { HeldCall } from "../../../src/harness/call-lint.ts";
import type { ResponseCalls } from "../../../src/harness/claude-code.ts";
import { DECIDE } from "../../../src/protocol/rules.ts";
import { listSpan } from "../../../src/views/links.ts";
import { cellWidth } from "../../../src/text/cells.ts";
import { CASE_SCHEMA_FILE } from "../../../tools/spec/cases.ts";
import type { DecideItem } from "../../../types/index.d.ts";

const lines = (...text: readonly string[]): string => `${text.join("\n")}\n`;

const DONE = ["✅ **Done:**  ", "▔▔▔▔▔▔▔▔"] as const;

describe("lintReply", () => {
  test("finds nothing in a reply that keeps every rule", () => {
    expect(
      lintReply(
        lines(
          "The rerun passed.",
          "",
          ...DONE,
          "1. **Test suite rerun after the fix**  ",
          "   412 passed and 0 failed.",
          "   ⠀",
          "2. **Tokenizer fix in commit `a1b2c3d`**",
          "",
          "🧠 **Decide:**  ",
          "▔▔▔▔▔▔▔▔▔▔",
          "1. **Which cache to keep**  ",
          "   🔘 A. **Disk**: it survives restarts.",
          "      ➕ Faster cold starts.",
          "   🔘 B. **Memory**: simpler.",
          "",
          "| Step | Minutes |",
          "| ---- | ------- |",
          "| Lock | 6       |",
          "",
          "📌 Outstanding: 🧠 1",
        ),
      ),
    ).toEqual([]);
  });

  test("finds nothing in a plain reply", () => {
    expect(lintReply("Done: the tests pass.")).toEqual([]);
  });

  test("reads nothing inside a fence", () => {
    expect(
      lintReply(
        lines(...DONE, "1. **One**", "", "```text", "1. **Two** after", "▔▔", "```"),
      ),
    ).toEqual([]);
  });

  test("lets a list under a topic header number on from the topics before", () => {
    expect(
      lintReply(
        lines(
          "**The loader**  ",
          "══════════",
          ...DONE,
          "1. **One**",
          "",
          "**The cache**  ",
          "═════════",
          ...DONE,
          "2. **Two**",
        ),
      ),
    ).toEqual([]);
  });

  test("reads a numbered list's own numbers alone where no topic header is", () => {
    expect(lintReply(lines(...DONE, "1. **One**", "", ...DONE, "1. **Two**"))).toEqual([]);
  });

  test("counts an emoji 2 columns and bold markers none in a header's width", () => {
    expect(lintReply(lines("📌 **Outstanding from previous turns:**  ", "━".repeat(35)))).toEqual([]);
    expect(lintReply(lines("📌 **Outstanding from previous turns:**  ", "━".repeat(34)))).toEqual([
      {
        line: 2,
        rule: "underline-width",
        detail: "it is 34 columns wide; the header is 35",
      },
    ]);
  });

  test("finds a separator outside any list item", () => {
    expect(lintReply(lines("Some prose.", "⠀"))).toEqual([
      {
        line: 2,
        rule: "separator-indent",
        detail: "it is at column 0, outside any list item",
      },
    ]);
  });

  test("finds a separator right under a header's underline", () => {
    expect(lintReply(lines(...DONE, "⠀", "1. **One**"))).toEqual([
      { line: 3, rule: "stray-separator" },
    ]);
  });

  test("finds a blank line under a separator where the list goes on, not where it ends", () => {
    expect(
      lintReply(lines(...DONE, "1. **One**  ", "   It ran.", "   ⠀", "", "2. **Two**")),
    ).toEqual([{ line: 6, rule: "blank-beside-separator" }]);
    expect(
      lintReply(lines(...DONE, "1. **One**  ", "   It ran.", "   ⠀", "", "Prose.")),
    ).toEqual([]);
  });

  test("gives its findings in line order", () => {
    expect(
      lintReply(
        lines(...DONE, "1. **One** text", "2. **Two**", "   It ran.", "Prose."),
      ),
    ).toEqual([
      { line: 3, rule: "text-after-summary" },
      {
        line: 4,
        rule: "no-separator",
        detail: "this item is multi-line",
      },
      { line: 4, rule: "no-hard-break" },
      { line: 6, rule: "list-not-ended" },
    ]);
  });

  test("says where a separator's list's items start, and which item is multi-line", () => {
    expect(
      lintReply(
        lines(...DONE, "1. **One**  ", "   It ran.", "  ⠀", "2. **Two**"),
      ),
    ).toEqual([
      {
        line: 5,
        rule: "separator-indent",
        detail: "it is at column 2; its list's items, from line 3, start at column 3",
      },
    ]);
    expect(
      lintReply(lines(...DONE, "1. **One**  ", "   It ran.", "2. **Two**")),
    ).toEqual([
      {
        line: 5,
        rule: "no-separator",
        detail: "the item at line 3 is multi-line",
      },
    ]);
  });

  test("says where a list under a topic header should start", () => {
    expect(
      lintReply(
        lines(
          "**The loader**  ",
          "══════════",
          ...DONE,
          "1. **One**",
          "",
          "**The cache**  ",
          "═════════",
          ...DONE,
          "1. **Two**",
        ),
      ),
    ).toEqual([
      {
        line: 11,
        rule: "list-renumbered",
        detail: "this Done list starts at 2, not 1",
      },
    ]);
  });

  test("finds nothing in an option's letters, any of the reference grammar's, Y and N among them", () => {
    const DECIDE = ["🧠 **Decide:**  ", "▔▔▔▔▔▔▔▔▔▔", "1. **Ship tonight?**  "];

    expect(
      lintReply(lines(...DECIDE, "   🔘 Y. **Ship it**: it goes out.", "   🔘 N. **Hold it**: it waits.")),
    ).toEqual([]);
    expect(
      lintReply(lines(...DECIDE, "   🔘 A. **Ship it**: it goes out.", "   🔘 B. **Hold it**: it waits.")),
    ).toEqual([]);
  });
});

describe("indentOf", () => {
  test("counts leading spaces alone, as the skill's lint does", () => {
    expect(indentOf("   It ran.")).toBe(3);
    expect(indentOf("  It ran.")).toBe(0);
    expect(indentOf("  It ran.")).toBe(1);
    expect(indentOf("\tIt ran.")).toBe(0);
  });

  test("leaves a line indented by U+00A0 a line of the list's own prose, no indented one", () => {
    expect(
      lintReply(
        lines(...DONE, "1. **One**  ", "   It ran.", "   ⠀", "2. **Two**  ", "   It ran."),
      ),
    ).toEqual([{ line: 7, rule: "list-not-ended" }]);
  });

  test("reads a line of U+00A0 alone as a line of whitespace", () => {
    expect(
      lintReply(lines(...DONE, "1. **One**  ", "   It ran.", "   ", "2. **Two**")),
    ).toEqual([
      { line: 5, rule: "whitespace-line" },
      {
        line: 6,
        rule: "no-separator",
        detail: "the item at line 3 is multi-line",
      },
    ]);
  });
});

describe("a header's width, beside the skill's", () => {
  // The skill's `_width` counts code points: U+FE0F none, a wide one 2.
  // `cellWidth` counts graphemes, as the terminal draws them. These pin
  // where the two part.
  test("counts an emoji with U+FE0F after it 2, where the skill counts 1", () => {
    expect(cellWidth("🖥️")).toBe(2);
  });

  test("counts a ZWJ sequence and a skin-tone modifier 2 each, where the skill counts each wide part", () => {
    expect(cellWidth("👨‍👩‍👧")).toBe(2);
    expect(cellWidth("👍🏽")).toBe(2);
  });

  test("agrees with the skill on a plain emoji and bold markers", () => {
    expect(cellWidth("✅ Done:")).toBe(8);
  });
});

describe("the lint's rules", () => {
  test("are the rules the golden cases' schema names, in its order", () => {
    const schema = parseYaml(
      readFileSync(new URL(`../../../${CASE_SCHEMA_FILE}`, import.meta.url), "utf8"),
    );
    const rules =
      "value" in schema
        ? (
            schema.value as {
              definitions: { finding: { properties: { rule: { enum: string[] } } } };
            }
          ).definitions.finding.properties.rule.enum
        : [];

    expect(RULE_NAMES).toEqual(rules);
  });

  test("each say what to do", () => {
    expect(RULE_NAMES.filter((rule) => RULES[rule].length === 0)).toEqual([]);
  });

  test("name the separator by its code point", () => {
    expect(RULES["whitespace-line"]).toContain("U+2800");
  });
});

describe("findingLine", () => {
  test("gives the line, the rule and what to do", () => {
    expect(findingLine({ line: 5, rule: "no-separator" })).toBe(
      `5: [no-separator] ${RULES["no-separator"]}`,
    );
  });

  test("gives what the finding found there after what to do", () => {
    expect(
      findingLine({ line: 2, rule: "underline-width", detail: "it is 6 columns wide; the header is 8" }),
    ).toBe(`2: [underline-width] ${RULES["underline-width"]}; it is 6 columns wide; the header is 8`);
  });
});

const FOUND = [
  { line: 2, rule: "underline-width" },
  { line: 5, rule: "no-separator" },
] as const;

describe("draftLintText", () => {
  test("says the draft keeps every rule, where there's nothing", () => {
    expect(draftLintText([])).toBe("The lint finds nothing: the draft keeps every rule it checks.");
  });

  test("gives how many findings, then each on its line", () => {
    expect(draftLintText(FOUND)).toBe(
      [
        "The lint finds 2 findings; fix each before sending the response:",
        ...FOUND.map(findingLine),
      ].join("\n"),
    );
    expect(draftLintText(FOUND.slice(0, 1))).toContain("finds 1 finding;");
  });
});

describe("replyLintText", () => {
  test("is empty where there's nothing", () => {
    expect(replyLintText([])).toBe("");
  });

  test("names the last final response, then each finding on its line", () => {
    expect(replyLintText(FOUND)).toBe(
      [
        "The reply lint finds 2 findings in the last final response; keep these rules in the next one:",
        ...FOUND.map(findingLine),
      ].join("\n"),
    );
  });
});

/** The summaries the calls give, as the draft writes them. */
const CALLED_SUMMARIES: Readonly<Record<number, string>> = { 1: "Which cache to keep", 2: "Ship tonight?" };

/** The options' names the calls give, by letter, as the draft writes them. */
const CALLED_NAMES: Readonly<Record<string, string>> = { A: "Disk", B: "Memory", Y: "Ship", N: "Hold" };

/** A Decide item as a `kanban_options` call raises it, of the turn `turn`, its options by letter. */
const called = (number: number, letters: readonly string[], turn = "9efb08a1"): DecideItem => ({
  turn,
  list: "Decide",
  number,
  summary: CALLED_SUMMARIES[number] ?? `Item ${number}`,
  kind: "radio",
  ref: `${turn}.Decide.${number}`,
  options: letters.map((letter) => ({ letter, name: CALLED_NAMES[letter] ?? `Option ${letter}` })),
});

// A draft whose Decide list writes item 1 with options A and B, and item 2
// with Y and N, every summary and option name as called.
const DRAFT = lines(
  "Some work.",
  "",
  "🧠 **Decide:**  ",
  "▔▔▔▔▔▔▔▔▔▔",
  "1. **Which cache to keep**  ",
  "   🔘 A. **Disk**",
  "   🔘 B. **Memory**",
  "   ⠀",
  "2. **Ship tonight?**  ",
  "   🔘 Y. **Ship**",
  "   🔘 N. **Hold**",
);
const CALL = [called(1, ["A", "B"]), called(2, ["Y", "N"])];

/** The calls' items as the turn's own, none raised again. */
const own = (items: readonly DecideItem[]): HeldCall => ({ own: items, again: [] });

describe("callFindings", () => {
  test("finds nothing where the list writes the calls' items as called, by number, letter, summary and name, in whatever order the calls give them", () => {
    expect(callFindings(DRAFT, own(CALL))).toEqual([]);
    expect(callFindings(DRAFT, own([...CALL].reverse()))).toEqual([]);
  });

  test("checks nothing against the calls where the caller doesn't know them", () => {
    expect(callFindings(DRAFT, undefined)).toEqual([]);
  });

  test("names each Decide list past the first, whatever the calls, and holds neither against them", () => {
    const twice = { line: 14, rule: "list-twice", detail: "the draft writes 2 Decide lists" };
    expect(callFindings(`${DRAFT}${DRAFT}`, own([]))).toEqual([twice]);
    expect(callFindings(`${DRAFT}${DRAFT}`, own(CALL))).toEqual([twice]);
    expect(callFindings(`${DRAFT}${DRAFT}`, undefined)).toEqual([twice]);
  });

  // DRAFT's Decide list alone, from its header to its last line.
  const LIST = DRAFT.split("\n").slice(2, 11);

  test("names nothing of a draft grouped by topic, as open and reassess group theirs, a Decide list in each topic", () => {
    const grouped = lines("**The loader**  ", "══════════", ...LIST, "", "**The cache**  ", "═════════", ...LIST);
    expect(callFindings(grouped, own(CALL))).toEqual([]);
    expect(callFindings(grouped, undefined)).toEqual([]);
  });

  test("names a second Decide list under one topic", () => {
    expect(callFindings(lines("**The loader**  ", "══════════", ...LIST, ...LIST), undefined)).toEqual([
      { line: 12, rule: "list-twice", detail: "the draft writes 2 Decide lists under one topic" },
    ]);
  });

  test("names each item whose summary isn't the call's, at its line, the other items' as called", () => {
    const reworded = DRAFT.replace("Ship tonight?", "Ship it tonight?");
    expect(callFindings(reworded, own(CALL))).toEqual([
      {
        line: 9,
        rule: "summary-not-in-call",
        detail: `item Decide.2's summary is "Ship it tonight?"; the call's is "Ship tonight?"`,
      },
    ]);
    expect(callFindings(DRAFT.replace("**Which cache to keep**", "Which cache to keep"), own(CALL))).toEqual([
      {
        line: 5,
        rule: "summary-not-in-call",
        detail: `item Decide.1 writes no bold summary; the call's is "Which cache to keep"`,
      },
    ]);
  });

  test("holds the summaries to the last call's for a number two calls give", () => {
    expect(callFindings(DRAFT, own([...CALL, { ...called(1, ["A", "B"]), summary: "Keep which cache?" }]))).toEqual([
      {
        line: 5,
        rule: "summary-not-in-call",
        detail: `item Decide.1's summary is "Which cache to keep"; the call's is "Keep which cache?"`,
      },
    ]);
  });

  test("matches a summary as the drawing does, its bold, code marks and trailing colon aside", () => {
    expect(callFindings(DRAFT.replace("Which cache to keep", "Which `cache` to keep:"), own(CALL))).toEqual([]);
  });

  test("names each option whose name isn't the call's, at its line, its bold and code marks aside", () => {
    expect(callFindings(DRAFT.replace("**Memory**", "**RAM**"), own(CALL))).toEqual([
      {
        line: 7,
        rule: "name-not-in-call",
        detail: `option B of item Decide.1 is named "RAM"; the call's is "Memory"`,
      },
    ]);
    expect(callFindings(DRAFT.replace("**Disk**", "**`Disk`**"), own(CALL))).toEqual([]);
  });

  test("names an item in the list and not the call, one finding for each", () => {
    expect(callFindings(DRAFT, own([called(1, ["A", "B"])]))).toEqual([
      { line: 9, rule: "item-not-in-call", detail: "item Decide.2 is in the list and not in the call" },
    ]);
  });

  test("names an item in the call and not the list, at the list's header", () => {
    expect(callFindings(DRAFT, own([...CALL, called(3, ["A", "B"])]))).toEqual([
      { line: 3, rule: "item-not-in-list", detail: "item Decide.3 is in the call and not in the list" },
    ]);
  });

  test("names an option letter in the list and not the call, and one in the call and not the list, one finding each", () => {
    expect(callFindings(DRAFT, own([called(1, ["A", "C"]), called(2, ["Y", "N"])]))).toEqual([
      { line: 5, rule: "letter-not-in-list", detail: "option C of item Decide.1 is in the call and not in the list" },
      { line: 7, rule: "letter-not-in-call", detail: "option B of item Decide.1 is in the list and not in the call" },
    ]);
  });

  test("names a list with no call, and a call with no list", () => {
    expect(callFindings(DRAFT, own([]))).toEqual([
      { line: 3, rule: "list-without-call", detail: "the list writes items 1 and 2" },
    ]);
    expect(callFindings(lines("Some work."), own(CALL))).toEqual([
      { line: 1, rule: "call-without-list", detail: "the calls hold items 1 and 2" },
    ]);
    expect(callFindings(lines("Some work."), own([]))).toEqual([]);
  });

  test("holds the list to the last call's options where two calls give one item", () => {
    expect(callFindings(DRAFT, own([called(1, ["A", "C"]), ...CALL]))).toEqual([]);
  });

  test("say what to do, naming the tool", () => {
    expect(CALL_RULE_NAMES.filter((rule) => !CALL_RULES[rule].includes("kanban_options"))).toEqual([]);
  });

  test("make no claim about where the buttons stand for a summary or a name written other than as called", () => {
    expect(CALL_RULES["summary-not-in-call"]).toBe(
      "a Decide item whose summary isn't the one the kanban_options call gives it, word for word, its bold, code marks and a trailing colon aside: write the summary as called",
    );
    expect(CALL_RULES["name-not-in-call"]).toBe(
      "an option whose name isn't the one the kanban_options call gives it, word for word, its bold and code marks aside: write the name as called",
    );
  });
});

/** A response of the turn `turn`, its calls' items, answered with `texts` where any are given. */
const response = (turn: string, items: readonly DecideItem[], texts: readonly string[] = []): ResponseCalls => ({
  turn,
  answered: texts.length > 0,
  texts,
  items,
});

// An earlier turn's items that a kanban_outstanding re-raise names by their
// own turn, and that turn's response, which raised them.
const RERAISED = called(1, ["A", "B"], "0000aaaa");
const RERAISED_3 = called(3, ["A", "B"], "0000aaaa");
const EARLIER = response("0000aaaa", [RERAISED, RERAISED_3], ["The earlier answer."]);

// An item of another turn, named by a turn id no earlier turn's response
// raised it under, a stale one.
const STALE = called(1, ["A", "B"], "0000bbbb");

describe("runningCall", () => {
  test("is the last response's kanban_options items, and none where there's no turn", () => {
    expect(runningCall([response("0000aaaa", [called(1, ["A"], "0000aaaa")]), response("9efb08a1", [])])).toEqual(own([]));
    expect(runningCall([response("9efb08a1", CALL)])).toEqual(own(CALL));
    expect(runningCall([])).toBeUndefined();
  });

  test("is only the calls since the turn's last answer, a second final response holding its own items", () => {
    const responses = [response("9efb08a1", CALL, ["The first answer."]), response("9efb08a1", [called(3, ["A", "B"])])];
    expect(runningCall(responses)).toEqual(own([called(3, ["A", "B"])]));
  });

  test("holds an earlier turn's item raised again apart from the turn's own, whatever its number", () => {
    expect(runningCall([EARLIER, response("9efb08a1", [RERAISED, ...CALL])])).toEqual({ own: CALL, again: [RERAISED] });
    expect(runningCall([EARLIER, response("9efb08a1", [RERAISED_3, ...CALL])])).toEqual({ own: CALL, again: [RERAISED_3] });
  });

  test("holds an item of another turn apart from the turn's own, whether or not an earlier turn's response raised it", () => {
    expect(runningCall([response("9efb08a1", [STALE, ...CALL])])).toEqual({ own: CALL, again: [STALE] });
    expect(runningCall([EARLIER, response("9efb08a1", [STALE, ...CALL])])).toEqual({ own: CALL, again: [STALE] });
  });
});

describe("answerCall", () => {
  test("is the items of the latest response that answered with the text, of its turn alone", () => {
    const responses = [
      response("0000aaaa", [called(1, ["A"], "0000aaaa")], ["Same text."]),
      response("9efb08a1", [RERAISED, ...CALL], ["  Same text.\n"]),
      response("9efb08a1", []),
    ];
    expect(answerCall(responses, "Same text.")).toEqual({ own: CALL, again: [RERAISED] });
  });

  test("is none where no response answered with the text, nor a running one", () => {
    expect(answerCall([response("9efb08a1", CALL)], "")).toBeUndefined();
    expect(answerCall([response("9efb08a1", CALL, ["One."])], "Two.")).toBeUndefined();
  });

  test("is none where only an earlier turn answered with the text, the last turn's answer not yet in the file", () => {
    const responses = [response("0000aaaa", [called(1, ["A"], "0000aaaa")], ["Same text."]), response("9efb08a1", CALL)];
    expect(answerCall(responses, "Same text.")).toBeUndefined();
  });
});

describe("a Decide list held against its response's own calls", () => {
  const draftOf = (responses: readonly ResponseCalls[], text: string) =>
    callFindings(text, runningCall(responses)).map(({ line, rule }) => [line, rule]);

  test("finds nothing for an earlier turn's item raised again with no Decide list", () => {
    expect(draftOf([EARLIER, response("9efb08a1", [RERAISED])], lines("Some work."))).toEqual([]);
  });

  test("holds no list against calls that raise only earlier turns' items again, as an open reprint's do", () => {
    expect(runningCall([EARLIER, response("9efb08a1", [RERAISED])])).toBeUndefined();
    expect(draftOf([EARLIER, response("9efb08a1", [RERAISED])], DRAFT)).toEqual([]);
    expect(answerCall([EARLIER, response("9efb08a1", [RERAISED], [DRAFT])], DRAFT)).toBeUndefined();
  });

  test("holds no list against calls made wholly with another turn's id, whether or not an earlier turn's response raised the items under it", () => {
    expect(runningCall([response("9efb08a1", [STALE])])).toBeUndefined();
    expect(draftOf([response("9efb08a1", [STALE])], DRAFT)).toEqual([]);
    expect(draftOf([EARLIER, response("9efb08a1", [STALE])], lines("Some work."))).toEqual([]);
    expect(answerCall([response("9efb08a1", [STALE], [DRAFT])], DRAFT)).toBeUndefined();
  });

  test("names a list with no call where the response made none", () => {
    expect(draftOf([response("9efb08a1", [])], DRAFT)).toEqual([[3, "list-without-call"]]);
  });

  test("holds the turn's own item where an earlier turn's item raised again has its number and its wording", () => {
    expect(draftOf([EARLIER, response("9efb08a1", [RERAISED, ...CALL])], DRAFT)).toEqual([]);
  });

  test("holds a list against the turn's own item where a raised-again one has its number", () => {
    const items = [RERAISED, called(1, ["A", "B"]), called(2, ["Y", "N"])].map((item) =>
      item.turn === "0000aaaa" ? { ...item, options: [{ letter: "Q", name: "Q" }] } : item,
    );
    expect(draftOf([EARLIER, response("9efb08a1", items)], DRAFT)).toEqual([]);
    expect(draftOf([EARLIER, response("9efb08a1", [...items].reverse())], DRAFT)).toEqual([]);
  });
});

// The turn's own item 1, and a list that writes it and then, as item 2,
// the earlier turn's item 1 the call raises again: a call that mixes the
// turn's own items with one raised again.
const SHIP_1: DecideItem = { ...called(1, ["Y", "N"]), summary: "Ship tonight?" };
const MIXED_CALL = [SHIP_1, RERAISED];
const MIXED = lines(
  "Some work.",
  "",
  "🧠 **Decide:**  ",
  "▔▔▔▔▔▔▔▔▔▔",
  "1. **Ship tonight?**  ",
  "   🔘 Y. **Ship**",
  "   🔘 N. **Hold**",
  "   ⠀",
  "2. **Which cache to keep**  ",
  "   🔘 A. **Disk**",
  "   🔘 B. **Memory**",
);

describe("an earlier turn's item raised again beside the turn's own items", () => {
  const draftOf = (text: string, items: readonly DecideItem[] = MIXED_CALL) =>
    callFindings(text, runningCall([EARLIER, response("9efb08a1", items)])).map(({ line, rule }) => [line, rule]);

  test("finds nothing where the list writes it as called after the turn's own items, at another number, as the drawing cuts the list", () => {
    expect(listSpan(MIXED, DECIDE, MIXED_CALL)).toBeDefined();
    expect(draftOf(MIXED)).toEqual([]);
  });

  test("finds nothing where the list writes it as called at its own number, which a turn's own item has", () => {
    expect(draftOf(MIXED.replace("2. **Which cache to keep**", "1. **Which cache to keep**"))).toEqual([]);
  });

  test("finds nothing where the list doesn't write it", () => {
    expect(draftOf(lines(...MIXED.split("\n").slice(0, 7)))).toEqual([]);
  });

  test("finds nothing where the list writes it as called before the turn's own items, at a number none of them has", () => {
    expect(draftOf(DRAFT, [RERAISED, called(2, ["Y", "N"])])).toEqual([]);
  });

  test("names it where the list rewords its summary or an option's name, held as no item of the call", () => {
    expect(draftOf(MIXED.replace("Which cache to keep", "Which cache to keep now"))).toEqual([[9, "item-not-in-call"]]);
    expect(draftOf(MIXED.replace("**Memory**", "**RAM**"))).toEqual([[9, "item-not-in-call"]]);
  });

  test("says, where it names it, that an item whose turn isn't this turn's id is held as one raised again, so a new item gives this turn's id", () => {
    const reworded = MIXED.replace("Which cache to keep", "Which cache to keep now");
    expect(callFindings(reworded, runningCall([EARLIER, response("9efb08a1", MIXED_CALL)]))).toEqual([
      {
        line: 9,
        rule: "item-not-in-call",
        detail:
          "item Decide.2 is in the list and not in the call, nor written as an item the call raises again is, by its summary and its options' letters and names; an item whose turn isn't this turn's id is held as one raised again, so a new item gives this turn's id",
      },
    ]);
    expect(CALL_RULES["item-not-in-call"]).toContain(
      "for an item they raise again, as an item whose turn isn't this turn's id is held, so a new item gives this turn's id; or one written twice",
    );
  });

  test("names a letter the list writes under it that the call doesn't give it", () => {
    expect(draftOf(MIXED.replace("   🔘 B. **Memory**", "   🔘 B. **Memory**\n   🔘 C. **Cloud**"))).toEqual([
      [12, "letter-not-in-call"],
    ]);
  });

  test("names it where the list writes it twice, the first as called", () => {
    const twice = MIXED + lines("   ⠀", "3. **Which cache to keep**  ", "   🔘 A. **Disk**", "   🔘 B. **Memory**");
    expect(draftOf(twice)).toEqual([[13, "item-not-in-call"]]);
  });

  test("takes it as written where the drawing does, by its summary and options' letters and names, and nowhere else", () => {
    const variants = [
      MIXED,
      MIXED.replace("**Which cache to keep**", "**Which `cache` to keep:**"),
      MIXED.replace("**Disk**", "**`Disk`**"),
      MIXED.replace("   🔘 B. **Memory**", "   🔘 B. **Memory**\n   🔘 C. **Cloud**"),
      MIXED.replace("Which cache to keep", "Which cache to keep now"),
      MIXED.replace("**Memory**", "**RAM**"),
      MIXED.replace("   🔘 B. **Memory**\n", ""),
      MIXED.replace("🔘 A. **Disk**", "🔘 C. **Disk**"),
    ];
    const drawn = variants.map((text) => listSpan(text, DECIDE, MIXED_CALL) !== undefined);
    const held = variants.map((text) => !draftOf(text).some(([, rule]) => rule === "item-not-in-call"));
    expect(held).toEqual(drawn);
    expect(drawn).toEqual([true, true, true, true, false, false, false, false]);
  });
});

// An earlier turn's item a reprint raises again under its own turn and
// number, 3, and that turn's response, which raised it; the same item
// called under a turn that's no turn id, a 7-character typo of its own;
// and a reprint that writes it renumbered, as item 1.
const REPRINTED: DecideItem = { ...called(3, ["A", "B"], "0000aaaa"), summary: "Which cache to keep" };
const EARLIER_REPRINTED = response("0000aaaa", [REPRINTED], ["The earlier answer."]);
const TYPOED: DecideItem = { ...REPRINTED, turn: "0000aaa", ref: "0000aaa.Decide.3" };
const REPRINT = lines(
  "Some work.",
  "",
  "🧠 **Decide:**  ",
  "▔▔▔▔▔▔▔▔▔▔",
  "1. **Which cache to keep**  ",
  "   🔘 A. **Disk**",
  "   🔘 B. **Memory**",
);

describe("an item whose turn is no turn id, held as the drawing holds it", () => {
  const draftOf = (responses: readonly ResponseCalls[], text: string) =>
    callFindings(text, runningCall(responses)).map(({ line, rule }) => [line, rule]);

  test("finds nothing where a reprint writes it renumbered, as the drawing cuts the list", () => {
    expect(listSpan(REPRINT, DECIDE, [TYPOED])).toBeDefined();
    expect(draftOf([response("9efb08a1", [TYPOED])], REPRINT)).toEqual([]);
    expect(draftOf([EARLIER_REPRINTED, response("9efb08a1", [TYPOED])], REPRINT)).toEqual([]);
  });

  test("finds nothing where the list writes it renumbered after the turn's own items, as the drawing cuts the list", () => {
    expect(listSpan(MIXED, DECIDE, [SHIP_1, TYPOED])).toBeDefined();
    expect(draftOf([response("9efb08a1", [SHIP_1, TYPOED])], MIXED)).toEqual([]);
  });

  test("finds nothing where one response calls it under the typo and again under its turn, and the list writes it once, renumbered", () => {
    expect(listSpan(REPRINT, DECIDE, [REPRINTED])).toBeDefined();
    expect(draftOf([EARLIER_REPRINTED, response("9efb08a1", [TYPOED, REPRINTED])], REPRINT)).toEqual([]);
    expect(draftOf([EARLIER_REPRINTED, response("9efb08a1", [SHIP_1, TYPOED, REPRINTED])], MIXED)).toEqual([]);
  });

  test("names it where the list rewords it, as the drawing then doesn't cut the list", () => {
    const reworded = MIXED.replace("Which cache to keep", "Which cache to keep now");
    expect(listSpan(reworded, DECIDE, [SHIP_1, TYPOED])).toBeUndefined();
    expect(draftOf([response("9efb08a1", [SHIP_1, TYPOED])], reworded)).toEqual([[9, "item-not-in-call"]]);
  });
});

describe("draftFindings", () => {
  test("gives the layout's findings and the calls' together, in line order", () => {
    const short = DRAFT.replace("▔▔▔▔▔▔▔▔▔▔", "▔▔");
    expect(draftFindings(short, own([])).map(({ line, rule }) => [line, rule])).toEqual([
      [3, "list-without-call"],
      [4, "underline-width"],
    ]);
  });

  test("reads a call rule's finding as the agent does", () => {
    expect(findingLine({ line: 3, rule: "list-without-call", detail: "the list writes items 1" })).toBe(
      `3: [list-without-call] ${CALL_RULES["list-without-call"]}; the list writes items 1`,
    );
  });
});

describe("isKanbanReply", () => {
  test("is a reply with a list's header, the 📌 roll-up or the count line", () => {
    expect(isKanbanReply("Prose.\n\n✅ **Done:**  \n▔▔▔▔▔▔▔▔\n1. **One**\n")).toBe(true);
    expect(isKanbanReply("🔍 **Review:**  \n- **The README**\n")).toBe(true);
    expect(isKanbanReply("📌 **Outstanding from previous turns:**  \n")).toBe(true);
    expect(isKanbanReply("Prose.\n\n📌 Outstanding: 🧠 1\n")).toBe(true);
  });

  test("isn't a reply of prose alone", () => {
    expect(isKanbanReply("The tests pass.\n\n| A | B |\n| - | - |\n")).toBe(false);
    expect(isKanbanReply("A **bold:** word.")).toBe(false);
    expect(isKanbanReply("📋 **Backlog:**  \n- **The README**\n")).toBe(false);
  });

  test("isn't a reply whose header, roll-up or count line is inside a code block", () => {
    expect(isKanbanReply("Like this:\n\n```\n✅ **Done:**\n📌 Outstanding: 🧠 1\n```\n")).toBe(false);
  });
});
