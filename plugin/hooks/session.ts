// The session's start, which registers the plugin's commands and tools and
// starts the pane's state afresh, and a main-loop turn's start, which
// Submit waits out.

import type { Hook } from "claude-code";

import {
  INPUT_SCHEMA,
  TOOL,
  TOOL_DESCRIPTION,
} from "../src/protocol/instructions.ts";
import {
  LINT_DESCRIPTION,
  LINT_SCHEMA,
  LINT_TOOL,
  OUTSTANDING_DESCRIPTION,
  OUTSTANDING_SCHEMA,
  OUTSTANDING_TOOL,
} from "../src/protocol/tools.ts";
import { PANE_NAME } from "../src/views/view.ts";
import { dispatch, refresh } from "./effects.ts";
import { updateFocused, updateHeld } from "./state.ts";

/**
 * The session starting. No turn runs as the session starts, no Submit
 * holds the button, none has a problem to say, no sent answer waits for a
 * turn's end and the ring is on nothing, though a reload mid-turn or
 * mid-Submit may have left them set; the refresh reads what a sent answer
 * did. A Submit under way finishes as it would have, overtaken, since a
 * hook already running when the plugin reloads still settles. Cleared
 * before the hook registers anything, so a turn.start or a Submit that
 * lands while it registers stays. What the reply lint found stays: a
 * `/reload-plugins` starts the session again in the same conversation, and
 * the note's conversation key keeps it from any other.
 */
export const sessionStarted: Hook<"session.start"> = async ($, e, next) => {
  await dispatch($, { type: "session-started" });
  await updateFocused($, () => "");
  await updateHeld($, () => "");
  const started = await next(e);
  await $.command.register({
    name: "answers",
    description: `Open the ${PANE_NAME} pane, at the first unanswered item`,
  });
  await $.command.register({
    name: "answers-config",
    description:
      "List the kanban turns plugin's settings in effect, and the file each came from",
  });
  await $.tool.register({
    name: TOOL,
    description: TOOL_DESCRIPTION,
    isDeferred: false,
    inputSchema: INPUT_SCHEMA,
  });
  await $.tool.register({
    name: OUTSTANDING_TOOL,
    description: OUTSTANDING_DESCRIPTION,
    isDeferred: false,
    inputSchema: OUTSTANDING_SCHEMA,
  });
  await $.tool.register({
    name: LINT_TOOL,
    description: LINT_DESCRIPTION,
    isDeferred: false,
    inputSchema: LINT_SCHEMA,
  });
  const session = await $.session.id();
  await dispatch($, { type: "session-joined", session });
  void refresh($)
    .then(() => dispatch($, { type: "announced" }))
    .catch(() => undefined);

  return started;
};

/** A main-loop turn starting: Submit waits it out, and what the last Submit said no longer applies. */
export const turnStarted: Hook<"turn.start"> = async ($, e, next) => {
  const started = await next(e);

  if (e.agentId === undefined) {
    await dispatch($, { type: "turn-started", turn: e.turnId });
  }

  return started;
};
