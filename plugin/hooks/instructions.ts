// What reaches the agent's context: the turn-response format and the
// plugin's tools, taught once per conversation, by whichever route runs
// first, from the prose fragments the spec fills; and the turn's-end lint's
// note on the last final response, shown beneath it and handed to the agent
// with the next prompt in the same conversation.

import type { CatchHandler, EngineInterface, Hook } from "claude-code";

import { conversationKeyOf, instructing } from "../src/harness/instructed.ts";
import type { Instructing } from "../src/harness/instructed.ts";
import {
  NO_LINT_NOTE,
  contextAdded,
  heldNoteText,
  isAnswerEnd,
  noteAfterCarried,
  textWithNote,
  turnEndNote,
} from "../src/harness/lint-note.ts";
import { withInstructions } from "../src/protocol/instructions.ts";
import type { LintNote } from "../types/index.d.ts";
import { dispatch, refresh } from "./effects.ts";
import { transcriptPath, transcriptText } from "./reads.ts";
import {
  readInstructed,
  readLintNote,
  settingsNow,
  updateInstructed,
  updateLintNote,
} from "./state.ts";

/**
 * Whether the hook about to add the agent's instructions should: they are
 * owed to this conversation, which is then marked as having them; and the
 * conversation's key, read in the same pass. A transcript not there yet, as
 * at a new session's first prompt, holds none.
 */
async function instructNow($: EngineInterface): Promise<Instructing> {
  const path = await transcriptPath($);
  const text = await transcriptText($, path).catch(() => "");
  const now = instructing(path, text, await readInstructed($));

  if (now.isOwed) {
    await updateInstructed($, () => now.key);
  }

  return now;
}

/** The conversation the agent has now, by `conversationKey`; a transcript not there yet holds no records. */
async function conversationNow($: EngineInterface): Promise<string> {
  const path = await transcriptPath($);

  return conversationKeyOf(path, await transcriptText($, path).catch(() => ""));
}

/**
 * `prompt.context`: the instructions in the conversation's context, after
 * whatever the engine and other hooks put there. A plugin above can send
 * the event on past it, as cc-plugin-sec-default does under managed
 * settings; then `promptSubmitted` puts them in the prompt's context.
 */
export const contextBuilt: Hook<"prompt.context"> = async ($, e, next) => {
  const built = await next(e);

  return (await instructNow($)).isOwed ? withInstructions(built) : built;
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
 * leaves them owed. What the reply lint found in the last final response
 * goes in the same prompt's context, while the prompt is in the
 * conversation it was found in, and waits the same way.
 */
export const promptSubmitted: Hook<"prompt.submit"> = async ($, e, next) => {
  if (e.command !== undefined) {
    return next(e);
  }
  const { isOwed: isInstructing, key } = await instructNow($);
  const held = await readLintNote($);
  const note = heldNoteText(held, key);
  const added = contextAdded(isInstructing, note);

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
 * to the same item among them.
 * Then the reply lint, on an answer, while the `lint.turn-end` setting is
 * on: what it finds in one in the protocol's shape is shown beneath it,
 * after whatever a hook beneath showed there, and waits, keyed by the
 * conversation, for the next prompt's context, which hands it to the
 * agent. A clean answer, or one in no list's shape, clears what an
 * earlier one left waiting. A `/clear` that lands while the hook runs
 * moves the session to a new id, and the note, the old conversation's, is
 * then not written; a `/rewind` keeps the conversation's key, so its note
 * still reaches the next prompt.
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
  const note = turnEndNote(await settingsNow($), e.reason, e.answer);

  const held: LintNote =
    note === "" ? NO_LINT_NOTE : { conversation: await conversationNow($), text: note };

  if (isAnswerEnd(e.reason) && (await $.session.id()) === session) {
    await updateLintNote($, () => held);
  }

  return note === "" ? done : { ...done, text: textWithNote(done.text, e.answer, note) };
};
