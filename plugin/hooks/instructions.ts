// What reaches the agent's context: the turn-response format and the
// plugin's tools, taught once per conversation, by whichever route runs
// first, from the prose fragments the spec fills; the board of the
// session's items, once in a conversation a compaction opened, with the
// first prompt submitted between turns that enters it; and the turn's-end
// lint's note on the last final response, shown beneath it and handed to
// the agent with the next prompt in the same conversation. Each hook
// reads the transcript once, for all of it, but the turn's end, whose
// lint reads it again for the calls of the response it lints.

import type { CatchHandler, EngineInterface, Hook } from "claude-code";

import { answerCall } from "../src/harness/call-lint.ts";
import { recordsOf, turnsOf } from "../src/harness/claude-code.ts";
import type { TranscriptRecord } from "../src/harness/claude-code.ts";
import { boardGiven, boarding, conversationKey, instructingOf } from "../src/harness/instructed.ts";
import type { Instructing } from "../src/harness/instructed.ts";
import {
  NO_LINT_NOTE,
  contextAdded,
  heldNoteText,
  isAnswerEnd,
  isLintedEnd,
  noteAfterCarried,
  textWithNote,
  turnEndNote,
} from "../src/harness/lint-note.ts";
import { withInstructions } from "../src/protocol/instructions.ts";
import type { LintNote } from "../types/index.d.ts";
import { dispatch, refresh } from "./effects.ts";
import { callNow, transcriptPath, transcriptText } from "./reads.ts";
import {
  readBoarded,
  readInstructed,
  readLintNote,
  settingsNow,
  updateBoarded,
  updateInstructed,
  updateLintNote,
} from "./state.ts";
import { boardNow } from "./tools.tsx";

/** The session's transcript as a hook reads it once: its path and its records. */
type Transcript = Readonly<{ path: string; records: readonly TranscriptRecord[] }>;

/** The transcript read now, once; one not there yet, as at a new session's first prompt, holds no records. */
async function transcriptNow($: EngineInterface): Promise<Transcript> {
  const path = await transcriptPath($);

  return { path, records: recordsOf(await transcriptText($, path).catch(() => "")) };
}

/**
 * Whether the hook about to add the agent's instructions should: they are
 * owed to this conversation, which is then marked as having them; and the
 * conversation's key, read in the same pass.
 */
async function instructNow($: EngineInterface, read: Transcript): Promise<Instructing> {
  const now = instructingOf(read.path, read.records, await readInstructed($));

  if (now.isOwed) {
    await updateInstructed($, () => now.key);
  }

  return now;
}

/**
 * The board of the session's items owed to this conversation, opened at a
 * compaction: what a call of the item tool with no events gives, or nothing
 * where none is owed or no item is open. It's worked out only for a
 * prompt submitted between turns, whose event carries no turn's id, so no
 * turn runs, whatever the pane's Submit, which can lag, says. The
 * conversation is marked as having it once the board is worked out, a
 * board or none open. One that can't be, before the settings are read or
 * where the read fails, gives nothing and leaves the board owed, and the
 * instructions beside it still go.
 */
async function boardOwedNow($: EngineInterface, read: Transcript): Promise<string> {
  const owed = async (): Promise<string> => {
    const now = boarding(read.path, read.records, await readBoarded($));
    const given = boardGiven(now, now.isOwed ? await boardNow($, turnsOf(read.records), false) : undefined);

    if (given.marks !== undefined) {
      const marks = given.marks;

      await updateBoarded($, () => marks);
    }

    return given.text;
  };

  return owed().catch(() => "");
}

/** The conversation the agent has now, by `conversationKey`. */
async function conversationNow($: EngineInterface): Promise<string> {
  const read = await transcriptNow($);

  return conversationKey(read.path, read.records);
}

/**
 * `prompt.context`: the instructions in the conversation's context, after
 * whatever the engine and other hooks put there. A plugin above can send
 * the event on past it, as cc-plugin-sec-default does under managed
 * settings; then `promptSubmitted` puts them in the prompt's context.
 */
export const contextBuilt: Hook<"prompt.context"> = async ($, e, next) => {
  const built = await next(e);

  return (await instructNow($, await transcriptNow($))).isOwed ? withInstructions(built) : built;
};

