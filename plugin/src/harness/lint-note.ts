// The reply lint's note: what the lint finds in the main loop's final
// response at a turn's end, shown beneath it and held for the next prompt's
// context, which carries it, with the agent's instructions while they're
// owed, in the conversation it was found in alone. No `$`, no I/O:
// hooks/instructions.ts reads the event, the settings and the note's atom,
// calls these, and writes what they return.

import { INSTRUCTIONS } from "../protocol/instructions.ts";
import type { HeldCall } from "./call-lint.ts";
import { draftFindings, isKanbanReply, replyLintText } from "./reply-lint.ts";
import type { LintNote, Settings } from "../../types/index.d.ts";

/** No note: the lint found nothing, or a prompt has carried what it found. */
export const NO_LINT_NOTE: LintNote = { conversation: "", text: "" };

/** Whether a main-loop turn ended on an answer, the one end whose final response the lint reads and whose note it holds. */
export const isAnswerEnd = (reason: string): boolean => reason === "answer";

/** Whether the turn's end lints its final response: the `lint.turn-end` setting is on, and the turn ended on an answer in the protocol's shape. */
export const isLintedEnd = (settings: Settings | null, reason: string, answer: string): boolean =>
  settings?.lint["turn-end"] === true && isAnswerEnd(reason) && isKanbanReply(answer);

/**
 * What the turn's end says of its final response, where `isLintedEnd`
 * says it lints it: the findings of the answer, its Decide list held
 * against its response's `kanban_options` calls, `held`, as `answerCall`
 * finds them, where the hook could read them; empty for a clean one, one
 * in no list's shape, a turn that ended without an answer, or settings
 * that can't be used.
 */
export const turnEndNote = (
  settings: Settings | null,
  reason: string,
  answer: string,
  held: HeldCall | undefined,
): string =>
  isLintedEnd(settings, reason, answer) ? replyLintText(draftFindings(answer, held)) : "";

/** The text shown beneath an answer with `note` after it: the note alone where the text is the answer itself, which the transcript already shows, else after what a hook beneath showed there. */
export const textWithNote = (text: string, answer: string, note: string): string =>
  text === answer ? note : `${text}\n\n${note}`;

/** The note `held` holds for `conversation`: its text while it was found there, else none. */
export const heldNoteText = (held: LintNote, conversation: string): string =>
  held.text !== "" && held.conversation === conversation ? held.text : "";

/** The note once a prompt has carried `carried`: none while it's still what's held, else the one a later turn's end held since. */
export const noteAfterCarried = (now: LintNote, carried: LintNote): LintNote =>
  now.text === carried.text && now.conversation === carried.conversation ? NO_LINT_NOTE : now;

/** What a prompt's context gains: the agent's instructions while they're owed, then the board where a compaction owes it, then the lint's note where there is one. */
export const contextAdded = (isInstructing: boolean, note: string, board: string = ""): readonly string[] => [
  ...(isInstructing ? [INSTRUCTIONS] : []),
  ...(board === "" ? [] : [board]),
  ...(note === "" ? [] : [note]),
];
