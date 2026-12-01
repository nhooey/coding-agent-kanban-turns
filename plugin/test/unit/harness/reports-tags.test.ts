// The tags of a pseudo-XML text, as the vendored HTML tokenizer reads
// them, which `elements` builds its elements from.

import { describe, test } from "node:test";
import { expect } from "expect";

import { tagsOf } from "../../../src/harness/reports.ts";

/** Where `piece` starts in `text`, and where it ends: one past its last character. */
const spanOf = (text: string, piece: string): Readonly<{ start: number; end: number }> => ({
  start: text.indexOf(piece),
  end: text.indexOf(piece) + piece.length,
});

describe("tagsOf", () => {
  test("each start and end tag, its name lowercased, where it starts and ends, a start tag with its attributes", () => {
    const text = 'x<A b="1 &amp; 2" C=d e>y</A >z';

    expect(tagsOf(text)).toEqual([
      { kind: "start", name: "a", attrs: { b: "1 & 2", c: "d", e: "" }, empty: false, ...spanOf(text, '<A b="1 &amp; 2" C=d e>') },
      { kind: "end", name: "a", ...spanOf(text, "</A >") },
    ]);
  });

  test("an empty tag, `<d/>`, closing itself", () => {
    const text = "<d/><e a='1' />";

    expect(tagsOf(text)).toEqual([
      { kind: "start", name: "d", attrs: {}, empty: true, ...spanOf(text, "<d/>") },
      { kind: "start", name: "e", attrs: { a: "1" }, empty: true, ...spanOf(text, "<e a='1' />") },
    ]);
  });

  test("an attribute written twice, the last value kept", () => {
    expect(tagsOf("<a x=1 X='2'>")).toEqual([{ kind: "start", name: "a", attrs: { x: "2" }, empty: false, start: 0, end: 13 }]);
  });

  test("none inside a comment, a CDATA section, a declaration or a processing instruction", () => {
    expect(tagsOf("<!-- <a> --><![CDATA[<b>]]><!x <c><?pi <d> ?>")).toEqual([]);
  });

  test("none for a start tag that no `>` ends", () => {
    expect(tagsOf("<a b='1'")).toEqual([]);
    expect(tagsOf("text <a")).toEqual([]);
  });

  test("an end tag that no `>` ends, running to the text's end", () => {
    expect(tagsOf("</a b")).toEqual([{ kind: "end", name: "a", start: 0, end: 5 }]);
  });

  test("tags inside `<script>`, `<title>` or `<plaintext>`, which HTML reads as raw text, read as any other", () => {
    const text = "<script><a></script><plaintext><b>";

    expect(tagsOf(text).map((tag) => [tag.kind, tag.name])).toEqual([
      ["start", "script"],
      ["start", "a"],
      ["end", "script"],
      ["start", "plaintext"],
      ["start", "b"],
    ]);
  });
});
