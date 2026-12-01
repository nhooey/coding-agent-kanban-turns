// Whether a report names a Waiting item, and the pseudo-XML reader the
// Claude Code adapter reads reports' names with.

import { describe, test } from "node:test";
import { expect } from "expect";
import fc from "fast-check";

import { subjectKey } from "../../../src/items/outstanding.ts";
import {
  type Element,
  branchSpans,
  elements,
  namesNumbered,
  namesWord,
  nestedElements,
  reportNamesItem,
} from "../../../src/harness/reports.ts";
import { LINEAR_GROWTH, STEP, growth } from "../../fixtures/growth.ts";

// How many runs one timing of each growth test takes, so the smaller
// input's runs reach the CPU time a growth asks for, about three times
// over: one run of 2,500 unmatched end tags takes about 1 ms, one of 2,500
// tag starts about 0.08 ms, and one of 1,024 elements of colliding names
// about 0.8 ms.
const UNMATCHED_REPEATS = 64;
const STARTS_REPEATS = 1024;
const COLLIDING_REPEATS = 80;

/** A string's base-31 hash, as Java's `String.hashCode` and Immutable's map keys take it. */
const base31 = (text: string): number =>
  [...text].reduce((hash, char) => (31 * hash + char.charCodeAt(0)) | 0, 0);

/**
 * `2 ** blocks` tag names whose base-31 hashes are one: `x` then `blocks`
 * blocks, each `b!` or `a@`, two that hash alike, in every combination.
 */
const collidingNames = (blocks: number): readonly string[] =>
  Array.from({ length: blocks }).reduce<readonly string[]>(
    (names) => names.flatMap((name) => [`${name}b!`, `${name}a@`]),
    ["x"],
  );

