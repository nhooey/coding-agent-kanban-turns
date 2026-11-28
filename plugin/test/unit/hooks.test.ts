import { describe, test } from "node:test";
import { expect } from "expect";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import * as INSTRUCTIONS_MODULE from "../../src/protocol/instructions.ts";
import * as TOOLS_MODULE from "../../src/protocol/tools.ts";
import { TOOLS } from "../../src/views/tools.ts";
import { nodesIn, parsedModule } from "../fixtures/syntax.ts";
import type { SyntaxNode } from "../fixtures/syntax.ts";

// The hooks' folder, the module Claude Code loads from it, the module that
// holds the ToolUse and ToolResult hooks, and the most lines any of its
// modules holds.
const HOOKS = join(import.meta.dirname, "..", "..", "hooks");
const REGISTER = join(HOOKS, "register.tsx");
const TOOL_ROWS = join(HOOKS, "tool-rows.tsx");
const MOST_LINES = 400;

// The kinds of node that hold a function body: functions, and the methods
// of an object or a class.
const FUNCTIONS = [
  "ArrowFunctionExpression",
  "FunctionExpression",
  "FunctionDeclaration",
  "MethodProperty",
  "GetterProperty",
  "SetterProperty",
  "ClassMethod",
  "PrivateMethod",
  "Constructor",
];

// The kinds of node that are an element.
const ELEMENTS = ["JSXElement", "JSXFragment"];

/** register.tsx parsed. */
const registerModule = (): SyntaxNode => parsedModule(readFileSync(REGISTER, "utf8"), true);

/** A node's field that is itself a node, or undefined. */
const field = (node: SyntaxNode | undefined, name: string): SyntaxNode | undefined => {
  const value = node?.[name];

  return typeof value === "object" && value !== null ? (value as SyntaxNode) : undefined;
};

/** A node's field that is a list of nodes, or none. */
const fields = (node: SyntaxNode | undefined, name: string): readonly SyntaxNode[] => {
  const value = node?.[name];

  return Array.isArray(value) ? (value as SyntaxNode[]) : [];
};

/** A node's field that is a string, or undefined. */
const text = (node: SyntaxNode | undefined, name: string): string | undefined => {
  const value = node?.[name];

  return typeof value === "string" ? value : undefined;
};

/**
 * A name a registration passes, as its source writes it: a string
 * literal's value, an identifier, or a member of one, `PANE.id`. Anything
 * else, such as a function, a conditional or a computed member, is `!`
 * and its kind of node, which no registration expects.
 */
const nameOf = (node: SyntaxNode | undefined): string => {
  const property = field(node, "property");

  return node?.type === "StringLiteral" || node?.type === "Identifier"
    ? String(text(node, "value"))
    : node?.type === "MemberExpression" && property?.type === "Identifier"
      ? `${nameOf(field(node, "object"))}.${text(property, "value")}`
      : `!${String(node?.type ?? "nothing")}`;
};

/** A matcher's property as `key=value`, each a name; any other property, a method or a spread, as `!` and its kind. */
const matcherKey = (property: SyntaxNode): string =>
  property.type === "KeyValueProperty"
    ? `${nameOf(field(property, "key"))}=${nameOf(field(property, "value"))}`
    : `!${String(property.type)}`;

/** A call's argument as a name, a matcher object as `{key=value, …}`, and a spread as `!spread`. */
const argumentOf = (argument: SyntaxNode): string => {
  const value = field(argument, "expression");

  return field(argument, "spread") !== undefined
    ? "!spread"
    : value?.type === "ObjectExpression"
      ? `{${fields(value, "properties").map(matcherKey).join(", ")}}`
      : nameOf(value);
};

/** An `on(...)` call as its event, its matcher and its hook, `event{key=value} hook`; undefined for any other node. */
const onCall = (call: SyntaxNode | undefined): string | undefined => {
  const args = fields(call, "arguments").map(argumentOf);

  return call?.type === "CallExpression" && text(field(call, "callee"), "value") === "on"
    ? args.map((arg, n) => (n === 0 || arg.startsWith("{") ? arg : ` ${arg}`)).join("")
    : undefined;
};

/** A statement of the registering function as the registration it makes, then ` .catch` and the handler it names where it takes one; undefined for any other statement. */
const registrationOf = (statement: SyntaxNode): string | undefined => {
  const call = field(statement, "expression");
  const callee = field(call, "callee");
  const isCatch =
    callee?.type === "MemberExpression" && text(field(callee, "property"), "value") === "catch";
  const registered = onCall(isCatch ? field(callee, "object") : call);
  const handlers = isCatch ? fields(call, "arguments").map(argumentOf) : [];

  return statement.type !== "ExpressionStatement" || registered === undefined
    ? undefined
    : [registered, ...(isCatch ? [".catch", ...handlers] : [])].join(" ");
};

