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
      "tool.call{tool=ITEM_TOOL_CALLED} itemCalled .catch itemFailed",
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

/**
 * The old drawing of an item's box and a reply's cut lists, whose
 * decisions hooks-split-by-concern's table leaves to the item renderer;
 * the elements every drawing shares; the renderer's layout on the
 * engine's elements; and what a press runs and the atoms, which the box's
 * modules import, so no decision moves out of them into those.
 */
const BOX_MODULES = ["reply.tsx", "item-box.tsx", "answers.tsx", "elements.tsx", "item-card.tsx", "presses.ts", "state.ts"] as const;

/** The core's readers those decisions read, which only the core's box module may call: the box's state, what the draft gives an item, and what made it Done. */
const BOX_READERS = [
  "isSettled",
  "settlementOf",
  "noteFor",
  "lettersFor",
  "wordFor",
  "sentLetters",
  "sentWord",
  "notesMode",
  "boxLines",
  "itemTitle",
];

/** The modules that export the box's readers, which a box module may not import whole. */
const BOX_READER_MODULES = ["../src/items/raised.ts", "../src/items/answers.ts", "../src/views/view.ts"];

/** The operators that compare two values, test a value's shape, or choose between them. */
const DECIDING_OPERATORS = ["===", "!==", "==", "!=", "<", ">", "<=", ">=", "&&", "||", "??", "in", "instanceof"];

/** The assignments that choose whether to assign. */
const DECIDING_ASSIGNMENTS = ["&&=", "||=", "??="];

/**
 * The array, string, set, map, object, pattern, number and promise
 * methods that search or look a value up, compare or test values, order
 * them or pick one of them, or choose what runs on a rejection.
 */
const DECIDING_METHODS = [
  "get",
  "at",
  "search",
  "exec",
  "hasOwn",
  "includes",
  "find",
  "findIndex",
  "findLast",
  "findLastIndex",
  "some",
  "every",
  "filter",
  "indexOf",
  "lastIndexOf",
  "has",
  "startsWith",
  "endsWith",
  "test",
  "match",
  "matchAll",
  "hasOwnProperty",
  "is",
  "isArray",
  "localeCompare",
  "sort",
  "toSorted",
  "min",
  "max",
  "catch",
];

/** The methods that call the function they're members of with its receiver given, which a call is read through to that function. */
const FORWARDING = ["call", "apply"];

/** The method that, given two functions, chooses which runs: the second on a rejection. */
const SETTLING = "then";

/** A call's arguments as a test reads them, each as `shownAs` shows it, parted by commas. */
const argumentsShown = (node: SyntaxNode): string =>
  fields(node, "arguments")
    .map((argument) => shownAs(field(argument, "expression")))
    .join(", ");

/** A member's property as it follows its object: `.name`, or `[key]` where it's computed. */
const propertyShown = (property: SyntaxNode | undefined, dot: string): string =>
  property?.type === "Computed"
    ? `${dot === "." ? "" : dot}[${shownAs(field(property, "expression"))}]`
    : `${dot}${shownAs(property)}`;

/** A member or a call as it's written, its object or callee then `dot` before its property or arguments: `.` or `?.`. */
const accessShown = (node: SyntaxNode | undefined, dot: string): string =>
  node?.type === "MemberExpression"
    ? `${shownAs(field(node, "object"))}${propertyShown(field(node, "property"), dot)}`
    : node?.type === "CallExpression"
      ? `${shownAs(field(node, "callee"))}${dot === "." ? "" : dot}(${argumentsShown(node)})`
      : shownAs(node);

/** A node's two sides, as a binary, an assignment or a default writes them, with what stands between. */
const sidesShown = (node: SyntaxNode, between: string): string =>
  `${shownAs(field(node, "left"))} ${between} ${shownAs(field(node, "right"))}`;