describe("elements", () => {
  test("each element with its attributes and its own text, no child's", () => {
    expect(
      elements('<task-notification>\n<task-id>b8</task-id>\n<summary>A "x" ran</summary>\n</task-notification>'),
    ).toEqual([
      { tag: "task-notification", attrs: {}, text: "" },
      { tag: "task-id", attrs: {}, text: "b8" },
      { tag: "summary", attrs: {}, text: 'A "x" ran' },
    ]);
  });

  test("attribute names lowercased, values unquoted and unescaped", () => {
    expect(elements("<A From='x &amp; y' bare=z>t</A>")).toEqual([
      { tag: "a", attrs: { from: "x & y", bare: "z" }, text: "t" },
    ]);
  });

  test("nested elements keep their own text apart, an unclosed one closed by its parent", () => {
    expect(elements("<a>1<b>2<c>3</b>4</a>5<d/>")).toEqual([
      { tag: "a", attrs: {}, text: "14" },
      { tag: "b", attrs: {}, text: "2" },
      { tag: "c", attrs: {}, text: "3" },
      { tag: "d", attrs: {}, text: "" },
    ]);
    expect(elements("</x>text<y>")).toEqual([{ tag: "y", attrs: {}, text: "" }]);
  });

  test("nested, each with its depth: 0 at the top, one more for each element open around it", () => {
    expect(nestedElements("<a>1<b>2<c>3</b>4</a>5<d/>").map(({ tag, depth }) => [tag, depth])).toEqual([
      ["a", 0],
      ["b", 1],
      ["c", 2],
      ["d", 0],
    ]);
    expect(nestedElements("<n><x>1</x><event>o<status>s</status></event></n>").map(({ tag, depth }) => [tag, depth])).toEqual([
      ["n", 0],
      ["x", 1],
      ["event", 1],
      ["status", 2],
    ]);
  });

  test("a text of many tags parses in time linear in them", () => {
    const count = 10_000;
    const tagged = (tags: number) =>
      `<task-notification>${"<summary>x</summary>".repeat(tags)}</task-notification>`;
    const grew = growth(elements, tagged, count, { repeats: 4 });
    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
    const found = elements(tagged(count));
    expect(found).toHaveLength(count + 1);
    expect(found.at(-1)).toEqual({ tag: "summary", attrs: {}, text: "x" });
  });

  test("end tags that match no open element parse in time linear in them, at 2,500 and 10,000", () => {
    const count = 2_500;
    const unmatched = (tags: number) => `${"<a>".repeat(tags)}${"</b>".repeat(tags)}x`;
    const grew = growth(elements, unmatched, count, { repeats: UNMATCHED_REPEATS });
    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
    const found = elements(unmatched(STEP * count));
    expect(found).toHaveLength(STEP * count);
    expect(found.at(-1)).toEqual({ tag: "a", attrs: {}, text: "x" });
  });

  test("a run of tag starts that no `>` ends parses in time linear in it, at 2,500 and 10,000, and is text", () => {
    const count = 2_500;
    const starts = (tags: number) => `<summary>${"<a".repeat(tags)}`;
    const grew = growth(elements, starts, count, { repeats: STARTS_REPEATS });
    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
    expect(elements(starts(STEP * count))).toEqual([
      { tag: "summary", attrs: {}, text: "<a".repeat(STEP * count) },
    ]);
  });

  test("elements of names that share a base-31 string hash parse in time linear in them, at 1,024 and 4,096", () => {
    const names = collidingNames(12);
    expect(new Set(names.map(base31))).toEqual(new Set([base31(names[0] ?? "")]));
    const count = 1_024;
    const opened = (tags: number) => names.slice(0, tags).map((name) => `<${name}>`).join("");
    const grew = growth(elements, opened, count, { repeats: COLLIDING_REPEATS });
    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
    expect(elements(`${opened(STEP * count)}x`).map(({ tag }) => tag)).toEqual(names.slice(0, STEP * count));
  });

  test("an end tag of an open element not the innermost closes it and every one inside it", () => {
    expect(elements("<r><a>1<b>2<c>3</a>4</b>5</c>6</r>")).toEqual([
      { tag: "r", attrs: {}, text: "456" },
      { tag: "a", attrs: {}, text: "1" },
      { tag: "b", attrs: {}, text: "2" },
      { tag: "c", attrs: {}, text: "3" },
    ]);
    expect(elements("<r><a>1<b>2<a>3</b>4</a>5</a>6</r>")).toEqual([
      { tag: "r", attrs: {}, text: "56" },
      { tag: "a", attrs: {}, text: "14" },
      { tag: "b", attrs: {}, text: "2" },
      { tag: "a", attrs: {}, text: "3" },
    ]);
  });

  test("an end tag closing several elements of one name leaves none of them open", () => {
    expect(elements("<r><a><b>1<b>2</a>3</b>4</r>")).toEqual([
      { tag: "r", attrs: {}, text: "34" },
      { tag: "a", attrs: {}, text: "" },
      { tag: "b", attrs: {}, text: "1" },
      { tag: "b", attrs: {}, text: "2" },
    ]);
  });

  test("seven names open at once close by their own end tags, an unmatched one between", () => {
    expect(elements("<r><a>1<b>2<c>3<d>4<e>5<f>6</d>7</f>8</e>9</b>0</r>")).toEqual([
      { tag: "r", attrs: {}, text: "" },
      { tag: "a", attrs: {}, text: "10" },
      { tag: "b", attrs: {}, text: "2" },
      { tag: "c", attrs: {}, text: "3789" },
      { tag: "d", attrs: {}, text: "4" },
      { tag: "e", attrs: {}, text: "5" },
      { tag: "f", attrs: {}, text: "6" },
    ]);
  });

  test("a tag open at several depths closes one at a time, the innermost first", () => {
    expect(elements("<r><a>1<a>2<a>3</a>4</a>5</a>6</a>7</r>")).toEqual([
      { tag: "r", attrs: {}, text: "67" },
      { tag: "a", attrs: {}, text: "15" },
      { tag: "a", attrs: {}, text: "24" },
      { tag: "a", attrs: {}, text: "3" },
    ]);
  });

  test("an end tag that matches nothing, between two that match, changes nothing", () => {
    expect(elements("<r><a>1<b>2</c>3</b>4</a>5</r>")).toEqual([
      { tag: "r", attrs: {}, text: "5" },
      { tag: "a", attrs: {}, text: "14" },
      { tag: "b", attrs: {}, text: "23" },
    ]);
  });

  test("an end tag closes an element whose name differs only in case", () => {
    expect(elements("<r><A>1<b>2</B>3</a>4</R>5")).toEqual([
      { tag: "r", attrs: {}, text: "4" },
      { tag: "a", attrs: {}, text: "13" },
      { tag: "b", attrs: {}, text: "2" },
    ]);
  });

  test("a bare `&` or `<` is text", () => {
    expect(elements("<summary>a < b & c &lt; d</summary>")).toEqual([
      { tag: "summary", attrs: {}, text: "a < b & c < d" },
    ]);
  });
});

