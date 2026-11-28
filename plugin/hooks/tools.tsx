// The tools' handlers, `kanban_options`, `kanban_outstanding` and
// `kanban_lint`, and what each answers when it fails. The rows the
// transcript draws for their calls are tool-rows.tsx's, one rule for all.

import type { CatchHandler, EngineInterface, MatchedHook } from "claude-code";

import { lintToolText } from "../src/harness/reply-lint.ts";
import { pullRequestsToAsk } from "../src/items/outstanding.ts";
import {
  outstandingText,
  unreadSettingsText,
  unreadText,
} from "../src/items/roll-up.ts";
import {
  LINT_CALLED,
  OUTSTANDING_CALLED,
  TOOL_CALLED,
} from "../src/protocol/instructions.ts";
import { ignoredSupersedes, itemsOf } from "../src/protocol/options-input.ts";
import { drewText } from "../src/views/view.ts";
import { dispatch, mergedNow, reloadSettings, turnsNow } from "./effects.ts";
import { readPane } from "./state.ts";

/** `on("tool.call", { tool })`'s hook for one of the plugin's tools. */
type ToolHook<T extends string> = MatchedHook<"tool.call", { readonly tool: T }>;

/**
 * `kanban_outstanding`: the count line, the roll-up's draft and the open
 * Decide items over the window the count line reads, once `gh` has said
 * which of the Review items' pull requests not yet known merged have; a
 * merge joins the known ones, and a `gh` that says nothing leaves the
 * merges unknown, which the result says. Settings that can't be used say
 * why instead.
 */
async function outstandingNow($: EngineInterface): Promise<string> {
  const { settings: s, problems } = await reloadSettings($);

  if (s === null) {
    return unreadSettingsText(problems);
  }
  const turns = await turnsNow($);
  const known = new Set((await readPane($)).merged);
  const { found, isKnown } = await mergedNow(
    $,
    pullRequestsToAsk(turns, s.counts.turns, known),
    s.counts["gh-timeout-ms"],
  );

  if (found.size > 0) {
    await dispatch($, { type: "merged-found", found: [...found] });
  }

  return outstandingText(turns, {
    window: s.counts.turns,
    width: s["roll-up"]["summary-width"],
    merged: new Set([...known, ...found]),
    isMergeKnown: isKnown,
  });
}

/** `kanban_options`: its items drawn as the reply's buttons. */
export const optionsCalled: ToolHook<typeof TOOL_CALLED> = async ($, e) => {
  const items = itemsOf(e);
  await dispatch($, { type: "items-drawn", items });

  return { result: drewText(items, ignoredSupersedes(e)) };
};

/** `kanban_options` failing: the reply reads as it was written. */
export const optionsFailed: CatchHandler<ToolHook<typeof TOOL_CALLED>> = () => ({
  result: "The buttons could not be drawn; the reply reads as before.",
});

/** `kanban_outstanding`: what earlier turns leave open. */
export const outstandingCalled: ToolHook<typeof OUTSTANDING_CALLED> = async ($) => ({
  result: await outstandingNow($),
});

/** `kanban_outstanding` failing: why the transcript couldn't be read. */
export const outstandingFailed: CatchHandler<ToolHook<typeof OUTSTANDING_CALLED>> = ($, e, next) => ({
  result: unreadText(next.error.message ?? next.error.kind),
});

/** `kanban_lint`: what the lint finds in the draft it's handed. */
export const lintCalled: ToolHook<typeof LINT_CALLED> = async ($, e) => ({
  result: lintToolText(e),
});
