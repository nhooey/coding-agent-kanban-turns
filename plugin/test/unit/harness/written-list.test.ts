// A list as a reply writes it under its header, its items' numbers,
// summaries and options, and how it differs from what it ought to hold, by
// numbers and letters alone.

import { describe, test } from "node:test";
import { expect } from "expect";

import { isWrittenAs, listDifferences, nameKey, summaryKey, summaryText, writtenLists } from "../../../src/harness/written-list.ts";
import type { WrittenList } from "../../../src/harness/written-list.ts";

const DECIDE = [
  "🧠 **Decide:**  ",
  "▔▔▔▔▔▔▔▔▔▔",
  "1. **Which cache to keep**  ",
  "   Both are built.",
  "   🔘 A. **Disk**: it survives restarts.",
  "      ➕ Faster cold starts.",
  "   🔘 B. **Memory**",
  "   ⠀",
  "2. **Ship tonight?**  ",
  "   🔘 Y. **Ship**",
  "   🔘 N. **Hold**",
];
const text = ["Some work.", "", ...DECIDE, "", "📌 Outstanding: 🧠 2"].join("\n");

/** The first Decide list `text` writes. */
const decideOf = (reply: string): WrittenList => {
  const list = writtenLists(reply, "Decide")[0];

  if (list === undefined) {
    throw new Error("no Decide list");
  }
  return list;
};

describe("writtenLists", () => {
  test("reads each item's number, line, summary and options, and the list's header", () => {
    expect(writtenLists(text, "Decide")).toEqual([
      {
        header: 2,
        items: [
          {
            number: 1,
            line: 4,
            summary: "Which cache to keep",
            options: [
              { letter: "A", name: "Disk", line: 6 },
              { letter: "B", name: "Memory", line: 8 },
            ],
          },
          {
            number: 2,
            line: 10,
            summary: "Ship tonight?",
            options: [
              { letter: "Y", name: "Ship", line: 11 },
              { letter: "N", name: "Hold", line: 12 },
            ],
          },
        ],
        topic: 0,
      },
    ]);
  });

  test("reads the topic each list is under, by the topic headers before it", () => {
    const grouped = ["**The loader**  ", "══════════", ...DECIDE, "", "**The cache**  ", "═════════", ...DECIDE, ...DECIDE];
    expect(writtenLists(grouped.join("\n"), "Decide").map((list) => list.topic)).toEqual([1, 2, 2]);
  });

  test("reads the bold summary an item opens on, where its summary runs on, and none where it opens on no bold text", () => {
    const loose = text.replace("1. **Which cache to keep**  ", "1. **Which cache to keep**, the loader's").replace("2. **Ship tonight?**  ", "2. Ship tonight?");
    expect(decideOf(loose).items.map((item) => item.summary)).toEqual(["Which cache to keep", undefined]);
  });

  test("reads each list under the header before the 📌 roll-up, none inside code", () => {
    expect(writtenLists([...DECIDE, "", ...DECIDE].join("\n"), "Decide")).toHaveLength(2);
    expect(writtenLists(["📌 **Outstanding from previous turns:**  ", ...DECIDE].join("\n"), "Decide")).toEqual([]);
    expect(writtenLists(["```", ...DECIDE, "```"].join("\n"), "Decide")).toEqual([]);
    expect(writtenLists(text, "Todo")).toEqual([]);
  });

  test("ends the list at prose at a line's start, an item after it none of the list's", () => {
    expect(decideOf([...DECIDE, "Back to the loader.", "3. **Later**"].join("\n")).items.map((item) => item.number)).toEqual([1, 2]);
  });
});

describe("a summary's text as an item keeps it", () => {
  test("is trimmed, a trailing colon dropped, and nothing more", () => {
    expect(summaryText("  Rotate the deploy token: ")).toBe("Rotate the deploy token");
    expect(summaryText("Why: the token")).toBe("Why: the token");
    expect(summaryText("Ends in two::")).toBe("Ends in two:");
  });
});

describe("summaryKey", () => {
  test("is a summary plain, its bold and code marks and a trailing colon taken out, trimmed", () => {
    expect(summaryKey("  **Which `cache` to keep**: ")).toBe("Which cache to keep");
    expect(summaryKey("Why: the token")).toBe("Why: the token");
  });
});

