import { describe, test } from "node:test";
import { expect } from "expect";

import {
  NO_LINT_NOTE,
  contextAdded,
  heldNoteText,
  isAnswerEnd,
  isLintedEnd,
  noteAfterCarried,
  textWithNote,
  turnEndNote,
} from "../../../src/harness/lint-note.ts";
import { draftFindings, lintReply, replyLintText } from "../../../src/harness/reply-lint.ts";
import { INSTRUCTIONS } from "../../../src/protocol/instructions.ts";
import { SETTINGS } from "../../fixtures/settings.ts";

// A final response in the protocol's shape whose header's underline is too
// short, and one of prose alone.
const SHAPED = "✅ **Done:**  \n▔▔\n1. **One**\n";
const PROSE = "The tests pass.\n";
// A final response whose Decide list keeps the layout's every rule.
const DECIDE_ANSWER = "🧠 **Decide:**  \n▔▔▔▔▔▔▔▔▔▔\n1. **Which cache to keep**  \n   🔘 A. **Disk**\n";
const OFF = { ...SETTINGS, lint: { "turn-end": false } };
// A response that called kanban_options with nothing.
const NONE_CALLED = { own: [], again: [] };

describe("isAnswerEnd", () => {
  test("is true for a turn that ended on an answer, and for no other end", () => {
    expect(["answer", "aborted", "error", ""].map(isAnswerEnd)).toEqual([true, false, false, false]);
  });
});

describe("turnEndNote", () => {
  test("is what the lint finds in an answer in the protocol's shape", () => {
    expect(turnEndNote(SETTINGS, "answer", SHAPED, undefined)).toBe(replyLintText(lintReply(SHAPED)));
    expect(turnEndNote(SETTINGS, "answer", SHAPED, undefined)).not.toBe("");
  });

  test("holds the answer's Decide list against the turn's kanban_options calls, where the hook read them", () => {
    expect(turnEndNote(SETTINGS, "answer", DECIDE_ANSWER, NONE_CALLED)).toBe(
      replyLintText(draftFindings(DECIDE_ANSWER, NONE_CALLED)),
    );
    expect(turnEndNote(SETTINGS, "answer", DECIDE_ANSWER, NONE_CALLED)).toContain("[list-without-call]");
    expect(turnEndNote(SETTINGS, "answer", DECIDE_ANSWER, undefined)).toBe("");
  });

  test("is empty for prose, a turn that didn't answer, the setting off or no settings", () => {
    expect([
      turnEndNote(SETTINGS, "answer", PROSE, NONE_CALLED),
      turnEndNote(SETTINGS, "aborted", SHAPED, NONE_CALLED),
      turnEndNote(OFF, "answer", SHAPED, NONE_CALLED),
      turnEndNote(null, "answer", SHAPED, NONE_CALLED),
    ]).toEqual(["", "", "", ""]);
  });
});

describe("isLintedEnd", () => {
  test("is an answer in the protocol's shape with the setting on, and nothing else", () => {
    expect([
      isLintedEnd(SETTINGS, "answer", SHAPED),
      isLintedEnd(SETTINGS, "answer", PROSE),
      isLintedEnd(SETTINGS, "aborted", SHAPED),
      isLintedEnd(OFF, "answer", SHAPED),
      isLintedEnd(null, "answer", SHAPED),
    ]).toEqual([true, false, false, false, false]);
  });
});

describe("textWithNote", () => {
  test("is the note alone where the text is the answer, else the text then the note", () => {
    expect(textWithNote("the answer", "the answer", "note")).toBe("note");
    expect(textWithNote("shown", "the answer", "note")).toBe("shown\n\nnote");
  });
});

describe("heldNoteText", () => {
  const held = { conversation: "c1", text: "note" };

  test("is the note held for this conversation", () => {
    expect(heldNoteText(held, "c1")).toBe("note");
  });

  test("is none for another conversation, or where nothing is held", () => {
    expect(heldNoteText(held, "c2")).toBe("");
    expect(heldNoteText(NO_LINT_NOTE, "")).toBe("");
  });
});

describe("noteAfterCarried", () => {
  const carried = { conversation: "c1", text: "note" };

  test("clears the note a prompt carried", () => {
    expect(noteAfterCarried({ ...carried }, carried)).toBe(NO_LINT_NOTE);
  });

  test("keeps one a later turn's end held since", () => {
    const later = { conversation: "c1", text: "later" };

    expect(noteAfterCarried(later, carried)).toBe(later);
    expect(noteAfterCarried({ conversation: "c2", text: "note" }, carried).conversation).toBe("c2");
  });
});

describe("contextAdded", () => {
  test("is the instructions while owed, then the note where there is one", () => {
    expect(contextAdded(true, "note")).toEqual([INSTRUCTIONS, "note"]);
    expect(contextAdded(false, "note")).toEqual(["note"]);
    expect(contextAdded(true, "")).toEqual([INSTRUCTIONS]);
    expect(contextAdded(false, "")).toEqual([]);
  });

  test("holds the board, where there is one, after the instructions and before the note", () => {
    expect(contextAdded(true, "note", "board")).toEqual([INSTRUCTIONS, "board", "note"]);
    expect(contextAdded(false, "", "board")).toEqual(["board"]);
    expect(contextAdded(false, "note", "")).toEqual(["note"]);
  });
});