describe("namesNumbered", () => {
  test("each name's id, from 0 in the order the names first come", () => {
    expect(namesNumbered(["b", "a", "b", "c", "a"])).toEqual([0, 1, 0, 2, 1]);
    expect(namesNumbered([])).toEqual([]);
  });

  test("one id for equal names and distinct ids for distinct ones, every id below the count of distinct names", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom("a", "b", "c", "xb!", "xa@", "")), (names) => {
        const ids = namesNumbered(names);
        expect(ids).toHaveLength(names.length);
        names.forEach((name, n) =>
          names.forEach((other, m) => expect(ids[n] === ids[m]).toBe(name === other)),
        );
        expect(new Set(ids)).toEqual(new Set(Array.from({ length: new Set(names).size }, (_, id) => id)));
      }),
    );
  });
});

const REPLACEMENT = "\u{FFFD}";

type Digits = Readonly<{ digits: string; radix: 10 | 16 }>;

// Digits that name no Unicode scalar value: past U+10FFFF, however many,
// a surrogate, or zero.
const NAMING_NO_SCALAR: readonly Digits[] = [
  { digits: "1114112", radix: 10 },
  { digits: "110000", radix: 16 },
  { digits: "99999999999999999999", radix: 10 },
  { digits: "9".repeat(400), radix: 10 },
  { digits: "F".repeat(400), radix: 16 },
  { digits: "D800", radix: 16 },
  { digits: "DFFF", radix: 16 },
  { digits: "55296", radix: 10 },
  { digits: "0", radix: 10 },
  { digits: "0000", radix: 16 },
];

// Digits at the edges of the scalar values, each with the character it names.
const NAMING_A_SCALAR: readonly (Digits & Readonly<{ text: string }>)[] = [
  { digits: "1", radix: 10, text: "\u{1}" },
  { digits: "D7FF", radix: 16, text: "\u{D7FF}" },
  { digits: "E000", radix: 16, text: "\u{E000}" },
  { digits: "10FFFF", radix: 16, text: "\u{10FFFF}" },
  { digits: "1114111", radix: 10, text: "\u{10FFFF}" },
  { digits: "0065", radix: 10, text: "A" },
  // U+0080 itself, which HTML's decoding would remap to `€` as Windows-1252 has it.
  { digits: "80", radix: 16, text: "\u{80}" },
];

/** The numeric character reference of `digits` in `radix`: `&#65;` or `&#x41;`. */
const referenceOf = ({ digits, radix }: Digits): string =>
  radix === 10 ? `&#${digits};` : `&#x${digits};`;

/** A whole report whose summary holds `reference`. */
const reportHolding = (reference: string): string =>
  `<task-notification>\n<task-id>b8</task-id>\n<status>completed</status>\n<summary>a ${reference} b</summary>\n</task-notification>`;

/** A report's summary and an attribute's value, each holding `reference` between two letters, as `elements` reads them. */
const decodedIn = (reference: string) => ({
  summary: elements(reportHolding(reference)).at(-1),
  attribute: elements(`<agent-message from="x${reference}y"/>`),
});

/** What `decodedIn` gives where the reference decodes to `text`. */
const decodedAs = (text: string) => ({
  summary: { tag: "summary", attrs: {}, text: `a ${text} b` },
  attribute: [{ tag: "agent-message", attrs: { from: `x${text}y` }, text: "" }],
});

