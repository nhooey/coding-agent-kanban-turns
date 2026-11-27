// The slash commands: /answers, which opens the pane at the first item the
// draft doesn't answer, and /answers-config, which lists the settings in
// effect and the file each came from. The session's start registers them.

import type { MatchedHook } from "claude-code";

import { answersText, configText } from "../src/views/view.ts";
import { reloadSettings } from "./effects.ts";
import { reopen } from "./presses.ts";

/** `on("command.run", { command })`'s hook for one of the plugin's commands. */
type CommandHook<C extends string> = MatchedHook<"command.run", { readonly command: C }>;

/** /answers-config: the settings in effect, read afresh, each with the file it came from, and what's wrong with them. */
export const answersConfigRun: CommandHook<"answers-config"> = async ($) => {
  const { effective, problems } = await reloadSettings($);

  return { text: configText(effective, problems) };
};

/** /answers: the pane opened at the first unanswered item, and what it holds. */
export const answersRun: CommandHook<"answers"> = async ($) => ({
  text: answersText(await reopen($)),
});