/**
 * How a test writes out each kind of node it reads, whole: a name, a
 * literal as written, a string as JSON, a member, a call with its
 * arguments, an optional chain, a unary, an await, a binary, an
 * assignment or a default, a destructured property's default or computed
 * key, an empty object, an array, an expression in parentheses, a choice
 * or a loop by its test, and a `try`.
 */
const SHOWN: Readonly<Record<string, (node: SyntaxNode) => string>> = {
  Identifier: (node) => text(node, "value") ?? "",
  StringLiteral: (node) => JSON.stringify(text(node, "value")),
  NumericLiteral: (node) => String(node["value"]),
  BooleanLiteral: (node) => String(node["value"]),
  NullLiteral: () => "null",
  MemberExpression: (node) => accessShown(node, "."),
  CallExpression: (node) => accessShown(node, "."),
  OptionalChainingExpression: (node) => accessShown(field(node, "base"), "?."),
  UnaryExpression: (node) => `${String(node["operator"])}${shownAs(field(node, "argument"))}`,
  AwaitExpression: (node) => `await ${shownAs(field(node, "argument"))}`,
  BinaryExpression: (node) => sidesShown(node, String(node["operator"])),
  AssignmentExpression: (node) => sidesShown(node, String(node["operator"])),
  AssignmentPattern: (node) => sidesShown(node, "="),
  AssignmentPatternProperty: (node) => `${shownAs(field(node, "key"))} = ${shownAs(field(node, "value"))}`,
  KeyValuePatternProperty: (node) => `${propertyShown(field(node, "key"), "")}: ${shownAs(field(node, "value"))}`,
  ObjectExpression: (node) => (fields(node, "properties").length === 0 ? "{}" : String(node.type)),
  ArrayExpression: (node) => `[${fields(node, "elements").map((element) => shownAs(field(element, "expression"))).join(", ")}]`,
  ParenthesisExpression: (node) => `(${shownAs(field(node, "expression"))})`,
  ConditionalExpression: (node) => `${shownAs(field(node, "test"))} ?`,
  IfStatement: (node) => `if ${shownAs(field(node, "test"))}`,
  SwitchStatement: (node) => `switch ${shownAs(field(node, "discriminant"))}`,
  WhileStatement: (node) => `while ${shownAs(field(node, "test"))}`,
  DoWhileStatement: (node) => `do while ${shownAs(field(node, "test"))}`,
  ForStatement: (node) => `for ${shownAs(field(node, "test"))}`,
  TryStatement: () => "try",
};

/** A node as a test reads it, written out whole as `SHOWN` writes its kind; any other kind by its name, and no node as `nothing`. */
const shownAs = (node: SyntaxNode | undefined): string =>
  node === undefined ? "nothing" : (SHOWN[String(node.type)] ?? ((other: SyntaxNode) => String(other.type)))(node);

/** The name an import specifier imports, whatever it's bound to locally; a namespace or default import by its kind. */
const importedName = (specifier: SyntaxNode): string =>
  specifier.type === "ImportSpecifier"
    ? (text(field(specifier, "imported") ?? field(specifier, "local"), "value") ?? "")
    : String(specifier.type);

/** Each module a source imports, with the names it imports from it. */
const importedFrom = (module: SyntaxNode): readonly (readonly [string, readonly string[]])[] =>
  fields(module, "body")
    .filter((item) => item.type === "ImportDeclaration")
    .map((item) => [text(field(item, "source"), "value") ?? "", fields(item, "specifiers").map(importedName)]);

/** A choice's test and the comparisons, logical expressions, `!`s and parentheses it's built of, which the choice shows whole. */
const testParts = (node: SyntaxNode | undefined): readonly SyntaxNode[] =>
  node === undefined
    ? []
    : node.type === "BinaryExpression" && DECIDING_OPERATORS.includes(String(node["operator"]))
      ? [node, ...testParts(field(node, "left")), ...testParts(field(node, "right"))]
      : (node.type === "UnaryExpression" && node["operator"] === "!") || node.type === "ParenthesisExpression"
        ? [node, ...testParts(field(node, node.type === "UnaryExpression" ? "argument" : "expression"))]
        : [];