/** A module item as the name it exports alone, or undefined for any other item. */
const exportedName = (item: SyntaxNode): string | undefined => {
  const [declarator, ...others] = fields(field(item, "declaration"), "declarations");

  return item.type === "ExportDeclaration" && others.length === 0
    ? text(field(declarator, "id"), "value")
    : undefined;
};

/** What the module holds besides its imports: each item as the name it exports, `?` for an item that exports nothing or several. */
const itemsBesideImports = (module: SyntaxNode): readonly string[] =>
  fields(module, "body")
    .filter((item) => item.type !== "ImportDeclaration")
    .map((item) => exportedName(item) ?? "?");

/** The function the module exports as `register`, or undefined. */
const registeringFunction = (module: SyntaxNode): SyntaxNode | undefined =>
  field(
    fields(
      field(
        fields(module, "body").find((item) => exportedName(item) === "register"),
        "declaration",
      ),
      "declarations",
    )[0],
    "init",
  );

/** The registrations the registering function makes, in its order. */
const registrationsIn = (module: SyntaxNode): readonly (string | undefined)[] =>
  fields(field(registeringFunction(module), "body"), "stmts").map(registrationOf);

/**
 * The module's imports that bind a name other than the one exported, as
 * `kind local`: an alias, `{ a as b }`, a default import or a namespace
 * import, any of which could hand a registration another module's hook
 * under the name it expects.
 */
const renamedImports = (module: SyntaxNode): readonly string[] =>
  fields(module, "body")
    .filter((item) => item.type === "ImportDeclaration")
    .flatMap((item) => fields(item, "specifiers"))
    .filter((specifier) => specifier.type !== "ImportSpecifier" || field(specifier, "imported") !== undefined)
    .map((specifier) => `${String(specifier.type)} ${text(field(specifier, "local"), "value")}`);

/** How many lines a text holds, a last line without its newline among them. */
const lineCount = (source: string): number =>
  source === "" ? 0 : source.split("\n").length - (source.endsWith("\n") ? 1 : 0);

describe("register.tsx", () => {
  test("holds imports and one export, the registering function", () => {
    const module = registerModule();

    expect([itemsBesideImports(module), registeringFunction(module)?.type]).toEqual([
      ["register"],
      "ArrowFunctionExpression",
    ]);
  });

  test("imports each name it registers under the name its module exports it by", () => {
    expect(renamedImports(registerModule())).toEqual([]);
  });

  test("holds no element, no atom and no function body but the registering one", () => {
    const nodes = nodesIn(registerModule());

    expect({
      elements: nodes.filter((node) => ELEMENTS.includes(String(node.type))).length,
      atoms: nodes.filter(
        (node) => node.type === "CallExpression" && text(field(node, "callee"), "value") === "atom",
      ).length,
      functions: nodes.filter((node) => FUNCTIONS.includes(String(node.type))).length,
    }).toEqual({ elements: 0, atoms: 0, functions: 1 });
  });

  test("registers each hook, tool and command by name, in the order Claude Code runs them, and nothing else", () => {
    expect(registrationsIn(registerModule())).toEqual([
      "session.start sessionStarted",
      "prompt.context contextBuilt .catch contextFailed",
      "session.end sessionEnded",
      "prompt.submit promptSubmitted .catch submitFailed",
      "command.run{command=answers-config} answersConfigRun",
      "command.run{command=answers} answersRun",
      "tool.call{tool=TOOL_CALLED} optionsCalled .catch optionsFailed",
      "tool.call{tool=OUTSTANDING_CALLED} outstandingCalled .catch outstandingFailed",
      "tool.call{tool=LINT_CALLED} lintCalled",
      "turn.start turnStarted",
      "turn.complete turnCompleted",
      "ui.close paneClosed",
      "ui.focus{requestId=PANE.id} paneFocused",
      "prompt.change promptChanged",
      "prompt.edit promptEdited",
      "ui.render{component=AbovePrompt} abovePromptDrawn",
      "ui.render{component=AssistantMessage} replyDrawn",
      "ui.render{component=Pane, requestId=PANE.id} paneDrawn",
      "ui.render{component=ToolResult} toolResultDrawn",
      "ui.render{component=ToolUse} toolUseDrawn",
    ]);
  });
});

