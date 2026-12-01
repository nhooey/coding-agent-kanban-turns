// The plugin's tools, each by its definition: its name, description and
// input schema, which the session registers it with, and the summary of
// its result that a call's compact row gives. Then the rule, one for every
// tool the plugin registers, that picks what a call's row and its result
// line draw: in the transcript's compact view, one line, the tool's name
// and its summary, and no result line; the engine's own row where it says
// more, under ctrl+o, after an error and for an interrupted call; never the
// call's input in the compact view, settings read or not. Each
// summary reads the result its tool's own builder wrote, by the pieces it
// writes it with, and gives the result's first line for any other.

import { UNDRAWABLE } from "../config/config.ts";
import { CLEAN_DRAFT_TEXT, countOf, findingsHeader } from "../harness/reply-lint.ts";
import { COUNT_LINE, isCountLine } from "../harness/reply.ts";
import { MERGES_UNKNOWN, NOTHING_COUNTED, unreadText } from "../items/roll-up.ts";
import { INPUT_SCHEMA, PLUGIN, TOOL_DESCRIPTION } from "../protocol/instructions.ts";
import { DECIDE } from "../protocol/rules.ts";
import { SPEC } from "../protocol/spec.ts";
import { DREW_LEAD, drewCountText } from "./view.ts";
import { NOTHING_CHANGED, NOTHING_OPEN } from "./item-tool.ts";
import { ITEM_ACTOR, ITEM_TOOL, itemToolDescription, itemToolSchema } from "../protocol/item-tool.ts";
import {
  LINT_DESCRIPTION,
  LINT_SCHEMA,
  LINT_TOOL,
  NO_DRAFT,
  OPTIONS_TOOL,
  OUTSTANDING_DESCRIPTION,
  OUTSTANDING_SCHEMA,
  OUTSTANDING_TOOL,
  calledAs,
} from "../protocol/tools.ts";

/** One of the plugin's tools: what the engine registers it with, and what its call's compact row says of its result. */
export type ToolDefinition = Readonly<{
  name: string;
  description: string;
  inputSchema: Readonly<Record<string, unknown>>;
  /** The summary of a result of the tool: the result's first line, or a summary the tool declares. */
  summary: (result: string) => string;
}>;

/** A result's first line, past any blank ones: the summary of a tool that declares none. */
export const firstLine = (result: string): string => result.trim().split("\n")[0]?.trim() ?? "";

/** How many Decide items there are, by the list's header: `no Decide items`, `1 Decide item`, `3 Decide items`. */
const decideItemsText = (count: number): string =>
  count === 0
    ? `no ${DECIDE.header} items`
    : `${count} ${DECIDE.header} item${count === 1 ? "" : "s"}`;

/** `kanban_options`' summary: how many items its result says it drew, read where drewCountText wrote it. */
const drewSummary = (result: string): string => {
  const count = Number.parseInt(result.slice(DREW_LEAD.length), 10);

  return Number.isInteger(count) && result.startsWith(`${drewCountText(count)} `)
    ? decideItemsText(count)
    : firstLine(result);
};

/** `kanban_lint`'s summary: how many findings its result gives, a line each under findingsHeader's, that there are none, or that the call gave no draft. */
const lintSummary = (result: string): string => {
  const count = result.split("\n").length - 1;

  return result === NO_DRAFT
    ? "no draft"
    : result === CLEAN_DRAFT_TEXT
      ? "no findings"
      : count > 0 && result.startsWith(`${findingsHeader(count)}\n`)
        ? countOf(count)
        : firstLine(result);
};

/** How the result opens where the transcript or the settings couldn't be read, unreadText's sentence up to its problem. */
const UNREAD = unreadText("").slice(0, -1);

/** The count line's counts added up, `📌 Outstanding: 🚧 1 · 🧠 2` giving 3; none where a part holds no count. */
const totalOf = (countLine: string): number | undefined => {
  const counts = countLine
    .trim()
    .slice(COUNT_LINE.length)
    .split(SPEC["roll-up"]["count-separator"])
    .map((part) => Number.parseInt(part.trim().split(" ").at(-1) ?? "", 10));

  return counts.every(Number.isInteger) ? counts.reduce((sum, count) => sum + count, 0) : undefined;
};

/**
 * `kanban_outstanding`'s summary: how many items are open, the count
 * line's counts added up, `3 open`, or `nothing open` where the result
 * says nothing is outstanding, followed by `merges unknown` where it says
 * so; `could not be read` where the transcript or the settings couldn't
 * be.
 */
const outstandingSummary = (result: string): string => {
  const lines = result.split("\n");
  const countLine = lines.find(isCountLine);
  const total = countLine === undefined ? undefined : totalOf(countLine);
  const open =
    total !== undefined ? `${total} open` : lines.includes(NOTHING_COUNTED) ? "nothing open" : undefined;

  return result.startsWith(UNREAD)
    ? "could not be read"
    : open === undefined
      ? firstLine(result)
      : lines.includes(MERGES_UNKNOWN)
        ? `${open}, merges unknown`
        : open;
};