/** The kinds of node that choose by a test of their own: a conditional, an if, and the loops that test before or after each pass. */
const TESTED = ["ConditionalExpression", "IfStatement", "WhileStatement", "DoWhileStatement", "ForStatement"];

/** The kinds of node that decide by being there: a choice or a loop by its test, a switch, a `try`, an optional chain and a default. */
const DECIDING_NODES = [...TESTED, "SwitchStatement", "TryStatement", "OptionalChainingExpression", "AssignmentPattern"];

/** The tests of a module's conditionals, ifs and loops, and what they're built of, which are drawn as the choice they test, not on their own. */
const choiceTests = (nodes: readonly SyntaxNode[]): ReadonlySet<SyntaxNode> =>
  new Set<SyntaxNode>(nodes.filter((node) => TESTED.includes(String(node.type))).flatMap((node) => testParts(field(node, "test"))));

/** A callee's member, through an optional chain, and through `call` and `apply` to the member they call, so `xs.includes.call(ys, y)` is read as `includes`. */
const calledMember = (callee: SyntaxNode | undefined): SyntaxNode | undefined => {
  const member = callee?.type === "OptionalChainingExpression" ? field(callee, "base") : callee;
  const object = field(member, "object");

  return member?.type === "MemberExpression" &&
    FORWARDING.includes(text(field(member, "property"), "value") ?? "") &&
    (object?.type === "MemberExpression" || object?.type === "OptionalChainingExpression")
    ? calledMember(object)
    : member;
};

/** Whether a call decides: it calls a deciding method, on a member or an optional chain or through `call` or `apply`, or a `then` given what runs on a rejection. */
const isDecidingCall = (node: SyntaxNode): boolean => {
  const member = calledMember(field(node, "callee"));
  const name = member?.type === "MemberExpression" ? (text(field(member, "property"), "value") ?? "") : "";

  return DECIDING_METHODS.includes(name) || (name === SETTLING && fields(node, "arguments").length > 1);
};

/**
 * Whether a node decides: a conditional, an if, a loop by its test, a
 * switch or a `try`; a comparison, a logical expression, an `in`, an
 * `instanceof` or a `!`, where it isn't a choice's or a loop's test,
 * which the choice shows; a logical assignment; a deciding call; a
 * computed lookup, a member's or a destructured property's; an optional
 * chain; or a default, a parameter's or a destructured property's.
 */
const isDecision = (node: SyntaxNode, tests: ReadonlySet<SyntaxNode>): boolean =>
  DECIDING_NODES.includes(String(node.type)) ||
  (node.type === "AssignmentPatternProperty" && field(node, "value") !== undefined) ||
  (node.type === "KeyValuePatternProperty" && field(node, "key")?.type === "Computed") ||
  (node.type === "AssignmentExpression" && DECIDING_ASSIGNMENTS.includes(String(node["operator"]))) ||
  (node.type === "BinaryExpression" && DECIDING_OPERATORS.includes(String(node["operator"])) && !tests.has(node)) ||
  (node.type === "UnaryExpression" && node["operator"] === "!" && !tests.has(node)) ||
  (node.type === "CallExpression" && isDecidingCall(node)) ||
  (node.type === "MemberExpression" && field(node, "property")?.type === "Computed");

/**
 * What a module's source decides on its own: each box reader it imports,
 * by the name it's exported as; each module of the readers it imports
 * whole; and each node `isDecision` finds, written out whole as
 * `shownAs` writes it, in the source's order: a conditional, an if, a
 * switch, a `while`, `do` or `for` loop, a `try`, a comparison, a logical
 * expression or assignment, an `in`, an `instanceof`, a `!`, a call of a
 * method of `DECIDING_METHODS`, read through `call` and `apply`, a `then`
 * given a rejection's function, a computed lookup or destructure, an
 * optional chain and a default.
 */