describe("nameKey", () => {
  test("is an option's name plain, its bold and code marks taken out, trimmed, a trailing colon kept", () => {
    expect(nameKey("  **`Disk`** ")).toBe("Disk");
    expect(nameKey("Disk:")).toBe("Disk:");
  });
});

describe("isWrittenAs", () => {
  const item = { summary: "Which cache to keep", options: [{ letter: "A", name: "Disk" }, { letter: "B", name: "Memory" }] };
  const written = (summary: string | undefined, options: readonly (readonly [string, string])[]) => ({
    summary,
    options: options.map(([letter, name]) => ({ letter, name })),
  });

  test("is true where the list writes the item's summary and each of its options by letter and name, as the keys compare them, more options aside", () => {
    expect(isWrittenAs(item, written("Which cache to keep", [["A", "Disk"], ["B", "Memory"]]))).toBe(true);
    expect(isWrittenAs(item, written("**Which `cache` to keep**:", [["B", "**Memory**"], ["A", "`Disk`"], ["C", "Cloud"]]))).toBe(true);
    expect(isWrittenAs({ summary: "Ship tonight?", options: [] }, written("Ship tonight?", []))).toBe(true);
  });

  test("is false where the summary, an option's letter or an option's name differs, an option is missing, or no bold summary is written", () => {
    expect(isWrittenAs(item, written("Which cache to keep now", [["A", "Disk"], ["B", "Memory"]]))).toBe(false);
    expect(isWrittenAs(item, written("Which cache to keep", [["A", "Disk"], ["C", "Memory"]]))).toBe(false);
    expect(isWrittenAs(item, written("Which cache to keep", [["A", "Disk"], ["B", "RAM"]]))).toBe(false);
    expect(isWrittenAs(item, written("Which cache to keep", [["A", "Disk"]]))).toBe(false);
    expect(isWrittenAs(item, written(undefined, [["A", "Disk"], ["B", "Memory"]]))).toBe(false);
  });
});

describe("listDifferences", () => {
  const list = decideOf(text);
  const both = [
    { number: 1, letters: ["A", "B"] },
    { number: 2, letters: ["Y", "N"] },
  ];

  test("is none where the list holds every item and letter and no other, in whatever order they come", () => {
    expect(listDifferences(list, both)).toEqual([]);
    expect(listDifferences(list, [...both].reverse())).toEqual([]);
  });

  test("names an item written that it oughtn't, and one it ought to write and doesn't", () => {
    expect(listDifferences(list, [both[0] ?? { number: 0, letters: [] }])).toEqual([
      { kind: "extra-item", number: 2, line: 10 },
    ]);
    expect(listDifferences(list, [...both, { number: 3, letters: ["A"] }])).toEqual([
      { kind: "missing-item", number: 3, line: 2 },
    ]);
  });

  test("names a number written a second time as an item it oughtn't write", () => {
    const twice = decideOf([...DECIDE, "1. **Which cache to keep**", "   🔘 A. **Disk**", "   🔘 B. **Memory**"].join("\n"));
    expect(listDifferences(twice, both)).toEqual([{ kind: "extra-item", number: 1, line: 11 }]);
  });

  test("names each letter written that the item hasn't, or a second time, and each it has that isn't written", () => {
    const expected = [
      { number: 1, letters: ["A", "C"] },
      { number: 2, letters: ["Y", "N"] },
    ];
    expect(listDifferences(list, expected)).toEqual([
      { kind: "extra-letter", number: 1, letter: "B", line: 8 },
      { kind: "missing-letter", number: 1, letter: "C", line: 4 },
    ]);
    const doubled = decideOf(text.replace("   🔘 N. **Hold**", "   🔘 N. **Hold**\n   🔘 N. **Hold**"));
    expect(listDifferences(doubled, both)).toEqual([{ kind: "extra-letter", number: 2, letter: "N", line: 13 }]);
  });

  test("leaves a list without options' letters to items without them", () => {
    const todo = decideOf(["🧠 **Decide:**", "1. **Rotate the token**", "2. **Announce it**"].join("\n"));
    expect(listDifferences(todo, [{ number: 1, letters: [] }, { number: 2, letters: [] }])).toEqual([]);
  });
});