/** The item tool's summary: the line its result opens on, which counts what the call did or the items open, or that nothing changed or is open. */
const itemSummary = (result: string): string =>
  result === NOTHING_CHANGED ? "nothing changed" : result === NOTHING_OPEN ? "nothing open" : firstLine(result);

/** The plugin's tools, in the order the session registers them. */
export const TOOLS: readonly ToolDefinition[] = [
  {
    name: OPTIONS_TOOL,
    description: TOOL_DESCRIPTION,
    inputSchema: INPUT_SCHEMA,
    summary: drewSummary,
  },
  {
    name: OUTSTANDING_TOOL,
    description: OUTSTANDING_DESCRIPTION,
    inputSchema: OUTSTANDING_SCHEMA,
    summary: outstandingSummary,
  },
  {
    name: LINT_TOOL,
    description: LINT_DESCRIPTION,
    inputSchema: LINT_SCHEMA,
    summary: lintSummary,
  },
  {
    name: ITEM_TOOL,
    description: itemToolDescription(SPEC.item, ITEM_ACTOR),
    inputSchema: itemToolSchema(SPEC.item, ITEM_ACTOR),
    summary: itemSummary,
  },
];

/** How every tool of the plugin's is named where the agent calls it: `mcp__<plugin>__`, then the tool's own name. */
const CALLED_PREFIX = calledAs(PLUGIN, "");

/** The name the plugin registered a tool by, from the name the agent calls it by; none for a tool not the plugin's. */
export const pluginToolName = (called: string): string | undefined =>
  called.startsWith(CALLED_PREFIX) && called.length > CALLED_PREFIX.length
    ? called.slice(CALLED_PREFIX.length)
    : undefined;

/** Whether a tool, by the name the agent calls it by, is one the plugin registered. */
export const isPluginTool = (called: string): boolean => pluginToolName(called) !== undefined;

/** A text with each character no mark may hold, a control character or a line or paragraph separator, made a space, so it draws on one line. */
const drawable = (text: string): string =>
  Array.from(text, (character) => (UNDRAWABLE.test(character) ? " " : character))
    .join("")
    .trim();

/** The summary of a result of the tool `name` registered: its definition's, or the result's first line for a tool none defines, drawable on one line; empty for a result that isn't text, as while the call runs. */
export const summaryOf = (
  name: string,
  output: unknown,
  tools: readonly ToolDefinition[] = TOOLS,
): string =>
  typeof output === "string"
    ? drawable((tools.find((tool) => tool.name === name)?.summary ?? firstLine)(output))
    : "";

/** What the engine says of a tool call's row: the tool, how the view draws it, how the call ended, and its result once it has one. */
export type ToolCall = Readonly<{
  tool: string;
  isExpanded: boolean;
  isErrored: boolean;
  isInterrupted: boolean;
  output?: unknown;
}>;

/** What the engine says of a result line drawn apart from its call's row. */
export type ToolResultLine = Readonly<{ tool: string; isExpanded: boolean; isErrored: boolean }>;

/** What a tool call's row, or its result line, draws: the engine's own, nothing, or one line of text. */
export type ToolRowDrawing =
  | Readonly<{ kind: "engine" }>
  | Readonly<{ kind: "nothing" }>
  | Readonly<{ kind: "line"; text: string }>;

const ENGINE: ToolRowDrawing = { kind: "engine" };
const NOTHING: ToolRowDrawing = { kind: "nothing" };

/** The one line of a call's row: its tool's name, then the mark and the summary; the name alone without a summary, or without a mark to part them by. */
const lineOf = (name: string, mark: string | undefined, summary: string): ToolRowDrawing => ({
  kind: "line",
  text: summary === "" || mark === undefined ? name : `${name} ${mark} ${summary}`,
});

/**
 * A tool call's row. For a tool the plugin registered, drawn compact, one
 * line: the tool's name, then `mark` and the summary of its result; the
 * name alone while the call has no result, and with no `mark`, before the
 * settings are read or where they can't be used, so the row never shows
 * the call's input. The engine's own row for any other tool, under
 * ctrl+o, after an error and for an interrupted call.
 */
export const toolUseRow = (
  call: ToolCall,
  mark: string | undefined,
  tools: readonly ToolDefinition[] = TOOLS,
): ToolRowDrawing => {
  const name = pluginToolName(call.tool);

  return name === undefined || call.isExpanded || call.isErrored || call.isInterrupted
    ? ENGINE
    : lineOf(name, mark, summaryOf(name, call.output, tools));
};

/**
 * A result line drawn apart from its call's row, as after a compaction:
 * nothing, for a tool the plugin registered, drawn compact, since the row
 * holds its summary; the engine's own for any other tool, under ctrl+o
 * and after an error. The engine says of a result line nothing of an
 * interruption, so an interrupted call's result line draws nothing in
 * the compact view, its row being the engine's.
 */
export const toolResultRow = (result: ToolResultLine): ToolRowDrawing =>
  pluginToolName(result.tool) === undefined || result.isExpanded || result.isErrored
    ? ENGINE
    : NOTHING;