/** Whether a value is text that holds one of the plugin's tools' names. */
const namesTool = (value: unknown): boolean =>
  typeof value === "string" && TOOLS.some((tool) => value.includes(tool.name));

/** The names the core's protocol modules export a tool's name by, or a text that holds one: `LINT_TOOL`, `TOOL_CALLED`, `NO_DRAFT`. */
const TOOL_NAMERS: readonly string[] = [
  ...Object.entries(TOOLS_MODULE),
  ...Object.entries(INSTRUCTIONS_MODULE),
]
  .filter(([, value]) => namesTool(value))
  .map(([name]) => name);

/** The definitions' list, which a hook could pick one tool out of by its place or by `.find`. */
const DEFINITIONS = "TOOLS";

/**
 * Every word a module's source writes: its identifiers, its strings, its
 * templates' text, its regular expressions' patterns and its elements'
 * text. A name split across a concatenation, `"kanban_" + "lint"`, is two
 * words, so the scan doesn't see it; the imports' allowlist below keeps
 * a hook from reaching a tool's name through another module.
 */
const wordsIn = (module: SyntaxNode): readonly string[] =>
  nodesIn(module).flatMap((node) =>
    node.type === "Identifier" || node.type === "StringLiteral" || node.type === "JSXText"
      ? [text(node, "value") ?? ""]
      : node.type === "TemplateElement"
        ? [text(node, "raw") ?? ""]
        : node.type === "RegExpLiteral"
          ? [text(node, "pattern") ?? ""]
          : [],
  );

/** A module's imports, each as its source and the names it binds, in order. */
const importsOf = (module: SyntaxNode): readonly (readonly [string, readonly string[]])[] =>
  fields(module, "body")
    .filter((item) => item.type === "ImportDeclaration")
    .map((item) => [
      text(field(item, "source"), "value") ?? "",
      fields(item, "specifiers").map((specifier) => text(field(specifier, "local"), "value") ?? ""),
    ]);

describe("tool-rows.tsx, the ToolUse and ToolResult hooks", () => {
  test("names no tool, neither by its name, a name the core gives it, nor the definitions' list", () => {
    expect(TOOL_NAMERS).toEqual(
      expect.arrayContaining(["OPTIONS_TOOL", "LINT_TOOL", "OUTSTANDING_TOOL", "TOOL", "TOOL_CALLED", "LINT_CALLED"]),
    );
    expect(
      wordsIn(parsedModule(readFileSync(TOOL_ROWS, "utf8"), true)).filter(
        (word) => TOOL_NAMERS.includes(word) || namesTool(word) || word === DEFINITIONS,
      ),
    ).toEqual([]);
  });

  test("imports only the engine's types, the core's rule and the settings' read", () => {
    expect(importsOf(parsedModule(readFileSync(TOOL_ROWS, "utf8"), true))).toEqual([
      ["claude-code", ["EngineInterface", "MatchedHook"]],
      ["../src/views/tools.ts", ["isPluginTool", "toolResultRow", "toolUseRow"]],
      ["../src/views/tools.ts", ["ToolRowDrawing"]],
      ["./state.ts", ["settingsNow"]],
    ]);
  });

  test("holds the hooks register.tsx registers for ToolUse and ToolResult", () => {
    const imports = fields(registerModule(), "body")
      .filter((item) => item.type === "ImportDeclaration")
      .filter((item) => text(field(item, "source"), "value") === "./tool-rows.tsx")
      .flatMap((item) => fields(item, "specifiers"))
      .map((specifier) => text(field(specifier, "local"), "value"));

    expect(imports).toEqual(["toolResultDrawn", "toolUseDrawn"]);
  });
});

describe("the hooks' modules", () => {
  test(`are each at most ${MOST_LINES} lines`, () => {
    expect(
      readdirSync(HOOKS)
        .filter((name) => name.endsWith(".ts") || name.endsWith(".tsx"))
        .map((name) => [name, lineCount(readFileSync(join(HOOKS, name), "utf8"))] as const)
        .filter(([, lines]) => lines > MOST_LINES),
    ).toEqual([]);
  });
});

describe("lineCount", () => {
  test("counts a text's lines, with or without a newline at its end", () => {
    expect([lineCount(""), lineCount("a"), lineCount("a\n"), lineCount("a\nb"), lineCount("a\nb\n")]).toEqual([
      0, 1, 1, 2, 2,
    ]);
  });
});
