// The names the plugin registers its tools by that the code gives, beside
// the item tool's, which the spec gives. Apart from the tools' module, which
// reads the spec, so the build step can hold the spec's name apart from
// them before the spec compiles.

/** The tools' names as the plugin registers them: the buttons', and the other two. */
export const OPTIONS_TOOL = "kanban_options";
export const OUTSTANDING_TOOL = "kanban_outstanding";
export const LINT_TOOL = "kanban_lint";

/** Every tool name the code gives, which no name the spec gives may take. */
export const CODED_TOOLS: readonly string[] = [OPTIONS_TOOL, OUTSTANDING_TOOL, LINT_TOOL];