describe("elements, on a report holding a numeric reference", () => {
  test("U+FFFD in a text or an attribute where the reference names no Unicode scalar value", () => {
    NAMING_NO_SCALAR.forEach((digits) =>
      expect(decodedIn(referenceOf(digits))).toEqual(decodedAs(REPLACEMENT)),
    );
  });

  test("the character in a text or an attribute where the reference names a Unicode scalar value, at the edges", () => {
    NAMING_A_SCALAR.forEach((digits) =>
      expect(decodedIn(referenceOf(digits))).toEqual(decodedAs(digits.text)),
    );
  });

  test("an HTML name, with its `;` or without, stays as written in a text or an attribute: only XML's five names are read", () => {
    const written = "&copy; &nbsp; &copy &para= &amp;";
    expect(decodedIn(written)).toEqual(decodedAs("&copy; &nbsp; &copy &para= &"));
  });

  test("a surrogate pair written as two references is two U+FFFD, as HTML gives", () => {
    expect(decodedIn("&#xD83D;&#xDE00;")).toEqual(decodedAs(`${REPLACEMENT}${REPLACEMENT}`));
  });

  test("never throws, for decimal or hexadecimal digits of any length, past 2^53 and past Infinity", () => {
    const digitsOf = (alphabet: string) =>
      fc.string({ unit: fc.constantFrom(...alphabet), minLength: 1, maxLength: 400, size: "max" });
    const reference = fc.oneof(
      digitsOf("0123456789").map((digits) => `&#${digits};`),
      digitsOf("0123456789abcdefABCDEF").chain((digits) =>
        fc.constantFrom(`&#x${digits};`, `&#X${digits};`),
      ),
    );
    fc.assert(
      fc.property(reference, (ref) => {
        const summary = elements(reportHolding(ref)).at(-1)?.text ?? "";
        expect(summary.startsWith("a ") && summary.endsWith(" b")).toBe(true);
        // One Unicode scalar value, other than U+0000.
        expect(summary.slice(2, -2)).toMatch(/^[^\p{Cs}\0]$/u);
      }),
      { seed: 0x5eed, numRuns: 300 },
    );
  });
});

/**
 * An element of a generated text: its name, whether its end tag is written,
 * whether it is written as an empty tag when it holds nothing, its children,
 * each after a run of its own text, and its own text after them.
 */
type Tree = Readonly<{
  name: string;
  closes: boolean;
  empty: boolean;
  items: readonly Readonly<{ text: string; child: Tree }>[];
  trailing: string;
}>;

/** Seven names, one of them two letters long. */
const NAMES = ["a", "b", "c", "d", "e", "f", "ab"] as const;

const textArb = fc.string({ unit: fc.constantFrom(..."0123456789"), maxLength: 3 });
const { tree: anyTreeArb } = fc.letrec<{ tree: Tree }>((tie) => ({
  tree: fc.record({
    name: fc.constantFrom(...NAMES),
    closes: fc.boolean(),
    empty: fc.boolean(),
    items: fc.oneof(
      { maxDepth: 5, depthSize: "max", depthIdentifier: "tree" },
      { arbitrary: fc.constant([]), weight: 1 },
      {
        arbitrary: fc.array(fc.record({ text: textArb, child: tie("tree") }), {
          minLength: 1,
          maxLength: 3,
          size: "max",
          depthIdentifier: "tree",
        }),
        weight: 3,
      },
    ),
    trailing: textArb,
  }),
}));

/** Whether the element is written as an empty tag, `<a/>`. */
const writtenEmpty = (tree: Tree): boolean => tree.empty && tree.items.length === 0 && tree.trailing === "";

/**
 * The tree with an end tag left out only where an outer end tag closes the
 * element: on a last child, of a name other than the one that end tag
 * closes, `closer`, which is none for the root and for any other child.
 */
const settled = (tree: Tree, closer: string | undefined): Tree => {
  const closes = tree.closes || writtenEmpty(tree) || closer === undefined || tree.name === closer;

  return {
    ...tree,
    closes,
    items: tree.items.map(({ text, child }, n) => ({
      text,
      child: settled(child, n === tree.items.length - 1 ? (closes ? tree.name : closer) : undefined),
    })),
  };
};

