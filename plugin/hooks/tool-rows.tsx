// The rows the transcript draws for a call of any tool the plugin
// registers, and for its result line, by one rule, the core's: these hooks
// ask whether the tool is one of the plugin's, never which, and map what
// the rule returns onto the engine's elements.

import type { EngineInterface, MatchedHook } from "claude-code";

import { isPluginTool, toolResultRow, toolUseRow } from "../src/views/tools.ts";
import type { ToolRowDrawing } from "../src/views/tools.ts";
import { settingsNow } from "./state.ts";

/**
 * The mark between a tool's name and its summary, for a tool of the
 * plugin's; none for any other, which the engine draws, or before the
 * settings are read or where they can't be used. The read subscribes the
 * row to the whole of the pane's state: the engine reads a value whole.
 */
async function summaryMark($: EngineInterface, tool: string): Promise<string | undefined> {
  return isPluginTool(tool) ? (await settingsNow($))?.marks["tool-summary"] : undefined;
}

/** What the rule picked, drawn: one line, kept to one row, or an empty Box for nothing. */
function drawn(
  elements: Pick<ReturnType<EngineInterface["ui"]["resolve"]>, "Box" | "Text">,
  row: Exclude<ToolRowDrawing, { kind: "engine" }>,
) {
  const { Box, Text } = elements;

  return row.kind === "line" ? (
    <Box>
      <Text wrap="truncate-end">{row.text}</Text>
    </Box>
  ) : (
    <Box />
  );
}

/** A call's row: one line, the tool's name and its result's summary, in the compact view; the engine's row where it says more. */
export const toolUseDrawn: MatchedHook<"ui.render", { readonly component: "ToolUse" }> = async ($, e, next) => {
  const row = toolUseRow(
    {
      tool: e.props.tool,
      // Absent where the surface doesn't say: drawn compact.
      isExpanded: e.props.isExpanded === true,
      isErrored: e.props.isErrored,
      isInterrupted: e.props.isInterrupted,
      output: e.props.output,
    },
    await summaryMark($, e.props.tool),
  );

  return row.kind === "engine" ? next(e) : drawn($.ui.resolve(e), row);
};

/** A result line drawn apart from its call's row, as after a compaction: nothing in the compact view, since the row holds the summary. */
export const toolResultDrawn: MatchedHook<"ui.render", { readonly component: "ToolResult" }> = async ($, e, next) => {
  const row = toolResultRow({
    tool: e.props.tool,
    // Absent where the surface doesn't say: drawn compact.
    isExpanded: e.props.isExpanded === true,
    isErrored: e.props.isErrored,
  });

  return row.kind === "engine" ? next(e) : drawn($.ui.resolve(e), row);
};