const decisionsIn = (source: string): readonly string[] => {
  const module = parsedModule(source, true);
  const imports = importedFrom(module);
  const nodes = nodesIn(module);
  const tests = choiceTests(nodes);

  return [
    ...imports.flatMap(([, names]) => names.filter((name) => BOX_READERS.includes(name)).map((name) => `imports ${name}`)),
    ...imports
      .filter(([from, names]) => BOX_READER_MODULES.includes(from) && names.includes("ImportNamespaceSpecifier"))
      .map(([from]) => `imports ${from} whole`),
    ...nodes.filter((node) => isDecision(node, tests)).map(shownAs),
  ];
};

/**
 * The decisions the box's modules may make, each one expression as
 * `decisionsIn` shows it and why it's the hooks' to make: what the engine
 * hands them narrowed to the shape the core takes, never a choice of what
 * an item shows.
 */
const ALLOWED: Readonly<Record<(typeof BOX_MODULES)[number], readonly (readonly [string, string])[]>> = {
  "reply.tsx": [
    ["s !== null", "settings narrowing: whether the settings loaded, without which no list is cut"],
    ["if drawing === undefined", "the core's result narrowed: no drawing, so the engine draws the reply its own way"],
    ["s === null ?", "settings narrowing: no settings, no boxes"],
    ['part.kind === "list" ?', "a reply part's shape narrowed: a list's boxes or a text's Markdown"],
  ],
  "item-box.tsx": [
    ["at.onTitle ?", "an optional callback passed on only where it's given, as exactOptionalPropertyTypes asks"],
    ["hasOptions(item) ?", "an item's shape narrowed to one with options, the only kind a pick answers"],
    ["onTitle === undefined ?", "an optional callback narrowed: the title takes a press only where it's given one"],
    ['view.notes === "none" ?', "the notes mode boxOf chose narrowed to the element it's drawn as"],
    ['view.notes === "button" ?', "the notes mode boxOf chose narrowed to the element it's drawn as"],
    ['view.notes === "focused" ?', "the notes mode boxOf chose narrowed to the prop it's drawn with"],
    [
      "ANSWER_VIEWS[feedbackOfItem(item)]",
      "the feedback the core reads off the item, narrowed to the drawing of its answers, as the notes mode is to its element",
    ],
  ],
  "answers.tsx": [["hasOptions(item) ?", "an item's shape narrowed to one with options, which its rows read"]],
  "elements.tsx": [
    ["press.dimColor === undefined ?", "an optional prop passed on only where it's given, as exactOptionalPropertyTypes asks"],
    ["props = {}", "an optional style, none where a caller gives none"],
  ],
  "item-card.tsx": [],
  "presses.ts": [
    ["if key !== undefined", "the core's focus target narrowed: the pane revealed and the ring moved only where the core names a stop"],
    ["if await ringTo($, key)", "the engine's answer narrowed: the ring's stop recorded only where the engine moved it"],
    ["if await ringTo($, notesKey(item))", "the engine's answer narrowed: the notes field cleared only where the ring reached it"],
    ["if key !== undefined", "the core's next stop narrowed: nothing past either end"],
    ["if await ringTo($, key)", "the engine's answer narrowed: the ring's stop recorded only where the engine moved it"],
    ["if branch !== undefined", "the core's branch narrowed: the levels opened only for an item the pane lists"],
    ["if item !== undefined", "the core's first unanswered item narrowed: the pane scrolled only where there is one"],
    ["if item !== undefined", "the core's item a reference names narrowed: the pane scrolled only where it names one the pane lists"],
  ],
  "state.ts": [
    ["if attempted === undefined", "the engine's update narrowed: no answer where its function never ran, which the item tool's catch answers"],
    ["attempted?.effects ?? []", "the engine's update narrowed: no effects where its function never ran"],
    ["attempted?.effects", "the same update's step narrowed to its effects"],
  ],
};

