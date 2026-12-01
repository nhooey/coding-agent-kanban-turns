// Clickable answers to the kanban turn responses' items, of every list the
// spec gives feedback: a pane that lists every item raised in the session,
// newest turn first, and the same boxes under the reply that prints them,
// in place of each of its lists found intact. Every list takes one path;
// what sets one apart, how its items are answered and its actions' labels,
// is the spec's and the settings' data. The pane opens by itself, without
// the keyboard, at session start when items are open and when a reply
// raises a new one; 📋 Kanban and the
// skill's count line above the prompt, and /answers, open it with the
// keyboard. A click writes the item's reference, on a line of its own, into
// the prompt draft and never sends it; only the pane's Submit sends a
// prompt. An item no longer open is Done: it moves, dimmed, to its turn
// under the Done branch, collapsed until a click opens it, and its options
// still answer it again.
//
// This module registers each hook, tool and command by name, in the order
// Claude Code runs them, and holds nothing else: each concern's hooks are a
// module of their own beside it.

import type { Register } from "claude-code";

import {
  ITEM_TOOL_CALLED,
  LINT_CALLED,
  OUTSTANDING_CALLED,
  TOOL_CALLED,
} from "../src/protocol/instructions.ts";
import { answersConfigRun, answersRun } from "./commands.ts";
import { PANE } from "./effects.ts";
import {
  contextBuilt,
  contextFailed,
  promptSubmitted,
  sessionEnded,
  submitFailed,
  turnCompleted,
} from "./instructions.ts";
import { paneClosed, paneDrawn, paneFocused } from "./pane.tsx";
import { abovePromptDrawn } from "./prompt-line.tsx";
import { replyDrawn } from "./reply.tsx";
import { sessionStarted, turnStarted } from "./session.ts";
import { promptChanged, promptEdited } from "./state.ts";
import { toolResultDrawn, toolUseDrawn } from "./tool-rows.tsx";
import {
  itemCalled,
  itemFailed,
  lintCalled,
  optionsCalled,
  optionsFailed,
  outstandingCalled,
  outstandingFailed,
} from "./tools.tsx";

export const register: Register = (on) => {
  on("session.start", sessionStarted);
  on("prompt.context", contextBuilt).catch(contextFailed);
  on("session.end", sessionEnded);
  on("prompt.submit", promptSubmitted).catch(submitFailed);
  on("command.run", { command: "answers-config" }, answersConfigRun);
  on("command.run", { command: "answers" }, answersRun);
  on("tool.call", { tool: TOOL_CALLED }, optionsCalled).catch(optionsFailed);
  on("tool.call", { tool: OUTSTANDING_CALLED }, outstandingCalled).catch(outstandingFailed);
  on("tool.call", { tool: LINT_CALLED }, lintCalled);
  on("tool.call", { tool: ITEM_TOOL_CALLED }, itemCalled).catch(itemFailed);
  on("turn.start", turnStarted);
  on("turn.complete", turnCompleted);
  on("ui.close", paneClosed);
  on("ui.focus", { requestId: PANE.id }, paneFocused);
  on("prompt.change", promptChanged);
  on("prompt.edit", promptEdited);
  on("ui.render", { component: "AbovePrompt" }, abovePromptDrawn);
  on("ui.render", { component: "AssistantMessage" }, replyDrawn);
  on("ui.render", { component: "Pane", requestId: PANE.id }, paneDrawn);
  on("ui.render", { component: "ToolResult" }, toolResultDrawn);
  on("ui.render", { component: "ToolUse" }, toolUseDrawn);
};