/** The tree with every end tag written. */
const closedAll = (tree: Tree): Tree => ({
  ...tree,
  closes: true,
  items: tree.items.map(({ text, child }) => ({ text, child: closedAll(child) })),
});

const treeArb = anyTreeArb.map((tree) => settled(tree, undefined));
const closedTreeArb = anyTreeArb.map(closedAll);

/** A piece of a written tree: a tag, or a run of text with the element, by its place, whose own text it is; with the names open after it. */
type TreePiece = Readonly<{ text: string; owner?: number; open: readonly string[] }>;

type Written = Readonly<{
  pieces: readonly TreePiece[];
  /** How many elements the tree holds. */
  size: number;
  /** The element that owns the text written after the tree, when it leaves its end tag out. */
  sink: number;
  /** The names open after the tree. */
  open: readonly string[];
}>;

/** The tree written as tags and text, its root the element at `at` in document order, inside the open names `open`. */
const written = (tree: Tree, at: number, open: readonly string[]): Written => {
  const inside = [...open, tree.name];
  const children = tree.items.reduce<Omit<Written, "size"> & Readonly<{ next: number }>>(
    (done, { text, child }) => {
      const inner = written(child, done.next, done.open);

      return {
        pieces: [...done.pieces, { text, owner: done.sink, open: done.open }, ...inner.pieces],
        next: done.next + inner.size,
        sink: child.closes ? at : inner.sink,
        open: inner.open,
      };
    },
    { pieces: [{ text: `<${tree.name}>`, open: inside }], next: at + 1, sink: at, open: inside },
  );

  return writtenEmpty(tree)
    ? { pieces: [{ text: `<${tree.name}/>`, open }], size: 1, sink: at, open }
    : {
        pieces: [
          ...children.pieces,
          { text: tree.trailing, owner: children.sink, open: children.open },
          ...(tree.closes ? [{ text: `</${tree.name}>`, open }] : []),
        ],
        size: children.next - at,
        sink: children.sink,
        open: tree.closes ? open : children.open,
      };
};

const textOf = (tree: Tree): string =>
  written(tree, 0, [])
    .pieces.map((piece) => piece.text)
    .join("");

/** The tree's elements in document order, each with its own text: the runs of text written directly inside it. */
const ownTextsOf = (tree: Tree): readonly Element[] => [
  { tag: tree.name, attrs: {}, text: [...tree.items.map(({ text }) => text), tree.trailing].join("") },
  ...tree.items.flatMap(({ child }) => ownTextsOf(child)),
];

/** The tree's elements in document order, each with the text written while it was the innermost open one. */
const ownedTextsOf = (tree: Tree): readonly Element[] => {
  const { pieces } = written(tree, 0, []);

  return ownTextsOf(tree).map(({ tag }, at) => ({
    tag,
    attrs: {},
    text: pieces
      .filter((piece) => piece.owner === at)
      .map((piece) => piece.text)
      .join(""),
  }));
};

/** How deep the tree's elements nest, the root alone 1. */
const depthOf = (tree: Tree): number => 1 + Math.max(0, ...tree.items.map(({ child }) => depthOf(child)));

/** End tags to insert, each before the piece at its place among the pieces and the end. */
const insertsArb = fc.array(fc.record({ at: fc.nat(), name: fc.constantFrom(...NAMES) }), {
  maxLength: 8,
  size: "max",
});

/** The tree written with the end tags `inserts`, each kept only where no element of its name is open. */
const withUnmatched = (
  tree: Tree,
  inserts: readonly Readonly<{ at: number; name: string }>[],
): Readonly<{ text: string; kept: number }> => {
  const { pieces } = written(tree, 0, []);
  const kept = inserts
    .map(({ at, name }) => ({ at: at % (pieces.length + 1), name }))
    .filter(({ at, name }) => !(pieces[at - 1]?.open ?? []).includes(name));

  return {
    text: [...pieces, { text: "", open: [] }]
      .map((piece, at) => [...kept.filter((insert) => insert.at === at).map(({ name }) => `</${name}>`), piece.text].join(""))
      .join(""),
    kept: kept.length,
  };
};