/** `prompt.context` failing: where the transcript can't be read, the context still takes the instructions. */
export const contextFailed: CatchHandler<Hook<"prompt.context">> = async ($, e, next) =>
  withInstructions(await next(e));

/**
 * The conversation ending, at a `/clear`, a resume or the session's own
 * end: what the reply lint found in it is for it alone, and no
 * `session.start` follows a `/clear` to clear it.
 */
export const sessionEnded: Hook<"session.end"> = async ($, e, next) => {
  await updateLintNote($, () => NO_LINT_NOTE);

  return next(e);
};

/**
 * `prompt.submit`: a slash command's prompt may never reach the agent, so
 * the instructions wait for one that does; a prompt that doesn't enter
 * leaves them owed. The board a compaction owes waits the same way, and
 * waits too past a prompt submitted while a turn runs, which carries the
 * turn's id: it reaches the model later in that turn, or after it, so a
 * board worked out now could reach the agent after its own later results;
 * the next prompt submitted between turns takes it. What the reply lint
 * found in the last final response goes in the same prompt's context,
 * while the prompt is in the conversation it was found in, and waits the
 * same way.
 */
export const promptSubmitted: Hook<"prompt.submit"> = async ($, e, next) => {
  if (e.command !== undefined) {
    return next(e);
  }
  const read = await transcriptNow($);
  const { isOwed: isInstructing, key } = await instructNow($, read);
  const board = e.turnId === undefined ? await boardOwedNow($, read) : "";
  const held = await readLintNote($);
  const note = heldNoteText(held, key);
  const added = contextAdded(isInstructing, note, board);

  if (added.length === 0) {
    return next(e);
  }
  const entered = await next({
    ...e,
    context: [...(e.context ?? []), ...added],
  });

  if (entered.drop !== undefined) {
    if (isInstructing) {
      await updateInstructed($, () => "");
    }
    if (board !== "") {
      await updateBoarded($, () => "");
    }
  } else if (note !== "") {
    await updateLintNote($, (now) => noteAfterCarried(now, held));
  }

  return entered;
};

/** `prompt.submit` failing: the prompt goes on as it was; a failure here never holds it up. */
export const submitFailed: CatchHandler<Hook<"prompt.submit">> = ($, e, next) => next(e);

/**
 * A main-loop turn ending: it clears the running turn only where that is
 * this turn, so an earlier turn's late end leaves a later one running; and
 * the transcript read again confirms the answers Submit sent or puts their
 * items back among the open ones. Only the answers held when the read
 * began are taken out: a Submit pressed while it reads keeps its own, one
 * to the same item among them. Then the reply lint, on an answer, while
 * the `lint.turn-end` setting is on, its Decide list held against the
 * `kanban_options` calls of the last turn's response that answered with
 * it, of that turn's own items, as the transcript holds them: what it
 * finds in one in the protocol's shape is shown beneath it, after
 * whatever a hook beneath showed there, and waits, keyed by the
 * conversation, for the next prompt's context, which hands it to the
 * agent. A clean answer, or one in no list's shape, clears what an
 * earlier one left waiting. A `/clear` that lands while the hook runs
 * moves the session to a new id, and the note, the old conversation's,
 * is then not written; a `/rewind` keeps the conversation's key, so its
 * note still reaches the next prompt.
 */
export const turnCompleted: Hook<"turn.complete"> = async ($, e, next) => {
  const done = await next(e);

  if (e.agentId !== undefined) {
    return done;
  }
  const session = await $.session.id();
  await dispatch($, { type: "turn-completed", turn: e.turnId });
  await refresh($, true);
  await dispatch($, { type: "announced" });
  // The refresh has read the settings again.
  const settings = await settingsNow($);
  const call = isLintedEnd(settings, e.reason, e.answer)
    ? await callNow($, (responses) => answerCall(responses, e.answer))
    : undefined;
  const note = turnEndNote(settings, e.reason, e.answer, call);

  const held: LintNote =
    note === "" ? NO_LINT_NOTE : { conversation: await conversationNow($), text: note };

  if (isAnswerEnd(e.reason) && (await $.session.id()) === session) {
    await updateLintNote($, () => held);
  }

  return note === "" ? done : { ...done, text: textWithNote(done.text, e.answer, note) };
};
