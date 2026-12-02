// The tools' handlers, `kanban_options`, `kanban_outstanding`,
// `kanban_lint` and the item tool, and what each answers when it fails.
// The rows the transcript draws for their calls are tool-rows.tsx's, one
// rule for all.

import type { CatchHandler, EngineInterface, MatchedHook } from "claude-code";

import { mergedRefs } from "../src/artefacts/pull-requests.ts";
import { runningCall } from "../src/harness/call-lint.ts";
import { lintToolText } from "../src/harness/reply-lint.ts";
import { pullRequestsToAsk } from "../src/items/outstanding.ts";
import {
  outstandingText,
  unreadSettingsText,
  unreadText,
} from "../src/items/roll-up.ts";
import {
  ITEM_TOOL_CALLED,
  LINT_CALLED,
  OUTSTANDING_CALLED,
  TOOL_CALLED,
} from "../src/protocol/instructions.ts";
import { ignoredSupersedes, itemsOf } from "../src/protocol/options-input.ts";
import { SPEC } from "../src/protocol/spec.ts";
import { answeredOn, boardContext, failedText } from "../src/views/item-tool.ts";
import type { ItemToolView } from "../src/views/item-tool.ts";
import { foldedReads, mergedOf } from "../src/views/pane-refresh.ts";
import { renderSettingsOf } from "../src/views/render.ts";
import { drewText } from "../src/views/view.ts";
import type { Settings, Turn } from "../types/index.d.ts";
import { dispatch, reloadSettings } from "./effects.ts";
import { callNow, pullStatusesNow, turnsNow } from "./reads.ts";
import { declareNow, readDeclared, readPane, settingsNow } from "./state.ts";

/** `on("tool.call", { tool })`'s hook for one of the plugin's tools. */
type ToolHook<T extends string> = MatchedHook<"tool.call", { readonly tool: T }>;

/**
 * `kanban_outstanding`: the count line, the roll-up's draft and the open
 * Decide items over the window the count line reads, once the github
 * target's status reader has read the status of the Review items' pull
 * requests not yet known merged; a merged one joins the known ones, and
 * one whose status couldn't be read leaves the merges unknown, which the
 * result says. Settings that can't be used say why instead.
 */
async function outstandingNow($: EngineInterface): Promise<string> {
  const { settings: s, problems } = await reloadSettings($);

  if (s === null) {
    return unreadSettingsText(problems);
  }
  const turns = await turnsNow($);
  const known = mergedOf(await readPane($), turns);
  const { reads, said } = await pullStatusesNow(
    $,
    pullRequestsToAsk(turns, s.counts.turns, known),
    s.counts["gh-timeout-ms"],
    turns,
  );

  if (reads.length > 0) {
    await dispatch($, {
      type: "statuses-found",
      reads,
      over: turns.map((turn) => turn.id),
      ...(said === undefined ? {} : { said }),
    });
  }

  return outstandingText(turns, {
    window: s.counts.turns,
    width: s["roll-up"]["summary-width"],
    merged: new Set([...known, ...mergedRefs(SPEC.item, reads)]),
    isMergeKnown: reads.every((read) => "status" in read),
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

/**
 * The item tool: the call's event, read as the core reads a call's input
 * from the transcript, the engine's keys passed over, answered on the
 * session's board as the transcript, the statuses read live and the calls
 * kept leave it, in one update of the kept calls, so calls answered at
 * once see one another's events. A call some of whose events are refused
 * is no error: its result says which. A call the core denies, a
 * subagent's or one while no turn runs, is a deny, so it reads as an
 * error and declares nothing, and so are settings that can't be used.
 */
export const itemCalled: ToolHook<typeof ITEM_TOOL_CALLED> = async ($, e) => {
  const { tool_use_id: id, agentId } = e;
  const { settings: s, problems } = await reloadSettings($);

  if (s === null) {
    return { deny: unreadSettingsText(problems) };
  }
  const answer = await declareNow(
    $,
    answeredOn(await itemViewNow($, s), e, {
      id,
      at: new Date().toISOString(),
      ...(agentId === undefined ? {} : { agentId }),
    }),
  );

  return answer.deny === true ? { deny: answer.text } : { result: answer.text };
};

/** What the item tool reads the session's board from, the calls it keeps aside: the transcript's turns and the statuses read live, now. */
async function itemViewNow($: EngineInterface, s: Settings): Promise<Omit<ItemToolView, "calls">> {
  return itemViewOf($, s, await turnsNow($));
}

/** The item tool's view of the session's board, the calls it keeps aside, from the turns given and the statuses read live. */
async function itemViewOf($: EngineInterface, s: Settings, turns: readonly Turn[]): Promise<Omit<ItemToolView, "calls">> {
  return {
    model: SPEC.item,
    settings: renderSettingsOf(s),
    texts: s["item-tool"],
    turns,
    statuses: foldedReads(await readPane($), [], turns.map((turn) => turn.id)),
    now: Date.now(),
  };
}

/**
 * The board a prompt's context holds after a compaction, as a call of the
 * item tool with no events gives it, of the transcript's turns given:
 * nothing where no item is open. A turn runs where the caller says one
 * does; then the calls the tool keeps are among it. None where the
 * settings can't be used, as before a read has answered.
 */
export async function boardNow(
  $: EngineInterface,
  turns: readonly Turn[],
  isRunning: boolean,
): Promise<string | undefined> {
  const s = await settingsNow($);

  return s === null
    ? undefined
    : boardContext({ ...(await itemViewOf($, s, turns)), calls: await readDeclared($) }, isRunning);
}

/** The item tool failing before it answers: refused, with why, so it reads as an error and declares nothing. */
export const itemFailed: CatchHandler<ToolHook<typeof ITEM_TOOL_CALLED>> = ($, e, next) => ({
  deny: failedText(next.error.message ?? next.error.kind),
});

/** `kanban_lint`: what the lint finds in the draft it's handed, its Decide list held against the running response's `kanban_options` calls of its own turn, as the transcript holds them. */
export const lintCalled: ToolHook<typeof LINT_CALLED> = async ($, e) => ({
  result: lintToolText(e, await callNow($, runningCall)),
});