describe("elements, over random trees of elements", () => {
  test("gives a tree's elements in document order, each with its own text", () => {
    fc.assert(
      fc.property(closedTreeArb, (tree) => {
        expect(elements(textOf(tree))).toEqual(ownTextsOf(tree));
      }),
      { numRuns: 1000 },
    );
  });

  test("gives an element whose end tag is left out the text written after it, until an outer end tag closes it", () => {
    fc.assert(
      fc.property(treeArb, (tree) => {
        expect(elements(textOf(tree))).toEqual(ownedTextsOf(tree));
      }),
      { numRuns: 1000 },
    );
  });

  test("changes nothing for end tags that match no open element, wherever they are", () => {
    fc.assert(
      fc.property(treeArb, insertsArb, (tree, inserts) => {
        expect(elements(withUnmatched(tree, inserts).text)).toEqual(ownedTextsOf(tree));
      }),
      { numRuns: 1000 },
    );
  });

  test("reads a name the same in any case", () => {
    fc.assert(
      fc.property(treeArb, fc.infiniteStream(fc.boolean()), (tree, uppers) => {
        const text = [...textOf(tree)].map((char) => (uppers.next().value ? char.toUpperCase() : char)).join("");
        expect(elements(text)).toEqual(ownedTextsOf(tree));
      }),
      { numRuns: 1000 },
    );
  });

  test("draw deep trees of many names, with end tags left out and unmatched ones kept", () => {
    const drawn = fc.sample(fc.tuple(treeArb, insertsArb), { seed: 0x5eed, numRuns: 1000 });
    const share = (isIt: (tree: Tree, inserts: Parameters<typeof withUnmatched>[1]) => boolean): number =>
      drawn.filter(([tree, inserts]) => isIt(tree, inserts)).length / drawn.length;
    const names = (tree: Tree): number => new Set(ownTextsOf(tree).map(({ tag }) => tag)).size;
    const leftOut = (tree: Tree): boolean => !tree.closes || tree.items.some(({ child }) => leftOut(child));

    expect(share((tree) => depthOf(tree) >= 4)).toBeGreaterThan(0.2);
    expect(share((tree) => names(tree) >= 5)).toBeGreaterThan(0.2);
    expect(share((tree) => leftOut(tree))).toBeGreaterThan(0.2);
    expect(share((tree, inserts) => withUnmatched(tree, inserts).kept >= 1)).toBeGreaterThan(0.2);
  });
});

describe("reportNamesItem", () => {
  test("the item's summary holds one of the report's names, as a whole word", () => {
    expect(reportNamesItem("Watcher (`b8a83gfv0`)", ["b8a83gfv0"], "")).toBe(true);
    expect(reportNamesItem("GitHub-Config: the fixes", ["github-config"], "")).toBe(true);
    expect(reportNamesItem("github-config-2: the fixes", ["github-config"], "")).toBe(false);
    expect(reportNamesItem("Watcher", ["watch"], "")).toBe(false);
  });

  test("the report holds a branch-shaped code span of the summary", () => {
    expect(
      reportNamesItem("The implementer, on `outstanding-settled-items`", [], "Pushed outstanding-settled-items."),
    ).toBe(true);
    expect(reportNamesItem("The README, `README.md`", [], "README.md done")).toBe(false);
  });

  test("an empty name names nothing", () => {
    expect(namesWord("  ", "anything")).toBe(false);
  });
});

describe("namesWord", () => {
  test("a word holds the separator a branch name joins its words with, so no part of a branch name is named", () => {
    expect(namesWord("atomic", "merged atomic-reload")).toBe(false);
    expect(namesWord("reload", "merged atomic-reload")).toBe(false);
    expect(namesWord("atomic-reload", "merged atomic-reload-two")).toBe(false);
    expect(namesWord("atomic-reload", "merged ATOMIC-RELOAD")).toBe(true);
  });

  test("a name before a sentence's full stop, or beside a path's slash, is named", () => {
    expect(namesWord("atomic-reload", "Merged atomic-reload.")).toBe(true);
    expect(namesWord("atomic-reload", "see origin/atomic-reload/notes")).toBe(true);
  });
});