describe("an item's box and a reply's cut lists", () => {
  for (const name of BOX_MODULES) {
    test(`${name} holds none of the decisions hooks-split-by-concern's table leaves to the item renderer, but those its allow-list gives a reason for: it reads no box's state, and chooses, compares and searches nothing else`, () => {
      expect(decisionsIn(readFileSync(join(HOOKS, name), "utf8"))).toEqual(ALLOWED[name].map(([decision]) => decision));
    });
  }

  test("a decision is found where a module makes one, a reader by the name it's exported as", () => {
    expect(
      decisionsIn(
        [
          'import { isSettled as settled } from "x";',
          'import * as view from "../src/views/view.ts";',
          "const a = (b: string, c: string) => (b === c || [b].includes(c) ? b : c);",
          "const d = (e: string | undefined) => e ?? [e].some(Boolean);",
          "function f(g: number) { if (g > 1) { switch (g) { default: return 2; } } return [g].filter(Boolean); }",
        ].join("\n"),
      ),
    ).toEqual([
      "imports isSettled",
      "imports ../src/views/view.ts whole",
      "b === c || [b].includes(c) ?",
      "[b].includes(c)",
      "e ?? [e].some(Boolean)",
      "[e].some(Boolean)",
      "if g > 1",
      "switch g",
      "[g].filter(Boolean)",
    ]);
  });

  test("a set's, a string's and a pattern's searches, a `!`, a computed lookup, an optional chain and a default are each a decision, written out whole", () => {
    expect(
      decisionsIn(
        [
          "const a = (b: Set<string>, c: string) => [b.has(c), c.startsWith(\"x\"), c.endsWith(\"y\"), /z/.test(c), c.match(/z/)];",
          "const d = (e: boolean, f: Record<string, number>, g: string) => [!e, f[g], f?.h, f.i?.(g)];",
          "const j = (k = 1, l: { m: number } = { m: 2 }) => (!k ? l : k);",
        ].join("\n"),
      ),
    ).toEqual([
      "b.has(c)",
      'c.startsWith("x")',
      'c.endsWith("y")',
      "RegExpLiteral.test(c)",
      "c.match(RegExpLiteral)",
      "!e",
      "f[g]",
      "f?.h",
      "f.i?.(g)",
      "k = 1",
      "l = ObjectExpression",
      "!k ?",
    ]);
  });

  test("a destructured default, a map's, an array's, a string's, a pattern's and an object's lookups, an `in`, an `instanceof` and a logical assignment are each a decision", () => {
    expect(
      decisionsIn(
        [
          'const { notes = "none", plain } = view;',
          "const a = (m: Map<string, number>, b: string[], c: string, d: object) => [m.get(c), b.at(0), c.search(/x/), /x/.exec(c), Object.hasOwn(d, c)];",
          'const e = (f: object) => ["k" in f, f instanceof Map];',
          "const g = (h: { i?: number }) => { h.i ??= 1; h.i ||= 2; h.i &&= 3; h.i += 4; };",
        ].join("\n"),
      ),
    ).toEqual([
      'notes = "none"',
      "m.get(c)",
      "b.at(0)",
      "c.search(RegExpLiteral)",
      "RegExpLiteral.exec(c)",
      "Object.hasOwn(d, c)",
      '"k" in f',
      "f instanceof Map",
      "h.i ??= 1",
      "h.i ||= 2",
      "h.i &&= 3",
    ]);
  });

  test("a comparison, a type test, an order or a pick by a method, a search read through `call` or `apply`, a computed destructure, a loop's test, a `try` and a rejection's handler are each a decision", () => {
    expect(
      decisionsIn(
        [
          "const a = (b: unknown, c: string, d: string) => [Object.is(b, c), c.localeCompare(d), Array.isArray(b)];",
          "const e = (f: string, g: object) => [f.matchAll(/x/g), g.hasOwnProperty(f)];",
          "const h = (i: string[], j: string) => [Array.prototype.includes.call(i, j), i.some.apply(i, [Boolean]), i.map.call(i, String)];",
          "const { [ref]: item, plain } = byRef;",
          "function k(l: number) { while (l) {} do {} while (l); for (; l; ) {} }",
          "async function m(n: Promise<void>) { try { await n; } catch {} n.catch(o); n.then(o, p); n.then(o); }",
          "const q = (r: number[]) => [r.toSorted(), r.sort(), Math.min(1, 2), Math.max(1, 2)];",
        ].join("\n"),
      ),
    ).toEqual([
      "Object.is(b, c)",
      "c.localeCompare(d)",
      "Array.isArray(b)",
      "f.matchAll(RegExpLiteral)",
      "g.hasOwnProperty(f)",
      "Array.prototype.includes.call(i, j)",
      "i.some.apply(i, [Boolean])",
      "[ref]: item",
      "while l",
      "do while l",
      "for l",
      "try",
      "n.catch(o)",
      "n.then(o, p)",
      "r.toSorted()",
      "r.sort()",
      "Math.min(1, 2)",
      "Math.max(1, 2)",
    ]);
  });

  test("an await is shown as written, so a choice on the engine's answer names its call", () => {
    expect(decisionsIn("async function a(b: () => Promise<boolean>) { if (await b()) { return 1; } return 2; }")).toEqual([
      "if await b()",
    ]);
  });

  test("a call is shown with its arguments, so an allow-list entry names one expression, not every call of its callee", () => {
    expect(decisionsIn("const a = (b: unknown, c: unknown) => [hasOptions(b) ? 1 : 2, hasOptions(c) ? 3 : 4];")).toEqual([
      "hasOptions(b) ?",
      "hasOptions(c) ?",
    ]);
  });
});

/** The calls of a function by its name among a node's nodes. */
const callsOf = (node: unknown, callee: string): readonly SyntaxNode[] =>
  nodesIn(node).filter((each) => each.type === "CallExpression" && text(field(each, "callee"), "value") === callee);

/** A hooks module parsed, by its file's name. */
const hooksModule = (name: string): SyntaxNode => parsedModule(readFileSync(join(HOOKS, name), "utf8"), name.endsWith(".tsx"));

/** The function a module declares by a name, or undefined. */
const declared = (module: SyntaxNode, name: string): SyntaxNode | undefined =>
  nodesIn(module).find((node) => node.type === "FunctionDeclaration" && text(field(node, "identifier"), "value") === name);

describe("the item tool's answer", () => {
  test("is made only inside the update of the calls kept: answeredOn is called only as declareNow's argument, and declareNow calls it only inside update", () => {
    const modules = readdirSync(HOOKS)
      .filter((name) => name.endsWith(".ts") || name.endsWith(".tsx"))
      .map(hooksModule);
    const answered = modules.flatMap((module) => callsOf(module, "answeredOn"));
    const passed = modules.flatMap((module) =>
      callsOf(module, "declareNow").flatMap((call) => callsOf(fields(call, "arguments"), "answeredOn")),
    );
    const declare = declared(hooksModule("state.ts"), "declareNow");
    const [, answerOf] = fields(declare, "params").map((param) => text(field(param, "pat"), "value"));
    const inUpdate = callsOf(declare, "update").flatMap((call) => callsOf(fields(call, "arguments"), answerOf ?? ""));

    expect(answered.length).toBeGreaterThan(0);
    expect(passed).toEqual(answered);
    expect(answerOf).toBeDefined();
    expect(inUpdate.length).toBeGreaterThan(0);
    expect(inUpdate).toEqual(callsOf(declare, answerOf ?? ""));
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