describe("branchSpans", () => {
  test("the code spans shaped like a branch name, in order", () => {
    expect(
      branchSpans("merge `core-shared-helpers`, then `pane-state` and `x`"),
    ).toEqual(["core-shared-helpers", "pane-state"]);
  });

  test("none for spans with no hyphen, capitals, or other characters", () => {
    expect(
      branchSpans("`main` `Core-Helpers` `a_b-c` `-a` `a-` `a--b` plain-text"),
    ).toEqual([]);
  });

  test("the same twice in a row, the pattern holding no state between calls", () => {
    const text = "`a-b` and `c-d`";

    expect(branchSpans(text)).toEqual(["a-b", "c-d"]);
    expect(branchSpans(text)).toEqual(["a-b", "c-d"]);
  });
});

/** A piece of a summary: its text, and the name inside it where it is a code span. */
type Piece = Readonly<{ text: string; name?: string }>;

const wordArb = fc.string({ unit: fc.constantFrom(..."abcxyz0189"), minLength: 1, maxLength: 4 });
const spanArb: fc.Arbitrary<Piece> = fc
  .array(wordArb, { minLength: 1, maxLength: 3 })
  .map((words) => words.join("-"))
  .map((name) => ({ text: `\`${name}\``, name }));
const freeArb: fc.Arbitrary<Piece> = fc
  .array(fc.constantFrom(..."aZ9 -_.*(?é"), { maxLength: 6 })
  .map((chars) => ({ text: chars.join("") }));

/** A summary of code spans, one to three words joined by `-`, among free text holding no backtick, and a report naming some of its spans. */
const caseArb = fc
  .array(fc.oneof({ arbitrary: spanArb, weight: 2 }, { arbitrary: freeArb, weight: 3 }), { maxLength: 8 })
  .chain((pieces) => {
    const names = pieces.flatMap((piece) => (piece.name === undefined ? [] : [piece.name]));

    return fc.subarray(names).map((named) => ({
      summary: pieces.map((piece) => piece.text).join(""),
      names,
      named,
    }));
  });

const isBranch = (name: string): boolean => name.includes("-");

describe("a summary's branch spans, over random summaries", () => {
  test("are its code spans of two words or more, in order", () => {
    fc.assert(
      fc.property(caseArb, ({ summary, names }) => {
        expect(branchSpans(summary)).toEqual(names.filter(isBranch));
      }),
      { seed: 0x5eed, numRuns: 2000 },
    );
  });

  test("name the item to a report exactly when it names one of them", () => {
    fc.assert(
      fc.property(caseArb, ({ summary, named }) => {
        expect(reportNamesItem(summary, [], [...named, "done"].join(" "))).toBe(named.some(isBranch));
      }),
      { seed: 0x5eed, numRuns: 2000 },
    );
  });

  test("give the summary's subject key by the first of them", () => {
    fc.assert(
      fc.property(caseArb, ({ summary, names }) => {
        const first = names.find(isBranch);

        if (first !== undefined) {
          expect(subjectKey(summary)).toBe(`branch ${first}`);
        }
      }),
      { seed: 0x5eed, numRuns: 2000 },
    );
  });

  test("hold none, one, or several in a fair share of the draws", () => {
    const counts = fc
      .sample(caseArb, { seed: 0x5eed, numRuns: 2000 })
      .map(({ summary }) => branchSpans(summary).length);
    const share = (isIt: (count: number) => boolean): number => counts.filter(isIt).length / counts.length;

    expect(share((count) => count === 0)).toBeGreaterThan(0.1);
    expect(share((count) => count === 1)).toBeGreaterThan(0.1);
    expect(share((count) => count >= 2)).toBeGreaterThan(0.2);
  });
});
